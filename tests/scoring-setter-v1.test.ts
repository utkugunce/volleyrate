import assert from "node:assert/strict";
import test from "node:test";
import { ratePlayerUnified, UnifiedRatedPlayer } from "../lib/rating-router";
import {
  estimateAssistAttemptInterval,
  fitSetterV1Baseline,
  rateSetterV1,
  SETTER_V1_FALLBACK_BASELINE,
  SetterProfileMatchRow,
} from "../lib/scoring-setter-v1";
import { VBLINEUP_FALLBACK_BASELINE } from "../lib/scoring-vblineup-v2";
import { VBLineupNormalizedPlayer } from "../lib/vblineup-adapter";

function makeSetter(
  overrides: Partial<VBLineupNormalizedPlayer> = {}
): VBLineupNormalizedPlayer {
  return {
    playerId: "test-setter",
    name: "Test Setter",
    jerseyNumber: 3,
    position: "S",
    sourcePosition: "Pasör",
    setsPlayed: 4,
    isActive: true,
    points: 4,
    balanceSource: 2,
    blockPoints: 1,
    aces: 1,
    errorsTotalSource: 1,
    attackKills: 2,
    attackKillPct: 50,
    attackAttempts: 4,
    attackEffPct: 25,
    attackErrors: null,
    attackBlocked: null,
    serveAttempts: null,
    serveErrors: null,
    receptionAttempts: 0,
    receptionPositivePct: null,
    receptionPerfectPct: null,
    receptionErrors: null,
    blockTouches: null,
    settingAttempts: null,
    settingErrors: null,
    assists: null,
    digs: 8,
    digSuccessPct: 60,
    ...overrides,
  };
}

function makeEnrichment(
  overrides: Partial<SetterProfileMatchRow> = {}
): SetterProfileMatchRow {
  return {
    player_id: "test-setter",
    match_id: "vblineup:m1",
    source_url: "https://vblineup.com/tr/women-sultanlar2027/matches/m1-2026-10-04",
    profile_url: "https://vblineup.com/tr/women-sultanlar2027/players/test-setter",
    fetched_at: "2026-12-22T00:00:00Z",
    sets_played: 4,
    assists: 40,
    assist_pct: 48.0,
    setting_errors: 0,
    setting_attempts: null,
    digs: 8,
    dig_success_pct: 60,
    ...overrides,
  };
}

test("setter-v1 monotonicity: higher assist% and fewer setting errors never reduce rating", () => {
  const s = makeSetter();
  const base = rateSetterV1(
    s,
    "vblineup:m1",
    makeEnrichment({ assist_pct: 40, setting_errors: 2 }),
    SETTER_V1_FALLBACK_BASELINE,
    VBLINEUP_FALLBACK_BASELINE
  );
  const betterAssist = rateSetterV1(
    s,
    "vblineup:m1",
    makeEnrichment({ assist_pct: 52, setting_errors: 2 }),
    SETTER_V1_FALLBACK_BASELINE,
    VBLINEUP_FALLBACK_BASELINE
  );
  const fewerErrors = rateSetterV1(
    s,
    "vblineup:m1",
    makeEnrichment({ assist_pct: 52, setting_errors: 0 }),
    SETTER_V1_FALLBACK_BASELINE,
    VBLINEUP_FALLBACK_BASELINE
  );
  assert.ok(betterAssist.exactRating > base.exactRating);
  assert.ok(fewerErrors.exactRating > betterAssist.exactRating);
  assert.equal(fewerErrors.mvpEligible, true);
});

test("setter-v1 distinguishes missing setting errors (null) from observed zero (0)", () => {
  const s = makeSetter();
  const missingErr = rateSetterV1(
    s,
    "vblineup:m1",
    makeEnrichment({ setting_errors: null }),
    SETTER_V1_FALLBACK_BASELINE,
    VBLINEUP_FALLBACK_BASELINE
  );
  const zeroErr = rateSetterV1(
    s,
    "vblineup:m1",
    makeEnrichment({ setting_errors: 0 }),
    SETTER_V1_FALLBACK_BASELINE,
    VBLINEUP_FALLBACK_BASELINE
  );
  assert.equal(missingErr.provisional, true);
  assert.equal(missingErr.mvpEligible, false);
  assert.ok(missingErr.provisionalReasons.includes("missing_setting_errors"));
  assert.equal(zeroErr.provisional, false);
  assert.equal(zeroErr.mvpEligible, true);
  assert.ok(zeroErr.coverage > missingErr.coverage);
  assert.ok(zeroErr.exactRating > missingErr.exactRating);
});

test("setter-v1 missing enrichment stays provisional with reduced coverage", () => {
  const r = rateSetterV1(
    makeSetter(),
    "vblineup:m1",
    null,
    SETTER_V1_FALLBACK_BASELINE,
    VBLINEUP_FALLBACK_BASELINE
  );
  assert.equal(r.provisional, true);
  assert.ok(r.coverage < 0.4);
  assert.ok(r.provisionalReasons.includes("missing_setting_profile_row"));
});

