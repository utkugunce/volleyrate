import test from "node:test";
import assert from "node:assert/strict";
import { buildRobustBaseline } from "../lib/baselines-v2";
import { DEFAULT_SOURCE_SEMANTICS } from "../lib/bulk-import";
import { DEMO_MATCH } from "../lib/demo-data";
import { reconcileWithVolleyStation } from "../lib/reconcile";
import { deriveNetAttackFromRoundedEff } from "../lib/scoring-v2";
import { vblineupToSourceMatchRecord } from "../lib/vblineup-adapter";

test("zero-MAD fallback uses documented pooled non-zero IQR/RMS scale instead of dividing by zero", () => {
  // Sparse ace/set distribution: >60% zeros -> MAD = 0
  const sparse = [
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    0.25, 0.33, 0.5, 0.5, 0.67, 0.75, 1.0, 1.0, 1.25, 1.5,
  ];
  const fallback = { median: 0, scale: 0.45, sampleCount: 0, source: "prior" as const };
  const b = buildRobustBaseline(sparse, fallback, 20);
  assert.equal(b.median, 0);
  assert.equal(b.scaleMethod, "pooled_nonzero_iqr");
  assert.ok(b.scale > 0 && Number.isFinite(b.scale));
  assert.ok(b.notes && b.notes.includes("Zero-MAD"));

  // Smaller non-zero pool (5..9 non-zero values) falls back to pooled_nonzero_rms
  const tinyNonZero = [
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0.25, 0.5, 0.5, 0.75, 1.0,
  ];
  const b2 = buildRobustBaseline(tinyNonZero, fallback, 20);
  assert.equal(b2.scaleMethod, "pooled_nonzero_rms");
  assert.ok(b2.scale > 0);
});

test("deriveNetAttackFromRoundedEff returns exact_unique when uniquely identified, interval otherwise", () => {
  // Akimova: 39 attempts, eff=31% -> 12/39 = 30.77% -> 31% (unique!)
  const akimova = deriveNetAttackFromRoundedEff(39, 31);
  assert.equal(akimova.status, "exact_unique");
  assert.equal(akimova.net, 12);
  assert.deepEqual(akimova.candidates, [12]);

  // Large attempts (200): both 59 (29.5%) and 60 (30.0%) round to 30% -> interval_estimate
  const ambiguous = deriveNetAttackFromRoundedEff(200, 30);
  assert.equal(ambiguous.status, "interval_estimate");
  assert.deepEqual(ambiguous.candidates, [59, 60]);
  assert.ok(ambiguous.min < ambiguous.max);

  // Zero/null attempts -> no_attempts
  const empty = deriveNetAttackFromRoundedEff(0, 0);
  assert.equal(empty.status, "no_attempts");
  assert.equal(empty.net, 0);
});

test("reconcileWithVolleyStation matches by date & team pair and flags conflicts without overwriting", () => {
  const vb = vblineupToSourceMatchRecord({
    schema_version: "vblineup-boxscore-0.1",
    source: "VBLineup",
    source_url: "https://vblineup.com/tr/women-sultanlar2027/matches/fenerbahce-istanbul-vs-vakifbank-istanbul-2026-12-20",
    match_id: "vblineup:fb-vb-2026-12-20",
    competition: "Sultanlar Ligi",
    season: "2026/27",
    match_date: "2026-12-20",
    week: 14,
    title: "Fenerbahçe İstanbul 3–2 VakıfBank İstanbul",
    home_sets: 3,
    away_sets: 2,
    status: "finished",
    boxscore_complete: true,
    rating_ready: false,
    unavailable_metrics: ["attack_errors", "serve_errors", "reception_errors"],
    teams: [
      {
        name: "Fenerbahçe İstanbul",
        players: [
          {
            player_id: "melissa-vargas",
            name: "Melissa Vargas",
            jersey_number: 4,
            position: "OPP",
            source_position: "Pasör Çaprazı",
            sets_played: 5,
            points: 28,
            balance_source: 14,
            block_points: 2,
            aces: 4,
            errors_total_source: 8,
            attack_kills: 22,
            attack_kill_pct: 43,
            attack_attempts: 51,
            attack_eff_pct: 35, // Intentional conflict vs DEMO_MATCH 27%
            reception_attempts: 1,
            reception_positive_pct: 0,
            reception_perfect_pct: 0,
            digs: 4,
            dig_success_pct: 40,
          },
        ],
      },
      {
        name: "VakıfBank İstanbul",
        players: [
          {
            player_id: "zehra-gunes",
            name: "Zehra Güneş",
            jersey_number: 6,
            position: "MB",
            source_position: "Orta Oyuncu",
            sets_played: 5,
            points: 15,
            balance_source: 11,
            block_points: 4,
            aces: 1,
            errors_total_source: 2,
            attack_kills: 10,
            attack_kill_pct: 53,
            attack_attempts: 19,
            attack_eff_pct: 42,
            reception_attempts: 0,
            reception_positive_pct: null,
            reception_perfect_pct: null,
            digs: 3,
            dig_success_pct: 50,
          },
        ],
      },
    ],
  });

  const vsRecord = {
    id: "vs:2602784",
    source: "volleystation_format_a" as const,
    sourceSemantics: DEFAULT_SOURCE_SEMANTICS.volleystation_format_a,
    matchDate: "2026-12-20",
    match: DEMO_MATCH,
    isComplete: true,
    discrepancies: [],
    importedAt: new Date().toISOString(),
  };

  const report = reconcileWithVolleyStation([vb], [vsRecord]);
  assert.equal(report.matchedCount, 1);
  assert.equal(report.totalFilledFields > 0, true);
  assert.ok(
    report.results[0].conflicts.some(
      (c) =>
        c.playerName === "Melissa Vargas" &&
        c.field === "attack_eff_pct" &&
        c.vblineupValue === 35 &&
        c.volleystationValue === 27 &&
        c.resolution === "kept_both_flagged"
    )
  );
  // Missing setting_attempts/setting_errors/dig_attempts must remain explicitly unresolved
  assert.ok(report.results[0].unresolvedFields.includes("setting_attempts"));
  assert.ok(report.results[0].unresolvedFields.includes("dig_attempts"));
});
