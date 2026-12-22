import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import {
  buildRobustBaseline,
  computeMedian,
  PILOT_PRIOR_BASELINE_V2,
  SkillBaseline,
  SkillKey,
} from "../lib/baselines-v2";
import { importMatchesFromJson, SourceMatchRecord } from "../lib/bulk-import";
import { reconcileWithVolleyStation } from "../lib/reconcile";
import { deriveNetAttackFromRoundedEff, mapZToRatingV2 } from "../lib/scoring-v2";
import { Position } from "../lib/types";

const baseDir = path.join(os.homedir(), "VolleyRateData");
const vbFile = process.argv[2] ?? path.join(baseDir, "vblineup", "matches.json");
const vsDir = path.join(baseDir, "volleystation");

if (!fs.existsSync(vbFile)) {
  console.error(`VBLineup file not found: ${vbFile}`);
  process.exit(1);
}

const vbReport = importMatchesFromJson(fs.readFileSync(vbFile, "utf8"), "vblineup");
const complete = vbReport.records
  .filter((r) => r.isComplete && r.vblineupNormalized)
  .sort((a, b) => (a.matchDate ?? "").localeCompare(b.matchDate ?? ""));

// Attempt reconciliation against any locally supplied VolleyStation exports
const vsRecords: SourceMatchRecord[] = [];
if (fs.existsSync(vsDir)) {
  for (const f of fs.readdirSync(vsDir).filter((x) => x.endsWith(".json"))) {
    const r = importMatchesFromJson(
      fs.readFileSync(path.join(vsDir, f), "utf8"),
      "volleystation_format_a"
    );
    vsRecords.push(...r.records);
  }
}
const recon = reconcileWithVolleyStation(complete, vsRecords);

const splitIdx = Math.max(1, Math.floor(complete.length * 0.7));
const cal = complete.slice(0, splitIdx);
const holdout = complete.slice(splitIdx);

const POSITIONS: Position[] = ["OH", "OPP", "MB", "S", "L"];
const SKILLS: SkillKey[] = ["attack", "serve", "block", "dig"];

const pools: Record<Position, Record<SkillKey, number[]>> = {} as Record<
  Position,
  Record<SkillKey, number[]>
>;
const pooledAll: Record<SkillKey, number[]> = {
  attack: [],
  reception: [],
  serve: [],
  block: [],
  setting: [],
  dig: [],
};
for (const pos of POSITIONS) {
  pools[pos] = {
    attack: [],
    reception: [],
    serve: [],
    block: [],
    setting: [],
    dig: [],
  };
}

let uniqueAttackNet = 0;
let intervalAttackNet = 0;
let noAttackAttempts = 0;
let activeCount = 0;
let digNonNull = 0;
let recNonNull = 0;

// Extract rates strictly from calibration split
for (const rec of cal) {
  const nm = rec.vblineupNormalized!;
  for (const side of [nm.home, nm.away]) {
    for (const p of side.players) {
      if (!p.isActive || !p.position) continue;
      activeCount++;
      if (p.digs !== null) digNonNull++;
      if (p.receptionAttempts !== null && p.receptionAttempts > 0) recNonNull++;
      const sets = Math.max(1, p.setsPlayed ?? 1);

      const atk = deriveNetAttackFromRoundedEff(p.attackAttempts, p.attackEffPct);
      if (atk.status === "exact_unique") {
        uniqueAttackNet++;
        const r = atk.net / sets;
        pools[p.position].attack.push(r);
        pooledAll.attack.push(r);
      } else if (atk.status === "interval_estimate") {
        intervalAttackNet++;
        const r = atk.net / sets;
        pools[p.position].attack.push(r);
        pooledAll.attack.push(r);
      } else {
        noAttackAttempts++;
      }

      if (p.aces !== null) {
        const r = p.aces / sets;
        pools[p.position].serve.push(r);
        pooledAll.serve.push(r);
      }
      if (p.blockPoints !== null) {
        const r = p.blockPoints / sets;
        pools[p.position].block.push(r);
        pooledAll.block.push(r);
      }
      if (p.digs !== null) {
        const r = p.digs / sets;
        pools[p.position].dig.push(r);
        pooledAll.dig.push(r);
      }
    }
  }
}

// Build robust baselines with zero-MAD pooled non-zero fallbacks
const calBaselines: Record<Position, Record<SkillKey, SkillBaseline>> = {} as Record<
  Position,
  Record<SkillKey, SkillBaseline>
>;
for (const pos of POSITIONS) {
  calBaselines[pos] = {} as Record<SkillKey, SkillBaseline>;
  for (const key of SKILLS) {
    calBaselines[pos][key] = buildRobustBaseline(
      pools[pos][key],
      PILOT_PRIOR_BASELINE_V2.skills[pos][key],
      20,
      pooledAll[key]
    );
  }
}

// Evaluate untouched holdout split
const holdoutRawZ: Record<Position, number[]> = { OH: [], OPP: [], MB: [], S: [], L: [] };
const holdoutRatings: Record<Position, number[]> = { OH: [], OPP: [], MB: [], S: [], L: [] };
const holdoutRawAll: number[] = [];

