import test from "node:test";
import assert from "node:assert/strict";
import {
  buildLocalBackupPayload,
  classifyAndPlanImportFiles,
  mergeSetterEnrichment,
  mergeWatchlists,
  parseLocalBackupPayload,
} from "../lib/data-center";
import { SetterEnrichmentFile, SetterFrozenBaselineBundle } from "../lib/rating-router";
import { VBLineupBaseline } from "../lib/scoring-vblineup-v2";
import { VBLineupMatchRaw } from "../lib/vblineup-adapter";

function makeMatch(id: string, date: string): VBLineupMatchRaw {
  return {
    schema_version: "vblineup-boxscore-0.1",
    source: "vblineup",
    status: "completed",
    boxscore_complete: true,
    rating_ready: false,
    unavailable_metrics: [],
    match_id: id,
    source_url: `https://vblineup.com/tr/women-sultanlar2027/matches/${id.replace("vblineup:", "")}`,
    competition: "Sultanlar Ligi",
    season: "2026/27",
    match_date: date,
    week: 1,
    title: "Team A 3-0 Team B",
    home_sets: 3,
    away_sets: 0,
    set_scores: ["25-20", "25-18", "25-21"],
    teams: [
      {
        name: "Team A",
        players: [
          {
            player_id: "setter-a",
            name: "Setter A",
            jersey_number: 1,
            position: "S",
            sets_played: 3,
            points: 2,
            block_points: 1,
            aces: 1,
            digs: 5,
          },
        ],
      },
      {
        name: "Team B",
        players: [
          {
            player_id: "setter-b",
            name: "Setter B",
            jersey_number: 2,
            position: "S",
            sets_played: 3,
            points: 1,
            block_points: 0,
            aces: 0,
            digs: 4,
          },
        ],
      },
    ],
  } as unknown as VBLineupMatchRaw;
}

const baselineV2A: VBLineupBaseline = {
  baselineVersion: "vblineup-v2-dev43-test",
  engineVersion: "vblineup-v2.0.0-pilot",
  calibrated: true,
  calibrationMatches: 43,
  skills: {
    OH: { attack: { median: 0, mad: 1 } },
  },
  roleZShift: { OH: 0, OPP: 0, MB: 0, S: 0, L: 0 },
} as unknown as VBLineupBaseline;

const baselineV2B: VBLineupBaseline = {
  ...baselineV2A,
  baselineVersion: "vblineup-v2-new-version",
  calibrationMatches: 60,
};

const setterBaselineA: SetterFrozenBaselineBundle = {
  baselineVersion: "setter-v1-ctx-L0.50-frozen-test",
  engineVersion: "setter-v1.0.0-ctx-L0.50-frozen",
  calibrated: true,
  calibrationMatches: 43,
  calibrationRows: 100,
  assistPct: { median: 40, scale: 8, floorApplied: false },
  settingErrPerSet: { median: 0.4, scale: 0.3, floorApplied: false },
  priorAssistPct: 40,
  shrinkKAttempts: 10,
} as unknown as SetterFrozenBaselineBundle;

const setterBaselineB: SetterFrozenBaselineBundle = {
  ...setterBaselineA,
  baselineVersion: "setter-v1-other-version",
};

const setterEnrichA: SetterEnrichmentFile = {
  schema_version: "vblineup-setter-enrichment-0.1",
  setters_count: 1,
  expected_setter_match_rows: 1,
  matched_setter_match_rows: 1,
  coverage_pct: 100,
  profiles: {
    "setter-a": { name: "Setter A", team: "Team A" },
  },
  rows: {
    "setter-a::vblineup:m1": {
      player_id: "setter-a",
      match_id: "vblineup:m1",
      source_url: "https://vblineup.com/tr/women-sultanlar2027/matches/m1",
      profile_url: "https://vblineup.com/tr/women-sultanlar2027/players/setter-a",
      fetched_at: "2026-12-22T10:00:00Z",
      sets_played: 3,
      assists: 30,
      assist_pct: 45.0,
      setting_errors: 1,
      setting_attempts: null,
      digs: 5,
      dig_success_pct: null,
    },
  },
};

