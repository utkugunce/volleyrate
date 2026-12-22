"""Unit tests for build_bundle.py and update_all.py."""
import json
import sys
import tempfile
import unittest
from pathlib import Path

THIS_DIR = Path(__file__).resolve().parent
if str(THIS_DIR) not in sys.path:
    sys.path.insert(0, str(THIS_DIR))

import build_bundle  # noqa: E402
import update_all  # noqa: E402


def _sample_match(mid: str, date: str, s1: str, s2: str) -> dict:
    return {
        "schema_version": "vblineup-boxscore-0.1",
        "match_id": mid,
        "source_url": f"https://vblineup.com/tr/women-sultanlar2027/matches/{mid.split(':')[-1]}",
        "competition": "Sultanlar Ligi",
        "season": "2026/27",
        "match_date": date,
        "week": 1,
        "title": "A 3-0 B",
        "home_sets": 3,
        "away_sets": 0,
        "teams": [
            {"name": "A", "players": [{"player_id": s1, "name": s1, "position": "S", "sets_played": 3}]},
            {"name": "B", "players": [{"player_id": s2, "name": s2, "position": "S", "sets_played": 3}]},
        ],
    }


class TestBundleAndUpdater(unittest.TestCase):
    def test_validate_unique_matches_rejects_duplicates(self):
        m = _sample_match("vblineup:m1", "2026-12-01", "s1", "s2")
        with self.assertRaises(ValueError):
            build_bundle.validate_unique_matches([m, m])

    def test_build_bundle_excludes_personal_fields_and_writes_atomically(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            m = _sample_match("vblineup:m1", "2026-12-01", "s1", "s2")
            (root / "matches.json").write_text(json.dumps([m]), encoding="utf-8")
            (root / "vblineup-v2-baseline.json").write_text(
                json.dumps({"baselineVersion": "v2-test", "calibrated": True}),
                encoding="utf-8",
            )
            (root / "setter-v1-baseline.json").write_text(
                json.dumps({"baselineVersion": "setter-v1-test"}),
                encoding="utf-8",
            )
            (root / "setter_profiles.json").write_text(
                json.dumps({
                    "schema_version": "vblineup-setter-enrichment-0.1",
                    "matched_setter_match_rows": 1,
                    "expected_setter_match_rows": 1,
                    "rows": {"s1::vblineup:m1": {"assists": 25}},
                }),
                encoding="utf-8",
            )
            out_path, payload = build_bundle.write_bundle_from_dir(root)
            self.assertTrue(out_path.exists())
            self.assertEqual(payload["format"], "volleyrate-bundle-v1")
            self.assertEqual(payload["schemaVersion"], 1)
            self.assertNotIn("watchlist", payload)
            self.assertNotIn("preferences", payload)
            self.assertEqual(payload["summary"]["matchCount"], 1)
            self.assertEqual(payload["summary"]["uniqueMatchIds"], 1)

    def test_determine_setters_to_refresh_skips_complete_setters(self):
        with tempfile.TemporaryDirectory() as td:
            cache_dir = Path(td)
            for pid in ("s1", "s2", "s3"):
                (cache_dir / f"{pid}.html").write_text("<html></html>", encoding="utf-8")
            matches = [
                _sample_match("vblineup:m1", "2026-12-01", "s1", "s2"),
                _sample_match("vblineup:m2", "2026-12-05", "s2", "s3"),
            ]
            meta = update_all.collect_expected_setters(matches)
            existing = {
                "rows": {
                    "s1::vblineup:m1": {"assists": 20},
                    "s2::vblineup:m1": {"assists": 22},
                    # s2::m2 and s3::m2 are new/missing
                }
            }
            to_refresh, from_new, from_unmatched = update_all.determine_setters_to_refresh(
                setter_meta=meta,
                new_match_ids={"vblineup:m2"},
                existing_enrichment=existing,
                cache_dir=cache_dir,
            )
            self.assertNotIn("s1", to_refresh)  # complete & no new match -> NOT recrawled
            self.assertEqual(to_refresh, {"s2", "s3"})
            self.assertEqual(from_new, {"s2", "s3"})
            self.assertEqual(from_unmatched, {"s2", "s3"})

    def test_offline_update_preserves_frozen_baselines(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            m = _sample_match("vblineup:m1", "2026-12-01", "s1", "s2")
            (root / "matches").mkdir()
            (root / "matches" / "m1.json").write_text(json.dumps(m), encoding="utf-8")
            b2_text = json.dumps({"baselineVersion": "frozen-v2", "calibrated": True})
            sb_text = json.dumps({"baselineVersion": "frozen-s1"})
            (root / "vblineup-v2-baseline.json").write_text(b2_text, encoding="utf-8")
            (root / "setter-v1-baseline.json").write_text(sb_text, encoding="utf-8")
            res = update_all.run_update(root, no_network=True, open_folder=False)
            self.assertEqual(res["totalMatches"], 1)
            self.assertEqual(res["partialErrors"], [])
            self.assertEqual((root / "vblineup-v2-baseline.json").read_text(encoding="utf-8"), b2_text)
            self.assertEqual((root / "setter-v1-baseline.json").read_text(encoding="utf-8"), sb_text)
            self.assertTrue((root / "volleyrate-bundle.json").exists())


if __name__ == "__main__":
    unittest.main()
