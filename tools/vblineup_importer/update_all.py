"""Safe incremental updater for VolleyRate local datasets.

Features:
- Cross-process exclusive lockfile (`.updater.lock`) preventing overlapping runs
- Refuses to operate inside any Git repository
- Incrementally discovers & imports completed VBLineup matches (polite delay,
  no retries on 403/429/errors). Keeps last known good files on failure.
- Refreshes ONLY setters from newly imported matches or previously unmatched rows
- Preserves both frozen baselines strictly read-only
- Validates unique match_ids
- Atomically generates `volleyrate-bundle.json` (`volleyrate-bundle-v1`)
- Atomically writes `update_status.json` (used by same-origin local UI)
- `--background`: no Explorer folder opening, no browser UI, logs to `updater.log`
"""
import argparse
import hashlib
import json
import os
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlsplit

THIS_DIR = Path(__file__).resolve().parent
if str(THIS_DIR) not in sys.path:
    sys.path.insert(0, str(THIS_DIR))

import build_bundle  # noqa: E402
import libero_profile_import as lpi  # noqa: E402
import setter_profile_import as spi  # noqa: E402
import vblineup_import as vbi  # noqa: E402

LOCK_STALE_SECONDS = 30 * 60


def _pid_alive(pid: int) -> bool:
    if pid <= 0:
        return False
    if os.name == "nt":
        try:
            import ctypes
            kernel32 = ctypes.windll.kernel32
            PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
            handle = kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, pid)
            if not handle:
                return False
            exit_code = ctypes.c_ulong()
            ok = kernel32.GetExitCodeProcess(handle, ctypes.byref(exit_code))
            kernel32.CloseHandle(handle)
            return bool(ok and exit_code.value == 259)  # STILL_ACTIVE
        except Exception:
            return False
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False


class UpdaterLock:
    """Exclusive cross-process lockfile with stale-lock recovery."""

    def __init__(self, lock_path: Path):
        self.lock_path = lock_path
        self.acquired = False

    def __enter__(self) -> bool:
        self.lock_path.parent.mkdir(parents=True, exist_ok=True)
        for _ in range(2):
            try:
                fd = os.open(
                    str(self.lock_path),
                    os.O_CREAT | os.O_EXCL | os.O_WRONLY,
                )
                payload = json.dumps(
                    {
                        "pid": os.getpid(),
                        "startedAt": datetime.now(timezone.utc).isoformat(),
                    }
                ).encode("utf-8")
                os.write(fd, payload)
                os.close(fd)
                self.acquired = True
                return True
            except FileExistsError:
                # Check if stale (dead PID or older than LOCK_STALE_SECONDS)
                try:
                    info = json.loads(self.lock_path.read_text(encoding="utf-8"))
                    pid = int(info.get("pid", 0))
                    age = time.time() - self.lock_path.stat().st_mtime
                    if (pid > 0 and not _pid_alive(pid)) or age > LOCK_STALE_SECONDS:
                        self.lock_path.unlink(missing_ok=True)
                        continue
                except Exception:
                    try:
                        age = time.time() - self.lock_path.stat().st_mtime
                        if age > LOCK_STALE_SECONDS:
                            self.lock_path.unlink(missing_ok=True)
                            continue
                    except OSError:
                        continue
                return False
        return False

    def __exit__(self, exc_type, exc, tb) -> None:
        if self.acquired:
            try:
                self.lock_path.unlink(missing_ok=True)
            except OSError:
                pass
            self.acquired = False


def compute_file_sha256(path: Path) -> str | None:
    if not path.exists():
        return None
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def collect_expected_setters(matches: list) -> dict[str, dict]:
    setter_meta: dict[str, dict] = {}
    for m in matches:
        mid = m["match_id"]
        for t in m.get("teams", []):
            for pl in t.get("players", []):
                if pl.get("position") == "S" and (pl.get("sets_played") or 0) > 0:
                    pid = pl["player_id"]
                    entry = setter_meta.setdefault(
                        pid,
                        {
                            "player_id": pid,
                            "name": pl.get("name", pid),
                            "team": t.get("name", ""),
                            "expected_match_ids": set(),
                        },
                    )
                    entry["expected_match_ids"].add(mid)
    return setter_meta