test("classifies volleyrate-bundle-v1 and keeps idempotent repeated imports", () => {
  const m1 = makeMatch("vblineup:m1", "2026-12-01");
  const bundle = {
    format: "volleyrate-bundle-v1",
    schemaVersion: 1,
    generatedAt: "2026-12-22T15:00:00Z",
    matches: [m1],
    baseline: baselineV2A,
    setterEnrichment: setterEnrichA,
    setterBaseline: setterBaselineA,
  };

  // First import (clean device)
  const plan1 = classifyAndPlanImportFiles({
    inputs: [{ fileName: "volleyrate-bundle.json", rawText: JSON.stringify(bundle) }],
    currentMatches: [],
    currentBaselineV2: null,
    currentSetterEnrichment: null,
    currentSetterBaseline: null,
  });
  assert.equal(plan1.hasValidData, true);
  assert.equal(plan1.hasErrors, false);
  assert.equal(plan1.kindSummary, "bundle");
  assert.equal(plan1.isPersonalBackupIncluded, false);
  assert.equal(plan1.matchesMerge?.addedCount, 1);
  assert.equal(plan1.baselineV2Change?.requiresConfirmation, false);
  assert.equal(plan1.setterBaselineChange?.requiresConfirmation, false);
  assert.equal(plan1.watchlistToMerge, null);
  assert.equal(plan1.preferencesToRestore, null);

  // Repeated identical import (idempotent)
  const plan2 = classifyAndPlanImportFiles({
    inputs: [{ fileName: "volleyrate-bundle.json", rawText: JSON.stringify(bundle) }],
    currentMatches: [m1],
    currentBaselineV2: baselineV2A,
    currentSetterEnrichment: setterEnrichA,
    currentSetterBaseline: setterBaselineA,
  });
  assert.equal(plan2.matchesMerge?.addedCount, 0);
  assert.equal(plan2.matchesMerge?.skippedDuplicates, 1);
  assert.equal(plan2.setterMerge?.addedRows, 0);
  assert.equal(plan2.setterMerge?.updatedRows, 0);
  assert.equal(plan2.setterMerge?.unchangedRows, 1);
  assert.equal(plan2.baselineV2Change?.isSameAsCurrent, true);
  assert.equal(plan2.baselineV2Change?.requiresConfirmation, false);
  assert.equal(plan2.setterBaselineChange?.isSameAsCurrent, true);
  assert.equal(plan2.setterBaselineChange?.requiresConfirmation, false);
});

test("requires explicit confirmation to replace different frozen baselines", () => {
  const plan = classifyAndPlanImportFiles({
    inputs: [
      { fileName: "b2.json", rawText: JSON.stringify(baselineV2B) },
      { fileName: "sb2.json", rawText: JSON.stringify(setterBaselineB) },
    ],
    currentMatches: [],
    currentBaselineV2: baselineV2A,
    currentSetterEnrichment: null,
    currentSetterBaseline: setterBaselineA,
  });
  assert.equal(plan.baselineV2Change?.requiresConfirmation, true);
  assert.equal(plan.baselineV2Change?.isSameAsCurrent, false);
  assert.equal(plan.setterBaselineChange?.requiresConfirmation, true);
  assert.equal(plan.setterBaselineChange?.isSameAsCurrent, false);
});

test("handles partial/invalid files without dropping valid files", () => {
  const m1 = makeMatch("vblineup:m1", "2026-12-01");
  const plan = classifyAndPlanImportFiles({
    inputs: [
      { fileName: "corrupt.json", rawText: "{not valid json" },
      { fileName: "unknown.json", rawText: JSON.stringify({ foo: "bar" }) },
      { fileName: "matches.json", rawText: JSON.stringify([m1]) },
    ],
    currentMatches: [],
    currentBaselineV2: null,
    currentSetterEnrichment: null,
    currentSetterBaseline: null,
  });
  assert.equal(plan.hasValidData, true);
  assert.equal(plan.hasErrors, true);
  assert.equal(plan.files.filter((f) => f.kind === "invalid").length, 2);
  assert.equal(plan.matchesMerge?.addedCount, 1);
});

