import test from "node:test";
import assert from "node:assert/strict";
import {
  computeRallyMetrics,
  RallyMatchRecord,
  validateRallyMatch,
} from "../lib/rally-schema";

function sampleMatch(overrides?: Partial<RallyMatchRecord>): RallyMatchRecord {
  return {
    schemaVersion: "volleyrate-rally-0.1",
    source: "permitted-test-export",
    matchId: "rally:gs-thy-test",
    matchDate: "2026-12-20",
    homeTeam: "Galatasaray",
    awayTeam: "THY",
    sets: [
      {
        setNumber: 1,
        officialHomePoints: 2,
        officialAwayPoints: 1,
        startingRotation: {
          home: ["h1", "h2", "h3", "h4", "h5", "h6"],
          away: ["a1", "a2", "a3", "a4", "a5", "a6"],
        },
        substitutions: [],
        rallies: [
          {
            rallyNumber: 1,
            servingTeam: "home",
            winner: "home",
            touches: [
              { order: 1, team: "home", playerId: "h1", skill: "serve", quality: "+" },
              { order: 2, team: "away", playerId: "a1", skill: "reception", quality: "-" },
            ],
          },
          {
            rallyNumber: 2,
            servingTeam: "home",
            winner: null,
            replayed: true,
            challengeOutcome: "inconclusive",
            touches: [],
          },
          {
            rallyNumber: 3,
            servingTeam: "home",
            winner: "away",
            touches: [
              { order: 1, team: "home", playerId: "h1", skill: "serve", quality: "0" },
              { order: 2, team: "away", playerId: "a2", skill: "attack", quality: "#" },
            ],
          },
          {
            rallyNumber: 4,
            servingTeam: "away",
            winner: "home",
            touches: [
              { order: 1, team: "away", playerId: "a2", skill: "serve", quality: "0" },
              { order: 2, team: "home", playerId: "h2", skill: "attack", quality: "#" },
            ],
          },
        ],
      },
    ],
    ...overrides,
  };
}

test("validates complete set with replayed rally and computes exact SO%/BP%", () => {
  const m = sampleMatch();
  const v = validateRallyMatch(m);
  assert.equal(v.valid, true);
  assert.equal(v.allSetsComplete, true);
  assert.equal(v.sets[0].replayedCount, 1);

  const metrics = computeRallyMetrics(m);
  assert.equal(metrics.completeSetsUsed, 1);
  assert.equal(metrics.incompleteSetsSkipped, 0);
  // Home served 2 rallies (won 1 BP), received 1 (won 1 SO)
  assert.equal(metrics.home.breakPointPct, 50);
  assert.equal(metrics.home.sideOutPct, 100);
  // Front/back attack stays unavailable without attackZone / lineupAtTouch
  assert.equal(metrics.home.frontBackAttackAvailable, false);
});

test("rejects duplicate rallyNumber and incomplete score mismatch", () => {
  const m = sampleMatch();
  m.sets[0].officialHomePoints = 25; // mismatch!
  m.sets[0].rallies.push({ ...m.sets[0].rallies[0] }); // duplicate rallyNumber 1!

  const v = validateRallyMatch(m);
  assert.equal(v.valid, false);
  assert.equal(v.allSetsComplete, false);
  assert.deepEqual(v.sets[0].duplicateRallyNumbers, [1]);

  // Metrics must skip incomplete set rather than fabricate SO%/BP%
  const metrics = computeRallyMetrics(m);
  assert.equal(metrics.completeSetsUsed, 0);
  assert.equal(metrics.incompleteSetsSkipped, 1);
  assert.equal(metrics.home.sideOutPct, null);
  assert.equal(metrics.home.breakPointPct, null);
});

test("flags serving sequence mismatch and front/back-row attackZone conflict", () => {
  const m = sampleMatch();
  // Force rally 3 server to wrong team (winner of R1 was home)
  m.sets[0].rallies[2].servingTeam = "away";
  // Tag back-row player h1 (index 0) with front-row attackZone "4"
  m.sets[0].rallies[0].touches.push({
    order: 3,
    team: "home",
    playerId: "h1",
    skill: "attack",
    quality: "#",
    attackZone: "4",
    lineupAtTouch: ["h1", "h2", "h3", "h4", "h5", "h6"],
  });
  const v = validateRallyMatch(m);
  assert.equal(v.allSetsComplete, false);
  assert.ok(v.sets[0].errors.some((e) => e.includes("serving sequence mismatch")));
  assert.ok(v.sets[0].errors.some((e) => e.includes("back-row player h1")));
});