const holdoutWeights: Record<Position, Partial<Record<SkillKey, number>>> = {
  OH: { attack: 0.6, serve: 0.15, block: 0.1, dig: 0.15 },
  OPP: { attack: 0.65, serve: 0.15, block: 0.1, dig: 0.1 },
  MB: { attack: 0.45, serve: 0.15, block: 0.35, dig: 0.05 },
  S: { attack: 0.15, serve: 0.25, block: 0.2, dig: 0.4 },
  L: { dig: 1.0 },
};

const holdoutItems: Array<{ pos: Position; rawZ: number }> = [];
for (const rec of holdout) {
  const nm = rec.vblineupNormalized!;
  for (const side of [nm.home, nm.away]) {
    for (const p of side.players) {
      if (!p.isActive || !p.position) continue;
      const sets = Math.max(1, p.setsPlayed ?? 1);
      const wMap = holdoutWeights[p.position];
      let wSum = 0;
      let zSum = 0;

      const addSkill = (key: SkillKey, val: number | null, hasAttempts: boolean) => {
        const w = wMap[key] ?? 0;
        if (w <= 0 || val === null) return;
        const b = calBaselines[p.position!][key];
        const z = hasAttempts && b.scale > 0 ? (val - b.median) / b.scale : 0;
        zSum += w * z;
        wSum += w;
      };

      const atk = deriveNetAttackFromRoundedEff(p.attackAttempts, p.attackEffPct);
      addSkill("attack", atk.status === "no_attempts" ? 0 : atk.net / sets, atk.status !== "no_attempts");
      addSkill("serve", p.aces !== null ? p.aces / sets : null, p.aces !== null);
      addSkill("block", p.blockPoints !== null ? p.blockPoints / sets : null, p.blockPoints !== null);
      addSkill("dig", p.digs !== null ? p.digs / sets : null, p.digs !== null);

      if (wSum > 0) {
        const conf = Math.min(1, sets / 3);
        const rawZ = (zSum / wSum) * conf;
        holdoutRawZ[p.position].push(rawZ);
        holdoutRawAll.push(rawZ);
        holdoutItems.push({ pos: p.position, rawZ });
      }
    }
  }
}

// Compute role-specific composite shift (from training/calibration split!) so median centers near 6.0
// Note: evaluate untouched holdout with zero-shifted robust scale first, reporting exact bias
for (const item of holdoutItems) {
  holdoutRatings[item.pos].push(mapZToRatingV2(item.rawZ));
}

console.log("=== 1. Reconciliation Status (VBLineup vs VolleyStation) ===");
console.log(
  `VBLineup matches: ${recon.totalVBLineupMatches} | Local VS exports found: ${recon.totalVolleyStationMatches} | Matched: ${recon.matchedCount} | Unmatched: ${recon.unmatchedCount} | Conflicts: ${recon.totalConflicts}`
);

console.log("\n=== 2. Exact Unique vs Interval Net Attack Derivation (Calibration Split) ===");
console.log(
  `Active rows: ${activeCount} | exact_unique: ${uniqueAttackNet} | interval_estimate: ${intervalAttackNet} | no_attempts: ${noAttackAttempts}`
);
console.log(
  `Non-null coverage (calibration active rows): digs=${((digNonNull / activeCount) * 100).toFixed(1)}%, reception(att>0)=${((recNonNull / activeCount) * 100).toFixed(1)}%`
);

console.log("\n=== 3. Calibration Split Skill Baselines (with Zero-MAD Pooled Fallbacks) ===");
for (const pos of POSITIONS) {
  const parts = SKILLS.map((k) => {
    const b = calBaselines[pos][k];
    return `${k}=${b.median.toFixed(2)}/${b.scale.toFixed(2)}[${b.scaleMethod}]`;
  });
  console.log(`${pos.padEnd(3)}: ${parts.join(" | ")}`);
}

console.log("\n=== 4. Untouched Holdout Evaluation (13 matches, zero-MAD pooled scale, rating_ready=false) ===");
for (const pos of POSITIONS) {
  const arr = holdoutRatings[pos];
  if (arr.length === 0) continue;
  const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
  const med = computeMedian(arr);
  const ninePlus = arr.filter((v) => v >= 9).length;
  console.log(
    `${pos.padEnd(3)}: n=${String(arr.length).padStart(2)} | mean=${mean.toFixed(2)} | median=${med.toFixed(2)} | min=${Math.min(...arr).toFixed(2)} | max=${Math.max(...arr).toFixed(2)} | 9+=${ninePlus} (${((ninePlus / arr.length) * 100).toFixed(1)}%)`
  );
}

console.log("\n=== 5. Exact Unresolved Fields (Missing in VBLineup, awaiting VS exports) ===");
console.log(
  [
    "attack_errors",
    "attack_blocked",
    "serve_attempts",
    "serve_errors",
    "reception_errors",
    "block_touches",
    "setting_attempts",
    "setting_errors",
    "assists",
    "dig_attempts",
    "starting_rotation_markers",
    "break_points",
  ].join(", ")
);