test("mergeSetterEnrichment keeps fuller/fresher row and never drops existing", () => {
  const partial: SetterEnrichmentFile = {
    schema_version: "vblineup-setter-enrichment-0.1",
    rows: {
      "setter-a::vblineup:m1": {
        player_id: "setter-a",
        match_id: "vblineup:m1",
        source_url: "https://vblineup.com/tr/women-sultanlar2027/matches/m1",
        profile_url: "https://vblineup.com/tr/women-sultanlar2027/players/setter-a",
        fetched_at: "2026-12-20T10:00:00Z",
        sets_played: 3,
        assists: null,
        assist_pct: null,
        setting_errors: null,
        setting_attempts: null,
        digs: 5,
        dig_success_pct: null,
      },
    },
  };
  const upgraded = mergeSetterEnrichment(partial, setterEnrichA);
  assert.equal(upgraded.updatedRows, 1);
  assert.equal(upgraded.merged.rows["setter-a::vblineup:m1"].assists, 30);

  // Older/less complete incoming must NOT downgrade existing fuller row
  const downgradedAttempt = mergeSetterEnrichment(upgraded.merged, partial);
  assert.equal(downgradedAttempt.updatedRows, 0);
  assert.equal(downgradedAttempt.unchangedRows, 1);
  assert.equal(downgradedAttempt.merged.rows["setter-a::vblineup:m1"].assists, 30);
});

test("full personal backup v3 round-trips all 4 datasets + watchlist + overrides + preferences", () => {
  const m1 = makeMatch("vblineup:m1", "2026-12-01");
  const payload = buildLocalBackupPayload({
    matches: [m1],
    baseline: baselineV2A,
    setterEnrichment: setterEnrichA,
    setterBaseline: setterBaselineA,
    watchlist: {
      "p1": { playerKey: "p1", note: "Harika servis", updatedAt: "2026-12-22T12:00:00Z" },
    },
    playerOverrides: { "stysiak": "OPP" },
    preferences: {
      theme: "light",
      density: "comfortable",
      posFilter: "OH",
      minMatches: 3,
    },
    meta: {
      lastUpdatedAt: "2026-12-22T12:00:00Z",
      lastImportSource: "test",
      lastAddedCount: 1,
      lastSkippedDuplicates: 0,
    },
  });
  assert.equal(payload.format, "volleyrate-backup-v3");

  const parsed = parseLocalBackupPayload(JSON.stringify(payload));
  assert.equal(parsed.matches.length, 1);
  assert.equal(parsed.baseline?.baselineVersion, baselineV2A.baselineVersion);
  assert.equal(parsed.setterEnrichment?.rows["setter-a::vblineup:m1"].assists, 30);
  assert.equal(parsed.setterBaseline?.baselineVersion, setterBaselineA.baselineVersion);
  assert.equal(parsed.watchlist.p1.note, "Harika servis");
  assert.equal(parsed.playerOverrides.stysiak, "OPP");
  assert.equal(parsed.preferences?.theme, "light");
  assert.equal(parsed.preferences?.density, "comfortable");
});

test("legacy backup v2 parses cleanly without losing fields", () => {
  const m1 = makeMatch("vblineup:m1", "2026-12-01");
  const legacyV2 = {
    format: "volleyrate-backup-v2",
    exportedAt: "2026-12-10T10:00:00Z",
    matches: [m1],
    baseline: baselineV2A,
    watchlist: {
      p1: { playerKey: "p1", note: "Eski not", updatedAt: "2026-12-10T10:00:00Z" },
    },
    meta: null,
  };
  const parsed = parseLocalBackupPayload(JSON.stringify(legacyV2));
  assert.equal(parsed.matches.length, 1);
  assert.equal(parsed.watchlist.p1.note, "Eski not");
  assert.equal(parsed.setterEnrichment, null);
  assert.equal(parsed.setterBaseline, null);

  const mergedWl = mergeWatchlists(
    { p1: { playerKey: "p1", note: "Kayıtlı not", updatedAt: "2026-12-11T10:00:00Z" } },
    { p1: { playerKey: "p1", note: "", updatedAt: "2026-12-12T10:00:00Z" } }
  );
  assert.equal(mergedWl.p1.note, "Kayıtlı not");
});
