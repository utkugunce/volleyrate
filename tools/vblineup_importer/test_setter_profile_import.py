import unittest
from setter_profile_import import parse_setter_profile, parse_number

SAMPLE_URL = "https://vblineup.com/tr/women-sultanlar2027/players/test-setter"
MATCH_1 = "/tr/women-sultanlar2027/matches/team-a-vs-team-b-2026-10-04"
MATCH_2 = "/tr/women-sultanlar2027/matches/team-c-vs-team-a-2026-10-11"

SAMPLE_HTML = f"""
<table>
  <thead>
    <tr><th>Maç</th><th>Set</th><th>Sayı</th><th>Blok</th><th>Hata</th><th>Fark</th><th>Asist</th><th>Asist%</th><th>Pas&nbsp;hatası</th><th>Sav.</th><th>Sav.%</th></tr>
  </thead>
  <tbody>
    <tr>
      <td><a href="{MATCH_1}">Team B 4 Eki Paz</a></td>
      <td>3</td><td>5</td><td>3</td><td>0</td><td>+5</td><td>30</td><td>%46,9</td><td>0</td><td>7</td><td>%63,6</td>
    </tr>
    <tr>
      <td><a href="{MATCH_1}">Duplicate Row</a></td>
      <td>3</td><td>5</td><td>3</td><td>0</td><td>+5</td><td>99</td><td>%99,9</td><td>9</td><td>7</td><td>%63,6</td>
    </tr>
    <tr>
      <td><a href="{MATCH_2}">Team C 11 Eki Paz</a></td>
      <td>4</td><td>2</td><td>0</td><td>1</td><td>+1</td><td>–</td><td>–</td><td>–</td><td>5</td><td>%50,0</td>
    </tr>
  </tbody>
</table>
<table>
  <thead>
    <tr><th>Sezon</th><th>O</th><th>Set</th><th>Sayı</th><th>Blok</th><th>Hata</th><th>Fark</th><th>Asist</th><th>Asist%</th><th>Baş.&nbsp;pas</th><th>Başarı %</th><th>Pas&nbsp;hatası</th><th>Sav.</th><th>Sav.%</th><th>Pas verim.</th></tr>
  </thead>
  <tbody>
    <tr>
      <td>Sultanlar 2026/27 Team A 2026/27</td>
      <td>10</td><td>30</td><td>30</td><td>9</td><td>11</td><td>+19</td><td>359</td><td>%53,1</td><td>–</td><td>–</td><td>0</td><td>76</td><td>%72,4</td><td>–</td>
    </tr>
  </tbody>
</table>
"""


class SetterProfileImportTests(unittest.TestCase):
    def test_parses_and_deduplicates_by_match_id(self):
        res = parse_setter_profile(SAMPLE_HTML, "test-setter", SAMPLE_URL, "2026-12-22T00:00:00Z")
        self.assertEqual(len(res["match_rows"]), 2)
        r1 = res["match_rows"][0]
        self.assertEqual(r1["match_id"], "vblineup:team-a-vs-team-b-2026-10-04")
        self.assertEqual(r1["assists"], 30)
        self.assertEqual(r1["assist_pct"], 46.9)
        self.assertEqual(r1["setting_errors"], 0)
        self.assertIsNone(r1["setting_attempts"])  # never inferred

    def test_preserves_missing_as_none_distinct_from_zero(self):
        res = parse_setter_profile(SAMPLE_HTML, "test-setter", SAMPLE_URL, "2026-12-22T00:00:00Z")
        r2 = res["match_rows"][1]
        self.assertIsNone(r2["assists"])
        self.assertIsNone(r2["assist_pct"])
        self.assertIsNone(r2["setting_errors"])
        self.assertEqual(r2["digs"], 5)

    def test_parses_season_summary_separately(self):
        res = parse_setter_profile(SAMPLE_HTML, "test-setter", SAMPLE_URL, "2026-12-22T00:00:00Z")
        ss = res["season_summary"]
        self.assertIsNotNone(ss)
        self.assertEqual(ss["assists"], 359)
        self.assertEqual(ss["assist_pct"], 53.1)
        self.assertEqual(ss["setting_errors"], 0)
        self.assertIsNone(ss["difficult_ball_assists"])

    def test_number_parsing(self):
        self.assertIsNone(parse_number("–"))
        self.assertEqual(parse_number("0"), 0)
        self.assertEqual(parse_number("%46,9"), 46.9)


if __name__ == "__main__":
    unittest.main()
