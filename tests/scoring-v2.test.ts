import test from "node:test";
import assert from "node:assert/strict";
import {
  buildRobustBaseline,
  computeMedian,
  computeScaledMAD,
  PILOT_PRIOR_BASELINE_V2,
} from "../lib/baselines-v2";
import { runCalibrationDiagnosticsV2 } from "../lib/calibration-v2";
import { DEMO_MATCH } from "../lib/demo-data";
import {
  computeExposureV2,
  mapZToRatingV2,
  rateTeamV2,
  selectOverallMvpV2,
} from "../lib/scoring-v2";
import type { MatchData, PlayerRawStats } from "../lib/types";

function makePlayer(overrides: Partial<PlayerRawStats>): PlayerRawStats {
  return {
    id: overrides.id ?? `p-${Math.random().toString(36).slice(2, 8)}`,
    no: overrides.no ?? 1,
    name: overrides.name ?? "Test Player",
    isLibero: overrides.isLibero ?? false,
    sets: overrides.sets ?? ["1", "1", "1", "", ""],
    pts: overrides.pts ?? 0,
    bp: overrides.bp ?? 0,
    bal: overrides.bal ?? 0,
    serveSum: overrides.serveSum ?? 0,
    serveErr: overrides.serveErr ?? 0,
    ace: overrides.ace ?? 0,
    serveEffPct: overrides.serveEffPct ?? 0,
    recSum: overrides.recSum ?? 0,
    recErr: overrides.recErr ?? 0,
    posPct: overrides.posPct ?? 0,
    perfPct: overrides.perfPct ?? 0,
    spikeSum: overrides.spikeSum ?? 0,
    spikeErr: overrides.spikeErr ?? 0,
    spikeBlock: overrides.spikeBlock ?? 0,
    spikePts: overrides.spikePts ?? 0,
    spikeKillPct: overrides.spikeKillPct ?? 0,
    spikeEffPct: overrides.spikeEffPct ?? 0,
    blockPts: overrides.blockPts ?? 0,
    blockTouch: overrides.blockTouch ?? 0,
    dig: overrides.dig,
    assist: overrides.assist,
    detectedFormat: overrides.detectedFormat ?? "A",
  };
}

test("v2.1 Monotonicity: adding positive actions never decreases; adding errors never increases rating", () => {
  const base = makePlayer({
    id: "oh",
    sets: ["1", "1", "1", "1", ""],
    spikeSum: 20,
    spikePts: 10,
    spikeErr: 2,
    spikeBlock: 2,
    serveSum: 12,
    ace: 1,
    serveErr: 1,
    recSum: 15,
    recErr: 1,
    posPct: 50,
    perfPct: 25,
    blockPts: 1,
  });

  const baseR = rateTeamV2([base], { oh: "OH" })[0].exactRating;

  // Adding a kill must improve rating
  const moreKills = rateTeamV2(
    [{ ...base, spikeSum: 21, spikePts: 11 }],
    { oh: "OH" }
  )[0].exactRating;
  assert.ok(moreKills > baseR, "Adding a kill must raise exactRating");

  // Adding an error (even at LOW sample size!) must NEVER improve rating
  const lowSample = makePlayer({
    id: "oh-low",
    sets: ["*", "", "", "", ""], // effSets = 0.5 -> confidence < 1
    spikeSum: 5,
    spikePts: 5,
    spikeErr: 0,
    spikeBlock: 0,
    serveSum: 2,
    ace: 1,
    serveErr: 0,
    recSum: 3,
    recErr: 0,
    posPct: 67,
    perfPct: 33,
    blockPts: 1,
  });
  const lowBase = rateTeamV2([lowSample], { "oh-low": "OH" })[0].exactRating;
  const lowWithErr = rateTeamV2(
    [{ ...lowSample, spikeSum: 6, spikeErr: 1 }],
    { "oh-low": "OH" }
  )[0].exactRating;
  assert.ok(
    lowWithErr <= lowBase,
    `Adding an error at low sample must never improve rating (${lowWithErr} > ${lowBase})`
  );

  // Adding a blocked attack must decrease rating
  const moreBlocked = rateTeamV2(
    [{ ...base, spikeSum: 21, spikeBlock: 3 }],
    { oh: "OH" }
  )[0].exactRating;
  assert.ok(moreBlocked < baseR, "Adding a blocked attack must lower exactRating");

  // Adding a serve error must decrease rating
  const moreServeErr = rateTeamV2(
    [{ ...base, serveSum: 13, serveErr: 2 }],
    { oh: "OH" }
  )[0].exactRating;
  assert.ok(moreServeErr < baseR, "Adding a serve error must lower exactRating");
});

