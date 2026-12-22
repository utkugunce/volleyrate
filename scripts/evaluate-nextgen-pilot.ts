/**
 * Offline evaluation script for VolleyRate Next-Generation Rating Pilot (L, OH, OPP, MB)
 * vs current frozen production v2 + frozen Setter v1.
 *
 * Reads ONLY external local data in %USERPROFILE%/VolleyRateData/vblineup/.
 * Keeps 94th Eczacıbaşı-THY match strictly OUT of training (fresh out-of-sample check).
 * Writes summary JSON to %USERPROFILE%/VolleyRateData/vblineup/nextgen_eval_summary.json.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  fitNextGenBaseline,
  LiberoProfileEnrichmentRow,
  NEXTGEN_DEFAULT_WEIGHTS,
  rateNextGenPlayer,
} from "../lib/scoring-nextgen-pilot";
import {
  buildCausalPreMatchContext,
} from "../lib/scoring-setter-v1-context";
import {
  ratePlayerUnified,
  SetterEnrichmentFile,
  SetterFrozenBaselineBundle,
} from "../lib/rating-router";
import { VBLineupBaseline } from "../lib/scoring-vblineup-v2";
import {
  normalizeVBLineupMatch,
  VBLineupMatchRaw,
  VBLineupNormalizedMatch,
} from "../lib/vblineup-adapter";
import { Position } from "../lib/types";

const DATA_DIR = path.join(os.homedir(), "VolleyRateData", "vblineup");
const MATCH_94_ID =
  "vblineup:eczacibasi-istanbul-vs-turk-hava-yollari-istanbul-2026-12-22";

function median(vals: number[]): number {
  if (!vals.length) return 0;
  const s = [...vals].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function spearman(a: number[], b: number[]): number {
  if (a.length < 3 || a.length !== b.length) return 0;
  const rank = (arr: number[]) => {
    const idx = arr.map((v, i) => ({ v, i })).sort((x, y) => x.v - y.v);
    const out = new Array<number>(arr.length);
    for (let i = 0; i < idx.length; i += 1) out[idx[i].i] = i + 1;
    return out;
  };
  const ra = rank(a);
  const rb = rank(b);
  const n = a.length;
  let d2 = 0;
  for (let i = 0; i < n; i += 1) d2 += (ra[i] - rb[i]) ** 2;
  return Math.round((1 - (6 * d2) / (n * (n * n - 1))) * 1000) / 1000;
}

function corr(a: number[], b: number[]): number {
  if (a.length < 3 || a.length !== b.length) return 0;
  const ma = a.reduce((s, x) => s + x, 0) / a.length;
  const mb = b.reduce((s, x) => s + x, 0) / b.length;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < a.length; i += 1) {
    num += (a[i] - ma) * (b[i] - mb);
    da += (a[i] - ma) ** 2;
    db += (b[i] - mb) ** 2;
  }
  return da > 0 && db > 0 ? Math.round((num / Math.sqrt(da * db)) * 1000) / 1000 : 0;
}

function main() {
  const rawMatches = JSON.parse(
    fs.readFileSync(path.join(DATA_DIR, "matches.json"), "utf-8")
  ) as VBLineupMatchRaw[];
  const v2Baseline = JSON.parse(
    fs.readFileSync(path.join(DATA_DIR, "vblineup-v2-baseline.json"), "utf-8")
  ) as VBLineupBaseline;
  const setterEnrichment = JSON.parse(
    fs.readFileSync(path.join(DATA_DIR, "setter_profiles.json"), "utf-8")
  ) as SetterEnrichmentFile;
  const setterBaseline = JSON.parse(
    fs.readFileSync(path.join(DATA_DIR, "setter-v1-baseline.json"), "utf-8")
  ) as SetterFrozenBaselineBundle;
  const dev43Ids = new Set<string>(
    JSON.parse(fs.readFileSync(path.join(DATA_DIR, "dev-43-ids.json"), "utf-8"))
  );

  const liberoPath = path.join(DATA_DIR, "libero_profiles.json");
  const liberoRows: Record<string, LiberoProfileEnrichmentRow> = fs.existsSync(liberoPath)
    ? JSON.parse(fs.readFileSync(liberoPath, "utf-8")).rows
    : {};

  const matches: VBLineupNormalizedMatch[] = rawMatches
    .map(normalizeVBLineupMatch)
    .sort((a, b) => a.matchDate.localeCompare(b.matchDate) || a.matchId.localeCompare(b.matchId));

  // Strict date-level split: keep MATCH_94 strictly out of training
  const allDates = Array.from(new Set(matches.map((m) => m.matchDate))).sort();
  const splitDate = allDates[Math.floor(allDates.length * 0.58)]; // ~early-mid season
  const trainMatches = matches.filter((m) => m.matchDate < splitDate && m.matchId !== MATCH_94_ID);
  const holdoutMatches = matches.filter((m) => m.matchDate >= splitDate && m.matchId !== MATCH_94_ID);
  const freshMatch94 = matches.filter((m) => m.matchId === MATCH_94_ID);

  const overlapWithDev43 = holdoutMatches.filter((m) => dev43Ids.has(m.matchId)).length;
  const preCtx = buildCausalPreMatchContext(matches);

  const trainItems = trainMatches.flatMap((m) =>
    [m.home, m.away].flatMap((t) =>
      t.players
        .filter((p) => p.isActive && p.position && p.position !== "S")
        .map((p) => ({
          player: p,
          libRow: liberoRows[`${p.playerId}::${m.matchId}`] ?? null,
        }))
    )
  );

  const trainDates = Array.from(new Set(trainMatches.map((m) => m.matchDate))).sort();
  const ngBase = fitNextGenBaseline(
    trainItems,
    trainDates,
    trainMatches.length,
    NEXTGEN_DEFAULT_WEIGHTS,
    `nextgen-pilot-train${trainMatches.length}-${splitDate}`
  );

  // Also test alternative Libero weightings: current-like (rec 60 / dig-vol 40), quality-heavy (rec 55/5, dig 35/5), balanced (50/10/30/10)
  const libAltQuality = {
    L: { reception_quality: 0.55, reception_workload: 0.05, dig_quality: 0.35, dig_workload: 0.05 },
  };
  const ngBaseAlt = fitNextGenBaseline(trainItems, trainDates, trainMatches.length, libAltQuality, "libero-55-5-35-5");

  type Row = {
    matchId: string;
    matchDate: string;
    setsInMatch: number;
    playerId: string;
    name: string;
    team: string;
    pos: Position;
    setsPlayed: number;
    digs: number;
    recAtt: number;
    oldRating: number;
    ngRating: number;
    ngAltRating: number;
    ngCov: number;
    ngLowExp: boolean;
    split: "train" | "holdout" | "fresh94";
    isDualLib: boolean;
    oldLimited: boolean;
  };

  const rows: Row[] = [];
  for (const m of matches) {
    const split: Row["split"] =
      m.matchId === MATCH_94_ID ? "fresh94" : m.matchDate < splitDate ? "train" : "holdout";
    const setsInMatch = m.homeSets + m.awaySets;
    for (const side of [m.home, m.away]) {
      const activeLibs = side.players.filter((p) => p.position === "L" && p.isActive).length;
      for (const p of side.players) {
        if (!p.isActive || !p.position) continue;
        const oldR = ratePlayerUnified({
          player: p,
          matchId: m.matchId,
          teamName: side.name,
          v2Baseline,
          preCtx,
          setterEnrichment,
          setterBaseline,
        });
        const libRow = liberoRows[`${p.playerId}::${m.matchId}`] ?? null;
        const ngR = p.position === "S" ? null : rateNextGenPlayer(p, ngBase, libRow);
        const ngAltR = p.position === "L" ? rateNextGenPlayer(p, ngBaseAlt, libRow, libAltQuality.L) : ngR;
        rows.push({
          matchId: m.matchId,
          matchDate: m.matchDate,
          setsInMatch,
          playerId: p.playerId,
          name: p.name,
          team: side.name,
          pos: p.position,
          setsPlayed: p.setsPlayed ?? 0,
          digs: p.digs ?? 0,
          recAtt: p.receptionAttempts ?? 0,
          oldRating: oldR.exactRating,
          ngRating: ngR ? ngR.exactRating : oldR.exactRating,
          ngAltRating: ngAltR ? ngAltR.exactRating : oldR.exactRating,
          ngCov: ngR ? ngR.coverage : oldR.coverage,
          ngLowExp: ngR ? ngR.lowExposure : Boolean(oldR.lowExposure),
          split,
          isDualLib: activeLibs >= 2,
          oldLimited: oldR.limitedCoverage,
        });
      }
    }
  }

  const holdoutRows = rows.filter((r) => r.split === "holdout" || r.split === "fresh94");
  const posSummary: Record<string, unknown> = {};
  for (const pos of ["L", "OH", "OPP", "MB", "S"] as Position[]) {
    const pr = holdoutRows.filter((r) => r.pos === pos && !r.ngLowExp);
    const oldVals = pr.map((r) => r.oldRating);
    const ngVals = pr.map((r) => r.ngRating);
    const set3 = pr.filter((r) => r.setsInMatch === 3).map((r) => r.ngRating);
    const set5 = pr.filter((r) => r.setsInMatch === 5).map((r) => r.ngRating);
    posSummary[pos] = {
      n: pr.length,
      oldMedian: Math.round(median(oldVals) * 100) / 100,
      ngMedian: Math.round(median(ngVals) * 100) / 100,
      oldPct9Plus: pr.length ? Math.round((oldVals.filter((v) => v >= 9).length / pr.length) * 1000) / 10 : 0,
      ngPct9Plus: pr.length ? Math.round((ngVals.filter((v) => v >= 9).length / pr.length) * 1000) / 10 : 0,
      oldPctLe3: pr.length ? Math.round((oldVals.filter((v) => v <= 3).length / pr.length) * 1000) / 10 : 0,
      ngPctLe3: pr.length ? Math.round((ngVals.filter((v) => v <= 3).length / pr.length) * 1000) / 10 : 0,
      spearmanOldVsNg: spearman(oldVals, ngVals),
      set3Median: Math.round(median(set3) * 100) / 100,
      set5Median: Math.round(median(set5) * 100) / 100,
      corrDigVolOld: corr(oldVals, pr.map((r) => r.digs / Math.max(1, r.setsPlayed))),
      corrDigVolNg: corr(ngVals, pr.map((r) => r.digs / Math.max(1, r.setsPlayed))),
    };
  }

  // Dual-libero vs single-libero holdout check
  const libH = holdoutRows.filter((r) => r.pos === "L" && !r.ngLowExp);
  const dualLibStats = {
    dualN: libH.filter((r) => r.isDualLib).length,
    dualOldMed: Math.round(median(libH.filter((r) => r.isDualLib).map((r) => r.oldRating)) * 100) / 100,
    dualNgMed: Math.round(median(libH.filter((r) => r.isDualLib).map((r) => r.ngRating)) * 100) / 100,
    singleN: libH.filter((r) => !r.isDualLib).length,
    singleOldMed: Math.round(median(libH.filter((r) => !r.isDualLib).map((r) => r.oldRating)) * 100) / 100,
    singleNgMed: Math.round(median(libH.filter((r) => !r.isDualLib).map((r) => r.ngRating)) * 100) / 100,
    altQuality55_35Med: Math.round(median(libH.map((r) => r.ngAltRating)) * 100) / 100,
  };

  // MVP simulation across all 5 positions on holdout + fresh94
  const mvpCountsOld: Record<string, number> = {};
  const mvpCountsNg: Record<string, number> = {};
  for (const m of [...holdoutMatches, ...freshMatch94]) {
    const mRows = rows.filter((r) => r.matchId === m.matchId && !r.oldLimited);
    if (mRows.length === 0) continue;
    const oldBest = [...mRows].sort((a, b) => b.oldRating - a.oldRating)[0];
    const ngBest = [...mRows].sort((a, b) => b.ngRating - a.ngRating)[0];
    mvpCountsOld[oldBest.pos] = (mvpCountsOld[oldBest.pos] ?? 0) + 1;
    mvpCountsNg[ngBest.pos] = (mvpCountsNg[ngBest.pos] ?? 0) + 1;
  }

  // Named player side-by-side season averages (all 94 matches)
  const targetNames = [
    "Gizem Örge",
    "Simge Aköz",
    "Ayça Aykaç",
    "Tuna Aybuke Ozel",
    "Tuna Aybüke Özel",
    "Melissa Vargas",
    "Arina Fedorovtseva",
    "Marina Markova",
    "Eda Erdem",
    "Alessia Orro",
  ];
  const byPlayer = new Map<string, Row[]>();
  for (const r of rows) {
    const list = byPlayer.get(r.name) ?? [];
    list.push(r);
    byPlayer.set(r.name, list);
  }
  const namedComparisons: Array<Record<string, unknown>> = [];
  for (const [name, list] of byPlayer.entries()) {
    if (targetNames.some((t) => name.toLowerCase().includes(t.toLowerCase().split(" ")[0]) && name.toLowerCase().includes(t.toLowerCase().split(" ").slice(-1)[0]))) {
      namedComparisons.push({
        name,
        pos: list[0].pos,
        team: list[0].team,
        matches: list.length,
        oldAvg: Math.round((list.reduce((s, r) => s + r.oldRating, 0) / list.length) * 100) / 100,
        ngAvg: Math.round((list.reduce((s, r) => s + r.ngRating, 0) / list.length) * 100) / 100,
        ngAltAvg: Math.round((list.reduce((s, r) => s + r.ngAltRating, 0) / list.length) * 100) / 100,
        delta: Math.round(((list.reduce((s, r) => s + (r.ngRating - r.oldRating), 0) / list.length)) * 100) / 100,
      });
    }
  }

  const out = {
    splitDate,
    trainMatches: trainMatches.length,
    holdoutMatches: holdoutMatches.length,
    fresh94Matches: freshMatch94.length,
    overlapHoldoutWithDev43: overlapWithDev43,
    liberoEnrichedRows: Object.keys(liberoRows).length,
    posSummary,
    dualLibStats,
    mvpCountsOld,
    mvpCountsNg,
    namedComparisons: namedComparisons.sort((a, b) => (b.ngAvg as number) - (a.ngAvg as number)),
  };

  const outPath = path.join(DATA_DIR, "nextgen_eval_summary.json");
  fs.writeFileSync(outPath, JSON.stringify(out, null, 2), "utf-8");
  console.log(JSON.stringify(out, null, 2));
}

main();
