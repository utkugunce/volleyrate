import test from "node:test";
import assert from "node:assert/strict";
import { importMatchesFromJson } from "../lib/bulk-import";
import {
  isVBLineupMatch,
  normalizeVBLineupMatch,
  VBLineupMatchRaw,
} from "../lib/vblineup-adapter";

const SAMPLE_VBLINEUP: VBLineupMatchRaw = {
  schema_version: "vblineup-boxscore-0.1",
  source: "VBLineup",
  source_url:
    "https://vblineup.com/tr/women-sultanlar2027/matches/galatasaray-istanbul-vs-turk-hava-yollari-istanbul-2026-12-20",
  match_id:
    "vblineup:galatasaray-istanbul-vs-turk-hava-yollari-istanbul-2026-12-20",
  competition: "Sultanlar Ligi",
  season: "2026/27",
  match_date: "2026-12-20",
  week: 14,
  title: "Galatasaray İstanbul 0–3 Türk Hava Yolları İstanbul",
  home_sets: 0,
  away_sets: 3,
  status: "finished",
  boxscore_complete: true,
  rating_ready: false,
  unavailable_metrics: [
    "attack_errors",
    "attack_blocked",
    "serve_attempts",
    "serve_errors",
    "reception_errors",
    "block_touches",
    "setting_attempts",
    "setting_errors",
    "assists",
    "dig_attempts",
  ],
  teams: [
    {
      name: "Galatasaray İstanbul",
      players: [
        {
          player_id: "vita-akimova",
          name: "Vita Akimova",
          jersey_number: 22,
          position: "OPP",
          source_position: "Pasör Çaprazı",
          sets_played: 3,
          points: 22,
          balance_source: 17,
          block_points: 0,
          aces: 2,
          errors_total_source: 5,
          attack_kills: 20,
          attack_kill_pct: 51,
          attack_attempts: 39,
          attack_eff_pct: 31,
          reception_attempts: 0,
          reception_positive_pct: null,
          reception_perfect_pct: null,
          digs: 5,
          dig_success_pct: 38,
        },
      ],
    },
    {
      name: "Türk Hava Yolları İstanbul",
      players: [
        {
          player_id: "ayca-aykac",
          name: "Ayça Aykaç",
          jersey_number: 5,
          position: "L",
          source_position: "Libero",
          sets_played: 3,
          points: 0,
          balance_source: -3,
          block_points: 0,
          aces: 0,
          errors_total_source: 3,
          attack_kills: 0,
          attack_kill_pct: null,
          attack_attempts: 0,
          attack_eff_pct: null,
          reception_attempts: 26,
          reception_positive_pct: 54,
          reception_perfect_pct: 27,
          digs: 9,
          dig_success_pct: 45,
        },
      ],
    },
  ],
};

test("vblineup adapter preserves actual positions, nulls, and aggregate errors separately", () => {
  assert.equal(isVBLineupMatch(SAMPLE_VBLINEUP), true);

  const norm = normalizeVBLineupMatch(SAMPLE_VBLINEUP);
  assert.equal(norm.ratingReady, false);
  assert.equal(norm.boxscoreComplete, true);

  const akimova = norm.home.players[0];
  assert.equal(akimova.position, "OPP");
  assert.equal(akimova.errorsTotalSource, 5);
  assert.equal(akimova.attackErrors, null, "Must never copy aggregate errors to attack_errors");
  assert.equal(akimova.serveErrors, null, "Must never copy aggregate errors to serve_errors");
  assert.equal(akimova.receptionErrors, null, "Must never copy aggregate errors to reception_errors");
  assert.equal(akimova.receptionPositivePct, null, "Unknown values must stay null, never 0");
  assert.equal(akimova.assists, null);

  const ayca = norm.away.players[0];
  assert.equal(ayca.position, "L");
  assert.equal(ayca.attackEffPct, null, "Null attack_eff_pct must stay null, never 0");
});

test("bulk-import recognizes vblineup-boxscore-0.1 JSON and keeps ratingReady=false", () => {
  const report = importMatchesFromJson(JSON.stringify([SAMPLE_VBLINEUP]));
  assert.equal(report.totalRecords, 1);
  assert.equal(report.completeRecords, 1);
  assert.equal(report.records[0].source, "vblineup");
  assert.equal(report.records[0].ratingReady, false);
  assert.ok(report.records[0].vblineupNormalized);
  assert.ok(
    report.records[0].discrepancies.some((d) =>
      d.includes("AGGREGATE_ERRORS_ONLY")
    )
  );
  assert.equal(report.records[0].match.home.players[0].spikeErr, 0);
  assert.equal(
    report.records[0].vblineupNormalized?.home.players[0].attackErrors,
    null
  );
});
