import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import {
  computeMedian,
  computeScaledMAD,
} from "../lib/baselines-v2";
import { importMatchesFromJson } from "../lib/bulk-import";
import { Position } from "../lib/types";

const defaultDir = path.join(os.homedir(), "VolleyRateData", "vblineup");
const dataFile = process.argv[2] ?? path.join(defaultDir, "matches.json");

if (!fs.existsSync(dataFile)) {
  console.error(`File not found: ${dataFile}`);
  process.exit(1);
}

const rawJson = fs.readFileSync(dataFile, "utf8");
const report = importMatchesFromJson(rawJson, "vblineup");

console.log(`=== VBLineup Real-Data Pilot Report ===`);
console.log(`File: ${dataFile}`);
console.log(
  `Total matches: ${report.totalRecords} | Complete (2 teams active): ${report.completeRecords} | Incomplete: ${report.incompleteRecords}`
);

const complete = report.records
  .filter((r) => r.isComplete && r.vblineupNormalized)
  .sort((a, b) => (a.matchDate ?? "").localeCompare(b.matchDate ?? ""));

const splitIdx = Math.max(1, Math.floor(complete.length * 0.7));
const cal = complete.slice(0, splitIdx);
const holdout = complete.slice(splitIdx);
console.log(`Chronological split: ${cal.length} calibration / ${holdout.length} holdout`);

const POSITIONS: Position[] = ["OH", "OPP", "MB", "S", "L"];

let totalPlayers = 0;
let activePlayers = 0;
let unknownPos = 0;
let warningCount = 0;
let errMismatchPlayers = 0;
let posLessThanPerf = 0;
let aggErrPresent = 0;
let digPresent = 0;
let recPresent = 0;

const attackPerSetByPos: Record<Position, number[]> = { OH: [], OPP: [], MB: [], S: [], L: [] };
const killsPerSetByPos: Record<Position, number[]> = { OH: [], OPP: [], MB: [], S: [], L: [] };
const blockPerSetByPos: Record<Position, number[]> = { OH: [], OPP: [], MB: [], S: [], L: [] };
const acePerSetByPos: Record<Position, number[]> = { OH: [], OPP: [], MB: [], S: [], L: [] };
const digPerSetByPos: Record<Position, number[]> = { OH: [], OPP: [], MB: [], S: [], L: [] };
const recPosByPos: Record<Position, number[]> = { OH: [], OPP: [], MB: [], S: [], L: [] };
const recPerfByPos: Record<Position, number[]> = { OH: [], OPP: [], MB: [], S: [], L: [] };
const roleCounts: Record<Position, number> = { OH: 0, OPP: 0, MB: 0, S: 0, L: 0 };

const holdoutScoresByPos: Record<Position, number[]> = { OH: [], OPP: [], MB: [], S: [], L: [] };

