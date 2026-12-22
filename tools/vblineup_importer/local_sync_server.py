"""Local-only (127.0.0.1) one-shot sync bridge for VolleyRate.

Serves ONLY the local `volleyrate-bundle.json` over loopback with a per-session
random token so untrusted websites cannot read local files.
Never binds to 0.0.0.0. Refuses to serve data from inside a Git repository.
"""
import argparse
import hmac
import json
import secrets
import sys
import threading
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import quote, urlsplit

THIS_DIR = Path(__file__).resolve().parent
if str(THIS_DIR) not in sys.path:
    sys.path.insert(0, str(THIS_DIR))

import build_bundle  # noqa: E402

ALLOWED_ORIGINS = {
    "https://utkugunce.github.io",
}


def is_allowed_origin(origin: str | None) -> bool:
    if not origin:
        return True
    if origin in ALLOWED_ORIGINS:
        return True
    parsed = urlsplit(origin)
    return parsed.scheme == "http" and parsed.hostname in ("127.0.0.1", "localhost")


def make_handler(bundle_path: Path, token: str, auto_shutdown_cb=None):
    class SyncHandler(BaseHTTPRequestHandler):
        def log_message(self, fmt, *args):
            # Keep logs concise without printing tokens
            return

        def _send_cors(self):
            origin = self.headers.get("Origin")
            if origin and is_allowed_origin(origin):
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "X-VolleyRate-Token")
            self.send_header("Access-Control-Allow-Private-Network", "true")
            self.send_header("Cache-Control", "no-store")

        def _send_json(self, code: int, obj: dict):
            raw = json.dumps(obj, ensure_ascii=False).encode("utf-8")
            self.send_response(code)
            self._send_cors()
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def _check_access(self) -> bool:
            origin = self.headers.get("Origin")
            if origin and not is_allowed_origin(origin):
                self._send_json(403, {"ok": False, "error": "origin_not_allowed"})
                return False
            provided = self.headers.get("X-VolleyRate-Token", "")
            if not provided or not hmac.compare_digest(provided, token):
                self._send_json(401, {"ok": False, "error": "invalid_token"})
                return False
            return True

        def do_OPTIONS(self):
            origin = self.headers.get("Origin")
            if origin and not is_allowed_origin(origin):
                self.send_response(403)
                self.end_headers()
                return
            self.send_response(204)
            self._send_cors()
            self.end_headers()

        def do_GET(self):
            path = urlsplit(self.path).path
            if path == "/health":
                self._send_json(200, {"ok": True, "localOnly": True})
                return
            if not self._check_access():
                return
            if not bundle_path.exists():
                self._send_json(404, {"ok": False, "error": "bundle_not_found"})
                return
            if path == "/status":
                data = json.loads(bundle_path.read_text(encoding="utf-8"))
                self._send_json(
                    200,
                    {
                        "ok": True,
                        "format": data.get("format"),
                        "schemaVersion": data.get("schemaVersion"),
                        "generatedAt": data.get("generatedAt"),
                        "summary": data.get("summary"),
                        "bundleSize": bundle_path.stat().st_size,
                    },
                )
                return
            if path == "/bundle":
                raw = bundle_path.read_bytes()
                self.send_response(200)
                self._send_cors()
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Content-Length", str(len(raw)))
                self.end_headers()
                self.wfile.write(raw)
                print(
                    f"SYNC OK: Sent {bundle_path.name} ({len(raw)} bytes) to local browser.",
                    flush=True,
                )
                if auto_shutdown_cb:
                    threading.Thread(target=auto_shutdown_cb, daemon=True).start()
                return
            self._send_json(404, {"ok": False, "error": "not_found"})

    return SyncHandler


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument(
        "--data-dir",
        type=Path,
        default=Path.home() / "VolleyRateData" / "vblineup",
    )
    p.add_argument("--port", type=int, default=18765)
    p.add_argument(
        "--app-url",
        default="https://utkugunce.github.io/volleyrate/",
        help="Target VolleyRate UI URL to open with #sync= fragment",
    )
    p.add_argument("--open-browser", action="store_true")
    p.add_argument("--keep-alive", action="store_true")
    p.add_argument("--token", default=None)
    args = p.parse_args()

    root = args.data_dir.expanduser().resolve()
    if build_bundle.is_inside_git_repo(root):
        print("ERROR: Refusing to serve data from inside a Git repository.", file=sys.stderr)
        sys.exit(1)

    bundle_path = root / "volleyrate-bundle.json"
    if not bundle_path.exists():
        bundle_path, _ = build_bundle.write_bundle_from_dir(root)

    token = args.token or secrets.token_urlsafe(18)
    server_holder: list[ThreadingHTTPServer] = []

    def stop_later():
        import time
        time.sleep(1.5)
        if server_holder:
            server_holder[0].shutdown()

    handler = make_handler(
        bundle_path=bundle_path,
        token=token,
        auto_shutdown_cb=None if args.keep_alive else stop_later,
    )
    server = ThreadingHTTPServer(("127.0.0.1", args.port), handler)
    server_holder.append(server)
    actual_port = server.server_address[1]
    sync_endpoint = f"http://127.0.0.1:{actual_port}"
    launch_url = f"{args.app_url}#sync={quote(sync_endpoint, safe='')}&token={quote(token, safe='')}"

    print(f"VolleyRate Local Sync listening on {sync_endpoint} (loopback only)")
    print(f"Bundle: {bundle_path}")
    if args.open_browser:
        print("Opening browser for one-click sync...")
        webbrowser.open(launch_url)
    else:
        print(f"Sync URL ready (keep private): {launch_url}")

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
        print("Local sync server stopped.")


if __name__ == "__main__":
    main()
