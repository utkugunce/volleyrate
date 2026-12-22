"""Owner-only local Windows uploader for VolleyRate private cloud sync.

Security guarantees:
- Uses ONLY the public Supabase URL and publishable key (never service-role).
- Interactive login (`getpass`) so Utku enters his password directly; never printed
  or saved anywhere.
- Persists ONLY the refresh session encrypted via Windows current-user DPAPI
  (`%USERPROFILE%/VolleyRateData/vblineup/.cloud_session.dpapi`), outside Git.
- Reuses update_all.py `.updater.lock` so background runs never overlap.
- Publishes ONLY when the bundle SHA-256 differs from the last published manifest.
- Upload order: immutable `bundles/<sha256>.json` FIRST -> verify -> upsert `latest.json`.
- Never deletes objects, never uploads watchlist/notes/preferences/personal backups.
"""
import argparse
import ctypes
import ctypes.wintypes
import getpass
import hashlib
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

THIS_DIR = Path(__file__).resolve().parent
if str(THIS_DIR) not in sys.path:
    sys.path.insert(0, str(THIS_DIR))

import build_bundle  # noqa: E402
import update_all  # noqa: E402

SUPABASE_URL = "https://ybxuxxahzliacekyugnx.supabase.co"
SUPABASE_PUBLISHABLE_KEY = "sb_publishable_X9qbvwPpzKyu_64hwsDGow_U3WCPul-"
CLOUD_BUCKET = "volleyrate-private"
EXPECTED_OWNER_UID = "a06517b8-2454-4159-a760-94ce0ed6b49e"
DEFAULT_OWNER_EMAIL = "utkugunce@gmail.com"
MANIFEST_FORMAT = "volleyrate-cloud-manifest-v1"
SESSION_FILENAME = ".cloud_session.dpapi"


class DATA_BLOB(ctypes.Structure):
    _fields_ = [
        ("cbData", ctypes.wintypes.DWORD),
        ("pbData", ctypes.POINTER(ctypes.c_char)),
    ]


def _dpapi_protect(data: bytes) -> bytes:
    if os.name != "nt":
        raise RuntimeError("DPAPI session storage is Windows-only.")
    crypt32 = ctypes.windll.crypt32
    kernel32 = ctypes.windll.kernel32
    in_buf = ctypes.create_string_buffer(data, len(data))
    blob_in = DATA_BLOB(len(data), ctypes.cast(in_buf, ctypes.POINTER(ctypes.c_char)))
    blob_out = DATA_BLOB()
    if not crypt32.CryptProtectData(
        ctypes.byref(blob_in), "VolleyRateCloudSession", None, None, None, 0, ctypes.byref(blob_out)
    ):
        raise OSError("DPAPI CryptProtectData failed.")
    try:
        return ctypes.string_at(blob_out.pbData, blob_out.cbData)
    finally:
        kernel32.LocalFree(blob_out.pbData)


def _dpapi_unprotect(data: bytes) -> bytes:
    if os.name != "nt":
        raise RuntimeError("DPAPI session storage is Windows-only.")
    crypt32 = ctypes.windll.crypt32
    kernel32 = ctypes.windll.kernel32
    in_buf = ctypes.create_string_buffer(data, len(data))
    blob_in = DATA_BLOB(len(data), ctypes.cast(in_buf, ctypes.POINTER(ctypes.c_char)))
    blob_out = DATA_BLOB()
    if not crypt32.CryptUnprotectData(
        ctypes.byref(blob_in), None, None, None, None, 0, ctypes.byref(blob_out)
    ):
        raise OSError("DPAPI CryptUnprotectData failed.")
    try:
        return ctypes.string_at(blob_out.pbData, blob_out.cbData)
    finally:
        kernel32.LocalFree(blob_out.pbData)


def save_dpapi_session(path: Path, refresh_token: str, user_id: str, email: str) -> None:
    payload = json.dumps(
        {"refresh_token": refresh_token, "user_id": user_id, "email": email},
        ensure_ascii=False,
    ).encode("utf-8")
    encrypted = _dpapi_protect(payload)
    tmp = path.with_suffix(".tmp")
    tmp.write_bytes(encrypted)
    os.replace(tmp, path)


def load_dpapi_session(path: Path) -> dict | None:
    if not path.exists():
        return None
    raw = _dpapi_unprotect(path.read_bytes())
    data = json.loads(raw.decode("utf-8"))
    if data.get("user_id") != EXPECTED_OWNER_UID or not data.get("refresh_token"):
        raise PermissionError("Stored session does not match expected owner UID.")
    return data


