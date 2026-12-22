# VBLineup → VolleyRate (local pilot)

**Only Sultanlar Ligi 2026/27; no data or code is deployed to GitHub.** The
importer reads only public match/fixture HTML, observes robots.txt, waits at
least five seconds between requests, runs sequentially, caps a run at 14 new
matches (default 7), skips existing source URLs, and stops on HTTP errors,
redirects, access restrictions, or unexpected layout. Review the current
site terms before use. No authentication, private endpoints, proxy rotation,
CAPTCHA bypass, or automatic retry. Do not republish the data. 

## Windows setup and run

Unzip outside your repository (e.g., Downloads/vblineup-importer).
Open PowerShell inside that folder:

    py -m pip install -r requirements.txt
    py vblineup_import.py --list-only
    py vblineup_import.py --limit 7

By default output is %USERPROFILE%/VolleyRateData/vblineup (outside Git).
Repeat manually only after the previous run has completed; the importer
skips already imported games. No online automation is installed.

Smoke test (single completed match, cached automatically):

    py vblineup_import.py --match "https://vblineup.com/tr/women-sultanlar2027/matches/galatasaray-istanbul-vs-turk-hava-yollari-istanbul-2026-12-20"

For a saved public HTML file, offline operation is supported:

    py vblineup_import.py --offline match.html --match "https://vblineup.com/tr/women-sultanlar2027/matches/galatasaray-istanbul-vs-turk-hava-yollari-istanbul-2026-12-20"

Output: individual match JSON files in matches/, a combined matches.json,
and a long players.csv with one row per player per match. Blanks are unknown,
not zero. All source identity and dates are preserved. URL deduplication
does not resolve source reschedules or corrections; do not merge two source
IDs solely on team names. Data is for a private analysis pilot, not a public
data mirror.

## Antigravity integration contract

JSON schema: vblineup-boxscore-0.1. Each match stores source_url, match_id,
match_date, week, competition, season, score, two distinct teams and players.
Each player stores player_id, position (OH/OPP/MB/S/L where known), sets_played,
attack kills/attempts/efficiency, aggregate errors, aces, blocks, reception
attempts/rates, digs/success rate. No fabricated starter/sub markers.

Important: boxscore_complete=true indicates BOTH team tables parsed; this is
NOT the same as rating_ready (false until source-specific field mapping).
VBLineup has aggregate errors rather than separate attack errors, blocked
attacks, serve errors, reception errors, and absent setting attempts/assists
in this box score. Do not copy aggregate errors into each skill. Do not assume
percentage-derived exact counts. Keep original source rates and map only
validated net metrics. Never substitute zeros for unavailable fields or merge
VBLineup and VolleyStation figures silently. Use separate calibration/coverage.
A player with 0 sets is not an active player.

## Tests

    py -m unittest -v test_importer.py

Single public match was independently checked against the displayed data:
GS–THY, 20 Dec 2026: 15 + 14 roster rows, Akimova 20 kills / 39 attempts,
source attack efficiency 31%, position OPP. Source discrepancy noted: İlkin
Aydın perfect reception differs from VolleyStation, so audit before rating.
No bulk fetch or deployment performed.

Source: https://vblineup.com/tr/women-sultanlar2027/schedule
Terms: https://vblineup.com/terms
