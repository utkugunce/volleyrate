import assert from "node:assert/strict";
import test from "node:test";
import {
  buildTeamRatingSeasonSummaries,
  computeAllTeamRatingsV1,
  mapCompositeToTeamRating,
  TEAM_RATING_ENGINE_VERSION,
} from "../lib/scoring-team-v1";
import { VBLineupNormalizedMatch, VBLineupNormalizedPlayer } from "../lib/vblineup-adapter";

function mkPlayer(overrides: Partial<VBLineupNormalizedPlayer> = {}): VBLineupNormalizedPlayer {
  return {
    playerId: "p1",
    name: "Player",
    jerseyNumber: 1,
    position: "OH",
    sourcePosition: "OH",
    setsPlayed: 3,
    isActive: true,
    points: 10,
    balanceSource: 5,
    blockPoints: 2,
    aces: 1,
    errorsTotalSource: null,
    attackKills: 7,
    attackKillPct: 40,
    attackAttempts: 20,
    attackEffPct: 25,
    attackErrors: null,
    attackBlocked: null,
    serveAttempts: null,
    serveErrors: null,
    receptionAttempts: 15,
    receptionPositivePct: 50,
    receptionPerfectPct: 25,
    receptionErrors: null,
    blockTouches: null,
    settingAttempts: null,
    settingErrors: null,
    assists: null,
    digs: 6,
    digSuccessPct: 55,
    ...overrides,
  };
}

function mkMatch(
  matchId: string,
  matchDate: string,
  week: number,
  homeName: string,
  awayName: string,
  homeSets: number,
  awaySets: number,
  homeEff: number,
  awayEff: number,
  homeRec: number | null = 50,
  awayRec: number | null = 45,
  homeBlk = 2,
  awayBlk = 1,
  homeAce = 2,
  awayAce = 1
): VBLineupNormalizedMatch {
  return {
    matchId,
    sourceUrl: `https://example.com/${matchId}`,
    competition: "Sultanlar Ligi",
    season: "2026/27",
    matchDate,
    week,
    title: `${homeName} - ${awayName}`,
    homeSets,
    awaySets,
    boxscoreComplete: true,
    ratingReady: true,
    unavailableMetrics: [],
    home: {
      name: homeName,
      players: [
        mkPlayer({
          playerId: `${matchId}-h1`,
          attackAttempts: 30,
          attackEffPct: homeEff,
          receptionAttempts: homeRec === null ? null : 20,
          receptionPositivePct: homeRec,
          blockPoints: homeBlk,
          aces: homeAce,
        }),
      ],
    },
    away: {
      name: awayName,
      players: [
        mkPlayer({
          playerId: `${matchId}-a1`,
          attackAttempts: 30,
          attackEffPct: awayEff,
          receptionAttempts: awayRec === null ? null : 20,
          receptionPositivePct: awayRec,
          blockPoints: awayBlk,
          aces: awayAce,
        }),
      ],
    },
    discrepancies: [],
  };
}

test("team-v1: exact symmetry and winner always outranks loser", () => {
  const m1 = mkMatch("m1", "2026-10-05", 1, "THY", "Galatasaray", 3, 0, 35, 12, 55, 40, 8, 3, 5, 2);
  const m2 = mkMatch("m2", "2026-10-05", 1, "VakıfBank", "Beşiktaş", 3, 2, 22, 28, 46, 52, 5, 8, 3, 5);
  const ratings = computeAllTeamRatingsV1([m1, m2]);

  assert.equal(ratings.length, 4);
  for (const r of ratings) {
    assert.equal(r.engineVersion, TEAM_RATING_ENGINE_VERSION);
    assert.equal(r.experimental, true);
    assert.ok(r.exactRating >= 1 && r.exactRating <= 10);
  }

  const thy = ratings.find((r) => r.team === "THY")!;
  const gs = ratings.find((r) => r.team === "Galatasaray")!;
  assert.ok(Math.abs(thy.resultComponent + gs.resultComponent) < 1e-12);
  assert.ok(Math.abs(thy.technicalComponent + gs.technicalComponent) < 1e-12);
  assert.ok(Math.abs(thy.contextComponent + gs.contextComponent) < 1e-12);
  assert.ok(Math.abs(thy.compositeS + gs.compositeS) < 1e-12);
  assert.ok(thy.exactRating > gs.exactRating);

  const vb = ratings.find((r) => r.team === "VakıfBank")!;
  const bjk = ratings.find((r) => r.team === "Beşiktaş")!;
  assert.ok(vb.exactRating > bjk.exactRating);
});