def _http_json(url: str, method: str = "GET", headers: dict | None = None, body: bytes | None = None) -> dict:
    req = Request(url, data=body, headers=headers or {}, method=method)
    try:
        with urlopen(req, timeout=30) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except HTTPError as e:
        detail = ""
        try:
            err_body = e.read().decode("utf-8", errors="replace")
            err_obj = json.loads(err_body)
            detail = err_obj.get("msg") or err_obj.get("error_description") or err_obj.get("error") or err_body[:200]
        except Exception:
            detail = str(e)
        raise RuntimeError(f"HTTP {e.code}: {detail}") from None


def login_with_password(email: str, password: str, session_path: Path) -> str:
    payload = json.dumps({"email": email.strip(), "password": password}).encode("utf-8")
    data = _http_json(
        f"{SUPABASE_URL}/auth/v1/token?grant_type=password",
        method="POST",
        headers={
            "apikey": SUPABASE_PUBLISHABLE_KEY,
            "Content-Type": "application/json",
        },
        body=payload,
    )
    uid = data["user"]["id"]
    if uid != EXPECTED_OWNER_UID:
        raise PermissionError("Authenticated user is not the authorized VolleyRate owner.")
    save_dpapi_session(session_path, data["refresh_token"], uid, data["user"]["email"])
    return data["access_token"]


def refresh_access_token(session_path: Path) -> str:
    sess = load_dpapi_session(session_path)
    if not sess:
        raise RuntimeError("No saved cloud session. Run with --login first.")
    payload = json.dumps({"refresh_token": sess["refresh_token"]}).encode("utf-8")
    data = _http_json(
        f"{SUPABASE_URL}/auth/v1/token?grant_type=refresh_token",
        method="POST",
        headers={
            "apikey": SUPABASE_PUBLISHABLE_KEY,
            "Content-Type": "application/json",
        },
        body=payload,
    )
    uid = data["user"]["id"]
    if uid != EXPECTED_OWNER_UID:
        raise PermissionError("Refreshed session UID mismatch.")
    save_dpapi_session(session_path, data["refresh_token"], uid, data["user"]["email"])
    return data["access_token"]


def compute_sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


VOLATILE_KEYS = {"generatedAt", "generated_at"}


def strip_volatile_fields(obj):
    if isinstance(obj, dict):
        return {k: strip_volatile_fields(v) for k, v in obj.items() if k not in VOLATILE_KEYS}
    if isinstance(obj, list):
        return [strip_volatile_fields(v) for v in obj]
    return obj


