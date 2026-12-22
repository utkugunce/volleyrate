"""Local-only, conservative VBLineup libero profile importer.

Enriches Sultanlar Ligi libero records from public player profile "Maç maç"
tables exposing per-match `Temiz %` (clean reception % = 100 - error %),
`Poz.%`, `Mük.%`, `Sav.`, and `Sav.%`.
Joins strictly by exact match_id and player_id.
Stores all data outside Git repositories.
"""
import argparse
import json
import re
import shutil
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urljoin, urlsplit
from urllib.request import Request, HTTPRedirectHandler, build_opener
from urllib.robotparser import RobotFileParser
from bs4 import BeautifulSoup

ORIGIN = "https://vblineup.com"
SEASON_PATH = "/tr/women-sultanlar2027"
AGENT = "VolleyRate-local-importer/0.1 (personal statistics)"
MATCH_PATH = re.compile(r"^/tr/women-sultanlar2027/matches/[a-z0-9-]+-\d{4}-\d{2}-\d{2}$")
MISSING = {"", "-", "–", "—", "N/A"}
LIBERO_HEADERS = {"Maç", "Set", "Karş.", "Poz.%", "Mük.%", "Temiz %"}


def norm_header(text: str) -> str:
    return re.sub(r"\s+", " ", text.replace("\xa0", " ")).strip()


def parse_number(value: str):
    value = value.strip()
    if value in MISSING:
        return None
    value = value.replace("%", "").replace("−", "-").replace(",", ".").strip()
    n = float(value)
    return int(n) if n.is_integer() else n


def parse_libero_profile(html: str, player_id: str, profile_url: str, fetched_at: str | None = None):
    soup = BeautifulSoup(html, "html.parser")
    if fetched_at is None:
        fetched_at = datetime.now(timezone.utc).isoformat()

    rows = []
    seen = set()
    season_summary = None

    for table in soup.find_all("table"):
        raw_hdrs = [norm_header(th.get_text(" ", strip=True)) for th in table.select("thead th")]
        if not raw_hdrs:
            continue
        if LIBERO_HEADERS.issubset(set(raw_hdrs)) and raw_hdrs[0] == "Maç":
            idx = {h: i for i, h in enumerate(raw_hdrs)}
            for tr in table.select("tbody tr"):
                if tr.get("aria-hidden") == "true":
                    continue
                cells = tr.find_all("td", recursive=False)
                if len(cells) < len(raw_hdrs):
                    continue
                link = cells[0].find("a", href=True)
                if not link:
                    continue
                full_url = urljoin(ORIGIN, link["href"])
                p = urlsplit(full_url)
                if not MATCH_PATH.fullmatch(p.path):
                    continue
                mid = "vblineup:" + p.path.split("/")[-1]
                if mid in seen:
                    continue
                seen.add(mid)

                def col(lbl: str):
                    i = idx.get(lbl)
                    if i is None or i >= len(cells):
                        return None
                    return parse_number(cells[i].get_text(" ", strip=True))

                rows.append({
                    "player_id": player_id,
                    "match_id": mid,
                    "source_url": full_url,
                    "profile_url": profile_url,
                    "fetched_at": fetched_at,
                    "sets_played": col("Set"),
                    "reception_attempts": col("Karş."),
                    "reception_positive_pct": col("Poz.%"),
                    "reception_perfect_pct": col("Mük.%"),
                    "reception_clean_pct": col("Temiz %"),
                    "digs": col("Sav."),
                    "dig_success_pct": col("Sav.%"),
                })
        elif raw_hdrs[0] == "Sezon" and "Temiz %" in raw_hdrs:
            idx = {h: i for i, h in enumerate(raw_hdrs)}
            for tr in table.select("tbody tr"):
                cells = tr.find_all("td", recursive=False)
                if len(cells) < len(raw_hdrs):
                    continue
                label = norm_header(cells[0].get_text(" ", strip=True))
                if "Sultanlar" in label and "2026/27" in label:
                    def scol(lbl: str):
                        i = idx.get(lbl)
                        if i is None or i >= len(cells):
                            return None
                        return parse_number(cells[i].get_text(" ", strip=True))
                    season_summary = {
                        "matches": scol("O"),
                        "sets": scol("Set"),
                        "reception_attempts": scol("Karş."),
                        "reception_positive_pct": scol("Poz.%"),
                        "reception_perfect_pct": scol("Mük.%"),
                        "reception_clean_pct": scol("Temiz %"),
                        "digs": scol("Sav."),
                        "dig_success_pct": scol("Sav.%"),
                    }
    return {"match_rows": rows, "season_summary": season_summary}


class SameHostRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        p = urlsplit(newurl)
        if p.scheme != "https" or p.netloc != "vblineup.com":
            raise PermissionError(f"Blocked cross-host redirect: {newurl}")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


