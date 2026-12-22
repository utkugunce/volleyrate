import assert from "node:assert/strict";
import test from "node:test";
import {
  applyContextAdjustedAssistPct,
  buildCausalPreMatchContext,
  SetterContextParams,
} from "../lib/scoring-setter-v1-context";
import { SetterProfileMatchRow } from "../lib/scoring-setter-v1";
import { normalizeVBLineupMatch, VBLineupMatchRaw } from "../lib/vblineup-adapter";

function sampleMatch(id: string, date: string, eff: number, recPos: number) {
  const raw: VBLineupMatchRaw = {
    schema_version: "vblineup-boxscore-0.1",
    source: "VBLineup",
    source_url: `https://vblineup.com/${id}`,
    match_id: id,
    competition: "Sultanlar Ligi",
    season: "2026/27",
    match_date: date,
    week: 1,
    title: "Team A - Team B",
    home_sets: 3,
    away_sets: 0,
    status: "finished",
    boxscore_complete: true,
    rating_ready: false,
    unavailable_metrics: [],
    teams: [
      {
        name: "Team A",
        players: [
          {
            player_id: "oh1",
            name: "OH One",
            jersey_number: 7,
            position: "OH",
            source_position: "Smaçör",
            sets_played: 3,
            points: 15,
            balance_source: 10,
            block_points: 1,
            aces: 1,
            errors_total_source: 3,
            attack_kills: 13,
            attack_kill_pct: 50,
            attack_attempts: 26,
            attack_eff_pct: eff,
            reception_attempts: 20,
            reception_positive_pct: recPos,
            reception_perfect_pct: 25,
            digs: 6,
            dig_success_pct: 50,
          },
          {
            player_id: "s1",
            name: "Setter One",
            jersey_number: 3,
            position: "S",
            source_position: "Pasör",
            sets_played: 3,
            points: 2,
            balance_source: 1,
            block_points: 0,
            aces: 0,
            errors_total_source: 0,
            attack_kills: 2,
            attack_kill_pct: 100,
            attack_attempts: 2,
            attack_eff_pct: 100, // setter self-attack must be excluded
            reception_attempts: 0,
            reception_positive_pct: null,
            reception_perfect_pct: null,
            digs: 5,
            dig_success_pct: 50,
          },
        ],
      },
      {
        name: "Team B",
        players: [
          {
            player_id: "mb1",
            name: "MB B",
            jersey_number: 5,
            position: "MB",
            source_position: "Orta Oyuncu",
            sets_played: 3,
            points: 8,
            balance_source: 5,
            block_points: 2,
            aces: 0,
            errors_total_source: 2,
            attack_kills: 6,
            attack_kill_pct: 40,
            attack_attempts: 15,
            attack_eff_pct: 25,
            reception_attempts: 0,
            reception_positive_pct: null,
            reception_perfect_pct: null,
            digs: 2,
            dig_success_pct: 50,
          },
        ],
      },
    ],
  };
  return normalizeVBLineupMatch(raw);
}

test("buildCausalPreMatchContext strictly excludes same-day and future matches and setter self-attacks", () => {
  const m1 = sampleMatch("m1", "2026-10-03", 40, 50);
  const m2 = sampleMatch("m2", "2026-10-03", 10, 20); // same day as m1
  const m3 = sampleMatch("m3", "2026-10-10", 60, 70); // later date

  const ctx = buildCausalPreMatchContext([m1, m2, m3]);

  // Same-day matches see NO history yet (strictly < date)
  assert.equal(ctx.get("Team A::m1")?.preAtkEff, null);
  assert.equal(ctx.get("Team A::m2")?.preAtkEff, null);

  // Later match m3 sees ONLY OH One from m1 & m2 (avg 25%, NOT setter's 100%)
  const c3 = ctx.get("Team A::m3")!;
  assert.equal(c3.preAtkEff, 25);
  assert.equal(c3.preRecPos, 35);
  assert.equal(c3.atkAttempts, 52);
});

test("applyContextAdjustedAssistPct moderates elite team boost without mutating raw row", () => {
  const raw: SetterProfileMatchRow = {
    player_id: "s1",
    match_id: "m3",
    source_url: "https://vblineup.com/m3",
    profile_url: "https://vblineup.com/players/s1",
    fetched_at: "2026-12-22T00:00:00Z",
    sets_played: 3,
    assists: 30,
    assist_pct: 50,
    setting_errors: 0,
    setting_attempts: null,
    digs: 5,
    dig_success_pct: 50,
  };
  const params: SetterContextParams = {
    muAssist: 41.5,
    muPreAtk: 24.5,
    muPreRec: 41.6,
    betaAtk: 0.22,
    betaRec: 0.2,
    lambda: 0.5,
    atkShrinkK: 120,
    recShrinkK: 80,
  };
  const eliteCtx = {
    preAtkEff: 38,
    preRecPos: 50,
    atkAttempts: 500,
    recAttempts: 300,
  };

  const adjHalf = applyContextAdjustedAssistPct(raw, eliteCtx, params)!;
  const adjFull = applyContextAdjustedAssistPct(raw, eliteCtx, {
    ...params,
    lambda: 1.0,
  })!;

  assert.equal(raw.assist_pct, 50); // never mutated
  assert.ok(adjHalf.assist_pct! < 50);
  assert.ok(adjFull.assist_pct! < adjHalf.assist_pct!);
});

test("applyContextAdjustedAssistPct preserves null assist_pct untouched", () => {
  const missing: SetterProfileMatchRow = {
    player_id: "s1",
    match_id: "m3",
    source_url: "https://vblineup.com/m3",
    profile_url: "https://vblineup.com/players/s1",
    fetched_at: "2026-12-22T00:00:00Z",
    sets_played: 1,
    assists: 0,
    assist_pct: null,
    setting_errors: null,
    setting_attempts: null,
    digs: null,
    dig_success_pct: null,
  };
  const out = applyContextAdjustedAssistPct(
    missing,
    { preAtkEff: 38, preRecPos: 50, atkAttempts: 500, recAttempts: 300 },
    {
      muAssist: 41.5,
      muPreAtk: 24.5,
      muPreRec: 41.6,
      betaAtk: 0.22,
      betaRec: 0.2,
      lambda: 0.5,
      atkShrinkK: 120,
      recShrinkK: 80,
    }
  )!;
  assert.equal(out.assist_pct, null);
});
