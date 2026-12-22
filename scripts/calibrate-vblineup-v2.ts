import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { computeMedian } from "../lib/baselines-v2";
import { importMatchesFromJson } from "../lib/bulk-import";
import {
  buildDreamTeamVBLineup,
  calibrateVBLineupBaseline,
  rateVBLineupPlayer,
  selectOverallMvpVBLineup,
  VBLINEUP_ALL_SKILLS,
  VBLineupRatedPlayer,
} from "../lib/scoring-vblineup-v2";
import { Position } from "../lib/types";

const root = path.join(os.homedir(), "VolleyRateData", "vblineup");
const matchesFile = path.join(root, "matches.json");
const devIdsFile = path.join(root, "dev-43-ids.json");
const baselineOut = path.join(root, "vblineup-v2-baseline.json");

if (!fs.existsSync(matchesFile) || !fs.existsSync(devIdsFile)) {
  console.error("Missing matches.json or dev-43-ids.json in", root);
  process.exit(1);
}

const report = importMatchesFromJson(fs.readFileSync(matchesFile, "utf8"), "vblineup");
const devIds = new Set<string>(JSON.parse(fs.readFileSync(devIdsFile, "utf8")));

const complete = report.records
  .filter((r) => r.isComplete && r.vblineupNormalized)
  .map((r) => r.vblineupNormalized!);
const incompleteCount = report.records.length - complete.length;

const devMatches = complete.filter((m) => devIds.has(m.matchId));
const holdoutMatches = complete
  .filter((m) => !devIds.has(m.matchId))
  .sort((a, b) => a.matchDate.localeCompare(b.matchDate));

console.log("=== Dataset Split ===");
console.log(
  `Total stored: ${report.records.length} | Complete: ${complete.length} | Incomplete excluded: ${incompleteCount}`
);
console.log(
  `Frozen Dev/Calibration: ${devMatches.length} | Fresh Holdout: ${holdoutMatches.length}`
);

// Calibrate strictly on the frozen 43-match development set
const baseline = calibrateVBLineupBaseline(
  devMatches,
  `vblineup-v2-dev43-${new Date().toISOString().slice(0, 10)}`
);
fs.writeFileSync(baselineOut, JSON.stringify(baseline, null, 2), "utf8");
console.log(`Saved calibrated baseline -> ${baselineOut}`);

const POSITIONS: Position[] = ["OH", "OPP", "MB", "S", "L"];

console.log("\n=== Calibrated Skill Baselines (from frozen 43 dev matches) ===");
for (const pos of POSITIONS) {
  const parts = VBLINEUP_ALL_SKILLS.map((k) => {
    const b = baseline.skills[pos][k];
    return `${k}=${b.median.toFixed(2)}/${b.scale.toFixed(2)}[${b.scaleMethod ?? b.source}]`;
  });
  console.log(
    `${pos.padEnd(3)}: ${parts.join(" | ")} | zShift=${baseline.roleZShift[pos].toFixed(2)} zScale=${baseline.roleZScale[pos].toFixed(2)}`
  );
}

// Evaluate FRESH HOLDOUT
const holdoutByPos: Record<Position, number[]> = { OH: [], OPP: [], MB: [], S: [], L: [] };
const holdoutBySets: Record<number, number[]> = { 3: [], 4: [], 5: [] };
const mvpByPos: Record<Position, number> = { OH: 0, OPP: 0, MB: 0, S: 0, L: 0 };
const dreamCountByPos: Record<Position, number> = { OH: 0, OPP: 0, MB: 0, S: 0, L: 0 };
let holdoutActivePlayers = 0;
let holdoutProvisionalPlayers = 0;
let holdoutLimitedPlayers = 0;
let holdoutNinePlus = 0;
let holdoutUnderFour = 0;
let attackUnique = 0;
let attackInterval = 0;
let allHoldoutRated: VBLineupRatedPlayer[] = [];