def determine_setters_to_refresh(
    setter_meta: dict[str, dict],
    new_match_ids: set[str],
    existing_enrichment: dict | None,
    cache_dir: Path,
) -> tuple[set[str], set[str], set[str]]:
    """Return (refresh_pids, from_new_matches, from_unmatched_or_missing)."""
    existing_rows = (
        existing_enrichment.get("rows", {})
        if isinstance(existing_enrichment, dict)
        else {}
    )
    from_new: set[str] = set()
    from_unmatched: set[str] = set()

    for pid, meta in setter_meta.items():
        expected: set[str] = meta["expected_match_ids"]
        if new_match_ids and (expected & new_match_ids):
            from_new.add(pid)
        missing_rows = {mid for mid in expected if f"{pid}::{mid}" not in existing_rows}
        cache_file = cache_dir / f"{pid}.html"
        if missing_rows or not cache_file.exists():
            from_unmatched.add(pid)

    return from_new | from_unmatched, from_new, from_unmatched


def rebuild_enrichment_from_cache(
    setter_meta: dict[str, dict],
    cache_dir: Path,
) -> dict:
    profiles: dict = {}
    joined_rows: dict = {}
    expected_total = 0
    matched_total = 0

    for pid, meta in sorted(setter_meta.items()):
        url = f"{spi.ORIGIN}{spi.SEASON_PATH}/players/{pid}"
        cache_file = cache_dir / f"{pid}.html"
        expected_ids = meta["expected_match_ids"]
        expected_total += len(expected_ids)
        if not cache_file.exists():
            continue
        html = cache_file.read_text(encoding="utf-8")
        fetched_at = datetime.fromtimestamp(
            cache_file.stat().st_mtime, tz=timezone.utc
        ).isoformat()
        parsed = spi.parse_setter_profile(html, pid, url, fetched_at=fetched_at)
        by_mid = {r["match_id"]: r for r in parsed["match_rows"]}
        lag_missing = sorted(expected_ids - set(by_mid.keys()))
        profiles[pid] = {
            "player_id": pid,
            "name": meta["name"],
            "team": meta["team"],
            "profile_url": url,
            "fetched_at": fetched_at,
            "season_summary": parsed["season_summary"],
            "profile_match_rows_count": len(parsed["match_rows"]),
            "lag_missing_match_ids": lag_missing,
        }
        for mid in sorted(expected_ids):
            if mid in by_mid:
                joined_rows[f"{pid}::{mid}"] = by_mid[mid]
                matched_total += 1

    return {
        "schema_version": "vblineup-setter-enrichment-0.1",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "setters_count": len(profiles),
        "expected_setter_match_rows": expected_total,
        "matched_setter_match_rows": matched_total,
        "coverage_pct": (
            round((matched_total / expected_total) * 100, 1) if expected_total else 0
        ),
        "profiles": profiles,
        "rows": joined_rows,
    }


def atomic_write_text(path: Path, text: str) -> None:
    tmp = path.with_suffix(path.suffix + ".tmp")
    with tmp.open("w", encoding="utf-8", newline="\n") as f:
        f.write(text)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


def _append_log(log_path: Path, message: str) -> None:
    stamp = datetime.now(timezone.utc).isoformat(timespec="seconds")
    try:
        with log_path.open("a", encoding="utf-8") as f:
            f.write(f"[{stamp}] {message}\n")
    except OSError:
        pass