test("setter-v1 attempt interval preserves rounding uncertainty without inventing exact count", () => {
  const win = estimateAssistAttemptInterval(30, 46.9);
  assert.ok(win !== null);
  assert.ok(win[0] <= 64 && win[1] >= 64); // 30/64 = 46.875% -> rounds to 46.9%
  assert.equal(estimateAssistAttemptInterval(null, 46.9), null);
  assert.equal(estimateAssistAttemptInterval(0, 0), null);
});

test("setter-v1 low-sample sets shrink rating smoothly toward 6.0", () => {
  const full = rateSetterV1(
    makeSetter({ setsPlayed: 4 }),
    "vblineup:m1",
    makeEnrichment({ assist_pct: 60, setting_errors: 0 }),
    SETTER_V1_FALLBACK_BASELINE,
    VBLINEUP_FALLBACK_BASELINE
  );
  const cameo = rateSetterV1(
    makeSetter({ setsPlayed: 1 }),
    "vblineup:m1",
    makeEnrichment({ assists: 10, assist_pct: 60, setting_errors: 0 }),
    SETTER_V1_FALLBACK_BASELINE,
    VBLINEUP_FALLBACK_BASELINE
  );
  assert.ok(Math.abs(cameo.exactRating - 6) < Math.abs(full.exactRating - 6));
});

test("setter-v1 sufficient coverage (>=80% with both setting fields) keeps missingSkills & lowExposure separate", () => {
  const lowExpNoDig = makeSetter({ setsPlayed: 2, digs: null, digSuccessPct: null });
  const r = rateSetterV1(
    lowExpNoDig,
    "vblineup:m1",
    makeEnrichment({ sets_played: 2, assist_pct: 48, setting_errors: 0, digs: null }),
    SETTER_V1_FALLBACK_BASELINE,
    VBLINEUP_FALLBACK_BASELINE
  );
  assert.ok(r.coverage >= 0.9);
  assert.equal(r.sufficientCoverage, true);
  assert.equal(r.provisional, false);
  assert.equal(r.mvpEligible, true);
  assert.ok(r.missingSkills.includes("dig"));
  assert.equal(r.lowExposure, true);
});

test("setter-v1 fitSetterV1Baseline uses only passed training rows (no leakage)", () => {
  const train = [
    {
      player: makeSetter({ playerId: "a", setsPlayed: 3 }),
      matchId: "m1",
      enrichment: makeEnrichment({ match_id: "m1", assist_pct: 40, setting_errors: 0 }),
    },
    {
      player: makeSetter({ playerId: "b", setsPlayed: 4 }),
      matchId: "m2",
      enrichment: makeEnrichment({ match_id: "m2", assist_pct: 50, setting_errors: 1 }),
    },
  ];
  const bl = fitSetterV1Baseline(train, VBLINEUP_FALLBACK_BASELINE);
  assert.equal(bl.calibrated, true);
  assert.equal(bl.calibrationMatches, 2);
  assert.equal(bl.assistPct.median, 45);
});

test("shared rating cache exactly matches uncached results and separates match/team/player keys", () => {
  const player = makeSetter();
  const params = {
    player,
    matchId: "vblineup:m1",
    teamName: "Team A",
    v2Baseline: VBLINEUP_FALLBACK_BASELINE,
    setterEnrichment: { rows: { "test-setter::vblineup:m1": makeEnrichment() } },
    setterBaseline: SETTER_V1_FALLBACK_BASELINE,
  };
  const ratingCache = new Map<string, UnifiedRatedPlayer>();
  const entries = [
    params,
    { ...params, matchId: "vblineup:m2" },
    { ...params, teamName: "Team B" },
    { ...params, player: makeSetter({ playerId: "other", position: "OH" }) },
  ];
  for (const entry of entries) {
    const expected = ratePlayerUnified(entry);
    const cached = ratePlayerUnified({ ...entry, ratingCache });
    assert.deepEqual(cached, expected);
    assert.equal(ratePlayerUnified({ ...entry, ratingCache }), cached);
  }
  assert.equal(ratingCache.size, entries.length);

  // The root memo replaces the map when a scoring input changes. Confirm a
  // fresh map computes the updated enrichment rather than retaining the old score.
  const changed = {
    ...params,
    setterEnrichment: { rows: { "test-setter::vblineup:m1": makeEnrichment({ assist_pct: 60 }) } },
  };
  const newCache = new Map<string, UnifiedRatedPlayer>();
  const updated = ratePlayerUnified({ ...changed, ratingCache: newCache });
  assert.deepEqual(updated, ratePlayerUnified(changed));
  assert.notEqual(updated.exactRating, ratePlayerUnified(params).exactRating);
});
