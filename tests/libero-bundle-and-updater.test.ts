import test from "node:test";
import assert from "node:assert/strict";
import { classifyAndPlanImportFiles } from "../lib/data-center";
import { LiberoEnrichmentFile } from "../lib/libero-comparison";
import { NextGenBaseline } from "../lib/scoring-nextgen-pilot";
import { VBLineupMatchRaw } from "../lib/vblineup-adapter";

const m1: VBLineupMatchRaw = {
  schema_version: "vblineup-boxscore-0.1",
  source: "VBLineup",
  source_url: "https://vblineup.com/tr/women-sultanlar2027/matches/m1",
  match_id: "vblineup:m1",
  competition: "Sultanlar Ligi",
  season: "2026/27",
  match_date: "2026-12-01",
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
          player_id: "l1",
          name: "Lib 1",
          jersey_number: 1,
          position: "L",
          source_position: "Libero",
          sets_played: 3,
          points: 0,
          balance_source: 0,
          block_points: 0,
          aces: 0,
          errors_total_source: 0,
          attack_kills: 0,
          attack_kill_pct: null,
          attack_attempts: 0,
          attack_eff_pct: null,
          reception_attempts: 15,
          reception_positive_pct: 60,
          reception_perfect_pct: 33,
          digs: 10,
          dig_success_pct: 70,
        },
      ],
    },
    {
      name: "Away",
      players: [
        {
          player_id: "a1",
          name: "Away 1",
          jersey_number: 2,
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
          reception_attempts: 12,
          reception_positive_pct: 50,
          reception_perfect_pct: 25,
          digs: 5,
          dig_success_pct: 50,
        },
      ],
    },
  ],
};

const liberoEnrich: LiberoEnrichmentFile = {
  schema_version: "vblineup-libero-enrichment-0.1",
  liberos_count: 1,
  expected_libero_match_rows: 1,
  matched_libero_match_rows: 1,
  clean_pct_present_rows: 1,
  coverage_pct: 100,
  rows: {
    "l1::vblineup:m1": {
      player_id: "l1",
      match_id: "vblineup:m1",
      reception_attempts: 15,
      reception_positive_pct: 60,
      reception_perfect_pct: 33,
      reception_clean_pct: 93.3,
      digs: 10,
      dig_success_pct: 70,
    },
  },
};

const liberoBase: NextGenBaseline = {
  baselineVersion: "libero-v1-role-aware-frozen-test",
  trainDates: ["2026-10-03"],
  trainMatches: 1,
  stats: { L: {}, OH: {}, OPP: {}, MB: {} },
  priors: { recQuality: 0.28, digSuccessPct: 65, attackEffPct: { OH: 24, OPP: 29, MB: 36 } },
  roleZShift: { L: 0, OH: 0, OPP: 0, MB: 0 },
  compositeScale: { L: 1, OH: 1, OPP: 1, MB: 1 },
};

test("bundle-v1 extracts optional liberoEnrichment and liberoBaseline cleanly", () => {
  const bundle = {
    format: "volleyrate-bundle-v1",
    schemaVersion: 1,
    generatedAt: "2026-12-22T20:00:00Z",
    matches: [m1],
    baseline: null,
    setterEnrichment: null,
    setterBaseline: null,
    liberoEnrichment: liberoEnrich,
    liberoBaseline: liberoBase,
  };
  const plan = classifyAndPlanImportFiles({
    inputs: [{ fileName: "volleyrate-bundle.json", rawText: JSON.stringify(bundle) }],
    currentMatches: [],
    currentBaselineV2: null,
    currentSetterEnrichment: null,
    currentSetterBaseline: null,
  });
  assert.equal(plan.hasValidData, true);
  assert.equal(plan.hasErrors, false);
  assert.equal(plan.liberoEnrichmentToSave?.matched_libero_match_rows, 1);
  assert.equal(plan.liberoBaselineToSave?.baselineVersion, liberoBase.baselineVersion);
});

test("legacy 4-file bundle without libero fields remains 100% backward compatible", () => {
  const legacyBundle = {
    format: "volleyrate-bundle-v1",
    schemaVersion: 1,
    generatedAt: "2026-12-22T18:00:00Z",
    matches: [m1],
    baseline: null,
    setterEnrichment: null,
    setterBaseline: null,
  };
  const plan = classifyAndPlanImportFiles({
    inputs: [{ fileName: "volleyrate-bundle-4file.json", rawText: JSON.stringify(legacyBundle) }],
    currentMatches: [],
    currentBaselineV2: null,
    currentSetterEnrichment: null,
    currentSetterBaseline: null,
  });
  assert.equal(plan.hasValidData, true);
  assert.equal(plan.hasErrors, false);
  assert.equal(plan.liberoEnrichmentToSave, null);
  assert.equal(plan.liberoBaselineToSave, null);
  assert.equal(plan.matchesMerge?.addedCount, 1);
});
