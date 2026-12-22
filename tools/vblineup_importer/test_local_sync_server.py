"""Unit tests for local_sync_server.py security & loopback-only guarantees."""
import json
import sys
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

THIS_DIR = Path(__file__).resolve().parent
if str(THIS_DIR) not in sys.path:
    sys.path.insert(0, str(THIS_DIR))

import local_sync_server as lss  # noqa: E402


class TestLocalSyncServer(unittest.TestCase):
    def test_origin_allowlist(self):
        self.assertTrue(lss.is_allowed_origin("https://utkugunce.github.io"))
        self.assertTrue(lss.is_allowed_origin("http://localhost:3000"))
        self.assertTrue(lss.is_allowed_origin("http://127.0.0.1:3002"))
        self.assertFalse(lss.is_allowed_origin("https://evil.example.com"))
        self.assertFalse(lss.is_allowed_origin("https://127.0.0.1:3000"))

    def test_token_and_origin_enforcement(self):
        with tempfile.TemporaryDirectory() as td:
            bundle = Path(td) / "volleyrate-bundle.json"
            bundle.write_text(
                json.dumps({"format": "volleyrate-bundle-v1", "summary": {"matchCount": 1}}),
                encoding="utf-8",
            )
            token = "test-secret-token-123"
            server = ThreadingHTTPServer(
                ("127.0.0.1", 0),
                lss.make_handler(bundle, token=token, auto_shutdown_cb=None),
            )
            port = server.server_address[1]
            t = threading.Thread(target=server.serve_forever, daemon=True)
            t.start()
            try:
                # /health is public loopback-only
                with urlopen(f"http://127.0.0.1:{port}/health") as resp:
                    self.assertEqual(resp.status, 200)

                # /bundle without token -> 401
                with self.assertRaises(HTTPError) as ctx:
                    urlopen(f"http://127.0.0.1:{port}/bundle")
                self.assertEqual(ctx.exception.code, 401)

                # /bundle from untrusted origin -> 403
                bad_req = Request(
                    f"http://127.0.0.1:{port}/bundle",
                    headers={"Origin": "https://evil.example.com", "X-VolleyRate-Token": token},
                )
                with self.assertRaises(HTTPError) as ctx:
                    urlopen(bad_req)
                self.assertEqual(ctx.exception.code, 403)

                # /bundle with valid origin & token -> 200
                ok_req = Request(
                    f"http://127.0.0.1:{port}/bundle",
                    headers={"Origin": "https://utkugunce.github.io", "X-VolleyRate-Token": token},
                )
                with urlopen(ok_req) as resp:
                    self.assertEqual(resp.status, 200)
                    body = json.loads(resp.read().decode("utf-8"))
                    self.assertEqual(body["format"], "volleyrate-bundle-v1")
                    self.assertEqual(
                        resp.headers.get("Access-Control-Allow-Origin"),
                        "https://utkugunce.github.io",
                    )
            finally:
                server.shutdown()
                server.server_close()


if __name__ == "__main__":
    unittest.main()