def compute_semantic_sha256(bundle_obj: dict) -> str:
    normalized = strip_volatile_fields(bundle_obj)
    canonical = json.dumps(normalized, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    return hashlib.sha256(canonical).hexdigest()


def build_manifest(sha256: str, size_bytes: int, match_count: int, semantic_sha256: str | None = None) -> dict:
    m = {
        "format": MANIFEST_FORMAT,
        "schemaVersion": 1,
        "sha256": sha256,
        "path": f"bundles/{sha256}.json",
        "bytes": size_bytes,
        "matchCount": match_count,
        "publishedAt": datetime.now(timezone.utc).isoformat(),
    }
    if semantic_sha256:
        m["semanticSha256"] = semantic_sha256
    return m


def upload_bundle_if_changed(data_dir: Path, access_token: str, force: bool = False) -> dict:
    root = data_dir.expanduser().resolve()
    if build_bundle.is_inside_git_repo(root):
        raise PermissionError("Refusing to upload from inside a Git repository.")

    bundle_path = root / "volleyrate-bundle.json"
    if not bundle_path.exists():
        raise FileNotFoundError(f"Missing {bundle_path}")

    bundle_bytes = bundle_path.read_bytes()
    bundle_obj = json.loads(bundle_bytes.decode("utf-8"))
    if bundle_obj.get("format") != "volleyrate-bundle-v1":
        raise ValueError("Refusing to upload non-volleyrate-bundle-v1 file.")
    # Safety: refuse any personal keys
    for forbidden in ("watchlist", "playerOverrides", "preferences"):
        if forbidden in bundle_obj:
            raise ValueError(f"Refusing to upload bundle containing personal key: {forbidden}")

    sha = compute_sha256_bytes(bundle_bytes)
    semantic_sha = compute_semantic_sha256(bundle_obj)
    match_count = len(bundle_obj.get("matches", []))

    auth_hdr = {
        "apikey": SUPABASE_PUBLISHABLE_KEY,
        "Authorization": f"Bearer {access_token}",
    }

    # Check existing latest.json to skip redundant uploads (ignore volatile generatedAt)
    if not force:
        try:
            existing = _http_json(
                f"{SUPABASE_URL}/storage/v1/object/{CLOUD_BUCKET}/latest.json",
                headers=auth_hdr,
            )
            if existing.get("sha256") == sha:
                print(f"SKIP: Cloud already up to date (sha256={sha[:12]}…, {match_count} matches).")
                return {"uploaded": False, "sha256": sha, "semanticSha256": semantic_sha, "matchCount": match_count}
            if existing.get("semanticSha256") == semantic_sha:
                print(f"SKIP: Cloud semantically unchanged (semanticSha256={semantic_sha[:12]}…, {match_count} matches).")
                return {"uploaded": False, "sha256": sha, "semanticSha256": semantic_sha, "matchCount": match_count}
        except RuntimeError as e:
            if not (str(e).startswith("HTTP 400") or str(e).startswith("HTTP 404")):
                raise

    # 1. Upload immutable bundle FIRST (no upsert -> overwrite denied by RLS)
    bundle_url = f"{SUPABASE_URL}/storage/v1/object/{CLOUD_BUCKET}/bundles/{sha}.json"
    try:
        req = Request(
            bundle_url,
            data=bundle_bytes,
            headers={**auth_hdr, "Content-Type": "application/json"},
            method="POST",
        )
        with urlopen(req, timeout=60):
            pass
    except HTTPError as e:
        # 409 means immutable object with identical hash already exists -> verify it below
        if e.code != 409:
            raise

    # 2. Verify uploaded immutable bundle hash matches before touching latest.json
    verify_req = Request(bundle_url, headers=auth_hdr, method="GET")
    with urlopen(verify_req, timeout=60) as resp:
        downloaded = resp.read()
    if compute_sha256_bytes(downloaded) != sha:
        raise RuntimeError("Uploaded bundle verification failed (SHA-256 mismatch); latest.json NOT updated.")

    # 3. Upsert latest.json manifest
    manifest = build_manifest(sha, len(bundle_bytes), match_count, semantic_sha256=semantic_sha)
    manifest_bytes = json.dumps(manifest, indent=2).encode("utf-8")
    manifest_url = f"{SUPABASE_URL}/storage/v1/object/{CLOUD_BUCKET}/latest.json"
    m_req = Request(
        manifest_url,
        data=manifest_bytes,
        headers={**auth_hdr, "Content-Type": "application/json", "x-upsert": "true"},
        method="POST",
    )
    with urlopen(m_req, timeout=30):
        pass

    print(
        f"UPLOAD OK: bundles/{sha}.json ({len(bundle_bytes)} bytes, {match_count} matches) -> latest.json updated."
    )
    return {"uploaded": True, "manifest": manifest}


def publish_from_updater(data_dir: Path, force: bool = False) -> dict:
    """Publish bundle from inside update_all.py WITHOUT acquiring .updater.lock recursively."""
    root = data_dir.expanduser().resolve()
    session_path = root / SESSION_FILENAME
    if not session_path.exists():
        return {"ok": True, "skipped": True, "reason": "no_session"}
    try:
        token = refresh_access_token(session_path)
        res = upload_bundle_if_changed(root, token, force=force)
        return {"ok": True, "skipped": not res.get("uploaded", False), **res}
    except Exception as exc:
        return {"ok": False, "skipped": False, "error": str(exc)}


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--data-dir", type=Path, default=Path.home() / "VolleyRateData" / "vblineup")
    p.add_argument("--login", action="store_true", help="Interactive owner login (stores DPAPI refresh token)")
    p.add_argument("--email", default=DEFAULT_OWNER_EMAIL)
    p.add_argument("--force", action="store_true")
    args = p.parse_args()

    root = args.data_dir.expanduser().resolve()
    if build_bundle.is_inside_git_repo(root):
        p.error("Data directory must be outside any Git repository.")
    session_path = root / SESSION_FILENAME

    with update_all.UpdaterLock(root / ".updater.lock") as acquired:
        if not acquired:
            print("SKIP: another updater/sync run is in progress.")
            return
        if args.login:
            pw = getpass.getpass(f"Supabase password for {args.email}: ")
            token = login_with_password(args.email, pw, session_path)
            print("LOGIN OK: DPAPI-encrypted refresh session saved outside Git.")
        else:
            token = refresh_access_token(session_path)
        upload_bundle_if_changed(root, token, force=args.force)


if __name__ == "__main__":
    main()
