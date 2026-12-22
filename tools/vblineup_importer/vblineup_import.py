"""Local-only, conservative VBLineup Sultanlar Ligi importer.
Only public HTML; no authentication, hidden endpoints, or circumvention.
Python 3.10+; pip install beautifulsoup4.
"""
import argparse
import csv
import json
import re
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urljoin, urlsplit
from urllib.request import Request, urlopen, HTTPRedirectHandler, build_opener
from urllib.robotparser import RobotFileParser
from bs4 import BeautifulSoup

ORIGIN = "https://vblineup.com"
SEASON_PATH = "/tr/women-sultanlar2027"
SCHEDULE = ORIGIN + SEASON_PATH + "/schedule"
AGENT = "VolleyRate-local-importer/0.1 (personal statistics)"
MATCH_PATH = re.compile(r"^/tr/women-sultanlar2027/matches/[a-z0-9-]+-\d{4}-\d{2}-\d{2}$")
ROLES = {"Smaçör": "OH", "Pasör Çaprazı": "OPP", "Orta Oyuncu": "MB", "Pasör": "S", "Libero": "L"}
HEADERS = ["Oyuncu","Set","Sayı","Fark","Blok","Ace","Hata","Hücum","Hüc.%","Deneme","Verim%","Karş.","Poz.%","Mük.%","Sav.","Sav.%"]
FIELDS = ["sets_played","points","balance_source","block_points","aces","errors_total_source",
          "attack_kills","attack_kill_pct","attack_attempts","attack_eff_pct","reception_attempts",
          "reception_positive_pct","reception_perfect_pct","digs","dig_success_pct"]
UNAVAILABLE = ["attack_errors","attack_blocked","serve_attempts","serve_errors","reception_errors",
               "block_touches","setting_attempts","setting_errors","assists","dig_attempts","actual_playing_points",
               "starting_rotation_markers","break_points"]
MISSING = {"", "-", "–", "—", "N/A"}

TURKISH_MONTHS = {
    "ocak": 1, "oca": 1,
    "şubat": 2, "subat": 2, "şub": 2, "sub": 2,
    "mart": 3, "mar": 3,
    "nisan": 4, "nis": 4,
    "mayıs": 5, "mayis": 5, "may": 5,
    "haziran": 6, "haz": 6,
    "temmuz": 7, "tem": 7,
    "ağustos": 8, "agustos": 8, "ağu": 8, "agu": 8,
    "eylül": 9, "eylul": 9, "eyl": 9,
    "ekim": 10, "eki": 10,
    "kasım": 11, "kasim": 11, "kas": 11,
    "aralık": 12, "aralik": 12, "ara": 12,
}


def extract_actual_match_date(box, url_date):
    """Extract actual match date from the visible match header.

    Postponed matches on VBLineup retain the original fixture date in their URL
    while the visible page header displays the actual played date.
    Returns (match_date_iso, date_source).
    """
    search_nodes = [box]
    if box and box.parent:
        search_nodes.append(box.parent)

    for node in search_nodes:
        if not node:
            continue
        # 1. Semantic <time datetime="YYYY-MM-DD...">
        for time_el in node.find_all("time"):
            dt_attr = (time_el.get("datetime") or "").strip()
            m_iso = re.match(r"^(\d{4}-\d{2}-\d{2})", dt_attr)
            if m_iso:
                return m_iso.group(1), "header_time"

        header_text = node.get_text(" ", strip=True)

        # 2. Explicit ISO date YYYY-MM-DD in visible header text
        m_iso_txt = re.search(r"\b(\d{4})-(\d{2})-(\d{2})\b", header_text)
        if m_iso_txt:
            y, mo, d = int(m_iso_txt.group(1)), int(m_iso_txt.group(2)), int(m_iso_txt.group(3))
            if 1 <= mo <= 12 and 1 <= d <= 31:
                return f"{y:04d}-{mo:02d}-{d:02d}", "header_iso"

        # 3. Dotted DD.MM.YYYY (common Turkish format)
        m_dot = re.search(r"\b(\d{1,2})\.(\d{1,2})\.(\d{4})\b", header_text)
        if m_dot:
            d, mo, y = int(m_dot.group(1)), int(m_dot.group(2)), int(m_dot.group(3))
            if 1 <= mo <= 12 and 1 <= d <= 31:
                return f"{y:04d}-{mo:02d}-{d:02d}", "header_dotted"

        # 4. Turkish month names (e.g., "22 Aralık 2026" / "22 Ara 2026")
        m_tr = re.search(
            r"\b(\d{1,2})\s+([A-Za-zÇĞİÖŞÜçğıöşü]+)\.?\s+(\d{4})\b",
            header_text,
        )
        if m_tr:
            d, mon_raw, y = int(m_tr.group(1)), m_tr.group(2).lower(), int(m_tr.group(3))
            mo = TURKISH_MONTHS.get(mon_raw)
            if mo and 1 <= d <= 31:
                return f"{y:04d}-{mo:02d}-{d:02d}", "header_turkish"

    return url_date, "url_fallback"