test("v2.2 No-action neutrality: zero attempts yield z = 0 (not bonus/penalty after centering)", () => {
  const zeroAttemptsOH = makePlayer({
    id: "oh-zero",
    sets: ["1", "1", "1", "", ""],
    spikeSum: 0,
    recSum: 0,
    serveSum: 0,
    blockPts: 0,
  });

  const [r] = rateTeamV2([zeroAttemptsOH], { "oh-zero": "OH" });
  assert.equal(r.skills.attack.z, 0);
  assert.equal(r.skills.reception.z, 0);
  assert.equal(r.skills.serve.z, 0);
  assert.equal(r.skills.attack.neutralized, true);
  assert.equal(r.skills.reception.neutralized, true);
  assert.equal(r.skills.serve.neutralized, true);
});

test("v2.3 Missing vs zero: Format A missing assist/dig lowers coverage and flags provisional; Format B observed zero is distinct", () => {
  const setterFormatA = makePlayer({
    id: "s-a",
    sets: ["1", "1", "1", "", ""],
    serveSum: 12,
    ace: 1,
    serveErr: 1,
    blockPts: 1,
    assist: undefined,
    dig: undefined,
    detectedFormat: "A",
  });
  const setterFormatBZero = makePlayer({
    ...setterFormatA,
    id: "s-b0",
    assist: 0,
    dig: 0,
    detectedFormat: "B",
  });

  const [rA, rB] = rateTeamV2([setterFormatA, setterFormatBZero], {
    "s-a": "S",
    "s-b0": "S",
  });

  assert.equal(rA.skills.setting.observed, false);
  assert.equal(rA.skills.dig.observed, false);
  assert.equal(rA.limitedCoverage, true);
  assert.equal(rA.provisional, true);
  assert.ok(rA.coverage < 0.8);

  assert.equal(rB.skills.setting.observed, true);
  assert.equal(rB.skills.dig.observed, true);
  assert.equal(rB.coverage, 1);
  assert.equal(rB.limitedCoverage, false);
  assert.ok(rB.exactRating < rA.exactRating, "Observed zero assist/dig must score lower than missing");
});

test("v2.4 Blocked attacks counted once & Akimova GAL-THY box-score check", () => {
  // Akimova 20 Dec GAL-THY: spikePts=20, spikeErr=3, spikeBlock=5, spikeSum=39
  // Eff% = (20 - 3 - 5) / 39 = 30.77% -> displayed 31%
  const akimova = makePlayer({
    id: "akimova",
    sets: ["1", "1", "1", "1", ""],
    pts: 999, // deliberately huge diagnostic pts/bp/bal must NOT affect v2 score!
    bp: 999,
    bal: 999,
    spikeSum: 39,
    spikePts: 20,
    spikeErr: 3,
    spikeBlock: 5,
    serveSum: 15,
    ace: 2,
    serveErr: 2,
    blockPts: 1,
    blockTouch: 99, // blockTouch coeff = 0 must NOT affect v2 score!
  });
  const akimovaClean = { ...akimova, id: "akimova2", pts: 0, bp: 0, bal: 0, blockTouch: 0 };

  const [r1, r2] = rateTeamV2([akimova, akimovaClean], {
    akimova: "OPP",
    akimova2: "OPP",
  });
  assert.equal(Math.round(r1.diagnostics.attackEffPct ?? 0), 31);
  assert.equal(r1.skills.attack.rawNet, 12, "20 - 3 - 5 = 12 (subtracted once)");
  assert.equal(r1.exactRating, r2.exactRating, "pts/bp/bal and blockTouch=0 must not affect v2 score");
});

test("v2.5 Libero '*' markers count as full participating sets (not 0.35x)", () => {
  // Ayça Aykaç marked '*' in all 3 sets against THY
  const ayca = makePlayer({
    id: "ayca",
    name: "Ayça Aykaç",
    isLibero: true,
    sets: ["*", "*", "*", "", ""],
    recSum: 18,
    recErr: 1,
    posPct: 61,
    perfPct: 33,
  });
  const exp = computeExposureV2(ayca, "L");
  assert.equal(exp.exposureType, "libero_participating_sets");
  assert.equal(exp.participatingSets, 3);
  assert.equal(exp.effSets, 3, "Libero '*' sets must NOT be multiplied by 0.35");

  // Non-libero substitute still uses estimated 0.35 exposure
  const sub = makePlayer({
    id: "sub",
    isLibero: false,
    sets: ["*", "*", "*", "", ""],
    spikeSum: 6,
    spikePts: 2,
  });
  const subExp = computeExposureV2(sub, "OPP");
  assert.equal(subExp.exposureType, "estimated_rotation_sub");
  assert.ok(Math.abs(subExp.effSets - 1.05) < 1e-9);
});

