import fs from "node:fs";
import path from "node:path";
import {
  buildRobustBaseline,
  CompetitionBaseline,
  PILOT_PRIOR_BASELINE_V2,
  SkillKey,
} from "../lib/baselines-v2";
import { SourceMatchRecord } from "../lib/bulk-import";
import { runCalibrationDiagnosticsV2 } from "../lib/calibration-v2";
import { rateTeamV2 } from "../lib/scoring-v2";
import { isCompleteMatch } from "../lib/season";
import { Position } from "../lib/types";

const MIN_PILOT_MATCHES = 30;
const POSITIONS: Position[] = ["OH", "OPP", "MB", "S", "L"];
const SKILLS: SkillKey[] = [
  "attack",
  "reception",
  "serve",
  "block",
  "setting",
  "dig",
];

function getArg(name: string): string | undefined {
  const idx = process.argv.indexOf(name);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  return undefined;
}

const dataDir =
  getArg("--data") ?? path.resolve(process.cwd(), "..", "volleyrate-data");
const outFile = getArg("--out");
const splitRatio = parseFloat(getArg("--split") ?? "0.7");
const force = process.argv.includes("--force");

if (!fs.existsSync(dataDir)) {
  console.error(`Data directory not found: ${dataDir}`);
  process.exit(1);
}

const files = fs
  .readdirSync(dataDir)
  .filter((f) => f.toLowerCase().endsWith(".json"));
const records: SourceMatchRecord[] = [];
for (const f of files) {
  const parsed = JSON.parse(
    fs.readFileSync(path.join(dataDir, f), "utf8")
  ) as { records?: SourceMatchRecord[] };
  if (Array.isArray(parsed.records)) {
    records.push(...parsed.records);
  }
}

const complete = records
  .filter((r) => isCompleteMatch(r.match))
  .sort((a, b) =>
    (a.matchDate ?? a.importedAt).localeCompare(b.matchDate ?? b.importedAt)
  );

console.log(`Loaded ${records.length} record(s), ${complete.length} complete.`);

if (complete.length < MIN_PILOT_MATCHES && !force) {
  console.error(
    `Refusing to calibrate: found ${complete.length} complete matches (minimum required: ${MIN_PILOT_MATCHES}).\nCollect 30-50 complete real matches first. Do NOT tune priors from small/demo samples.`
  );
  process.exit(1);
}

const splitIdx = Math.max(1, Math.floor(complete.length * splitRatio));
const calibrationSet = complete.slice(0, splitIdx);
const holdoutSet = complete.slice(splitIdx);

console.log(
  `Chronological split: ${calibrationSet.length} calibration / ${holdoutSet.length} holdout.`
);

// Collect per-position, per-skill rates strictly from calibration split
const pools: Record<Position, Record<SkillKey, number[]>> = {} as Record<
  Position,
  Record<SkillKey, number[]>
>;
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

for (const rec of calibrationSet) {
  const rated = [
    ...rateTeamV2(rec.match.home.players, {}, PILOT_PRIOR_BASELINE_V2),
    ...rateTeamV2(rec.match.away.players, {}, PILOT_PRIOR_BASELINE_V2),
  ];
  for (const p of rated) {
    if (!p.isActive || p.effSets < 1) continue;
    for (const key of SKILLS) {
      const s = p.skills[key];
      if (s.observed && !s.neutralized && s.perEffSet !== null) {
        pools[p.position][key].push(s.perEffSet);
      }
    }
  }
}

const newBaseline: CompetitionBaseline = {
  baselineVersion: `v2-empirical-${new Date().toISOString().slice(0, 10)}`,
  competition: "Sultanlar Ligi (Empirical Pilot)",
  calibrated: complete.length >= MIN_PILOT_MATCHES,
  sourceDescription: `Empirical median/scaled-MAD built from ${calibrationSet.length} chronological calibration matches (holdout: ${holdoutSet.length}).`,
  createdAt: new Date().toISOString(),
  minSampleForEmpirical: 20,
  skills: {} as CompetitionBaseline["skills"],
};

for (const pos of POSITIONS) {
  newBaseline.skills[pos] = {} as CompetitionBaseline["skills"][Position];
  for (const key of SKILLS) {
    newBaseline.skills[pos][key] = buildRobustBaseline(
      pools[pos][key],
      PILOT_PRIOR_BASELINE_V2.skills[pos][key],
      20
    );
  }
}

const holdoutReport = runCalibrationDiagnosticsV2(
  holdoutSet.map((r) => r.match),
  newBaseline
);

console.log("\n=== Holdout Diagnostics ===");
console.log(JSON.stringify(holdoutReport, null, 2));

if (outFile) {
  const resolvedOut = path.resolve(outFile);
  if (resolvedOut.startsWith(path.resolve(process.cwd()))) {
    console.error("Refusing to write local baseline inside the public repository.");
    process.exit(1);
  }
  fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });
  fs.writeFileSync(resolvedOut, JSON.stringify(newBaseline, null, 2), "utf8");
  console.log(`\nSaved baseline snapshot -> ${resolvedOut}`);
}