def reconcile_record_date(record, new_match_date, date_source="manual"):
    """Safely update a record's match_date while preserving identity and stats."""
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", new_match_date):
        raise ValueError(f"Invalid ISO date: {new_match_date}")
    fixture_date = record.get("fixture_date") or record["source_url"][-10:]
    updated = dict(record)
    updated["fixture_date"] = fixture_date
    updated["match_date"] = new_match_date
    updated["date_source"] = date_source
    return updated


def parse_number(value):
    value = value.strip()
    if value in MISSING:
        return None
    value = value.replace("%", "").replace("−", "-").replace(",", ".").strip()
    n = float(value)
    return int(n) if n.is_integer() else n


def valid_match(url):
    p = urlsplit(url)
    return p.scheme == "https" and p.netloc == "vblineup.com" and not p.query and not p.fragment and bool(MATCH_PATH.fullmatch(p.path))


def schedule_matches(html):
    soup = BeautifulSoup(html, "html.parser")
    completed, all_urls = set(), set()
    for a in soup.find_all("a", href=True):
        url = urljoin(ORIGIN, a["href"])
        if not valid_match(url):
            continue
        all_urls.add(url)
        if any(s.get_text(strip=True) == "Bitti" for s in a.select("span.chip")):
            completed.add(url)
    if not all_urls:
        raise ValueError("No recognizable fixture links; layout may have changed.")
    return sorted(completed, key=lambda u: (u[-10:],u)), len(all_urls)


def parse_match(html, url):
    if not valid_match(url):
        raise ValueError("Invalid match URL.")
    doc = BeautifulSoup(html, "html.parser")
    h = doc.find("h1")
    if not h or not re.search(r"\b[0-3]\s*[–—-]\s*[0-3]\b", h.get_text(" ",strip=True)):
        raise ValueError("No completed score in match header.")
    box = h.parent
    if not any(s.get_text(strip=True) == "Bitti" for s in box.select("span.chip")):
        raise ValueError("Match is not marked completed.")
    m = re.search(r"(\d+)\s*\.\s*Hafta",box.get_text(" ",strip=True))
    week = int(m.group(1)) if m else None
    teams = []
    for t in doc.find_all("table"):
        hdrs=[x.get_text(" ",strip=True) for x in t.select("thead th")]
        if hdrs != HEADERS:
            continue
        team_heading = t.find_previous("h3")
        if not team_heading:
            raise ValueError("Player table has no team heading.")
        team = {"name":team_heading.get_text(" ",strip=True),"players":[]}
        seen=set()
        for tr in t.select("tbody tr"):
            if tr.get("aria-hidden") == "true":
                continue
            cells=tr.find_all("td",recursive=False)
            if len(cells)!=len(HEADERS):
                raise ValueError("Unexpected player row width.")
            link=cells[0].find("a",href=True)
            if not link:
                raise ValueError("No player identity link.")
            a=link.find_all("span",recursive=False)
            if len(a)<2 or not a[1].get("title"):
                raise ValueError("Player identity markup changed.")
            no=int(a[0].get_text(strip=True))
            name=a[1]["title"]
            pos_label=next((s["title"] for s in cells[0].find_all("span",title=True) if s["title"] in ROLES),None)
            player_id=link["href"].rstrip("/").split("/")[-1]
            if player_id in seen:
                raise ValueError("Duplicate player in one team.")
            seen.add(player_id)
            stats={k:parse_number(c.get_text(" ",strip=True)) for k,c in zip(FIELDS,cells[1:])}
            # Never reconstruct types of error or invent participation from rounded %.
            if stats["points"] is not None and all(stats[k] is not None for k in ("attack_kills","block_points","aces")):
                if stats["points"] != sum(stats[k] for k in ("attack_kills","block_points","aces")):
                    stats["warning"]="points_components_mismatch"
            team["players"].append({"player_id":player_id,"name":name,"jersey_number":no,
                                     "position":ROLES.get(pos_label),"source_position":pos_label,**stats})
        if not team["players"]:
            raise ValueError("Empty team player table.")
        teams.append(team)
    if len(teams)!=2 or teams[0]["name"]==teams[1]["name"]:
        raise ValueError(f"Expected exactly 2 distinct teams, found {len(teams)}")
    score = re.search(r"\b([0-3])\s*[–—-]\s*([0-3])\b",h.get_text(" ",strip=True))
    if max(map(int,score.groups()))!=3 or min(map(int,score.groups()))>=3:
        raise ValueError("Not a completed best-of-five score.")
    fixture_date = url[-10:]
    actual_match_date, date_source = extract_actual_match_date(box, fixture_date)
    return {"schema_version":"vblineup-boxscore-0.1","source":"VBLineup",
            "source_url":url,"match_id":"vblineup:"+urlsplit(url).path.split("/")[-1],
            "competition":"Sultanlar Ligi","season":"2026/27",
            "match_date":actual_match_date,"fixture_date":fixture_date,
            "date_source":date_source,
            "week":week,"title":h.get_text(" ",strip=True),
            "home_sets":int(score[1]),"away_sets":int(score[2]),"status":"finished",
            "boxscore_complete":True,"rating_ready":False,
            "unavailable_metrics":UNAVAILABLE,"teams":teams}


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class Client:
    def __init__(self, delay):
        self.delay=max(5,delay)
        self.last=0
        self.opener=build_opener(NoRedirect())
        self.robots=None
    def _read(self,url,max_bytes=12_000_000):
        if self.last:
            time.sleep(max(0,self.delay-(time.monotonic()-self.last)))
        self.last=time.monotonic()
        with self.opener.open(Request(url,headers={"User-Agent":AGENT,"Accept":"text/html,text/plain;q=0.9"}),timeout=25) as resp:
            payload=resp.read(max_bytes+1)
            if len(payload)>max_bytes:
                raise ValueError("Response exceeds size limit.")
            return payload.decode("utf-8")
    def check_robots(self):
        # Fail closed on inaccessible robots.txt, redirects or restrictions.
        rp=RobotFileParser()
        rp.parse(self._read(ORIGIN+"/robots.txt",65536).splitlines())
        self.robots=rp
        self.delay=max(self.delay,rp.crawl_delay(AGENT) or 0)
    def get(self,url):
        if url!=SCHEDULE and not valid_match(url):
            raise ValueError("URL outside the permitted importer scope.")
        if self.robots is None:
            self.check_robots()
        if not self.robots.can_fetch(AGENT,url):
            raise PermissionError("robots.txt disallows the requested URL.")
        return self._read(url)


