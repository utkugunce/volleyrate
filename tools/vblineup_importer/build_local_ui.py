"""Builds the local static VolleyRate UI (`out-local/`) with NO basePath.

Temporarily moves `app/api` aside (server-only Next.js route) and restores it
in a `finally` block so the repository working tree always stays clean.
GitHub Pages (`NEXT_PUBLIC_STATIC_EXPORT=1`) is completely unaffected.
"""
import os
import shutil
import subprocess
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
API_DIR = REPO_ROOT / "app" / "api"
BACKUP_DIR = REPO_ROOT / ".api-backup-local-export"
OUT_DIR = REPO_ROOT / "out"
LOCAL_OUT_DIR = REPO_ROOT / "out-local"


def main() -> None:
    moved = False
    try:
        if API_DIR.exists():
            if BACKUP_DIR.exists():
                shutil.rmtree(BACKUP_DIR)
            shutil.move(str(API_DIR), str(BACKUP_DIR))
            moved = True

        env = os.environ.copy()
        env["NEXT_PUBLIC_LOCAL_EXPORT"] = "1"
        env.pop("NEXT_PUBLIC_STATIC_EXPORT", None)

        cmd = ["npx.cmd" if os.name == "nt" else "npx", "next", "build"]
        res = subprocess.run(cmd, cwd=str(REPO_ROOT), env=env)
        if res.returncode != 0:
            sys.exit(res.returncode)

        if LOCAL_OUT_DIR.exists():
            shutil.rmtree(LOCAL_OUT_DIR)
        shutil.copytree(str(OUT_DIR), str(LOCAL_OUT_DIR))
        print(f"LOCAL UI BUILD OK: {LOCAL_OUT_DIR}")
    finally:
        if moved and BACKUP_DIR.exists():
            if API_DIR.exists():
                shutil.rmtree(API_DIR)
            shutil.move(str(BACKUP_DIR), str(API_DIR))


if __name__ == "__main__":
    main()
