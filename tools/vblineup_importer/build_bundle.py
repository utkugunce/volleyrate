"""Atomic builder for versioned `volleyrate-bundle.json` (`volleyrate-bundle-v1`).

Packages ONLY public/derived datasets:
  - matches.json
  - vblineup-v2-baseline.json (read-only)
  - setter_profiles.json
  - setter-v1-baseline.json (read-only)

Excludes any personal watchlist, notes, overrides, or preferences.
Refuses to run inside a Git working tree.
"""
import argparse
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path


BUNDLE_FORMAT = "volleyrate-bundle-v1"
BUNDLE_SCHEMA_VERSION = 1


def is_inside_git_repo(path: Path) -> bool:
    resolved = path.expanduser().resolve()
    return any(
        (d / ".git").is_file() or (d / ".git" / "HEAD").is_file()
        for d in (resolved, *resolved.parents)
    )


def atomic_write_json(path: Path, payload) -> None:
    tmp = path.with_suffix(path.suffix + ".tmp")
    text = json.dumps(payload, ensure_ascii=False, indent=2)
    with tmp.open("w", encoding="utf-8", newline="\n") as f:
        f.write(text)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


def load_json_if_exists(path: Path):
    if not path.exists():
        return None
    return json.loads(path.read_text(encoding="utf-8"))


def validate_unique_matches(matches: list) -> None:
    if not isinstance(matches, list):
        raise ValueError("matches.json must be a JSON array.")
    seen = set()
    dups = []
    for i, m in enumerate(matches):
        if not isinstance(m, dict):
            raise ValueError(f"Match at index {i} is not an object.")
        mid = m.get("match_id")
        if not mid or not isinstance(mid, str):
            raise ValueError(f"Match at index {i} is missing a valid match_id.")
        if mid in seen:
            dups.append(mid)
        seen.add(mid)
    if dups:
        raise ValueError(f"Duplicate match_id(s) detected: {', '.join(dups[:5])}")


def build_bundle_payload(
    matches: list,
    baseline_v2: dict | None,
    setter_enrichment: dict | None,
    setter_baseline: dict | None,
    libero_enrichment: dict | None = None,
    libero_baseline: dict | None = None,
    source: str = "vblineup-local-updater",
) -> dict:
    validate_unique_matches(matches)
    dates = sorted(
        m["match_date"]
        for m in matches
        if isinstance(m.get("match_date"), str) and m["match_date"]
    )
    date_range = f"{dates[0]} — {dates[-1]}" if dates else "—"
    rows = (
        setter_enrichment.get("rows", {})
        if isinstance(setter_enrichment, dict)
        else {}
    )
    matched_rows = (
        setter_enrichment.get("matched_setter_match_rows", len(rows))
        if isinstance(setter_enrichment, dict)
        else 0
    )
    expected_rows = (
        setter_enrichment.get("expected_setter_match_rows", len(rows))
        if isinstance(setter_enrichment, dict)
        else 0
    )
    return {
        "format": BUNDLE_FORMAT,
        "schemaVersion": BUNDLE_SCHEMA_VERSION,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "source": source,
        "summary": {
            "matchCount": len(matches),
            "uniqueMatchIds": len({m["match_id"] for m in matches}),
            "dateRange": date_range,
            "setterMatchedRows": matched_rows,
            "setterExpectedRows": expected_rows,
            "baselineVersion": (
                baseline_v2.get("baselineVersion")
                if isinstance(baseline_v2, dict)
                else None
            ),
            "setterBaselineVersion": (
                setter_baseline.get("baselineVersion")
                if isinstance(setter_baseline, dict)
                else None
            ),
        },
        "matches": matches,
        "baseline": baseline_v2,
        "setterEnrichment": setter_enrichment,
        "setterBaseline": setter_baseline,
        **({"liberoEnrichment": libero_enrichment} if libero_enrichment is not None else {}),
        **({"liberoBaseline": libero_baseline} if libero_baseline is not None else {}),
    }


def write_bundle_from_dir(data_dir: Path, out_name: str = "volleyrate-bundle.json") -> tuple[Path, dict]:
    root = data_dir.expanduser().resolve()
    if is_inside_git_repo(root):
        raise PermissionError("Refusing to write bundle inside a Git repository.")
    matches = load_json_if_exists(root / "matches.json")
    if matches is None:
        raise FileNotFoundError(f"Missing matches.json in {root}")
    baseline_v2 = load_json_if_exists(root / "vblineup-v2-baseline.json")
    setter_enrichment = load_json_if_exists(root / "setter_profiles.json")
    setter_baseline = load_json_if_exists(root / "setter-v1-baseline.json")
    libero_enrichment = load_json_if_exists(root / "libero_profiles.json")
    libero_baseline = load_json_if_exists(root / "libero-v1-baseline.json")

    payload = build_bundle_payload(
        matches=matches,
        baseline_v2=baseline_v2,
        setter_enrichment=setter_enrichment,
        setter_baseline=setter_baseline,
        libero_enrichment=libero_enrichment,
        libero_baseline=libero_baseline,
    )
    out_path = root / out_name
    atomic_write_json(out_path, payload)
    return out_path, payload


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument(
        "--data-dir",
        type=Path,
        default=Path.home() / "VolleyRateData" / "vblineup",
    )
    p.add_argument("--out", default="volleyrate-bundle.json")
    args = p.parse_args()
    try:
        out_path, payload = write_bundle_from_dir(args.data_dir, args.out)
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        sys.exit(1)
    s = payload["summary"]
    print(
        f"BUNDLE OK: {out_path} | {s['matchCount']} matches ({s['dateRange']}) | "
        f"setters {s['setterMatchedRows']}/{s['setterExpectedRows']} | "
        f"v2={s['baselineVersion']} | setter={s['setterBaselineVersion']}"
    )


if __name__ == "__main__":
    main()
