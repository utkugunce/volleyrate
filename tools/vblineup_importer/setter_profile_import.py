"""Local-only, conservative VBLineup setter profile importer.

Enriches Sultanlar Ligi setter records from public player profile "Maç maç"
tables containing per-match assists, assist%, and setting errors.
Joins strictly by exact match_id / source_url and player_id.
Stores all data outside Git repositories.
"""
import argparse
import json
import re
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
PLAYER_PATH = re.compile(r"^/tr/women-sultanlar2027/players/[a-z0-9-]+$")
MATCH_PATH = re.compile(r"^/tr/women-sultanlar2027/matches/[a-z0-9-]+-\d{4}-\d{2}-\d{2}$")
MISSING = {"", "-", "–", "—", "N/A"}

SETTER_HEADER_TOKENS = {"Maç", "Set", "Asist", "Asist%"}


def parse_number(value):
    value = value.strip()
    if value in MISSING:
        return None
    value = value.replace("%", "").replace("−", "-").replace(",", ".").strip()
    n = float(value)
    return int(n) if n.is_integer() else n


def norm_header(text):
    return re.sub(r"\s+", " ", text.replace("\xa0", " ")).strip()


def valid_player_url(url):
    p = urlsplit(url)
    return (
        p.scheme == "https"
        and p.netloc == "vblineup.com"
        and not p.query
        and not p.fragment
        and bool(PLAYER_PATH.fullmatch(p.path))
    )


