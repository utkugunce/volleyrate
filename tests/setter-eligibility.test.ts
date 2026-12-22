import test from "node:test";
import assert from "node:assert/strict";
import { buildScoutingProfiles } from "../lib/player-scouting";
import { buildTeamAnalytics } from "../lib/team-analytics";
import {
  SetterEnrichmentFile,
  SetterFrozenBaselineBundle,
} from "../lib/rating-router";
import {
  SETTER_V1_ENGINE_VERSION,
} from "../lib/scoring-setter-v1";
import {
  buildDreamTeamVBLineup,
  VBLINEUP_FALLBACK_BASELINE,
} from "../lib/scoring-vblineup-v2";
import { normalizeVBLineupMatch, VBLineupMatchRaw } from "../lib/vblineup-adapter";

const setterBaseline: SetterFrozenBaselineBundle = {
  baselineVersion: "setter-v1-test",
  engineVersion: SETTER_V1_ENGINE_VERSION,
  calibrated: true,
  calibrationMatches: 10,
  calibrationRows: 20,
  assistPct: { median: 40, scale: 8, floorApplied: false },
  settingErrPerSet: { median: 0.4, scale: 0.3, floorApplied: false },
  priorAssistPct: 40,
  shrinkKAttempts: 10,
  roleZShift: 0,
} as unknown as SetterFrozenBaselineBundle;

function makeSetterMatch(
  id: string,
  date: string,
  setterId: string,
  digs: number | null
): VBLineupMatchRaw {
  return {
    schema_version: "vblineup-boxscore-0.1",
    source: "VBLineup",
    source_url: `https://vblineup.com/tr/women-sultanlar2027/matches/${id.replace("vblineup:", "")}`,
    match_id: id,
    competition: "Sultanlar Ligi",
    season: "2026/27",
    match_date: date,
    week: 1,
    title: "Home 3-0 Away",
    home_sets: 3,
    away_sets: 0,
    status: "completed",
    boxscore_complete: true,
    rating_ready: false,
    unavailable_metrics: [],
    teams: [
      {
        name: "Home",
        players: [
          {
            player_id: setterId,
            name: setterId,
            jersey_number: 1,
            position: "S",
            source_position: "Pasör",
            sets_played: 3,
            points: 3,
            balance_source: 2,
            block_points: 1,
            aces: 2,
            errors_total_source: 0,
            attack_kills: 0,
            attack_kill_pct: null,
            attack_attempts: 0,
            attack_eff_pct: null,
            reception_attempts: 0,
            reception_positive_pct: null,
            reception_perfect_pct: null,
            digs,
            dig_success_pct: null,
          },
        ],
      },
      {
        name: "Away",
        players: [
          {
            player_id: "away-oh",
            name: "Away OH",
            jersey_number: 10,
            position: "OH",
            source_position: "Smaçör",
            sets_played: 3,
            points: 10,
            balance_source: 6,
            block_points: 1,
            aces: 1,
            errors_total_source: 2,
            attack_kills: 8,
            attack_kill_pct: 40,
            attack_attempts: 20,
            attack_eff_pct: 25,
            reception_attempts: 15,
            reception_positive_pct: 50,
            reception_perfect_pct: 25,
            digs: 5,
            dig_success_pct: 50,
          },
        ],
      },
    ],
  };
}

test("100% coverage setter is NOT provisional/limited and qualifies for MVP", () => {
  const m = normalizeVBLineupMatch(makeSetterMatch("vblineup:s100", "2026-12-01", "setter-full", 6));
  const enrich: SetterEnrichmentFile = {
    rows: {
      "setter-full::vblineup:s100": {
        player_id: "setter-full",
        match_id: "vblineup:s100",
        source_url: m.sourceUrl,
        profile_url: "https://vblineup.com/tr/women-sultanlar2027/players/setter-full",
        fetched_at: "2026-12-22T00:00:00Z",
        sets_played: 3,
        assists: 35,
        assist_pct: 52,
        setting_errors: 0,
        setting_attempts: null,
        digs: 6,
        dig_success_pct: null,
      },
    },
  };

  const profiles = buildScoutingProfiles([m], VBLINEUP_FALLBACK_BASELINE, {
    setterEnrichment: enrich,
    setterBaseline,
  });
  const s = profiles.find((p) => p.playerId === "setter-full")!;
  assert.equal(s.isLimited, false);
  assert.equal(s.isProvisional, false);
  assert.equal(s.limitedMatchesCount, 0);
  assert.equal(s.provisionalMatchesCount, 0);

  const teamReport = buildTeamAnalytics([m], VBLINEUP_FALLBACK_BASELINE, {
    setterEnrichment: enrich,
    setterBaseline,
  });
  const home = teamReport.teams.find((t) => t.name === "Home")!;
  const kp = home.keyPlayers.find((p) => p.playerId === "setter-full")!;
  assert.equal(kp.isLimited, false);

  // Dream Team slot must derive provisional from limitedCoverage, NOT hardcoded S
  const dt = buildDreamTeamVBLineup([
    {
      playerId: s.playerId,
      name: s.name,
      jerseyNumber: 1,
      position: "S",
      sourcePosition: "S",
      setsPlayed: s.setsTotal,
      isActive: true,
      engineVersion: "vblineup-v2.0.0-pilot",
      baselineVersion: setterBaseline.baselineVersion,
      coverage: s.avgCoverage,
      confidence: 1,
      limitedCoverage: s.isLimited,
      provisional: s.isProvisional,
      provisionalReasons: [],
      rawZ: 0,
      calibratedZ: 0,
      exactRating: s.avgRating,
      displayRating: Math.round(s.avgRating),
      skills: {} as never,
    },
  ]);
  const sSlot = dt.find((slot) => slot.position === "S")!;
  assert.equal(sSlot.provisional, false);
});

