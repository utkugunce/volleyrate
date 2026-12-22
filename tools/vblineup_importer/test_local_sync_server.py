"""Unit tests for same-origin local_sync_server.py and UpdaterLock."""
import json
import os
import sys
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import urlopen

THIS_DIR = Path(__file__).resolve().parent
if str(THIS_DIR) not in sys.path:
    sys.path.insert(0, str(THIS_DIR))

import local_sync_server as lss  # noqa: E402
import update_all  # noqa: E402


class TestSameOriginLocalServer(unittest.TestCase):
    def test_serves_ui_and_bundle_same_origin_without_cors(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            data_dir = root / "data"
            ui_dir = root / "ui"
            data_dir.mkdir()
            ui_dir.mkdir()
            (ui_dir / "index.html").write_text("<html><body>VolleyRate Local</body></html>", encoding="utf-8")
            (data_dir / "volleyrate-bundle.json").write_text(
                json.dumps({
                    "format": "volleyrate-bundle-v1",
                    "schemaVersion": 1,
                    "generatedAt": "2026-12-22T16:00:00Z",
                    "summary": {
                        "matchCount": 94,
                        "uniqueMatchIds": 94,
                        "dateRange": "2026-10-03 — 2026-12-22",
                        "setterMatchedRows": 332,
                        "setterExpectedRows": 334,
                        "baselineVersion": "v2-test",
                        "setterBaselineVersion": "s1-test",
                    },
                }),
                encoding="utf-8",
            )
            server = ThreadingHTTPServer(
                ("127.0.0.1", 0),
                lss.make_handler(data_dir, ui_dir),
            )
            port = server.server_address[1]
            t = threading.Thread(target=server.serve_forever, daemon=True)
            t.start()
            try:
                # 1. Static UI served on exact same origin, NO CORS headers
                with urlopen(f"http://127.0.0.1:{port}/") as resp:
                    self.assertEqual(resp.status, 200)
                    self.assertIn("VolleyRate Local", resp.read().decode("utf-8"))
                    self.assertIsNone(resp.headers.get("Access-Control-Allow-Origin"))

                # 2. Status endpoint reports pendingProfileRows and NO CORS headers
                with urlopen(f"http://127.0.0.1:{port}/api/local-bundle/status") as resp:
                    self.assertEqual(resp.status, 200)
                    self.assertIsNone(resp.headers.get("Access-Control-Allow-Origin"))
                    status = json.loads(resp.read().decode("utf-8"))
                    self.assertTrue(status["ok"])
                    self.assertTrue(status["localOnly"])
                    self.assertEqual(status["summary"]["pendingProfileRows"], 2)

                # 3. Read-only bundle endpoint served on exact same origin, NO CORS
                with urlopen(f"http://127.0.0.1:{port}/api/local-bundle") as resp:
                    self.assertEqual(resp.status, 200)
                    self.assertIsNone(resp.headers.get("Access-Control-Allow-Origin"))
                    self.assertEqual(resp.headers.get("Cache-Control"), "no-store")
                    body = json.loads(resp.read().decode("utf-8"))
                    self.assertEqual(body["format"], "volleyrate-bundle-v1")

                # 4. Path traversal rejected
                with self.assertRaises(HTTPError) as ctx:
                    urlopen(f"http://127.0.0.1:{port}/../data/volleyrate-bundle.json")
                self.assertEqual(ctx.exception.code, 404)

                # 5. DNS rebinding Host header rejected (403)
                from urllib.request import Request
                bad_host_req = Request(
                    f"http://127.0.0.1:{port}/api/local-bundle/status",
                    headers={"Host": "evil.example.com"},
                )
                with self.assertRaises(HTTPError) as ctx:
                    urlopen(bad_host_req)
                self.assertEqual(ctx.exception.code, 403)
            finally:
                server.shutdown()
                server.server_close()

    def test_updater_lock_prevents_overlap(self):
        with tempfile.TemporaryDirectory() as td:
            lock_path = Path(td) / ".updater.lock"
            with update_all.UpdaterLock(lock_path) as acquired1:
                self.assertTrue(acquired1)
                with update_all.UpdaterLock(lock_path) as acquired2:
                    self.assertFalse(acquired2)
            # Released cleanly
            self.assertFalse(lock_path.exists())

    def test_updater_lock_recovers_stale_dead_pid(self):
        with tempfile.TemporaryDirectory() as td:
            lock_path = Path(td) / ".updater.lock"
            lock_path.write_text(json.dumps({"pid": 999999, "startedAt": "2020-01-01T00:00:00Z"}), encoding="utf-8")
            with update_all.UpdaterLock(lock_path) as acquired:
                self.assertTrue(acquired)
            self.assertFalse(lock_path.exists())

    def test_resolve_static_file_blocks_traversal(self):
        with tempfile.TemporaryDirectory() as td:
            ui = Path(td) / "ui"
            ui.mkdir()
            (ui / "index.html").write_text("ok", encoding="utf-8")
            secret = Path(td) / "secret.json"
            secret.write_text("{}", encoding="utf-8")
            self.assertIsNone(lss.resolve_static_file(ui, "/../secret.json"))
            self.assertEqual(lss.resolve_static_file(ui, "/"), (ui / "index.html").resolve())


if __name__ == "__main__":
    unittest.main()
