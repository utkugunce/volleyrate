import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { computeMedian } from "../lib/baselines-v2";
import { importMatchesFromJson } from "../lib/bulk-import";
import {
  rateVBLineupPlayer,
  VBLineupBaseline,
  VBLineupRatedPlayer,
} from "../lib/scoring-vblineup-v2";

const root = path.join(os.homedir(), "VolleyRateData", "vblineup");
const matchesFile = path.join(root, "matches.json");
const devIdsFile = path.join(root, "dev-43-ids.json");
const baselineFile = path.join(root, "vblineup-v2-baseline.json");

const report = importMatchesFromJson(fs.readFileSync(matchesFile, "utf8"), "vblineup");
const devIds = new Set<string>(JSON.parse(fs.readFileSync(devIdsFile, "utf8")));
const baseline = JSON.parse(fs.readFileSync(baselineFile, "utf8")) as VBLineupBaseline;

const complete = report.records
  .filter((r) => r.isComplete && r.vblineupNormalized)
  .map((r) => r.vblineupNormalized!);

const devMatches = complete.filter((m) => devIds.has(m.matchId));
const holdoutMatches = complete.filter((m) => !devIds.has(m.matchId));

// 1. Disjointness & chronological overlap check
const devSet = new Set(devMatches.map((m) => m.matchId));
const holdoutSet = new Set(holdoutMatches.map((m) => m.matchId));
const intersection = [...devSet].filter((id) => holdoutSet.has(id));

const dateRange = (arr: typeof devMatches) => {
  const dates = arr.map((m) => m.matchDate).sort();
  return { min: dates[0] ?? "n/a", max: dates[dates.length - 1] ?? "n/a" };
};
const devRange = dateRange(devMatches);
const holdoutRange = dateRange(holdoutMatches);
const hasChronologicalOverlap = holdoutRange.min <= devRange.max;
const overlapCount = holdoutMatches.filter((m) => m.matchDate <= devRange.max).length;

console.log("=== 1. Split Disjointness & Date Range Audit ===");
console.log(`Dev count: ${devMatches.length} | Holdout count: ${holdoutMatches.length}`);
console.log(`Intersection (duplicates): ${intersection.length}`);
console.log(`Dev date range:     ${devRange.min} -> ${devRange.max}`);
console.log(`Holdout date range: ${holdoutRange.min} -> ${holdoutRange.max}`);
console.log(`Chronological overlap: ${hasChronologicalOverlap ? `YES (${overlapCount} holdout matches <= dev max date)` : "NO (strictly chronological)"}`);

// 2. Libero cohort investigation (holdout ONLY, no retuning)
interface LibRow {
  rated: VBLineupRatedPlayer;
  sets: number;
  recAtt: number;
  digs: number | null;
  posPct: number | null;
  perfPct: number | null;
  coverage: number;
}

const allLibs: LibRow[] = [];
for (const m of holdoutMatches) {
  for (const side of [m.home, m.away]) {
    for (const p of side.players) {
      if (!p.isActive || p.position !== "L") continue;
      const r = rateVBLineupPlayer(p, baseline);
      allLibs.push({
        rated: r,
        sets: p.setsPlayed ?? 0,
        recAtt: p.receptionAttempts ?? 0,
        digs: p.digs,
        posPct: p.receptionPositivePct,
        perfPct: p.receptionPerfectPct,
        coverage: r.coverage,
      });
    }
  }
}

const starters = allLibs.filter((x) => x.sets >= 3 || x.recAtt >= 10);
const backups = allLibs.filter((x) => !(x.sets >= 3 || x.recAtt >= 10));

const summarize = (label: string, rows: LibRow[]) => {
  if (rows.length === 0) {
    console.log(`${label}: n=0`);
    return;
  }
  const ratings = rows.map((x) => x.rated.exactRating);
  const sets = rows.map((x) => x.sets);
  const recs = rows.map((x) => x.recAtt);
  const digs = rows.filter((x) => x.digs !== null).map((x) => x.digs!);
  const missingDig = rows.filter((x) => x.digs === null).length;
  const zeroRec = rows.filter((x) => x.recAtt === 0).length;
  const meanCov = rows.reduce((a, b) => a + b.coverage, 0) / rows.length;
  const under4 = ratings.filter((v) => v < 4).length;
  const meanR = ratings.reduce((a, b) => a + b, 0) / ratings.length;
  const medR = computeMedian(ratings);
  console.log(`\n[${label}] n=${rows.length}`);
  console.log(`  Rating: mean=${meanR.toFixed(2)} | med=${medR.toFixed(2)} | min=${Math.min(...ratings).toFixed(2)} | max=${Math.max(...ratings).toFixed(2)} | <4=${under4} (${((under4/rows.length)*100).toFixed(1)}%)`);
  console.log(`  Coverage: mean=${(meanCov*100).toFixed(1)}% | missing_dig=${missingDig} | zero_rec_att=${zeroRec}`);
  console.log(`  Sets played: mean=${(sets.reduce((a,b)=>a+b,0)/sets.length).toFixed(2)} | med=${computeMedian(sets).toFixed(1)} | min=${Math.min(...sets)} | max=${Math.max(...sets)}`);
  console.log(`  Reception att: mean=${(recs.reduce((a,b)=>a+b,0)/recs.length).toFixed(1)} | med=${computeMedian(recs).toFixed(1)} | min=${Math.min(...recs)} | max=${Math.max(...recs)}`);
  console.log(`  Digs (non-null n=${digs.length}): mean=${digs.length ? (digs.reduce((a,b)=>a+b,0)/digs.length).toFixed(1) : "n/a"} | med=${digs.length ? computeMedian(digs).toFixed(1) : "n/a"}`);
};

console.log("\n=== 2. Holdout Libero Cohort Investigation (NO retuning) ===");
summarize("ALL LIBEROS (Holdout)", allLibs);
summarize("STARTERS / HIGH-PARTICIPATION (sets>=3 or rec>=10)", starters);
summarize("BACKUPS / LOW-PARTICIPATION (sets<3 and rec<10)", backups);
