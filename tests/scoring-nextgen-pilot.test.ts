import test from "node:test";
import assert from "node:assert/strict";
import {
  extractNextGenRawSkills,
  fitNextGenBaseline,
  NEXTGEN_DEFAULT_WEIGHTS,
  rateNextGenPlayer,
} from "../lib/scoring-nextgen-pilot";
import { VBLineupNormalizedPlayer } from "../lib/vblineup-adapter";

function makePlayer(overrides: Partial<VBLineupNormalizedPlayer>): VBLineupNormalizedPlayer {
  return {
    playerId: "p1",
    name: "Test Player",
    jerseyNumber: 1,
    position: "L",
    sourcePosition: "Libero",
    setsPlayed: 3,
    isActive: true,
    points: 0,
    balanceSource: 0,
    blockPoints: 0,
    aces: 0,
    errorsTotalSource: 0,
    attackKills: 0,
    attackKillPct: null,
    attackAttempts: 0,
    attackEffPct: null,
    attackErrors: null,
    attackBlocked: null,
    serveAttempts: null,
    serveErrors: null,
    receptionAttempts: 18,
    receptionPositivePct: 55,
    receptionPerfectPct: 30,
    receptionErrors: null,
    blockTouches: null,
    settingAttempts: null,
    settingErrors: null,
    assists: null,
    digs: 10,
    digSuccessPct: 70,
    ...overrides,
  };
}

function buildBaseline() {
  const train = [
    { player: makePlayer({ playerId: "l1", position: "L", receptionPositivePct: 50, receptionPerfectPct: 25, digs: 8, digSuccessPct: 65 }) },
    { player: makePlayer({ playerId: "l2", position: "L", receptionPositivePct: 60, receptionPerfectPct: 35, digs: 12, digSuccessPct: 78 }) },
    { player: makePlayer({ playerId: "l3", position: "L", receptionPositivePct: 45, receptionPerfectPct: 20, digs: 6, digSuccessPct: 55 }) },
    { player: makePlayer({ playerId: "l4", position: "L", receptionPositivePct: 55, receptionPerfectPct: 28, digs: 10, digSuccessPct: 70 }) },
    { player: makePlayer({ playerId: "l5", position: "L", receptionPositivePct: 52, receptionPerfectPct: 22, digs: 9, digSuccessPct: 62 }) },
    { player: makePlayer({ playerId: "oh1", position: "OH", attackAttempts: 25, attackEffPct: 25, aces: 1, blockPoints: 1, digs: 6, digSuccessPct: 60 }) },
    { player: makePlayer({ playerId: "oh2", position: "OH", attackAttempts: 35, attackEffPct: 35, aces: 2, blockPoints: 2, digs: 9, digSuccessPct: 72 }) },
    { player: makePlayer({ playerId: "oh3", position: "OH", attackAttempts: 20, attackEffPct: 12, aces: 0, blockPoints: 0, digs: 4, digSuccessPct: 50 }) },
    { player: makePlayer({ playerId: "oh4", position: "OH", attackAttempts: 30, attackEffPct: 28, aces: 1, blockPoints: 1, digs: 7, digSuccessPct: 65 }) },
    { player: makePlayer({ playerId: "oh5", position: "OH", attackAttempts: 28, attackEffPct: 20, aces: 0, blockPoints: 1, digs: 5, digSuccessPct: 58 }) },
  ];
  return fitNextGenBaseline(train, ["2026-10-01"], 5);
}