def write_json(path,obj):
    path.parent.mkdir(parents=True,exist_ok=True)
    temp=path.with_suffix(".tmp")
    temp.write_text(json.dumps(obj,ensure_ascii=False,indent=2),encoding="utf-8")
    temp.replace(path)


def export_csv(path, records):
    fields=["match_id","source_url","competition","season","match_date","week","home_sets","away_sets",
            "team","side","player_id","name","jersey_number","position","source_position",*FIELDS]
    with path.open("w",encoding="utf-8-sig",newline="") as f:
        out=csv.DictWriter(f,fieldnames=fields,extrasaction="ignore")
        out.writeheader()
        for rec in records:
            for side,team in zip(("home","away"),rec["teams"]):
                base={k:rec[k] for k in fields if k in rec}
                for player in team["players"]:
                    out.writerow({**base,"team":team["name"],"side":side,**player})


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--output",type=Path,default=Path.home()/"VolleyRateData"/"vblineup")
    p.add_argument("--limit",type=int,default=7,help="Maximum new completed matches per run (1–14)")
    p.add_argument("--delay",type=float,default=5)
    p.add_argument("--match",help="One exact public match URL for a smoke test")
    p.add_argument("--offline",type=Path,help="Parse one manually saved public match HTML; requires --match")
    p.add_argument("--list-only",action="store_true")
    args=p.parse_args()
    if not 1<=args.limit<=14:
        p.error("--limit must be between 1 and 14.")
    if args.offline and not args.match:
        p.error("--offline requires the corresponding --match URL.")
    if args.offline and args.list_only:
        p.error("--offline is for match import, not list-only.")
    root=args.output.expanduser().resolve()
    # Keep output separate from any Git working tree.
    if any((d/".git").is_file() or (d/".git"/"HEAD").is_file() for d in (root,*root.parents)):
        p.error("Choose an output directory outside Git repositories.")
    root.mkdir(parents=True,exist_ok=True)
    records=[]
    for path in sorted((root/"matches").glob("*.json")):
        rec=json.loads(path.read_text(encoding="utf-8"))
        if rec.get("schema_version")!="vblineup-boxscore-0.1":
            raise ValueError(f"Unknown saved schema in {path.name}")
        records.append(rec)
    known={rec["source_url"] for rec in records}
    client=Client(args.delay)
    try:
        if args.match:
            if not valid_match(args.match):
                p.error("Use the exact public Turkish Sultanlar Ligi match URL.")
            pending=[args.match] if args.match not in known else []
        else:
            completed,total=schedule_matches(client.get(SCHEDULE))
            pending=[u for u in completed if u not in known]
            print(f"Fixture links: {total}; completed: {len(completed)}; missing: {len(pending)}")
        if args.list_only:
            for url in pending:
                print(url)
            return
        for url in pending[:args.limit]:
            html=args.offline.read_text(encoding="utf-8") if args.offline else client.get(url)
            rec=parse_match(html,url)
            rec["imported_at"]=datetime.now(timezone.utc).isoformat()
            write_json(root/"matches"/(urlsplit(url).path.split("/")[-1]+".json"),rec)
            records.append(rec)
            print("Imported:",rec["title"],flush=True)
    except (HTTPError,PermissionError,TimeoutError,ValueError,OSError) as e:
        print(f"Stopped safely; no automatic retry: {e}",file=sys.stderr)
        sys.exit(1)
    finally:
        if not args.list_only:
            records.sort(key=lambda r:(r["match_date"],r["match_id"]))
            write_json(root/"matches.json",records)
            export_csv(root/"players.csv",records)
    print(f"Stored {len(records)} complete two-team box scores. Rating readiness: requires field mapping.")

if __name__=="__main__":
    main()
