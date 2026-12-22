"""Same-origin local-first server (127.0.0.1 only) for VolleyRate.

Serves BOTH:
  - The built static VolleyRate UI (`out/` directory, built with NEXT_PUBLIC_LOCAL_EXPORT=1)
  - Read-only local data endpoints on the EXACT SAME origin:
      GET /api/local-bundle/status
      GET /api/local-bundle
      GET /health

Security guarantees:
  - Strictly binds to 127.0.0.1 (never 0.0.0.0)
  - ZERO cross-origin / wildcard CORS headers
  - NO GitHub Pages-to-localhost token bridge
  - Refuses to serve bundle data from inside a Git repository
  - Rejects path traversal attempts outside the static UI directory
"""
import argparse
import hashlib
import json
import mimetypes
import sys
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

THIS_DIR = Path(__file__).resolve().parent
if str(THIS_DIR) not in sys.path:
    sys.path.insert(0, str(THIS_DIR))

import build_bundle  # noqa: E402

REPO_ROOT = THIS_DIR.parent.parent
DEFAULT_UI_DIR = REPO_ROOT / "out-local"

EXTRA_MIME_TYPES = {
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".woff2": "font/woff2",
    ".ico": "image/x-icon",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".html": "text/html; charset=utf-8",
}


def compute_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def build_status_payload(data_dir: Path, bundle_path: Path) -> dict:
    status_path = data_dir / "update_status.json"
    last_run = None
    if status_path.exists():
        try:
            last_run = json.loads(status_path.read_text(encoding="utf-8"))
        except Exception:
            last_run = None

    if not bundle_path.exists():
        return {
            "ok": False,
            "localOnly": True,
            "error": "bundle_not_found",
            "lastRun": last_run,
        }

    data = json.loads(bundle_path.read_text(encoding="utf-8"))
    summary = data.get("summary") or {}
    expected = int(summary.get("setterExpectedRows") or 0)
    matched = int(summary.get("setterMatchedRows") or 0)
    pending_profile_rows = max(0, expected - matched)

    return {
        "ok": True,
        "localOnly": True,
        "format": data.get("format"),
        "schemaVersion": data.get("schemaVersion"),
        "generatedAt": data.get("generatedAt"),
        "bundleHash": compute_sha256(bundle_path),
        "bundleSize": bundle_path.stat().st_size,
        "summary": {
            "matchCount": summary.get("matchCount", 0),
            "uniqueMatchIds": summary.get("uniqueMatchIds", 0),
            "dateRange": summary.get("dateRange", "—"),
            "setterMatchedRows": matched,
            "setterExpectedRows": expected,
            "pendingProfileRows": pending_profile_rows,
            "baselineVersion": summary.get("baselineVersion"),
            "setterBaselineVersion": summary.get("setterBaselineVersion"),
        },
        "lastRun": {
            "lastRunAt": last_run.get("lastRunAt") if last_run else None,
            "ok": last_run.get("ok") if last_run else None,
            "newMatches": last_run.get("newMatches") if last_run else 0,
            "partialErrors": last_run.get("partialErrors", []) if last_run else [],
        }
        if last_run
        else None,
    }


def resolve_static_file(ui_root: Path, url_path: str) -> Path | None:
    root = ui_root.resolve()
    rel = unquote(url_path).lstrip("/")
    if not rel:
        candidate = root / "index.html"
    else:
        candidate = (root / rel).resolve()
        try:
            candidate.relative_to(root)
        except ValueError:
            return None
        if candidate.is_dir():
            candidate = candidate / "index.html"
        elif not candidate.exists() and "." not in Path(rel).name:
            # Next.js trailing-slash export fallback
            nested = (root / rel / "index.html").resolve()
            try:
                nested.relative_to(root)
                candidate = nested if nested.is_file() else root / "index.html"
            except ValueError:
                return None
    if candidate.is_file():
        return candidate
    return None


