/**
 * Offline Libero-only refinement & validation script.
 * Compares:
 *   - Control: current production VBLineup v2
 *   - L-A: 50% rec_q / 10% rec_w / 30% dig_q / 10% dig_w
 *   - L-B: 55% rec_q / 5% rec_w / 35% dig_q / 5% dig_w
 *
 * Uses untouched chronological holdout (splitDate = 2026-11-22, 94th match excluded from training).
 * Does NOT modify production ratings, baselines, or OH/OPP/MB.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  fitNextGenBaseline,
  LiberoProfileEnrichmentRow,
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

function main() {
  const rawMatches = JSON.parse(
    fs.readFileSync(path.join(DATA_DIR, "matches.json"), "utf-8")
  ) as VBLineupMatchRaw[];
  const v2Base = JSON.parse(
    fs.readFileSync(path.join(DATA_DIR, "vblineup-v2-baseline.json"), "utf-8")
  ) as VBLineupBaseline;
  const libFile = JSON.parse(
    fs.readFileSync(path.join(DATA_DIR, "libero_profiles.json"), "utf-8")
  ) as {
    expected_libero_match_rows: number;
    matched_libero_match_rows: number;
    clean_pct_present_rows: number;
    rows: Record<string, LiberoProfileEnrichmentRow>;
  };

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

  const wA = { reception_quality: 0.5, reception_workload: 0.1, dig_quality: 0.3, dig_workload: 0.1 };
  const wB = { reception_quality: 0.55, reception_workload: 0.05, dig_quality: 0.35, dig_workload: 0.05 };

  const baseA = fitNextGenBaseline(trainItems, trainDates, trainMatches.length, { L: wA }, "lib-only-50-10-30-10");
  const baseB = fitNextGenBaseline(trainItems, trainDates, trainMatches.length, { L: wB }, "lib-only-55-5-35-5");

  type LibRow = {
    matchDate: string;
    matchId: string;
    name: string;
    team: string;
    sets: number;
    recAtt: number;
    digs: number;
    cleanPct: number | null;
    digPct: number | null;
    isDual: boolean;
    oldR: number;
    aR: number;
    bR: number;
    covA: number;
    lowExp: boolean;
  };

  const holdoutRows: LibRow[] = [];
  let missingCleanZeroRec = 0;
  let missingCleanNonZeroRec = 0;
  let missingDigPct = 0;

  for (const m of holdoutMatches) {
    for (const side of [m.home, m.away]) {
      const activeLibs = side.players.filter((p) => p.position === "L" && p.isActive).length;
      for (const p of side.players) {
        if (!p.isActive || p.position !== "L") continue;
        const lr = libFile.rows[`${p.playerId}::${m.matchId}`] ?? null;
        if ((p.receptionAttempts ?? 0) === 0 && lr?.reception_clean_pct === null) missingCleanZeroRec += 1;
        if ((p.receptionAttempts ?? 0) > 0 && lr?.reception_clean_pct === null) missingCleanNonZeroRec += 1;
        if (p.digSuccessPct === null && (p.digs ?? 0) > 0) missingDigPct += 1;

        const oldR = rateVBLineupPlayer(p, v2Base).exactRating;
        const ra = rateNextGenPlayer(p, baseA, lr, wA);
        const rb = rateNextGenPlayer(p, baseB, lr, wB);
        holdoutRows.push({
          matchDate: m.matchDate,
          matchId: m.matchId,
          name: p.name,
          team: side.name,
          sets: p.setsPlayed ?? 0,
          recAtt: p.receptionAttempts ?? 0,
          digs: p.digs ?? 0,
          cleanPct: lr?.reception_clean_pct ?? null,
          digPct: lr?.dig_success_pct ?? p.digSuccessPct ?? null,
          isDual: activeLibs >= 2,
          oldR: r2(oldR),
          aR: r2(ra.exactRating),
          bR: r2(rb.exactRating),
          covA: r2(ra.coverage),
          lowExp: ra.lowExposure,
        });
      }
    }
  }

  const summarise = (list: LibRow[], key: "oldR" | "aR" | "bR") => {
    const vals = list.map((x) => x[key]);
    return {
      n: vals.length,
      median: r2(median(vals)),
      pct9Plus: vals.length ? r2((vals.filter((v) => v >= 9).length / vals.length) * 100) : 0,
      pctLe3: vals.length ? r2((vals.filter((v) => v <= 3).length / vals.length) * 100) : 0,
      min: vals.length ? Math.min(...vals) : 0,
      max: vals.length ? Math.max(...vals) : 0,
    };
  };

  const fullHoldout = holdoutRows.filter((r) => !r.lowExp);
  const lowHoldout = holdoutRows.filter((r) => r.lowExp);
  const lowestA = [...fullHoldout].sort((x, y) => x.aR - y.aR).slice(0, 6);

  // Dual-libero specialization: reception-heavy (recAtt >= 10 && digs <= 8) vs dig-heavy (digs >= 10 && recAtt <= 8)
  const recSpec = fullHoldout.filter((r) => r.recAtt >= 10 && r.digs <= 8);
  const digSpec = fullHoldout.filter((r) => r.digs >= 10 && r.recAtt <= 8);

  const report = {
    splitDate,
    trainMatches: trainMatches.length,
    holdoutMatches: holdoutMatches.length,
    matchedCoverage: `${libFile.matched_libero_match_rows}/${libFile.expected_libero_match_rows}`,
    genuineMissing: {
      missingCleanZeroRec,
      missingCleanNonZeroRec,
      missingDigPctWhenDigsPositive: missingDigPct,
    },
    holdoutAllActive: {
      old: summarise(holdoutRows, "oldR"),
      LA_50_10_30_10: summarise(holdoutRows, "aR"),
      LB_55_5_35_5: summarise(holdoutRows, "bR"),
    },
    holdoutFullExposure: {
      old: summarise(fullHoldout, "oldR"),
      LA_50_10_30_10: summarise(fullHoldout, "aR"),
      LB_55_5_35_5: summarise(fullHoldout, "bR"),
    },
    holdoutLowExposure: {
      n: lowHoldout.length,
      oldMed: r2(median(lowHoldout.map((r) => r.oldR))),
      aMed: r2(median(lowHoldout.map((r) => r.aR))),
      bMed: r2(median(lowHoldout.map((r) => r.bR))),
    },
    specializationFairness: {
      recSpecialist: {
        n: recSpec.length,
        oldMed: r2(median(recSpec.map((r) => r.oldR))),
        aMed: r2(median(recSpec.map((r) => r.aR))),
        bMed: r2(median(recSpec.map((r) => r.bR))),
      },
      digSpecialist: {
        n: digSpec.length,
        oldMed: r2(median(digSpec.map((r) => r.oldR))),
        aMed: r2(median(digSpec.map((r) => r.aR))),
        bMed: r2(median(digSpec.map((r) => r.bR))),
      },
    },
    lowestTailLA: lowestA.map((r) => ({
      date: r.matchDate,
      name: r.name,
      team: r.team,
      sets: r.sets,
      recAtt: r.recAtt,
      cleanPct: r.cleanPct,
      digs: r.digs,
      digPct: r.digPct,
      dual: r.isDual,
      oldR: r.oldR,
      aR: r.aR,
      bR: r.bR,
    })),
  };

  console.log(JSON.stringify(report, null, 2));
}

main();