def run_update(
    data_dir: Path,
    delay: float = 5.0,
    max_new: int = 14,
    no_network: bool = False,
    open_folder: bool = False,
    background: bool = False,
) -> dict:
    root = data_dir.expanduser().resolve()
    if build_bundle.is_inside_git_repo(root):
        raise PermissionError("Data directory must be outside any Git repository.")
    root.mkdir(parents=True, exist_ok=True)
    log_path = root / "updater.log"

    if background:
        open_folder = False

    with UpdaterLock(root / ".updater.lock") as acquired:
        if not acquired:
            msg = "Skipped: another updater run is already in progress."
            _append_log(log_path, msg)
            if not background:
                print(msg)
            return {
                "skippedOverlap": True,
                "partialErrors": [],
                "totalMatches": 0,
                "newMatches": 0,
                "pendingProfileRows": 0,
            }

        matches_dir = root / "matches"
        matches_dir.mkdir(parents=True, exist_ok=True)
        cache_dir = root / "setter_cache"
        cache_dir.mkdir(parents=True, exist_ok=True)

        partial_errors: list[str] = []
        new_matches_count = 0
        new_match_ids: set[str] = set()

        # Load existing match files safely
        records: list[dict] = []
        for path in sorted(matches_dir.glob("*.json")):
            rec = json.loads(path.read_text(encoding="utf-8"))
            if rec.get("schema_version") != "vblineup-boxscore-0.1":
                raise ValueError(f"Unknown saved schema in {path.name}")
            records.append(rec)

        if not records and (root / "matches.json").exists():
            records = json.loads((root / "matches.json").read_text(encoding="utf-8"))

        build_bundle.validate_unique_matches(records)
        known_urls = {r["source_url"] for r in records if r.get("source_url")}

        # 1. Incremental match discovery
        if not no_network:
            client = vbi.Client(delay)
            try:
                completed, total_links = vbi.schedule_matches(client.get(vbi.SCHEDULE))
                pending = [u for u in completed if u not in known_urls]
                if not background:
                    print(
                        f"Fikstür tarandı: {total_links} link, {len(completed)} tamamlanan, {len(pending)} yeni maç."
                    )
                for url in pending[:max_new]:
                    html = client.get(url)
                    rec = vbi.parse_match(html, url)
                    rec["imported_at"] = datetime.now(timezone.utc).isoformat()
                    slug = urlsplit(url).path.split("/")[-1]
                    build_bundle.atomic_write_json(matches_dir / f"{slug}.json", rec)
                    records.append(rec)
                    new_match_ids.add(rec["match_id"])
                    new_matches_count += 1
                    if not background:
                        print(f"  + Yeni maç alındı: {rec['title']}", flush=True)
            except (HTTPError, PermissionError, TimeoutError, ValueError, OSError) as exc:
                msg = f"Maç güncelleme durduruldu (son sağlam veri korundu): {exc}"
                _append_log(log_path, f"WARN: {msg}")
                if not background:
                    print(f"UYARI: {msg}", file=sys.stderr)
                partial_errors.append(msg)

            if new_matches_count > 0:
                build_bundle.validate_unique_matches(records)
                records.sort(key=lambda r: (r["match_date"], r["match_id"]))
                build_bundle.atomic_write_json(root / "matches.json", records)
                vbi.export_csv(root / "players.csv", records)
        elif records and not (root / "matches.json").exists():
            build_bundle.validate_unique_matches(records)
            records.sort(key=lambda r: (r["match_date"], r["match_id"]))
            build_bundle.atomic_write_json(root / "matches.json", records)

        # 2. Targeted setter refresh (only new-match setters + previously unmatched/missing)
        existing_enrichment = build_bundle.load_json_if_exists(root / "setter_profiles.json")
        setter_meta = collect_expected_setters(records)
        to_refresh, from_new, from_unmatched = determine_setters_to_refresh(
            setter_meta=setter_meta,
            new_match_ids=new_match_ids,
            existing_enrichment=existing_enrichment,
            cache_dir=cache_dir,
        )
        refreshed_setters: list[str] = []
        failed_setters: list[str] = []

        if not no_network and to_refresh:
            sclient = spi.PoliteClient(delay)
            if not background:
                print(
                    f"Yenilenecek pasör sayısı: {len(to_refresh)} "
                    f"(yeni maç: {len(from_new)}, eksik satır/cache: {len(from_unmatched)})"
                )
            for pid in sorted(to_refresh):
                url = f"{spi.ORIGIN}{spi.SEASON_PATH}/players/{pid}"
                try:
                    html = sclient.get(url)
                    spi.parse_setter_profile(html, pid, url)
                    atomic_write_text(cache_dir / f"{pid}.html", html)
                    refreshed_setters.append(pid)
                    if not background:
                        print(f"  + Pasör güncellendi: {pid}", flush=True)
                except (HTTPError, PermissionError, TimeoutError, ValueError, OSError) as exc:
                    msg = f"Pasör yenileme hatası ({pid}): {exc}"
                    _append_log(log_path, f"WARN: {msg}")
                    if not background:
                        print(f"UYARI: {msg}", file=sys.stderr)
                    partial_errors.append(msg)
                    failed_setters.append(pid)
                    if isinstance(exc, PermissionError) or (
                        isinstance(exc, HTTPError) and exc.code in (403, 429)
                    ):
                        break

        if (refreshed_setters or new_matches_count > 0 or existing_enrichment is None) and any(
            cache_dir.glob("*.html")
        ):
            updated_enrichment = rebuild_enrichment_from_cache(setter_meta, cache_dir)
            build_bundle.atomic_write_json(root / "setter_profiles.json", updated_enrichment)

        # 2b. Targeted incremental libero refresh (only new-match liberos or missing rows)
        libero_cache_dir = root / "libero_cache"
        libero_cache_dir.mkdir(parents=True, exist_ok=True)
        existing_libero = build_bundle.load_json_if_exists(root / "libero_profiles.json")
        existing_lib_rows = (
            existing_libero.get("rows", {}) if isinstance(existing_libero, dict) else {}
        )
        libero_meta: dict[str, dict] = {}
        for m in records:
            mid = m["match_id"]
            for t in m.get("teams", []):
                for pl in t.get("players", []):
                    if pl.get("position") == "L" and (pl.get("sets_played") or 0) > 0:
                        pid = pl["player_id"]
                        e = libero_meta.setdefault(
                            pid,
                            {"player_id": pid, "name": pl.get("name", pid), "team": t.get("name", ""), "expected_match_ids": set()},
                        )
                        e["expected_match_ids"].add(mid)
        lib_to_refresh = {
            pid
            for pid, meta in libero_meta.items()
            if (new_match_ids and (meta["expected_match_ids"] & new_match_ids))
            or any(f"{pid}::{mid}" not in existing_lib_rows for mid in meta["expected_match_ids"])
            or not (libero_cache_dir / f"{pid}.html").exists()
        }
        refreshed_liberos: list[str] = []
        if not no_network and lib_to_refresh:
            lclient = lpi.PoliteClient(delay)
            for pid in sorted(lib_to_refresh):
                url = f"{lpi.ORIGIN}{lpi.SEASON_PATH}/players/{pid}"
                try:
                    html = lclient.get(url)
                    lpi.parse_libero_profile(html, pid, url)
                    atomic_write_text(libero_cache_dir / f"{pid}.html", html)
                    refreshed_liberos.append(pid)
                except (HTTPError, PermissionError, TimeoutError, ValueError, OSError) as exc:
                    msg = f"Libero yenileme hatası ({pid}): {exc}"
                    _append_log(log_path, f"WARN: {msg}")
                    partial_errors.append(msg)
                    if isinstance(exc, PermissionError) or (isinstance(exc, HTTPError) and exc.code in (403, 429)):
                        break
        if (refreshed_liberos or new_matches_count > 0 or existing_libero is None) and any(
            libero_cache_dir.glob("*.html")
        ):
            lib_profiles: dict = {}
            lib_rows: dict = {}
            lib_exp = 0
            lib_mat = 0
            lib_clean = 0
            for pid, meta in sorted(libero_meta.items()):
                url = f"{lpi.ORIGIN}{lpi.SEASON_PATH}/players/{pid}"
                cf = libero_cache_dir / f"{pid}.html"
                exp_ids = meta["expected_match_ids"]
                lib_exp += len(exp_ids)
                if not cf.exists():
                    continue
                parsed = lpi.parse_libero_profile(cf.read_text(encoding="utf-8"), pid, url)
                by_mid = {r["match_id"]: r for r in parsed["match_rows"]}
                lib_profiles[pid] = {
                    "player_id": pid,
                    "name": meta["name"],
                    "team": meta["team"],
                    "profile_url": url,
                    "season_summary": parsed["season_summary"],
                    "lag_missing_match_ids": sorted(exp_ids - set(by_mid.keys())),
                }
                for mid in sorted(exp_ids):
                    if mid in by_mid:
                        lib_rows[f"{pid}::{mid}"] = by_mid[mid]
                        lib_mat += 1
                        if by_mid[mid].get("reception_clean_pct") is not None:
                            lib_clean += 1
            build_bundle.atomic_write_json(
                root / "libero_profiles.json",
                {
                    "schema_version": "vblineup-libero-enrichment-0.1",
                    "generated_at": datetime.now(timezone.utc).isoformat(),
                    "liberos_count": len(lib_profiles),
                    "expected_libero_match_rows": lib_exp,
                    "matched_libero_match_rows": lib_mat,
                    "clean_pct_present_rows": lib_clean,
                    "coverage_pct": round((lib_mat / lib_exp) * 100, 1) if lib_exp else 0,
                    "profiles": lib_profiles,
                    "rows": lib_rows,
                },
            )

        # 3. Atomically build `volleyrate-bundle.json` (baselines strictly read-only)
        bundle_path, bundle_payload = build_bundle.write_bundle_from_dir(root)
        summary_info = bundle_payload["summary"]
        pending_profile_rows = max(
            0,
            summary_info["setterExpectedRows"] - summary_info["setterMatchedRows"],
        )
        bundle_hash = compute_file_sha256(bundle_path)

        # 3b. Optional private cloud publish (does NOT acquire .updater.lock recursively)
        cloud_sync_result: dict = {"ok": True, "skipped": True, "reason": "offline"}
        if not no_network:
            try:
                import cloud_sync  # noqa: E402
                cloud_sync_result = cloud_sync.publish_from_updater(root)
                if not cloud_sync_result.get("ok"):
                    msg = f"Bulut yükleme hatası (yerel paket korundu, sonraki güncellemede tekrar denenecek): {cloud_sync_result.get('error')}"
                    _append_log(log_path, f"WARN: {msg}")
                    if not background:
                        print(f"UYARI: {msg}", file=sys.stderr)
                    partial_errors.append(msg)
                elif not cloud_sync_result.get("skipped"):
                    _append_log(log_path, f"CLOUD OK: uploaded sha256={cloud_sync_result.get('manifest', {}).get('sha256', '')[:12]}")
            except Exception as exc:
                msg = f"Bulut yükleme hatası (yerel paket korundu, sonraki güncellemede tekrar denenecek): {exc}"
                _append_log(log_path, f"WARN: {msg}")
                partial_errors.append(msg)
                cloud_sync_result = {"ok": False, "skipped": False, "error": str(exc)}

        result = {
            "skippedOverlap": False,
            "lastRunAt": datetime.now(timezone.utc).isoformat(),
            "ok": len(partial_errors) == 0,
            "mode": "background" if background else ("offline" if no_network else "interactive"),
            "totalMatches": summary_info["matchCount"],
            "uniqueMatchIds": summary_info["uniqueMatchIds"],
            "dateRange": summary_info["dateRange"],
            "newMatches": new_matches_count,
            "refreshedSetters": refreshed_setters,
            "retriedUnmatchedCount": len(from_unmatched),
            "skippedSettersCount": max(0, len(setter_meta) - len(to_refresh)),
            "failedSetters": failed_setters,
            "setterMatchedRows": summary_info["setterMatchedRows"],
            "setterExpectedRows": summary_info["setterExpectedRows"],
            "pendingProfileRows": pending_profile_rows,
            "baselineV2Version": summary_info["baselineVersion"],
            "setterBaselineVersion": summary_info["setterBaselineVersion"],
            "bundlePath": str(bundle_path),
            "bundleHash": bundle_hash,
            "cloudSync": cloud_sync_result,
            "partialErrors": partial_errors,
        }

        build_bundle.atomic_write_json(root / "update_status.json", result)
        _append_log(
            log_path,
            f"DONE ({result['mode']}): matches={result['totalMatches']} (+{new_matches_count}) "
            f"setters={result['setterMatchedRows']}/{result['setterExpectedRows']} "
            f"(pending={pending_profile_rows}, refreshed={len(refreshed_setters)}) "
            f"errors={len(partial_errors)}",
        )

        if not background:
            print("\n================ VOLLEYRATE GÜNCELLEME ÖZETİ ================")
            print(f"Toplam Maç        : {result['totalMatches']} benzersiz ({result['dateRange']})")
            print(f"Yeni Eklenen Maç  : {result['newMatches']}")
            print(
                f"Pasör Güncelleme  : {len(refreshed_setters)} yenilendi, "
                f"{result['skippedSettersCount']} değişmedi (gereksiz tarama yok)"
            )
            print(
                f"Pasör Satırları   : {result['setterMatchedRows']} / {result['setterExpectedRows']}"
                + (f" (bekleyen: {pending_profile_rows})" if pending_profile_rows else "")
            )
            print(f"v2 Baseline       : {result['baselineV2Version'] or 'yok'} (dondurulmuş)")
            print(
                f"Setter Baseline   : {result['setterBaselineVersion'] or 'yok'} (dondurulmuş)"
            )
            print(f"Üretilen Paket    : {result['bundlePath']}")
            if partial_errors:
                print(f"Kısmi Uyarılar    : {len(partial_errors)} (son sağlam dosyalar korundu)")
                for err in partial_errors:
                    print(f"  - {err}")
            print("=============================================================\n")

        if open_folder and not background and os.name == "nt":
            try:
                subprocess.Popen(["explorer", f"/select,{bundle_path}"])
            except OSError:
                pass

        return result


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument(
        "--data-dir",
        type=Path,
        default=Path.home() / "VolleyRateData" / "vblineup",
    )
    p.add_argument("--delay", type=float, default=5.0)
    p.add_argument("--max-new", type=int, default=14)
    p.add_argument(
        "--no-network",
        action="store_true",
        help="Do not hit the network; only validate and rebuild volleyrate-bundle.json",
    )
    p.add_argument(
        "--open-folder",
        action="store_true",
        help="Open Windows Explorer selecting the generated bundle (ignored in --background)",
    )
    p.add_argument(
        "--background",
        action="store_true",
        help="Quiet background mode for Task Scheduler (no UI/folder opening, logs to updater.log)",
    )
    args = p.parse_args()
    try:
        res = run_update(
            data_dir=args.data_dir,
            delay=args.delay,
            max_new=args.max_new,
            no_network=args.no_network,
            open_folder=args.open_folder,
            background=args.background,
        )
    except Exception as exc:
        if args.background:
            _append_log(args.data_dir.expanduser().resolve() / "updater.log", f"FATAL: {exc}")
        print(f"KRİTİK HATA (son sağlam dosyalar korundu): {exc}", file=sys.stderr)
        sys.exit(1)
    if res.get("partialErrors"):
        sys.exit(2)


if __name__ == "__main__":
    main()