const analyzePool = (recs: typeof complete, isCal: boolean) => {
  for (const r of recs) {
    const nm = r.vblineupNormalized!;
    for (const side of [nm.home, nm.away]) {
      for (const p of side.players) {
        totalPlayers++;
        if (!p.isActive) continue;
        activePlayers++;
        if (p.warning) warningCount++;
        if (p.errorsTotalSource !== null) aggErrPresent++;
        if (p.digs !== null) digPresent++;
        if (p.receptionAttempts !== null && p.receptionAttempts > 0) recPresent++;
        if (
          p.receptionAttempts !== null &&
          p.receptionAttempts > 0 &&
          p.receptionPositivePct !== null &&
          p.receptionPerfectPct !== null &&
          p.receptionPositivePct + 0.5 < p.receptionPerfectPct
        ) {
          posLessThanPerf++;
        }
        if (
          p.attackAttempts !== null &&
          p.attackAttempts >= 5 &&
          p.attackKills !== null &&
          p.attackEffPct !== null &&
          p.errorsTotalSource !== null
        ) {
          const calcUsingTotal =
            ((p.attackKills - p.errorsTotalSource) / p.attackAttempts) * 100;
          if (Math.abs(calcUsingTotal - p.attackEffPct) > 3.5) {
            errMismatchPlayers++;
          }
        }
        if (!p.position) {
          unknownPos++;
          continue;
        }
        const sets = Math.max(1, p.setsPlayed ?? 1);
        if (isCal) {
          roleCounts[p.position]++;
          if (p.attackAttempts !== null && p.attackAttempts > 0 && p.attackKills !== null && p.attackEffPct !== null) {
            // Net attack proxy ONLY from source eff% * attempts (no fake err substitution)
            attackPerSetByPos[p.position].push((p.attackEffPct / 100 * p.attackAttempts) / sets);
            killsPerSetByPos[p.position].push(p.attackKills / sets);
          }
          if (p.blockPoints !== null) blockPerSetByPos[p.position].push(p.blockPoints / sets);
          if (p.aces !== null) acePerSetByPos[p.position].push(p.aces / sets);
          if (p.digs !== null) digPerSetByPos[p.position].push(p.digs / sets);
          if (p.receptionAttempts !== null && p.receptionAttempts > 0 && p.receptionPositivePct !== null) {
            recPosByPos[p.position].push(p.receptionPositivePct);
          }
          if (p.receptionAttempts !== null && p.receptionAttempts > 0 && p.receptionPerfectPct !== null) {
            recPerfByPos[p.position].push(p.receptionPerfectPct);
          }
        } else {
          // Holdout empirical coverage-only diagnostic (using calibration medians/MAD)
          const med = (arr: number[]) => computeMedian(arr);
          const mad = (arr: number[]) => Math.max(0.15, computeScaledMAD(arr));
          const zs: number[] = [];
          if (p.attackAttempts !== null && p.attackAttempts > 0 && p.attackEffPct !== null && attackPerSetByPos[p.position].length >= 10) {
            const x = (p.attackEffPct / 100 * p.attackAttempts) / sets;
            zs.push((x - med(attackPerSetByPos[p.position])) / mad(attackPerSetByPos[p.position]));
          }
          if (p.blockPoints !== null && blockPerSetByPos[p.position].length >= 10) {
            zs.push((p.blockPoints / sets - med(blockPerSetByPos[p.position])) / mad(blockPerSetByPos[p.position]));
          }
          if (p.aces !== null && acePerSetByPos[p.position].length >= 10) {
            zs.push((p.aces / sets - med(acePerSetByPos[p.position])) / mad(acePerSetByPos[p.position]));
          }
          if (p.digs !== null && digPerSetByPos[p.position].length >= 10) {
            zs.push((p.digs / sets - med(digPerSetByPos[p.position])) / mad(digPerSetByPos[p.position]));
          }
          if (zs.length > 0) {
            const z = zs.reduce((a, b) => a + b, 0) / zs.length;
            const r = Math.min(10, Math.max(1, 6 + (z >= 0 ? 4 : 5) * Math.tanh(z / 2)));
            holdoutScoresByPos[p.position].push(r);
          }
        }
      }
    }
  }
};

analyzePool(cal, true);
analyzePool(holdout, false);

console.log(`\n=== Field Coverage & Data Quality (all ${complete.length} complete matches) ===`);
console.log(`Total roster rows: ${totalPlayers} | Active (sets_played > 0): ${activePlayers} | Unknown position: ${unknownPos}`);
console.log(`points_components_mismatch warnings: ${warningCount}`);
console.log(`posPct < perfPct anomalies: ${posLessThanPerf}`);
console.log(`attackEff != (kills - errors_total_source)/attempts players: ${errMismatchPlayers} (confirms errors_total_source != attack_errors!)`);
console.log(`Non-null coverage among active rows: errors_total_source=${((aggErrPresent/activePlayers)*100).toFixed(1)}%, digs=${((digPresent/activePlayers)*100).toFixed(1)}%, reception(att>0)=${((recPresent/activePlayers)*100).toFixed(1)}%`);

console.log(`\n=== Calibration Split Empirical Distributions (median / scaled MAD per set) ===`);
for (const pos of POSITIONS) {
  const fmt = (arr: number[]) =>
    arr.length > 0
      ? `${computeMedian(arr).toFixed(2)} / ${computeScaledMAD(arr).toFixed(2)} (n=${arr.length})`
      : "n=0";
  console.log(
    `${pos.padEnd(3)} (n=${String(roleCounts[pos]).padStart(3)}): kills/s=${fmt(killsPerSetByPos[pos])} | blk/s=${fmt(blockPerSetByPos[pos])} | ace/s=${fmt(acePerSetByPos[pos])} | dig/s=${fmt(digPerSetByPos[pos])} | recPos%=${fmt(recPosByPos[pos])} | recPerf%=${fmt(recPerfByPos[pos])}`
  );
}

console.log(`\n=== Holdout Diagnostic Proxy Scores (NOT production ratings; rating_ready=false) ===`);
for (const pos of POSITIONS) {
  const arr = holdoutScoresByPos[pos];
  if (arr.length === 0) {
    console.log(`${pos.padEnd(3)}: n=0`);
    continue;
  }
  const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
  const med = computeMedian(arr);
  const ninePlus = arr.filter((v) => v >= 9).length;
  console.log(
    `${pos.padEnd(3)}: n=${arr.length} mean=${mean.toFixed(2)} median=${med.toFixed(2)} min=${Math.min(...arr).toFixed(2)} max=${Math.max(...arr).toFixed(2)} 9+=${ninePlus} (${((ninePlus / arr.length) * 100).toFixed(1)}%)`
  );
}
