import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_SOURCE_SEMANTICS,
  detectDiscrepancies,
  importMatchesFromCsv,
  importMatchesFromJson,
} from "../lib/bulk-import";
import { DEMO_MATCH } from "../lib/demo-data";

test("bulk-import CSV parses complete match and flags unverified source semantics", () => {
  const csv = [
    "matchId;matchDate;week;homeTeam;awayTeam;team;no;name;isLibero;s1;s2;s3;pts;bp;bal;serveSum;serveErr;ace;serveEffPct;recSum;recErr;posPct;perfPct;spikeSum;spikeErr;spikeBlock;spikePts;spikeKillPct;spikeEffPct;blockPts;blockTouch;dig;assist",
    "m1;2026-12-20;12;GAL;THY;GAL;4;Akimova;false;1;1;1;22;9;12;15;2;2;10;0;0;0;0;39;3;5;20;51;31;1;2;;",
    "m1;2026-12-20;12;GAL;THY;THY;2;Ayca;true;*;*;*;0;0;0;0;0;0;0;18;1;61;33;0;0;0;0;0;0;0;0;12;",
  ].join("\n");

  const report = importMatchesFromCsv(csv, "csv");
  assert.equal(report.totalRecords, 1);
  assert.equal(report.completeRecords, 1);
  assert.equal(report.incompleteRecords, 0);
  assert.equal(report.records[0].week, 12);
  assert.equal(report.records[0].match.away.players[0].dig, 12);
  assert.equal(report.records[0].match.home.players[0].dig, undefined);
  // Unverified CSV semantics should be explicitly flagged, not silently assumed
  assert.ok(
    report.records[0].discrepancies.some((d) =>
      d.includes("UNVERIFIED_ATTACK_SEMANTICS")
    )
  );
  assert.ok(
    report.records[0].discrepancies.some((d) =>
      d.includes("UNVERIFIED_RECEPTION_SEMANTICS")
    )
  );
});

test("bulk-import detects likely Err-includes-Block discrepancy against VS Format A", () => {
  const suspiciousMatch = {
    ...DEMO_MATCH,
    home: {
      name: "Test Home",
      players: [
        {
          ...DEMO_MATCH.home.players[2],
          spikeSum: 20,
          spikePts: 10,
          spikeErr: 4,
          spikeBlock: 3,
          // Reports (10 - 4)/20 = 30% instead of (10 - 4 - 3)/20 = 15%!
          spikeEffPct: 30,
        },
      ],
    },
  };
  const issues = detectDiscrepancies(
    suspiciousMatch,
    "vblineup",
    DEFAULT_SOURCE_SEMANTICS.vblineup
  );
  assert.ok(
    issues.some((i) => i.includes("LIKELY_ERR_INCLUDES_BLOCK")),
    `Expected LIKELY_ERR_INCLUDES_BLOCK, got: ${issues.join("; ")}`
  );
});

test("bulk-import JSON supports MatchData[] and preserves source metadata", () => {
  const report = importMatchesFromJson(
    JSON.stringify([DEMO_MATCH]),
    "volleystation_format_a"
  );
  assert.equal(report.totalRecords, 1);
  assert.equal(report.completeRecords, 1);
  assert.equal(report.records[0].source, "volleystation_format_a");
  assert.equal(
    report.records[0].sourceSemantics.attackErrExcludesBlock,
    true
  );
  assert.equal(
    report.records[0].sourceSemantics.receptionPosIncludesPerf,
    true
  );
});