for (const m of holdoutMatches) {
  const totalSets = m.homeSets + m.awaySets;
  const rated = [
    ...m.home.players.map((p) => rateVBLineupPlayer(p, baseline)),
    ...m.away.players.map((p) => rateVBLineupPlayer(p, baseline)),
  ];
  allHoldoutRated = rated;

  for (const r of rated) {
    if (!r.isActive || !r.position) continue;
    holdoutActivePlayers++;
    holdoutByPos[r.position].push(r.exactRating);
    if (totalSets === 3 || totalSets === 4 || totalSets === 5) {
      holdoutBySets[totalSets].push(r.exactRating);
    }
    if (r.provisional) holdoutProvisionalPlayers++;
    if (r.limitedCoverage) holdoutLimitedPlayers++;
    if (r.exactRating >= 9) holdoutNinePlus++;
    if (r.exactRating < 4) holdoutUnderFour++;
    if (r.skills.attack.derivation === "exact_unique" && r.skills.attack.hasAttempts) {
      attackUnique++;
    } else if (r.skills.attack.derivation === "interval_estimate") {
      attackInterval++;
    }
  }

  const mvp = selectOverallMvpVBLineup(rated);
  if (mvp && mvp.position) {
    mvpByPos[mvp.position]++;
  }
  const dream = buildDreamTeamVBLineup(rated);
  for (const slot of dream) {
    if (slot.player) dreamCountByPos[slot.position]++;
  }
}

console.log(`\n=== Fresh Holdout Position Distributions (${holdoutMatches.length} matches, ${holdoutActivePlayers} active rows) ===`);
for (const pos of POSITIONS) {
  const arr = holdoutByPos[pos];
  if (arr.length === 0) continue;
  const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
  const med = computeMedian(arr);
  const ninePlus = arr.filter((v) => v >= 9).length;
  const under4 = arr.filter((v) => v < 4).length;
  console.log(
    `${pos.padEnd(3)}: n=${String(arr.length).padStart(3)} | mean=${mean.toFixed(2)} | med=${med.toFixed(2)} | min=${Math.min(...arr).toFixed(2)} | max=${Math.max(...arr).toFixed(2)} | 9+=${ninePlus} (${((ninePlus / arr.length) * 100).toFixed(1)}%) | <4=${under4} (${((under4 / arr.length) * 100).toFixed(1)}%)`
  );
}

console.log("\n=== Match-Length Parity (Holdout) ===");
for (const len of [3, 4, 5]) {
  const arr = holdoutBySets[len];
  if (arr.length === 0) continue;
  const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
  console.log(`${len}-set matches: n_players=${arr.length} | mean=${mean.toFixed(2)} | median=${computeMedian(arr).toFixed(2)}`);
}

console.log("\n=== Tail, Coverage, MVP & Dream Team Summary (Holdout) ===");
console.log(
  `Overall 9+: ${holdoutNinePlus}/${holdoutActivePlayers} (${((holdoutNinePlus / holdoutActivePlayers) * 100).toFixed(1)}%) | <4: ${holdoutUnderFour}/${holdoutActivePlayers} (${((holdoutUnderFour / holdoutActivePlayers) * 100).toFixed(1)}%)`
);
console.log(
  `Limited coverage / Provisional: ${holdoutLimitedPlayers}/${holdoutActivePlayers} (${((holdoutLimitedPlayers / holdoutActivePlayers) * 100).toFixed(1)}%) | All provisional: ${holdoutProvisionalPlayers}`
);
console.log(
  `Attack net derivation (with attempts): exact_unique=${attackUnique}, interval_estimate=${attackInterval}`
);
console.log("Overall MVP share by position (Setters must be 0):", mvpByPos);
console.log("Dream Team slot fill counts (Setter always flagged provisional):", dreamCountByPos);
if (allHoldoutRated.length > 0) {
  const lastMvp = selectOverallMvpVBLineup(allHoldoutRated);
  console.log("Sample last-match MVP:", lastMvp ? `${lastMvp.name} (${lastMvp.position}) ${lastMvp.exactRating.toFixed(2)}` : "none");
}
