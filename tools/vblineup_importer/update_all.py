"""Safe incremental updater for VolleyRate local datasets.

Steps:
1. Validate output directory is outside any Git repository.
2. Incrementally discover & import completed VBLineup matches (polite delay,
   no retries on 403/429/errors). Keeps last known good files on failure.
3. Determine ONLY the setters that need refreshing:
   - active setters appearing in newly imported matches, OR
   - active setters with previously unmatched profile rows, OR
   - active setters missing from local cache.
   Does NOT recrawl already-complete setters with no new matches.
4. Preserve both frozen baselines read-only (never modified).
5. Validate unique match_ids across the full dataset.
6. Atomically generate `volleyrate-bundle.json` (`volleyrate-bundle-v1`).
7. Print a concise summary and optionally open the folder selecting the bundle.
"""
import argparse
import json
import os
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlsplit

THIS_DIR = Path(__file__).resolve().parent
if str(THIS_DIR) not in sys.path:
    sys.path.insert(0, str(THIS_DIR))

import build_bundle  # noqa: E402
import setter_profile_import as spi  # noqa: E402
import vblineup_import as vbi  # noqa: E402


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


def run_update(
    data_dir: Path,
    delay: float = 5.0,
    max_new: int = 14,
    no_network: bool = False,
    open_folder: bool = False,
) -> dict:
    root = data_dir.expanduser().resolve()
    if build_bundle.is_inside_git_repo(root):
        raise PermissionError("Data directory must be outside any Git repository.")
    root.mkdir(parents=True, exist_ok=True)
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
                print(f"  + Yeni maç alındı: {rec['title']}", flush=True)
        except (HTTPError, PermissionError, TimeoutError, ValueError, OSError) as exc:
            msg = f"Maç güncelleme durduruldu (son sağlam veri korundu): {exc}"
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
        print(
            f"Yenilenecek pasör sayısı: {len(to_refresh)} "
            f"(yeni maç: {len(from_new)}, eksik satır/cache: {len(from_unmatched)})"
        )
        for pid in sorted(to_refresh):
            url = f"{spi.ORIGIN}{spi.SEASON_PATH}/players/{pid}"
            try:
                html = sclient.get(url)
                # Verify HTML parses as valid profile before replacing cache
                spi.parse_setter_profile(html, pid, url)
                atomic_write_text(cache_dir / f"{pid}.html", html)
                refreshed_setters.append(pid)
                print(f"  + Pasör güncellendi: {pid}", flush=True)
            except (HTTPError, PermissionError, TimeoutError, ValueError, OSError) as exc:
                msg = f"Pasör yenileme hatası ({pid}): {exc}"
                print(f"UYARI: {msg}", file=sys.stderr)
                partial_errors.append(msg)
                failed_setters.append(pid)
                # Stop on HTTP 403 / 429 / PermissionError to respect site access
                if isinstance(exc, PermissionError) or (
                    isinstance(exc, HTTPError) and exc.code in (403, 429)
                ):
                    break

    # Rebuild setter_profiles.json atomically if we have cache data or updated setters
    if (refreshed_setters or new_matches_count > 0 or existing_enrichment is None) and any(
        cache_dir.glob("*.html")
    ):
        updated_enrichment = rebuild_enrichment_from_cache(setter_meta, cache_dir)
        build_bundle.atomic_write_json(root / "setter_profiles.json", updated_enrichment)
    else:
        updated_enrichment = existing_enrichment

    # 3. Validate frozen baselines read-only (never modified)
    baseline_v2 = build_bundle.load_json_if_exists(root / "vblineup-v2-baseline.json")
    setter_baseline = build_bundle.load_json_if_exists(root / "setter-v1-baseline.json")

    # 4. Atomically build `volleyrate-bundle.json`
    bundle_path, bundle_payload = build_bundle.write_bundle_from_dir(root)
    summary_info = bundle_payload["summary"]

    result = {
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
        "baselineV2Version": summary_info["baselineVersion"],
        "setterBaselineVersion": summary_info["setterBaselineVersion"],
        "bundlePath": str(bundle_path),
        "partialErrors": partial_errors,
    }

    print("\n================ VOLLEYRATE GÜNCELLEME ÖZETİ ================")
    print(f"Toplam Maç        : {result['totalMatches']} benzersiz ({result['dateRange']})")
    print(f"Yeni Eklenen Maç  : {result['newMatches']}")
    print(
        f"Pasör Güncelleme  : {len(refreshed_setters)} yenilendi, "
        f"{result['skippedSettersCount']} değişmedi (gereksiz tarama yok)"
    )
    print(
        f"Pasör Satırları   : {result['setterMatchedRows']} / {result['setterExpectedRows']}"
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

    if open_folder and os.name == "nt":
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
        help="Open Windows Explorer selecting the generated bundle",
    )
    args = p.parse_args()
    try:
        res = run_update(
            data_dir=args.data_dir,
            delay=args.delay,
            max_new=args.max_new,
            no_network=args.no_network,
            open_folder=args.open_folder,
        )
    except Exception as exc:
        print(f"KRİTİK HATA (son sağlam dosyalar korundu): {exc}", file=sys.stderr)
        sys.exit(1)
    if res["partialErrors"]:
        sys.exit(2)


if __name__ == "__main__":
    main()