test("team-v1: strict chronological pre-day Elo prevents future and same-day leakage", () => {
  const baseMatches = [
    mkMatch("m1", "2026-10-05", 1, "Team A", "Team B", 3, 0, 30, 15),
    mkMatch("m2", "2026-10-05", 1, "Team A", "Team C", 0, 3, 15, 30),
  ];
  const rBase = computeAllTeamRatingsV1(baseMatches);
  const a1 = rBase.find((r) => r.matchId === "m1" && r.team === "Team A")!;
  const a2 = rBase.find((r) => r.matchId === "m2" && r.team === "Team A")!;
  // Both same-day matches must share identical pre-day Elo (1500)
  assert.equal(a1.preMatchElo, 1500);
  assert.equal(a2.preMatchElo, 1500);

  // Adding a future match must NEVER change earlier match ratings
  const withFuture = [
    ...baseMatches,
    mkMatch("m3", "2026-10-12", 2, "Team A", "Team D", 3, 0, 50, 5),
  ];
  const rFuture = computeAllTeamRatingsV1(withFuture);
  const a1After = rFuture.find((r) => r.matchId === "m1" && r.team === "Team A")!;
  assert.equal(a1After.exactRating, a1.exactRating);
  assert.equal(a1After.preMatchElo, a1.preMatchElo);
});

test("team-v1: missing technical metrics renormalize symmetrically without fabricating values", () => {
  const m = mkMatch("m-miss", "2026-10-05", 1, "Home", "Away", 3, 1, 30, 20, null, null, 4, 2, 2, 1);
  const ratings = computeAllTeamRatingsV1([m]);
  const home = ratings.find((r) => r.team === "Home")!;
  const away = ratings.find((r) => r.team === "Away")!;
  assert.ok(home.coverage < 1);
  assert.equal(home.coverage, away.coverage);
  assert.ok(home.missingMetrics.includes("Pozitif Manşet"));
  assert.ok(Math.abs(home.technicalComponent + away.technicalComponent) < 1e-12);
});

test("team-v1: symmetric mapping, equal win/loss deviations, and season summary", () => {
  assert.equal(mapCompositeToTeamRating(0), 6);
  assert.equal(mapCompositeToTeamRating(1), 9.5);
  assert.equal(mapCompositeToTeamRating(-1), 2.5);

  const matches = [
    mkMatch("m1", "2026-10-05", 1, "Alpha", "Beta", 3, 0, 35, 15),
    mkMatch("m2", "2026-10-12", 2, "Beta", "Alpha", 0, 3, 18, 34),
  ];
  const ratings = computeAllTeamRatingsV1(matches);
  // Equal win/loss deviations around neutral 6.0
  const a1 = ratings.find((r) => r.matchId === "m1" && r.team === "Alpha")!;
  const b1 = ratings.find((r) => r.matchId === "m1" && r.team === "Beta")!;
  assert.ok(Math.abs(a1.exactRating + b1.exactRating - 12) < 1e-12);
  assert.ok(Math.abs((a1.exactRating - 6) - (6 - b1.exactRating)) < 1e-12);

  const summaries = buildTeamRatingSeasonSummaries(ratings);
  const alpha = summaries.find((s) => s.team === "Alpha")!;
  assert.equal(alpha.matches, 2);
  assert.equal(alpha.wins, 2);
  assert.ok(alpha.homeAvgRating !== null && alpha.awayAvgRating !== null);
  assert.ok(alpha.avgRating > 6);
});