class PoliteClient:
    def __init__(self, delay: float):
        self.delay = max(3.0, delay)
        self.opener = build_opener(SameHostRedirect())
        self.last = 0.0
        self.robots = RobotFileParser()
        self.robots.set_url(f"{ORIGIN}/robots.txt")
        self.robots.read()

    def get(self, url: str) -> str:
        if not self.robots.can_fetch(AGENT, url):
            raise PermissionError(f"Blocked by robots.txt: {url}")
        wait = self.delay - (time.monotonic() - self.last)
        if wait > 0:
            time.sleep(wait)
        req = Request(url, headers={"User-Agent": AGENT})
        with self.opener.open(req, timeout=25) as resp:
            body = resp.read().decode("utf-8", errors="replace")
        self.last = time.monotonic()
        return body


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--data-dir", type=Path, default=Path.home() / "VolleyRateData" / "vblineup")
    p.add_argument("--delay", type=float, default=5.0)
    args = p.parse_args()

    root = args.data_dir.expanduser().resolve()
    if any((d / ".git").is_file() or (d / ".git" / "HEAD").is_file() for d in (root, *root.parents)):
        p.error("Data directory must be outside any Git repository.")

    matches = json.loads((root / "matches.json").read_text(encoding="utf-8"))
    cache_dir = root / "libero_cache"
    cache_dir.mkdir(parents=True, exist_ok=True)
    probe_gizem = root / "probe_cache" / "gizem-orge.html"
    if probe_gizem.exists() and not (cache_dir / "gizem-orge.html").exists():
        shutil.copy2(probe_gizem, cache_dir / "gizem-orge.html")

    libero_meta = {}
    for m in matches:
        for t in m["teams"]:
            for pl in t["players"]:
                if pl.get("position") == "L" and (pl.get("sets_played") or 0) > 0:
                    pid = pl["player_id"]
                    s = libero_meta.setdefault(pid, {
                        "player_id": pid,
                        "name": pl["name"],
                        "team": t["name"],
                        "expected_match_ids": set(),
                    })
                    s["expected_match_ids"].add(m["match_id"])

    client = PoliteClient(args.delay)
    profiles = {}
    joined_rows = {}
    expected_total = 0
    matched_total = 0
    clean_present = 0

    try:
        for pid, meta in sorted(libero_meta.items()):
            url = f"{ORIGIN}{SEASON_PATH}/players/{pid}"
            cache_file = cache_dir / f"{pid}.html"
            if cache_file.exists():
                html = cache_file.read_text(encoding="utf-8")
                fetched_at = datetime.fromtimestamp(cache_file.stat().st_mtime, tz=timezone.utc).isoformat()
            else:
                html = client.get(url)
                cache_file.write_text(html, encoding="utf-8")
                fetched_at = datetime.now(timezone.utc).isoformat()
                print(f"FETCHED: {pid} ({len(html)} bytes)", flush=True)

            parsed = parse_libero_profile(html, pid, url, fetched_at=fetched_at)
            expected_ids = meta["expected_match_ids"]
            expected_total += len(expected_ids)
            by_mid = {r["match_id"]: r for r in parsed["match_rows"]}
            profiles[pid] = {
                "player_id": pid,
                "name": meta["name"],
                "team": meta["team"],
                "profile_url": url,
                "fetched_at": fetched_at,
                "season_summary": parsed["season_summary"],
                "lag_missing_match_ids": sorted(expected_ids - set(by_mid.keys())),
            }
            for mid in sorted(expected_ids):
                if mid in by_mid:
                    r = by_mid[mid]
                    joined_rows[f"{pid}::{mid}"] = r
                    matched_total += 1
                    if r.get("reception_clean_pct") is not None:
                        clean_present += 1
    except (HTTPError, PermissionError, TimeoutError, ValueError, OSError) as exc:
        print(f"Stopped safely (no retry): {exc}", file=sys.stderr)
        sys.exit(1)

    out = {
        "schema_version": "vblineup-libero-enrichment-0.1",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "liberos_count": len(profiles),
        "expected_libero_match_rows": expected_total,
        "matched_libero_match_rows": matched_total,
        "clean_pct_present_rows": clean_present,
        "coverage_pct": round((matched_total / expected_total) * 100, 1) if expected_total else 0,
        "profiles": profiles,
        "rows": joined_rows,
    }
    out_path = root / "libero_profiles.json"
    tmp = out_path.with_suffix(".tmp")
    tmp.write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(out_path)
    print(f"DONE: {len(profiles)} liberos | matched {matched_total}/{expected_total} ({out['coverage_pct']}%) | clean% present={clean_present} | saved {out_path}")


if __name__ == "__main__":
    main()