test("v2.6 Low-sample shrinkage toward 6.0 & 3-set vs 5-set comparability at full confidence", () => {
  const perSet = {
    spikePts: 4,
    spikeErr: 1,
    spikeBlock: 0,
    spikeSum: 9,
    ace: 1,
    serveErr: 0,
    serveSum: 4,
    blockPts: 1,
  };
  const threeSet = makePlayer({
    id: "3s",
    sets: ["1", "1", "1", "", ""],
    spikePts: perSet.spikePts * 3,
    spikeErr: perSet.spikeErr * 3,
    spikeBlock: perSet.spikeBlock * 3,
    spikeSum: perSet.spikeSum * 3,
    ace: perSet.ace * 3,
    serveErr: perSet.serveErr * 3,
    serveSum: perSet.serveSum * 3,
    blockPts: perSet.blockPts * 3,
  });
  const fiveSet = makePlayer({
    id: "5s",
    sets: ["1", "1", "1", "1", "1"],
    spikePts: perSet.spikePts * 5,
    spikeErr: perSet.spikeErr * 5,
    spikeBlock: perSet.spikeBlock * 5,
    spikeSum: perSet.spikeSum * 5,
    ace: perSet.ace * 5,
    serveErr: perSet.serveErr * 5,
    serveSum: perSet.serveSum * 5,
    blockPts: perSet.blockPts * 5,
  });
  const oneSet = makePlayer({
    id: "1s",
    sets: ["1", "", "", "", ""],
    spikePts: perSet.spikePts,
    spikeErr: perSet.spikeErr,
    spikeBlock: perSet.spikeBlock,
    spikeSum: perSet.spikeSum,
    ace: perSet.ace,
    serveErr: perSet.serveErr,
    serveSum: perSet.serveSum,
    blockPts: perSet.blockPts,
  });

  const [r3, r5, r1] = rateTeamV2([threeSet, fiveSet, oneSet], {
    "3s": "OPP",
    "5s": "OPP",
    "1s": "OPP",
  });
  assert.ok(
    Math.abs(r3.exactRating - r5.exactRating) < 1e-9,
    "Equal per-set 3-set and 5-set profiles at full confidence must match exactly"
  );
  assert.ok(
    Math.abs(r1.exactRating - 6.0) < Math.abs(r3.exactRating - 6.0),
    "1-set low-sample profile must shrink closer to 6.0 than full-confidence 3-set profile"
  );
});

test("v2.7 Provisional exclusion from overall MVP, deterministic rerating, baseline & mapping helpers", () => {
  const demoRated = [
    ...rateTeamV2(DEMO_MATCH.home.players),
    ...rateTeamV2(DEMO_MATCH.away.players),
  ];

  // Deterministic rerating: bit-identical output
  const demoRatedAgain = [
    ...rateTeamV2(DEMO_MATCH.home.players),
    ...rateTeamV2(DEMO_MATCH.away.players),
  ];
  assert.deepEqual(
    demoRated.map((p) => p.exactRating),
    demoRatedAgain.map((p) => p.exactRating)
  );

  // Pilot baseline must explicitly flag uncalibrated = true
  assert.equal(PILOT_PRIOR_BASELINE_V2.calibrated, false);
  assert.ok(demoRated.every((p) => p.uncalibrated === true));

  // Overall MVP excludes limited-coverage players (Format A S / L)
  const mvp = selectOverallMvpV2(demoRated, false);
  assert.ok(mvp !== null);
  assert.equal(mvp.limitedCoverage, false);

  // Calibration report excludes incomplete single-team match
  const incomplete: MatchData = {
    home: { name: "Solo", players: [makePlayer({ id: "x", pts: 10 })] },
    away: { name: "Missing", players: [] },
  };
  const report = runCalibrationDiagnosticsV2([DEMO_MATCH, incomplete]);
  assert.equal(report.completeMatches, 1);
  assert.equal(report.excludedIncompleteMatches, 1);

  // Mapping properties
  assert.equal(mapZToRatingV2(0), 6);
  assert.ok(mapZToRatingV2(10) <= 10 && mapZToRatingV2(-10) >= 1);

  // Robust baseline helpers
  assert.equal(computeMedian([1, 3, 2]), 2);
  assert.ok(computeScaledMAD([1, 2, 3, 4, 5]) > 0);
  const pooled = buildRobustBaseline([1, 2, 3], { median: 0, scale: 1, sampleCount: 0, source: "prior" }, 20);
  assert.equal(pooled.source, "pooled");
});