def parse_setter_profile(html, player_id, profile_url, fetched_at=None):
    """Parse per-match setter rows from a VBLineup player profile HTML page.

    Never infers setting attempts from rounded assist percentages.
    Preserves None vs 0 strictly.
    """
    soup = BeautifulSoup(html, "html.parser")
    if fetched_at is None:
        fetched_at = datetime.now(timezone.utc).isoformat()

    match_rows = []
    seen_match_ids = set()
    season_summary = None

    for table in soup.find_all("table"):
        raw_hdrs = [norm_header(th.get_text(" ", strip=True)) for th in table.select("thead th")]
        if not raw_hdrs:
            continue

        # Per-match table ("Maç maç")
        if SETTER_HEADER_TOKENS.issubset(set(raw_hdrs)) and raw_hdrs[0] == "Maç":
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
                match_id = "vblineup:" + p.path.split("/")[-1]
                # Deduplicate within one profile page
                if match_id in seen_match_ids:
                    continue
                seen_match_ids.add(match_id)

                def col_num(label):
                    i = idx.get(label)
                    if i is None or i >= len(cells):
                        return None
                    return parse_number(cells[i].get_text(" ", strip=True))

                assists = col_num("Asist")
                assist_pct = col_num("Asist%")
                setting_errors = col_num("Pas hatası")
                sets_played = col_num("Set")
                digs = col_num("Sav.")
                dig_success_pct = col_num("Sav.%")

                match_rows.append(
                    {
                        "player_id": player_id,
                        "match_id": match_id,
                        "source_url": full_url,
                        "profile_url": profile_url,
                        "fetched_at": fetched_at,
                        "sets_played": sets_played,
                        "assists": assists,
                        "assist_pct": assist_pct,
                        "setting_errors": setting_errors,
                        "setting_attempts": None,  # never inferred from rounded %
                        "digs": digs,
                        "dig_success_pct": dig_success_pct,
                    }
                )

        # Season summary table (profile insight only, NOT per-match scoring input)
        elif raw_hdrs[0] == "Sezon" and "Asist" in raw_hdrs:
            idx = {h: i for i, h in enumerate(raw_hdrs)}
            for tr in table.select("tbody tr"):
                cells = tr.find_all("td", recursive=False)
                if len(cells) < len(raw_hdrs):
                    continue
                label = norm_header(cells[0].get_text(" ", strip=True))
                if "Sultanlar" in label and "2026/27" in label:
                    def scol(lbl):
                        i = idx.get(lbl)
                        if i is None or i >= len(cells):
                            return None
                        return parse_number(cells[i].get_text(" ", strip=True))

                    season_summary = {
                        "label": label,
                        "matches": scol("O"),
                        "sets": scol("Set"),
                        "assists": scol("Asist"),
                        "assist_pct": scol("Asist%"),
                        "setting_errors": scol("Pas hatası"),
                        "difficult_ball_assists": scol("Baş. pas"),
                        "difficult_ball_pct": scol("Başarı %"),
                        "setting_eff": scol("Pas verim."),
                    }
                    break

    return {
        "schema_version": "vblineup-setter-profile-0.1",
        "player_id": player_id,
        "profile_url": profile_url,
        "fetched_at": fetched_at,
        "match_rows": match_rows,
        "season_summary": season_summary,
    }


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class PoliteClient:
    def __init__(self, delay=5.0):
        self.delay = max(5.0, delay)
        self.last = 0.0
        self.opener = build_opener(NoRedirect())
        self.robots = None

    def _read(self, url, max_bytes=12_000_000):
        if self.last:
            wait = max(0.0, self.delay - (time.monotonic() - self.last))
            if wait > 0:
                time.sleep(wait)
        self.last = time.monotonic()
        req = Request(url, headers={"User-Agent": AGENT, "Accept": "text/html,text/plain;q=0.9"})
        with self.opener.open(req, timeout=25) as resp:
            payload = resp.read(max_bytes + 1)
            if len(payload) > max_bytes:
                raise ValueError("Response exceeds size limit.")
            return payload.decode("utf-8")

    def check_robots(self):
        rp = RobotFileParser()
        rp.parse(self._read(ORIGIN + "/robots.txt", 65536).splitlines())
        self.robots = rp
        crawl = rp.crawl_delay(AGENT)
        if crawl:
            self.delay = max(self.delay, float(crawl))

    def get(self, url):
        if not valid_player_url(url):
            raise ValueError(f"Invalid player URL: {url}")
        if self.robots is None:
            self.check_robots()
        if not self.robots.can_fetch(AGENT, url):
            raise PermissionError(f"robots.txt disallows {url}")
        return self._read(url)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--data-dir", type=Path, default=Path.home() / "VolleyRateData" / "vblineup")
    p.add_argument("--delay", type=float, default=5.0)
    p.add_argument("--use-cache-only", action="store_true")
    args = p.parse_args()

    root = args.data_dir.expanduser().resolve()
    if any((d / ".git").is_file() or (d / ".git" / "HEAD").is_file() for d in (root, *root.parents)):
        p.error("Data directory must be outside any Git repository.")

    matches_path = root / "matches.json"
    matches = json.loads(matches_path.read_text(encoding="utf-8"))
    cache_dir = root / "setter_cache"
    cache_dir.mkdir(parents=True, exist_ok=True)

    # Collect unique active setters and their exact expected match_ids
    setter_meta = {}
    for m in matches:
        for t in m["teams"]:
            for pl in t["players"]:
                if pl.get("position") == "S" and (pl.get("sets_played") or 0) > 0:
                    pid = pl["player_id"]
                    s = setter_meta.setdefault(
                        pid,
                        {
                            "player_id": pid,
                            "name": pl["name"],
                            "team": t["name"],
                            "expected_match_ids": set(),
                        },
                    )
                    s["expected_match_ids"].add(m["match_id"])

    client = PoliteClient(args.delay)
    profiles = {}
    joined_rows = {}
    expected_total = 0
    matched_total = 0

    try:
        for pid, meta in sorted(setter_meta.items()):
            url = f"{ORIGIN}{SEASON_PATH}/players/{pid}"
            cache_file = cache_dir / f"{pid}.html"
            if cache_file.exists():
                html = cache_file.read_text(encoding="utf-8")
                fetched_at = datetime.fromtimestamp(
                    cache_file.stat().st_mtime, tz=timezone.utc
                ).isoformat()
            elif args.use_cache_only:
                print(f"SKIP (uncached): {pid}")
                continue
            else:
                html = client.get(url)
                cache_file.write_text(html, encoding="utf-8")
                fetched_at = datetime.now(timezone.utc).isoformat()
                print(f"FETCHED: {pid} ({len(html)} bytes)", flush=True)

            parsed = parse_setter_profile(html, pid, url, fetched_at=fetched_at)
            profiles[pid] = {
                "player_id": pid,
                "name": meta["name"],
                "team": meta["team"],
                "profile_url": url,
                "fetched_at": fetched_at,
                "season_summary": parsed["season_summary"],
                "profile_match_rows_count": len(parsed["match_rows"]),
            }

            expected_ids = meta["expected_match_ids"]
            expected_total += len(expected_ids)
            by_mid = {r["match_id"]: r for r in parsed["match_rows"]}
            lag_missing = sorted(expected_ids - set(by_mid.keys()))
            profiles[pid]["lag_missing_match_ids"] = lag_missing

            for mid in sorted(expected_ids):
                if mid in by_mid:
                    row = by_mid[mid]
                    joined_rows[f"{pid}::{mid}"] = row
                    matched_total += 1
    except (HTTPError, PermissionError, TimeoutError, ValueError, OSError) as e:
        print(f"Stopped safely (no retry): {e}", file=sys.stderr)
        sys.exit(1)

    out = {
        "schema_version": "vblineup-setter-enrichment-0.1",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "setters_count": len(profiles),
        "expected_setter_match_rows": expected_total,
        "matched_setter_match_rows": matched_total,
        "coverage_pct": round((matched_total / expected_total) * 100, 1) if expected_total else 0,
        "profiles": profiles,
        "rows": joined_rows,
    }
    out_path = root / "setter_profiles.json"
    tmp = out_path.with_suffix(".tmp")
    tmp.write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(out_path)
    print(
        f"DONE: {len(profiles)} setters | matched {matched_total}/{expected_total} "
        f"({out['coverage_pct']}%) | saved to {out_path}"
    )


if __name__ == "__main__":
    main()
