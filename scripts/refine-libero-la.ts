/**
 * Offline Libero L-A refinement comparison (training-only parameters):
 *   1. L-A Fixed      (50/10/30/10, pilot baseline)
 *   2. L-A Strong-Reg (50/10/30/10, stronger shrinkage + dig_quality scale floor 12.0)
 *   3. L-A Role-Aware (causal pre-match opportunity history -> neutral/rec/def weights)
 *
 * Uses strictly earlier dates (`match_date < d`) for role classification.
 * Never uses current-match success rates or player names.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  fitNextGenBaseline,
  LiberoProfileEnrichmentRow,
  NextGenRoleWeights,
  rateNextGenPlayer,
} from "../lib/scoring-nextgen-pilot";
import { rateVBLineupPlayer, VBLineupBaseline } from "../lib/scoring-vblineup-v2";
import { normalizeVBLineupMatch, VBLineupMatchRaw } from "../lib/vblineup-adapter";

const DATA_DIR = path.join(os.homedir(), "VolleyRateData", "vblineup");
const MATCH_94_ID =
  "vblineup:eczacibasi-istanbul-vs-turk-hava-yollari-istanbul-2026-12-22";

function median(vals: number[]): number {
  if (!vals.length) return 0;
  const s = [...vals].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}
function r2(n: number): number {
  return Math.round(n * 100) / 100;
}

const W_BALANCED: NextGenRoleWeights = {
  reception_quality: 0.5,
  reception_workload: 0.1,
  dig_quality: 0.3,
  dig_workload: 0.1,
};
const W_REC: NextGenRoleWeights = {
  reception_quality: 0.58,
  reception_workload: 0.12,
  dig_quality: 0.22,
  dig_workload: 0.08,
};
const W_DEF: NextGenRoleWeights = {
  reception_quality: 0.42,
  reception_workload: 0.08,
  dig_quality: 0.38,
  dig_workload: 0.12,
};

function main() {
  const rawMatches = JSON.parse(
    fs.readFileSync(path.join(DATA_DIR, "matches.json"), "utf-8")
  ) as VBLineupMatchRaw[];
  const v2Base = JSON.parse(
    fs.readFileSync(path.join(DATA_DIR, "vblineup-v2-baseline.json"), "utf-8")
  ) as VBLineupBaseline;
  const libFile = JSON.parse(
    fs.readFileSync(path.join(DATA_DIR, "libero_profiles.json"), "utf-8")
  ) as { rows: Record<string, LiberoProfileEnrichmentRow> };

  const matches = rawMatches
    .map(normalizeVBLineupMatch)
    .sort((a, b) => a.matchDate.localeCompare(b.matchDate) || a.matchId.localeCompare(b.matchId));

  const allDates = Array.from(new Set(matches.map((m) => m.matchDate))).sort();
  const splitDate = allDates[Math.floor(allDates.length * 0.58)];
  const trainMatches = matches.filter((m) => m.matchDate < splitDate && m.matchId !== MATCH_94_ID);
  const holdoutMatches = matches.filter((m) => m.matchDate >= splitDate || m.matchId === MATCH_94_ID);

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
  const trainDates = Array.from(new Set(trainMatches.map((m) => m.matchDate))).sort();

  const baseFixed = fitNextGenBaseline(trainItems, trainDates, trainMatches.length, { L: W_BALANCED }, "la-fixed");
  // Strongly regularized variant: widen dig_quality & rec_quality dispersion floors
  const baseStrong = JSON.parse(JSON.stringify(baseFixed)) as typeof baseFixed;
  baseStrong.baselineVersion = "la-strong-reg";
  if (baseStrong.stats.L.dig_quality) {
    baseStrong.stats.L.dig_quality.scale = Math.max(12.0, baseStrong.stats.L.dig_quality.scale * 1.25);
  }
  if (baseStrong.stats.L.reception_quality) {
    baseStrong.stats.L.reception_quality.scale = Math.max(0.16, baseStrong.stats.L.reception_quality.scale * 1.2);
  }

  // Causal pre-match opportunity history (match_date < d only!)
  const priorHist = new Map<string, { matches: number; recAtt: number; digs: number }>();
  type Row = {
    name: string;
    date: string;
    isDual: boolean;
    recAtt: number;
    digs: number;
    cleanPct: number | null;
    digPct: number | null;
    roleTag: "neutral" | "rec" | "def";
    oldR: number;
    fixedR: number;
    strongR: number;
    roleR: number;
  };
  const holdoutRows: Row[] = [];

  for (const date of allDates) {
    const dayMatches = matches.filter((m) => m.matchDate === date);
    const isHoldout = date >= splitDate;

    if (isHoldout) {
      for (const m of dayMatches) {
        for (const side of [m.home, m.away]) {
          const activeLibs = side.players.filter((p) => p.position === "L" && p.isActive).length;
          for (const p of side.players) {
            if (!p.isActive || p.position !== "L") continue;
            const lr = libFile.rows[`${p.playerId}::${m.matchId}`] ?? null;
            const h = priorHist.get(p.playerId);
            let roleTag: Row["roleTag"] = "neutral";
            let wRole = W_BALANCED;
            if (h && h.matches >= 3 && h.recAtt + h.digs >= 25) {
              const recShare = h.recAtt / (h.recAtt + h.digs);
              if (recShare > 0.62) {
                roleTag = "rec";
                wRole = W_REC;
              } else if (recShare < 0.42) {
                roleTag = "def";
                wRole = W_DEF;
              }
            }
            const rOld = rateVBLineupPlayer(p, v2Base).exactRating;
            const rFix = rateNextGenPlayer(p, baseFixed, lr, W_BALANCED).exactRating;
            const rStr = rateNextGenPlayer(p, baseStrong, lr, W_BALANCED).exactRating;
            const rRol = rateNextGenPlayer(p, baseStrong, lr, wRole).exactRating;
            if ((p.setsPlayed ?? 0) >= 2) {
              holdoutRows.push({
                name: p.name,
                date: m.matchDate,
                isDual: activeLibs >= 2,
                recAtt: p.receptionAttempts ?? 0,
                digs: p.digs ?? 0,
                cleanPct: lr?.reception_clean_pct ?? null,
                digPct: lr?.dig_success_pct ?? p.digSuccessPct ?? null,
                roleTag,
                oldR: r2(rOld),
                fixedR: r2(rFix),
                strongR: r2(rStr),
                roleR: r2(rRol),
              });
            }
          }
        }
      }
    }

    // Fold day into causal history AFTER scoring this date
    for (const m of dayMatches) {
      for (const side of [m.home, m.away]) {
        for (const p of side.players) {
          if (!p.isActive || p.position !== "L") continue;
          const prev = priorHist.get(p.playerId) ?? { matches: 0, recAtt: 0, digs: 0 };
          prev.matches += 1;
          prev.recAtt += p.receptionAttempts ?? 0;
          prev.digs += p.digs ?? 0;
          priorHist.set(p.playerId, prev);
        }
      }
    }
  }

  const statsFor = (key: "oldR" | "fixedR" | "strongR" | "roleR") => {
    const all = holdoutRows.map((x) => x[key]);
    const dual = holdoutRows.filter((x) => x.isDual).map((x) => x[key]);
    const single = holdoutRows.filter((x) => !x.isDual).map((x) => x[key]);
    const recS = holdoutRows.filter((x) => x.recAtt >= 10 && x.digs <= 8).map((x) => x[key]);
    const defS = holdoutRows.filter((x) => x.digs >= 10 && x.recAtt <= 8).map((x) => x[key]);
    return {
      n: all.length,
      median: r2(median(all)),
      pct9Plus: r2((all.filter((v) => v >= 9).length / all.length) * 100),
      pctLe3: r2((all.filter((v) => v <= 3).length / all.length) * 100),
      min: Math.min(...all),
      max: Math.max(...all),
      dualMed: r2(median(dual)),
      singleMed: r2(median(single)),
      dualGap: r2(median(single) - median(dual)),
      recSpecMed: r2(median(recS)),
      defSpecMed: r2(median(defS)),
    };
  };

  console.log(
    JSON.stringify(
      {
        splitDate,
        holdoutFullRows: holdoutRows.length,
        candidates: {
          v2Control: statsFor("oldR"),
          LA_Fixed: statsFor("fixedR"),
          LA_StrongReg: statsFor("strongR"),
          LA_RoleAware: statsFor("roleR"),
        },
        lowest5StrongReg: [...holdoutRows]
          .sort((a, b) => a.strongR - b.strongR)
          .slice(0, 5),
      },
      null,
      2
    )
  );
}

main();
