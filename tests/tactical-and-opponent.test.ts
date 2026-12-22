import test from "node:test";
import assert from "node:assert/strict";
import { buildTacticalAnalytics } from "../lib/tactical-analytics";
import { buildOpponentAdjustedReport } from "../lib/opponent-adjusted";
import { normalizeVBLineupMatch, VBLineupMatchRaw } from "../lib/vblineup-adapter";

function makeRawMatch(params: {
  id: string;
  date: string;
  home: string;
  away: string;
  homeSets: number;
  awaySets: number;
  homeAttEff: number;
  awayAttEff: number;
  homeAces: number;
  awayAces: number;
  homeRecPos: number;
  awayRecPos: number;
}): VBLineupMatchRaw {
  return {
    schema_version: "vblineup-boxscore-0.1",
    source: "VBLineup",
    source_url: `https://vblineup.com/tr/women-sultanlar2027/matches/${params.id.replace("vblineup:", "")}`,
    match_id: params.id,
    competition: "Sultanlar Ligi",
    season: "2026/27",
    match_date: params.date,
    week: 1,
    title: `${params.home} ${params.homeSets}-${params.awaySets} ${params.away}`,
    home_sets: params.homeSets,
    away_sets: params.awaySets,
    status: "completed",
    boxscore_complete: true,
    rating_ready: false,
    unavailable_metrics: [],
    teams: [
      {
        name: params.home,
        players: [
          {
            player_id: `${params.home}-oh`,
            name: `${params.home} OH`,
            jersey_number: 1,
            position: "OH",
            source_position: "Smaçör",
            sets_played: params.homeSets + params.awaySets,
            points: 15,
            balance_source: 10,
            block_points: 2,
            aces: params.homeAces,
            errors_total_source: 2,
            attack_kills: 11,
            attack_kill_pct: 40,
            attack_attempts: 30,
            attack_eff_pct: params.homeAttEff,
            reception_attempts: 20,
            reception_positive_pct: params.homeRecPos,
            reception_perfect_pct: 25,
            digs: 8,
            dig_success_pct: 50,
          },
          {
            player_id: `${params.home}-mb`,
            name: `${params.home} MB`,
            jersey_number: 2,
            position: "MB",
            source_position: "Orta Oyuncu",
            sets_played: params.homeSets + params.awaySets,
            points: 8,
            balance_source: 6,
            block_points: 3,
            aces: 0,
            errors_total_source: 1,
            attack_kills: 5,
            attack_kill_pct: 50,
            attack_attempts: 10,
            attack_eff_pct: 35,
            reception_attempts: 0,
            reception_positive_pct: null,
            reception_perfect_pct: null,
            digs: 1,
            dig_success_pct: null,
          },
        ],
      },
      {
        name: params.away,
        players: [
          {
            player_id: `${params.away}-oh`,
            name: `${params.away} OH`,
            jersey_number: 3,
            position: "OH",
            source_position: "Smaçör",
            sets_played: params.homeSets + params.awaySets,
            points: 12,
            balance_source: 7,
            block_points: 1,
            aces: params.awayAces,
            errors_total_source: 3,
            attack_kills: 9,
            attack_kill_pct: 30,
            attack_attempts: 30,
            attack_eff_pct: params.awayAttEff,
            reception_attempts: 20,
            reception_positive_pct: params.awayRecPos,
            reception_perfect_pct: 20,
            digs: 6,
            dig_success_pct: 45,
          },
        ],
      },
    ],
  };
}

test("tactical analytics computes position attack shares and flags unavailable rally metrics", () => {
  const m1 = normalizeVBLineupMatch(
    makeRawMatch({
      id: "vblineup:t1",
      date: "2026-10-10",
      home: "Alpha",
      away: "Beta",
      homeSets: 3,
      awaySets: 0,
      homeAttEff: 30,
      awayAttEff: 18,
      homeAces: 4,
      awayAces: 1,
      homeRecPos: 55,
      awayRecPos: 42,
    })
  );
  const report = buildTacticalAnalytics([m1]);
  assert.equal(report.teams.length, 2);
  const alpha = report.teams.find((t) => t.team === "Alpha")!;
  assert.equal(alpha.positionDistribution.OH.attemptSharePct, 75);
  assert.equal(alpha.positionDistribution.MB.attemptSharePct, 25);
  assert.ok(report.unavailableMetrics.some((x) => x.key === "side_out_pct"));
  assert.ok(report.unavailableMetrics.some((x) => x.key === "break_point_pct"));
  assert.ok(report.unavailableMetrics.some((x) => x.key === "rotation_splits"));
});

test("opponent-adjusted report is strictly causal (future/same-day mutations cannot leak)", () => {
  const day1 = normalizeVBLineupMatch(
    makeRawMatch({
      id: "vblineup:d1",
      date: "2026-10-10",
      home: "Alpha",
      away: "Beta",
      homeSets: 3,
      awaySets: 1,
      homeAttEff: 30,
      awayAttEff: 20,
      homeAces: 3,
      awayAces: 1,
      homeRecPos: 52,
      awayRecPos: 45,
    })
  );
  const day2Normal = normalizeVBLineupMatch(
    makeRawMatch({
      id: "vblineup:d2",
      date: "2026-10-20",
      home: "Alpha",
      away: "Gamma",
      homeSets: 3,
      awaySets: 0,
      homeAttEff: 28,
      awayAttEff: 22,
      homeAces: 4,
      awayAces: 2,
      homeRecPos: 50,
      awayRecPos: 44,
    })
  );
  const day2Extreme = normalizeVBLineupMatch(
    makeRawMatch({
      id: "vblineup:d2",
      date: "2026-10-20",
      home: "Alpha",
      away: "Gamma",
      homeSets: 3,
      awaySets: 0,
      homeAttEff: 90,
      awayAttEff: -50,
      homeAces: 20,
      awayAces: 0,
      homeRecPos: 99,
      awayRecPos: 5,
    })
  );

  // Compare day1 only vs day1 + extreme future day2: Beta's day1 expected must be unaffected
  const base = buildOpponentAdjustedReport([day1]);
  const withFuture = buildOpponentAdjustedReport([day1, day2Extreme]);

  const betaBase = base.teams.find((t) => t.team === "Beta")!;
  const betaWithFuture = withFuture.teams.find((t) => t.team === "Beta")!;
  assert.equal(betaBase.expectedAttackEffPct, betaWithFuture.expectedAttackEffPct);
  assert.equal(betaBase.expectedRecPosPct, betaWithFuture.expectedRecPosPct);

  // Also ensure day2Normal vs day2Extreme produces same expected values on day2
  const rNormal = buildOpponentAdjustedReport([day1, day2Normal]);
  const rExtreme = buildOpponentAdjustedReport([day1, day2Extreme]);
  const gammaNormal = rNormal.teams.find((t) => t.team === "Gamma")!;
  const gammaExtreme = rExtreme.teams.find((t) => t.team === "Gamma")!;
  assert.equal(gammaNormal.expectedAttackEffPct, gammaExtreme.expectedAttackEffPct);
  assert.equal(gammaNormal.expectedRecPosPct, gammaExtreme.expectedRecPosPct);
  assert.ok(rNormal.limitations.some((l) => l.includes("Ace/Set")));
});