def is_allowed_host(host_header: str | None) -> bool:
    """Protect against DNS rebinding by accepting only exact loopback Host headers."""
    if not host_header:
        return False
    raw = host_header.strip().lower()
    if raw.startswith("[::1]"):
        rest = raw[5:]
        return rest == "" or (rest.startswith(":") and rest[1:].isdigit())
    if ":" in raw:
        host, port = raw.rsplit(":", 1)
        return host in ("127.0.0.1", "localhost") and port.isdigit()
    return raw in ("127.0.0.1", "localhost")


def make_handler(data_dir: Path, ui_dir: Path):
    bundle_path = data_dir / "volleyrate-bundle.json"

    class LocalFirstHandler(BaseHTTPRequestHandler):
        def log_message(self, fmt, *args):
            return

        def _send_bytes(self, code: int, body: bytes, content_type: str, cache: str = "no-store"):
            self.send_response(code)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", cache)
            self.send_header("X-Content-Type-Options", "nosniff")
            self.end_headers()
            self.wfile.write(body)

        def _send_json(self, code: int, obj: dict):
            raw = json.dumps(obj, ensure_ascii=False).encode("utf-8")
            self._send_bytes(code, raw, "application/json; charset=utf-8", cache="no-store")

        def do_GET(self):
            if not is_allowed_host(self.headers.get("Host")):
                self._send_json(403, {"ok": False, "error": "invalid_host"})
                return

            path = urlsplit(self.path).path

            if path == "/health":
                self._send_json(200, {"ok": True, "localOnly": True, "sameOrigin": True})
                return

            if path == "/api/local-bundle/status":
                try:
                    self._send_json(200, build_status_payload(data_dir, bundle_path))
                except Exception as exc:
                    self._send_json(500, {"ok": False, "error": str(exc)})
                return

            if path == "/api/local-bundle":
                if not bundle_path.exists():
                    self._send_json(404, {"ok": False, "error": "bundle_not_found"})
                    return
                raw = bundle_path.read_bytes()
                self._send_bytes(200, raw, "application/json; charset=utf-8", cache="no-store")
                return

            # Static VolleyRate UI (same origin)
            static_file = resolve_static_file(ui_dir, path)
            if static_file is None:
                self._send_json(404, {"ok": False, "error": "not_found"})
                return

            ext = static_file.suffix.lower()
            ctype = EXTRA_MIME_TYPES.get(ext) or mimetypes.guess_type(str(static_file))[0] or "application/octet-stream"
            cache = "public, max-age=31536000, immutable" if "/_next/static/" in path else "no-cache"
            self._send_bytes(200, static_file.read_bytes(), ctype, cache=cache)

    return LocalFirstHandler


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument(
        "--data-dir",
        type=Path,
        default=Path.home() / "VolleyRateData" / "vblineup",
    )
    p.add_argument(
        "--ui-dir",
        type=Path,
        default=DEFAULT_UI_DIR,
        help="Path to the built static VolleyRate UI (built with NEXT_PUBLIC_LOCAL_EXPORT=1)",
    )
    p.add_argument("--port", type=int, default=18765)
    p.add_argument("--open-browser", action="store_true")
    args = p.parse_args()

    data_root = args.data_dir.expanduser().resolve()
    ui_root = args.ui_dir.expanduser().resolve()
    if build_bundle.is_inside_git_repo(data_root):
        print("ERROR: Refusing to serve data from inside a Git repository.", file=sys.stderr)
        sys.exit(1)
    if not ui_root.is_dir() or not (ui_root / "index.html").is_file():
        print(
            f"ERROR: Built local UI not found at {ui_root}. Run build_local_ui.py first.",
            file=sys.stderr,
        )
        sys.exit(1)

    bundle_path = data_root / "volleyrate-bundle.json"
    if not bundle_path.exists() and (data_root / "matches.json").exists():
        build_bundle.write_bundle_from_dir(data_root)

    server = ThreadingHTTPServer(("127.0.0.1", args.port), make_handler(data_root, ui_root))
    url = f"http://127.0.0.1:{server.server_address[1]}/"
    print(f"VolleyRate Local UI & Read-Only Bundle Server running at {url}")
    print(f"UI Dir  : {ui_root}")
    print(f"Data Dir: {data_root} (read-only same-origin)")
    if args.open_browser:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