test("92% coverage setter (missing dig only, both setting stats present) is NOT provisional/limited", () => {
  const m = normalizeVBLineupMatch(makeSetterMatch("vblineup:s92", "2026-12-02", "setter-nodig", null));
  const enrich: SetterEnrichmentFile = {
    rows: {
      "setter-nodig::vblineup:s92": {
        player_id: "setter-nodig",
        match_id: "vblineup:s92",
        source_url: m.sourceUrl,
        profile_url: "https://vblineup.com/tr/women-sultanlar2027/players/setter-nodig",
        fetched_at: "2026-12-22T00:00:00Z",
        sets_played: 3,
        assists: 32,
        assist_pct: 48,
        setting_errors: 1,
        setting_attempts: null,
        digs: null,
        dig_success_pct: null,
      },
    },
  };
  const profiles = buildScoutingProfiles([m], VBLINEUP_FALLBACK_BASELINE, {
    setterEnrichment: enrich,
    setterBaseline,
  });
  const s = profiles.find((p) => p.playerId === "setter-nodig")!;
  assert.equal(s.isLimited, false);
  assert.equal(s.isProvisional, false);
  assert.equal(s.limitedMatchesCount, 0);
});

test("missing setting stats setter stays provisional and limited", () => {
  const m = normalizeVBLineupMatch(makeSetterMatch("vblineup:smiss", "2026-12-03", "setter-miss", 5));
  const enrich: SetterEnrichmentFile = { rows: {} };
  const profiles = buildScoutingProfiles([m], VBLINEUP_FALLBACK_BASELINE, {
    setterEnrichment: enrich,
    setterBaseline,
  });
  const s = profiles.find((p) => p.playerId === "setter-miss")!;
  assert.equal(s.isLimited, true);
  assert.equal(s.isProvisional, true);
  assert.equal(s.limitedMatchesCount, 1);
  assert.equal(s.provisionalMatchesCount, 1);
});

test("mixed coverage setter (1 full + 1 missing) exposes exact incomplete counts", () => {
  const m1 = normalizeVBLineupMatch(makeSetterMatch("vblineup:sm1", "2026-12-01", "setter-mix", 6));
  const m2 = normalizeVBLineupMatch(makeSetterMatch("vblineup:sm2", "2026-12-08", "setter-mix", 5));
  const enrich: SetterEnrichmentFile = {
    rows: {
      "setter-mix::vblineup:sm1": {
        player_id: "setter-mix",
        match_id: "vblineup:sm1",
        source_url: m1.sourceUrl,
        profile_url: "https://vblineup.com/tr/women-sultanlar2027/players/setter-mix",
        fetched_at: "2026-12-22T00:00:00Z",
        sets_played: 3,
        assists: 30,
        assist_pct: 46,
        setting_errors: 1,
        setting_attempts: null,
        digs: 6,
        dig_success_pct: null,
      },
    },
  };
  const profiles = buildScoutingProfiles([m1, m2], VBLINEUP_FALLBACK_BASELINE, {
    setterEnrichment: enrich,
    setterBaseline,
  });
  const s = profiles.find((p) => p.playerId === "setter-mix")!;
  assert.equal(s.matches, 2);
  assert.equal(s.isLimited, true);
  assert.equal(s.isProvisional, true);
  assert.equal(s.limitedMatchesCount, 1);
  assert.equal(s.provisionalMatchesCount, 1);
});