test("nextgen libero uses mutually exclusive clean_pct outcomes and satisfies monotonicity", () => {
  const base = buildBaseline();
  const p = makePlayer({ playerId: "l-test", position: "L" });
  const highClean = rateNextGenPlayer(p, base, {
    player_id: "l-test",
    match_id: "m1",
    reception_attempts: 20,
    reception_positive_pct: 60,
    reception_perfect_pct: 35,
    reception_clean_pct: 95,
    digs: 12,
    dig_success_pct: 75,
  });
  const lowClean = rateNextGenPlayer(p, base, {
    player_id: "l-test",
    match_id: "m1",
    reception_attempts: 20,
    reception_positive_pct: 60,
    reception_perfect_pct: 35,
    reception_clean_pct: 75, // more reception errors -> MUST lower rating
    digs: 12,
    dig_success_pct: 75,
  });
  assert.equal(highClean.diagnostics.recSource, "libero_clean_pct");
  assert.equal(highClean.diagnostics.recErrorPctUsed, 5);
  assert.equal(lowClean.diagnostics.recErrorPctUsed, 25);
  assert.ok(highClean.exactRating > lowClean.exactRating);
});

test("nextgen quality-first libero rewards dig quality over empty volume", () => {
  const base = buildBaseline();
  const quality = rateNextGenPlayer(
    makePlayer({ playerId: "lq", position: "L", digs: 10, digSuccessPct: 90 }),
    base
  );
  const lowQual = rateNextGenPlayer(
    makePlayer({ playerId: "lv", position: "L", digs: 10, digSuccessPct: 40 }),
    base
  );
  assert.ok(quality.exactRating > lowQual.exactRating);
  assert.equal(NEXTGEN_DEFAULT_WEIGHTS.L.dig_quality, 0.3);
  assert.equal(NEXTGEN_DEFAULT_WEIGHTS.L.dig_workload, 0.1);
});

test("nextgen neutralizes zero attempts cleanly without artificial bonus/penalty", () => {
  const base = buildBaseline();
  const zeroRec = makePlayer({
    playerId: "l-zr",
    position: "L",
    receptionAttempts: 0,
    receptionPositivePct: null,
    receptionPerfectPct: null,
    digs: 0,
    digSuccessPct: null,
  });
  const r = rateNextGenPlayer(zeroRec, base);
  assert.equal(r.skills.reception_quality?.z, 0);
  assert.equal(r.skills.reception_quality?.neutralized, true);
  assert.equal(r.skills.dig_quality?.z, 0);
  assert.equal(r.skills.dig_quality?.neutralized, true);
});

test("nextgen separates missing dig_success_pct from observed zero digs", () => {
  const pMissing = makePlayer({ position: "OH", digs: null, digSuccessPct: null });
  const pZero = makePlayer({ position: "OH", digs: 0, digSuccessPct: null });
  const exM = extractNextGenRawSkills(pMissing);
  const exZ = extractNextGenRawSkills(pZero);
  assert.equal(exM.values.dig_workload, null);
  assert.equal(exZ.values.dig_workload, 0);
});

test("nextgen shrinks low-exposure players toward 6.0 and flags lowExposure", () => {
  const base = buildBaseline();
  const full = rateNextGenPlayer(
    makePlayer({ position: "OH", setsPlayed: 3, attackAttempts: 30, attackEffPct: 48, aces: 3, blockPoints: 3, digs: 10, digSuccessPct: 85 }),
    base
  );
  const cameo = rateNextGenPlayer(
    makePlayer({ position: "OH", setsPlayed: 1, attackAttempts: 10, attackEffPct: 48, aces: 1, blockPoints: 1, digs: 3, digSuccessPct: 85 }),
    base
  );
  assert.equal(full.lowExposure, false);
  assert.equal(cameo.lowExposure, true);
  assert.ok(Math.abs(cameo.exactRating - 6) < Math.abs(full.exactRating - 6));
});

test("nextgen ignores aggregate errors_total_source (no double counting)", () => {
  const base = buildBaseline();
  const a = rateNextGenPlayer(makePlayer({ position: "OH", attackAttempts: 25, attackEffPct: 28, errorsTotalSource: 0 }), base);
  const b = rateNextGenPlayer(makePlayer({ position: "OH", attackAttempts: 25, attackEffPct: 28, errorsTotalSource: 15 }), base);
  assert.equal(a.exactRating, b.exactRating);
});
