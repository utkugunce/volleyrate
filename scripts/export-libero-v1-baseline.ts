/**
 * Exports the frozen Libero v1 (`LA_RoleAware`) baseline JSON strictly OUTSIDE Git
 * into `%USERPROFILE%/VolleyRateData/vblineup/libero-v1-baseline.json`.
 * Uses training dates < 2026-11-22 only (94th match strictly excluded).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  LIBERO_V1_ENGINE_VERSION,
  LIBERO_V1_THRESHOLDS,
  LIBERO_V1_VALIDATION_NOTE,
  LIBERO_V1_WEIGHTS,
} from "../lib/scoring-libero-v1";
import {
  fitNextGenBaseline,
  LiberoProfileEnrichmentRow,
} from "../lib/scoring-nextgen-pilot";
import { normalizeVBLineupMatch, VBLineupMatchRaw } from "../lib/vblineup-adapter";

const DATA_DIR = path.join(os.homedir(), "VolleyRateData", "vblineup");
const MATCH_94_ID =
  "vblineup:eczacibasi-istanbul-vs-turk-hava-yollari-istanbul-2026-12-22";

function main() {
  const rawMatches = JSON.parse(
    fs.readFileSync(path.join(DATA_DIR, "matches.json"), "utf-8")
  ) as VBLineupMatchRaw[];
  const libFile = JSON.parse(
    fs.readFileSync(path.join(DATA_DIR, "libero_profiles.json"), "utf-8")
  ) as { rows: Record<string, LiberoProfileEnrichmentRow> };

  const matches = rawMatches
    .map(normalizeVBLineupMatch)
    .sort((a, b) => a.matchDate.localeCompare(b.matchDate) || a.matchId.localeCompare(b.matchId));

  const allDates = Array.from(new Set(matches.map((m) => m.matchDate))).sort();
  const splitDate = allDates[Math.floor(allDates.length * 0.58)];
  const trainMatches = matches.filter((m) => m.matchDate < splitDate && m.matchId !== MATCH_94_ID);
  const trainDates = Array.from(new Set(trainMatches.map((m) => m.matchDate))).sort();

  const trainItems = trainMatches.flatMap((m) =>
    [m.home, m.away].flatMap((t) =>
      t.players
        .filter((p) => p.isActive && p.position === "L")
        .map((p) => ({
          player: p,
          libRow: libFile.rows[`${p.playerId}::${m.matchId}`] ?? null,
        }))
    )
  );

  const base = fitNextGenBaseline(
    trainItems,
    trainDates,
    trainMatches.length,
    { L: LIBERO_V1_WEIGHTS.neutral },
    `libero-v1-role-aware-frozen-${splitDate}`
  );
  if (base.stats.L.dig_quality) {
    base.stats.L.dig_quality.scale = Math.max(12.0, base.stats.L.dig_quality.scale * 1.25);
  }
  if (base.stats.L.reception_quality) {
    base.stats.L.reception_quality.scale = Math.max(0.16, base.stats.L.reception_quality.scale * 1.2);
  }

  const out = {
    ...base,
    engineVersion: LIBERO_V1_ENGINE_VERSION,
    thresholds: LIBERO_V1_THRESHOLDS,
    weights: LIBERO_V1_WEIGHTS,
    validationNote: LIBERO_V1_VALIDATION_NOTE,
    frozenAt: new Date().toISOString(),
  };

  const outPath = path.join(DATA_DIR, "libero-v1-baseline.json");
  fs.writeFileSync(outPath, JSON.stringify(out, null, 2), "utf-8");
  console.log(`SAVED FROZEN LIBERO V1 BASELINE: ${outPath} (${trainMatches.length} train matches)`);
}

main();
