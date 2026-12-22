import assert from "node:assert/strict";
import test from "node:test";
import {
  buildLocalBackupPayload,
  computeIncrementalMerge,
  parseLocalBackupPayload,
} from "../lib/data-center";
import { buildScoutingProfiles } from "../lib/player-scouting";
import { VBLINEUP_FALLBACK_BASELINE } from "../lib/scoring-vblineup-v2";
import {
  buildTeamAnalytics,
  getTeamStrengthsAndWeaknesses,
} from "../lib/team-analytics";
import {
  normalizeVBLineupMatch,
  VBLineupMatchRaw,
} from "../lib/vblineup-adapter";
import {
  buildWeeklyReport,
  buildWeeklyReportCsv,
  compareWeeklyTeamStandouts,
  WeeklyTeamStandout,
} from "../lib/weekly-reports";
import { sortMatchEntries } from "../lib/ui-helpers";

function makeSampleRawMatch(
  id: string,
  week: number,
  date: string,
  homeName: string,
  awayName: string,
  homeSets: number,
  awaySets: number,
  homeEff: number,
  complete = true
): VBLineupMatchRaw {
  return {
    schema_version: "vblineup-boxscore-0.1",
    source: "VBLineup",
    source_url: `https://example.com/${id}`,
    match_id: id,
    competition: "Sultanlar Ligi",
    season: "2026/27",
    match_date: date,
    week,
    title: `${homeName} - ${awayName}`,
    home_sets: homeSets,
    away_sets: awaySets,
    status: complete ? "completed" : "pending",
    boxscore_complete: complete,
    rating_ready: false,
    unavailable_metrics: [],
    teams: [
      {
        name: homeName,
        players: [
          {
            player_id: "p1",
            name: "Star OH",
            jersey_number: 7,
            position: "OH",
            source_position: "outside hitter",
            sets_played: homeSets + awaySets,
            points: 20,
            balance_source: 12,
            block_points: 2,
            aces: 2,
            errors_total_source: 4,
            attack_kills: 16,
            attack_kill_pct: 50,
            attack_attempts: 32,
            attack_eff_pct: homeEff,
            reception_attempts: 20,
            reception_positive_pct: 55,
            reception_perfect_pct: 30,
            digs: 10,
            dig_success_pct: 50,
          },
          {
            player_id: "s1",
            name: "Setter One",
            jersey_number: 3,
            position: "S",
            source_position: "setter",
            sets_played: homeSets + awaySets,
            points: 3,
            balance_source: 1,
            block_points: 1,
            aces: 1,
            errors_total_source: 1,
            attack_kills: 1,
            attack_kill_pct: 50,
            attack_attempts: 2,
            attack_eff_pct: 50,
            reception_attempts: 0,
            reception_positive_pct: null,
            reception_perfect_pct: null,
            digs: 6,
            dig_success_pct: 40,
          },
        ],
      },
      {
        name: awayName,
        players: [
          {
            player_id: "p2",
            name: "Away MB",
            jersey_number: 11,
            position: "MB",
            source_position: "middle blocker",
            sets_played: homeSets + awaySets,
            points: 10,
            balance_source: 6,
            block_points: 4,
            aces: 1,
            errors_total_source: 2,
            attack_kills: 5,
            attack_kill_pct: 45,
            attack_attempts: 11,
            attack_eff_pct: 30,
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
}

test("Phase 1: buildTeamAnalytics computes normalized metrics, splits, and strengths", () => {
  const m1 = normalizeVBLineupMatch(
    makeSampleRawMatch("m1", 1, "2026-10-03", "Team A", "Team B", 3, 1, 38)
  );
  const m2 = normalizeVBLineupMatch(
    makeSampleRawMatch("m2", 2, "2026-10-10", "Team B", "Team A", 0, 3, 15)
  );
  const { teams, leagueAvg } = buildTeamAnalytics(
    [m1, m2],
    VBLINEUP_FALLBACK_BASELINE
  );
  assert.equal(teams.length, 2);
  const teamA = teams.find((t) => t.name === "Team A")!;
  assert.equal(teamA.matches, 2);
  assert.equal(teamA.wins, 2);
  assert.equal(teamA.losses, 0);
  assert.equal(teamA.home.matches, 1);
  assert.equal(teamA.away.matches, 1);
  assert.ok(teamA.blocksPerSet > 0);
  assert.ok(leagueAvg.avgPlayerRating > 0);
  const sw = getTeamStrengthsAndWeaknesses(teamA, leagueAvg);
  assert.ok(Array.isArray(sw.strengths) && Array.isArray(sw.weaknesses));
});

test("Phase 2: buildScoutingProfiles computes percentiles, trends, and skill profiles", () => {
  const m1 = normalizeVBLineupMatch(
    makeSampleRawMatch("m1", 1, "2026-10-03", "Team A", "Team B", 3, 0, 40)
  );
  const profiles = buildScoutingProfiles([m1], VBLINEUP_FALLBACK_BASELINE);
  assert.equal(profiles.length, 3);
  const oh = profiles.find((p) => p.name === "Star OH")!;
  assert.equal(oh.posRank, 1);
  assert.equal(oh.posPercentile, 100);
  assert.equal(oh.sampleMeaningful, false);
  const setter = profiles.find((p) => p.name === "Setter One")!;
  assert.equal(setter.isLimited, true);
  assert.equal(setter.isProvisional, true);
});

test("Phase 3: buildWeeklyReport excludes setters from MVP and exports BOM CSV", () => {
  const m1 = normalizeVBLineupMatch(
    makeSampleRawMatch("m1", 5, "2026-11-01", "Team A", "Team B", 3, 0, 42)
  );
  const scouting = buildScoutingProfiles([m1], VBLINEUP_FALLBACK_BASELINE);
  const report = buildWeeklyReport(
    [m1],
    5,
    VBLINEUP_FALLBACK_BASELINE,
    scouting,
    2
  );
  assert.equal(report.matchesCount, 1);
  assert.ok(report.mvp !== null);
  assert.notEqual(report.mvp.position, "S");
  const csv = buildWeeklyReportCsv(report);
  assert.ok(csv.startsWith("\uFEFF"));
  assert.ok(csv.includes("Star OH"));
  assert.ok(csv.includes(";"));
});

test("Phase 4: computeIncrementalMerge skips duplicates, incomplete, and preserves existing", () => {
  const existing = [
    makeSampleRawMatch("m1", 1, "2026-10-03", "Team A", "Team B", 3, 0, 35),
  ];
  const incoming = [
    makeSampleRawMatch("m1", 1, "2026-10-03", "Team A", "Team B", 3, 0, 99), // duplicate
    makeSampleRawMatch("m2", 2, "2026-10-10", "Team A", "Team C", 3, 1, 28), // new complete
    makeSampleRawMatch("m3", 3, "2026-10-17", "Team B", "Team C", 0, 0, 0, false), // incomplete
    { bad: true }, // invalid
  ];
  const res = computeIncrementalMerge(existing, incoming);
  assert.equal(res.addedCount, 1);
  assert.equal(res.skippedDuplicates, 1);
  assert.equal(res.incompleteCount, 1);
  assert.equal(res.invalidCount, 1);
  assert.equal(res.merged.length, 2);
  // Existing record preserved untouched (eff 35, not 99)
  assert.equal(res.merged[0].teams[0].players[0].attack_eff_pct, 35);

  // Backup round-trip
  const backup = buildLocalBackupPayload({
    matches: res.merged,
    baseline: null,
    watchlist: {
      "Team A::p1": {
        playerKey: "Team A::p1",
        note: "Key OH target",
        updatedAt: "2026-12-22T00:00:00Z",
      },
    },
    meta: null,
  });
  const parsed = parseLocalBackupPayload(JSON.stringify(backup));
  assert.equal(parsed.matches.length, 2);
  assert.equal(parsed.watchlist["Team A::p1"].note, "Key OH target");
});

test("Phase 4: computeIncrementalMerge reconciles postponed match date without duplicating or altering stats", () => {
  const existing = [
    makeSampleRawMatch(
      "vblineup:aras-kargo-izmir-vs-fenerbahce-istanbul-2026-11-22",
      10,
      "2026-11-22",
      "Aras Kargo İzmir",
      "Fenerbahçe İstanbul",
      0,
      3,
      31
    ),
  ];
  const incomingCorrected = [
    makeSampleRawMatch(
      "vblineup:aras-kargo-izmir-vs-fenerbahce-istanbul-2026-11-22",
      10,
      "2026-12-22",
      "Aras Kargo İzmir",
      "Fenerbahçe İstanbul",
      0,
      3,
      99 // must NOT overwrite existing stats
    ),
  ];
  const res = computeIncrementalMerge(existing, incomingCorrected);
  assert.equal(res.addedCount, 0);
  assert.equal(res.updatedDatesCount, 1);
  assert.equal(res.skippedDuplicates, 0);
  assert.equal(res.merged.length, 1);
  assert.equal(res.merged[0].match_date, "2026-12-22");
  assert.equal(res.merged[0].teams[0].players[0].attack_eff_pct, 31);
});

test("Match table jersey sorting is numeric and keeps missing numbers last in both directions", () => {
  const sample = [
    { name: "Missing Null", jerseyNumber: null, points: 5, exactRating: 6.1 },
    { name: "Ten", jerseyNumber: 10, points: 12, exactRating: 7.5 },
    { name: "Two", jerseyNumber: 2, points: 8, exactRating: 6.8 },
    { name: "Missing Zero", jerseyNumber: 0, points: 1, exactRating: 5.5 },
    { name: "One", jerseyNumber: 1, points: 20, exactRating: 8.2 },
    { name: "Twelve", jerseyNumber: 12, points: 15, exactRating: 7.0 },
  ];

  const asc = sortMatchEntries(sample, "jersey", "asc");
  assert.deepEqual(
    asc.map((p) => p.name),
    ["One", "Two", "Ten", "Twelve", "Missing Null", "Missing Zero"]
  );

  const desc = sortMatchEntries(sample, "jersey", "desc");
  assert.deepEqual(
    desc.map((p) => p.name),
    ["Twelve", "Ten", "Two", "One", "Missing Null", "Missing Zero"]
  );
});

test("Weekly team ranking: wins first, set diff, verified point diff/set, set-weighted rating, deterministic tie", () => {
  const mk = (overrides: Partial<WeeklyTeamStandout>): WeeklyTeamStandout => ({
    team: "Team",
    opponent: "Opp",
    matchId: "m1",
    scoreLabel: "3–0",
    won: true,
    setsWon: 3,
    setsLost: 0,
    setDiff: 3,
    pointDiffPerSet: null,
    avgRating: 6.5,
    exposureSets: 18,
    attackEffPct: 30,
    blocksPerSet: 2,
    acesPerSet: 1,
    ...overrides,
  });

  // 1. THY 3-0 Galatasaray must rank above Galatasaray
  const thy = mk({ team: "THY", opponent: "Galatasaray", scoreLabel: "3–0", won: true, setDiff: 3, avgRating: 6.8 });
  const gs = mk({ team: "Galatasaray", opponent: "THY", scoreLabel: "0–3", won: false, setsWon: 0, setsLost: 3, setDiff: -3, avgRating: 7.4 });
  assert.ok(compareWeeklyTeamStandouts(thy, gs) < 0);

  // 2. VakıfBank 3-2 Beşiktaş must rank above Beşiktaş even if Beşiktaş's player average is higher
  const vb = mk({ team: "VakıfBank", opponent: "Beşiktaş", scoreLabel: "3–2", won: true, setsWon: 3, setsLost: 2, setDiff: 1, avgRating: 6.4 });
  const bjk = mk({ team: "Beşiktaş", opponent: "VakıfBank", scoreLabel: "2–3", won: false, setsWon: 2, setsLost: 3, setDiff: -1, avgRating: 8.1 });
  assert.ok(compareWeeklyTeamStandouts(vb, bjk) < 0);

  // 3. Equal set differential breaks tie by verified pointDiffPerSet when both exist
  const tA = mk({ team: "A", won: true, setDiff: 2, pointDiffPerSet: 4.5, avgRating: 6.2 });
  const tB = mk({ team: "B", won: true, setDiff: 2, pointDiffPerSet: 3.0, avgRating: 7.5 });
  assert.ok(compareWeeklyTeamStandouts(tA, tB) < 0);

  // 4. Missing pointDiffPerSet skips cleanly to weighted avgRating (never fabricates 0)
  const mA = mk({ team: "A", won: true, setDiff: 2, pointDiffPerSet: null, avgRating: 6.2 });
  const mB = mk({ team: "B", won: true, setDiff: 2, pointDiffPerSet: 3.0, avgRating: 7.5 });
  assert.ok(compareWeeklyTeamStandouts(mB, mA) < 0);

  // 5. Full sort order matches expectations
  const sorted = [gs, bjk, vb, thy].sort(compareWeeklyTeamStandouts);
  assert.deepEqual(
    sorted.map((t) => t.team),
    ["THY", "VakıfBank", "Beşiktaş", "Galatasaray"]
  );
});

test("Weekly report CSV includes TAKIM PERFORMANSLARI matching the new ranking", () => {
  const m1 = normalizeVBLineupMatch(
    makeSampleRawMatch("m1", 1, "2026-10-05", "VakıfBank", "Beşiktaş", 3, 2, 22)
  );
  const m2 = normalizeVBLineupMatch(
    makeSampleRawMatch("m2", 1, "2026-10-05", "THY", "Galatasaray", 3, 0, 35)
  );
  const report = buildWeeklyReport([m1, m2], 1, VBLINEUP_FALLBACK_BASELINE, [], 1);
  assert.equal(report.allTeamPerformances.length, 4);
  assert.equal(report.standoutTeams[0].team, "THY");
  assert.equal(report.standoutTeams[1].team, "VakıfBank");
  assert.equal(report.strongLosses.length, 2);

  const csv = buildWeeklyReportCsv(report);
  assert.ok(csv.includes("TAKIM PERFORMANSLARI"));
  assert.ok(csv.includes("Oyuncu Puan Ortalaması (Set Ağırlıklı)"));
  const thyPos = csv.indexOf('"THY"');
  const vbPos = csv.indexOf('"VakıfBank"');
  assert.ok(thyPos > 0 && vbPos > thyPos);
});
