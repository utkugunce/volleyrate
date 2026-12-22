import test from "node:test";
import assert from "node:assert/strict";
import {
  buildDreamTeamVBLineup,
  rateVBLineupPlayer,
  selectOverallMvpVBLineup,
  SKILL_Z_CLIP,
  SPARSE_SCALE_FLOORS,
  VBLINEUP_FALLBACK_BASELINE,
} from "../lib/scoring-vblineup-v2";
import type { VBLineupNormalizedPlayer } from "../lib/vblineup-adapter";

function mkPlayer(overrides: Partial<VBLineupNormalizedPlayer>): VBLineupNormalizedPlayer {
  return {
    playerId: overrides.playerId ?? "p1",
    name: overrides.name ?? "Player",
    jerseyNumber: overrides.jerseyNumber ?? 1,
    position: overrides.position === undefined ? "OH" : overrides.position,
    sourcePosition: overrides.sourcePosition ?? "Smaçör",
    setsPlayed: overrides.setsPlayed === undefined ? 3 : overrides.setsPlayed,
    isActive: overrides.isActive ?? (overrides.setsPlayed ?? 3) > 0,
    points: overrides.points ?? 10,
    balanceSource: overrides.balanceSource ?? 5,
    blockPoints: overrides.blockPoints === undefined ? 1 : overrides.blockPoints,
    aces: overrides.aces === undefined ? 1 : overrides.aces,
    errorsTotalSource: overrides.errorsTotalSource ?? 3,
    attackKills: overrides.attackKills === undefined ? 8 : overrides.attackKills,
    attackKillPct: overrides.attackKillPct ?? 40,
    attackAttempts: overrides.attackAttempts === undefined ? 20 : overrides.attackAttempts,
    attackEffPct: overrides.attackEffPct === undefined ? 25 : overrides.attackEffPct,
    attackErrors: null,
    attackBlocked: null,
    serveAttempts: null,
    serveErrors: null,
    receptionAttempts: overrides.receptionAttempts === undefined ? 12 : overrides.receptionAttempts,
    receptionPositivePct: overrides.receptionPositivePct === undefined ? 50 : overrides.receptionPositivePct,
    receptionPerfectPct: overrides.receptionPerfectPct === undefined ? 25 : overrides.receptionPerfectPct,
    receptionErrors: null,
    blockTouches: null,
    settingAttempts: null,
    settingErrors: null,
    assists: null,
    digs: overrides.digs === undefined ? 6 : overrides.digs,
    digSuccessPct: overrides.digSuccessPct ?? 50,
  };
}

test("vblineup-v2 Setter is always provisional/limitedCoverage and excluded from overall MVP", () => {
  const superSetter = mkPlayer({
    playerId: "s1",
    name: "Super Setter",
    position: "S",
    setsPlayed: 3,
    attackAttempts: 5,
    attackKills: 4,
    attackEffPct: 80,
    aces: 5,
    blockPoints: 4,
    digs: 15,
    receptionAttempts: 0,
    receptionPositivePct: null,
    receptionPerfectPct: null,
  });
  const solidOH = mkPlayer({
    playerId: "oh1",
    name: "Solid OH",
    position: "OH",
    setsPlayed: 3,
  });

  const rS = rateVBLineupPlayer(superSetter);
  const rOH = rateVBLineupPlayer(solidOH);

  assert.equal(rS.limitedCoverage, true);
  assert.equal(rS.provisional, true);
  assert.ok(rS.coverage < 0.8);
  assert.ok(rS.provisionalReasons.some((m) => m.includes("Setter")));

  const mvp = selectOverallMvpVBLineup([rS, rOH]);
  assert.equal(mvp?.playerId, "oh1", "Overall MVP must exclude Setter in VBLineup mode");

  const dream = buildDreamTeamVBLineup([rS, rOH]);
  const sSlot = dream.find((d) => d.position === "S");
  assert.equal(sSlot?.provisional, true, "Dream Team Setter slot must be labeled provisional");
});

test("vblineup-v2 clips rare-event sparse ace/block z-scores with minimum dispersion floor", () => {
  const freakServe = mkPlayer({
    playerId: "ace-freak",
    position: "OPP",
    setsPlayed: 3,
    aces: 12, // 4 aces/set outlier
    blockPoints: 9, // 3 blocks/set outlier
    receptionAttempts: 0,
    receptionPositivePct: null,
    receptionPerfectPct: null,
  });

  const r = rateVBLineupPlayer(freakServe);
  assert.ok(r.skills.serve.zClipped <= SKILL_Z_CLIP);
  assert.ok(r.skills.block.zClipped <= SKILL_Z_CLIP);
  assert.ok(SPARSE_SCALE_FLOORS.serve >= 0.25);
  assert.ok(SPARSE_SCALE_FLOORS.block >= 0.35);
});

test("vblineup-v2 neutralizes zero-attempt attack/reception and keeps missing distinct from zero", () => {
  const zeroAtt = mkPlayer({
    playerId: "mb-zero",
    position: "MB",
    setsPlayed: 3,
    attackAttempts: 0,
    attackEffPct: null,
    receptionAttempts: 0,
    receptionPositivePct: null,
    receptionPerfectPct: null,
    aces: 0,
    blockPoints: 0,
    digs: null, // missing dig
  });

  const rMissing = rateVBLineupPlayer(zeroAtt);
  assert.equal(rMissing.skills.attack.neutralized, true);
  assert.equal(rMissing.skills.attack.zClipped, 0);
  assert.equal(rMissing.skills.dig.observed, false);

  const rZeroDig = rateVBLineupPlayer({ ...zeroAtt, digs: 0 });
  assert.equal(rZeroDig.skills.dig.observed, true);
  assert.notEqual(
    rMissing.coverage,
    rZeroDig.coverage,
    "Missing dig must lower coverage vs observed 0 dig"
  );
  assert.equal(rMissing.baselineVersion, VBLINEUP_FALLBACK_BASELINE.baselineVersion);
});

test("vblineup-v2 inactive (0 sets) players return neutral 6.0 and are inactive", () => {
  const dnp = mkPlayer({
    playerId: "dnp",
    setsPlayed: 0,
    isActive: false,
  });
  const r = rateVBLineupPlayer(dnp);
  assert.equal(r.isActive, false);
  assert.equal(r.exactRating, 6.0);
});

test("vblineup-v2 preserves interval uncertainty flag on ambiguous rounded efficiency", () => {
  const ambiguous = mkPlayer({
    playerId: "amb",
    position: "OPP",
    setsPlayed: 5,
    attackAttempts: 200,
    attackEffPct: 30, // both 59 and 60 round to 30%
  });
  const r = rateVBLineupPlayer(ambiguous);
  assert.equal(r.skills.attack.derivation, "interval_estimate");
  assert.deepEqual(r.skills.attack.uncertaintyRange, [59, 60]);
});
