import unittest
from vblineup_import import (
    ORIGIN,
    SEASON_PATH,
    HEADERS,
    schedule_matches,
    parse_match,
    parse_number,
    valid_match,
    reconcile_record_date,
)

URL=ORIGIN+SEASON_PATH+"/matches/team-a-vs-team-b-2026-12-20"
def sample_table(team,player,role,id):
    headers="".join(f"<th>{h}</th>" for h in HEADERS)
    values=["3","22","+12","2","0","5","20","%51","39","%31","0","–","–","5","%38"]
    cells="".join(f"<td>{v}</td>" for v in values)
    return f'<h3>{team}</h3><table><thead><tr>{headers}</tr></thead><tbody><tr><td><a href="/tr/women-sultanlar2027/players/{id}"><span>22</span><span title="{player}">{player}<span title="{role}">role</span></span></a></td>{cells}</tr><tr aria-hidden="true"><td>duplicate mobile row</td></tr></tbody></table>'
def fixture():
    return '<div><h1>Team A 0–3 Team B</h1><span class="chip">Bitti</span><span class="chip">Normal sezon · 14. Hafta</span></div>'+sample_table("Team A","Player A","Pasör Çaprazı","a")+sample_table("Team B","Player B","Smaçör","b")
class ImportTests(unittest.TestCase):
    def test_schedule_filters_and_deduplicates(self):
        upcoming=URL.replace("team-a","team-c")
        html=f'<a href="{URL}"><span class="chip">Bitti</span></a>'*2+f'<a href="{upcoming}"><span class="chip">Sonraki</span></a>'
        self.assertEqual(schedule_matches(html),([URL],2))
    def test_match(self):
        r=parse_match(fixture(),URL)
        self.assertEqual(r["week"],14)
        self.assertEqual(len(r["teams"]),2)
        self.assertEqual(len(r["teams"][0]["players"]),1)
        self.assertEqual(r["teams"][0]["players"][0]["position"],"OPP")
        self.assertEqual(r["teams"][0]["players"][0]["attack_attempts"],39)
        self.assertIn("attack_errors",r["unavailable_metrics"])
        self.assertFalse(r["rating_ready"])
    def test_incomplete_rejected(self):
        with self.assertRaises(ValueError):
            parse_match(fixture().split("<h3>Team B")[0],URL)
    def test_in_progress_rejected(self):
        with self.assertRaises(ValueError):
            parse_match(fixture().replace('Bitti','Canlı'),URL)
    def test_url_scope(self):
        self.assertTrue(valid_match(URL))
        self.assertFalse(valid_match(URL+'?foo=bar'))
        self.assertFalse(valid_match(URL.replace("vblineup.com","example.com")))
    def test_missing_distinct(self):
        self.assertIsNone(parse_number("–"))
        self.assertEqual(parse_number("0"),0)
        self.assertEqual(parse_number("%38,5"),38.5)
    def test_postponed_match_uses_header_turkish_date(self):
        postponed_url = ORIGIN + SEASON_PATH + "/matches/aras-kargo-izmir-vs-fenerbahce-istanbul-2026-11-22"
        html = (
            '<div><h1>Aras Kargo İzmir 0–3 Fenerbahçe İstanbul</h1>'
            '<span class="chip">Bitti</span>'
            '<span class="chip">Normal sezon · 10. Hafta</span>'
            '<span class="chip">22 Aralık 2026</span></div>'
            + sample_table("Aras Kargo İzmir", "Player A", "Smaçör", "a")
            + sample_table("Fenerbahçe İstanbul", "Player B", "Pasör Çaprazı", "b")
        )
        r = parse_match(html, postponed_url)
        self.assertEqual(r["match_date"], "2026-12-22")
        self.assertEqual(r["fixture_date"], "2026-11-22")
        self.assertEqual(r["date_source"], "header_turkish")
        self.assertEqual(r["source_url"], postponed_url)
        self.assertEqual(r["match_id"], "vblineup:aras-kargo-izmir-vs-fenerbahce-istanbul-2026-11-22")
        self.assertEqual(r["week"], 10)
    def test_header_time_tag_and_dotted_date(self):
        html_time = fixture().replace(
            '</span></div>',
            '</span><time datetime="2026-12-22T18:00:00Z">22.12.2026</time></div>',
            1,
        )
        r_time = parse_match(html_time, URL)
        self.assertEqual(r_time["match_date"], "2026-12-22")
        self.assertEqual(r_time["date_source"], "header_time")
        html_dot = fixture().replace(
            '</span></div>',
            '</span><span>22.12.2026</span></div>',
            1,
        )
        r_dot = parse_match(html_dot, URL)
        self.assertEqual(r_dot["match_date"], "2026-12-22")
        self.assertEqual(r_dot["date_source"], "header_dotted")
    def test_reconcile_record_date_preserves_identity(self):
        r = parse_match(fixture(), URL)
        updated = reconcile_record_date(r, "2026-12-22", date_source="manual_reconcile")
        self.assertEqual(updated["match_date"], "2026-12-22")
        self.assertEqual(updated["fixture_date"], "2026-12-20")
        self.assertEqual(updated["match_id"], r["match_id"])
        self.assertEqual(updated["source_url"], r["source_url"])
        self.assertEqual(updated["teams"], r["teams"])
if __name__=="__main__":
    unittest.main()
