import test from "node:test";
import assert from "node:assert/strict";
import { DEMO_MATCH } from "../lib/demo-data";
import {
  buildHistoryEntry,
  createBackupPayload,
  deduplicateHistory,
  getMatchHistoryId,
  getPlayerOverrideKey,
  parseBackupPayload,
  upsertHistoryEntry,
} from "../lib/history";
import type { SavedMatchEntry } from "../lib/history";
import { detectTeamPositions } from "../lib/positions";
import { DEFAULT_CONFIG, rateTeam } from "../lib/scoring";
import { aggregateSeasonStats, isCompleteMatch } from "../lib/season";
import type { MatchData, PlayerRawStats } from "../lib/types";

function makePlayer(overrides: Partial<PlayerRawStats>): PlayerRawStats {
  return {
    id: overrides.id ?? `p-${Math.random().toString(36).slice(2, 8)}`,
    no: overrides.no ?? 1,
    name: overrides.name ?? "Test Player",
    isLibero: overrides.isLibero ?? false,
    sets: overrides.sets ?? ["1", "1", "1", "", ""],
    pts: overrides.pts ?? 0,
    bp: overrides.bp ?? 0,
    bal: overrides.bal ?? 0,
    serveSum: overrides.serveSum ?? 0,
    serveErr: overrides.serveErr ?? 0,
    ace: overrides.ace ?? 0,
    serveEffPct: overrides.serveEffPct ?? 0,
    recSum: overrides.recSum ?? 0,
    recErr: overrides.recErr ?? 0,
    posPct: overrides.posPct ?? 0,
    perfPct: overrides.perfPct ?? 0,
    spikeSum: overrides.spikeSum ?? 0,
    spikeErr: overrides.spikeErr ?? 0,
    spikeBlock: overrides.spikeBlock ?? 0,
    spikePts: overrides.spikePts ?? 0,
    spikeKillPct: overrides.spikeKillPct ?? 0,
    spikeEffPct: overrides.spikeEffPct ?? 0,
    blockPts: overrides.blockPts ?? 0,
    blockTouch: overrides.blockTouch ?? 0,
    dig: overrides.dig,
    assist: overrides.assist,
    detectedFormat: overrides.detectedFormat ?? "A",
  };
}

function makeMatch(idNum: number, homePlayers: PlayerRawStats[], awayPlayers: PlayerRawStats[]): MatchData {
  return {
    matchTitle: `Team A vs Team B - ${idNum}`,
    sourceUrl: `https://sultanlar.volleystation.com/tr/matches/${idNum}/`,
    home: { name: "Team A", players: homePlayers },
    away: { name: "Team B", players: awayPlayers },
  };
}

test("1. History removes 50-match cap and supports backup/restore round-trip", () => {
  let entries: SavedMatchEntry[] = [];
  for (let i = 1; i <= 75; i++) {
    const m = makeMatch(
      1000 + i,
      [makePlayer({ id: `h-${i}`, name: `Player H${i}`, pts: i })],
      [makePlayer({ id: `a-${i}`, name: `Player A${i}`, pts: i })]
    );
    const rHome = rateTeam(m.home.players, DEFAULT_CONFIG);
    const rAway = rateTeam(m.away.players, DEFAULT_CONFIG);
    const entry = buildHistoryEntry(m, "Test", rHome, rAway, {}, {});
    entries = upsertHistoryEntry(entries, entry);
  }
  assert.equal(entries.length, 75, "All 75 matches should be retained without 50-match cap");

  const overrides = { [getPlayerOverrideKey("Team A", "Player H1")]: "OPP" as const };
  const backupJson = JSON.stringify(createBackupPayload(entries, overrides));
  const restored = parseBackupPayload(backupJson);
  assert.equal(restored.matches.length, 75);
  assert.equal(restored.playerOverrides[getPlayerOverrideKey("Team A", "Player H1")], "OPP");

  // Legacy array format should also restore cleanly
  const legacyRestored = parseBackupPayload(JSON.stringify(entries.slice(0, 5)));
  assert.equal(legacyRestored.matches.length, 5);

  // Invalid envelope should throw
  assert.throws(() => parseBackupPayload(JSON.stringify({ bad: true })));
});

test("2a. Zero reception attempts must not grant positive reception points", () => {
  const playerNoRec = makePlayer({
    id: "oh-no-rec",
    name: "No Reception OH",
    sets: ["1", "1", "1", "1", ""],
    pts: 10,
    recSum: 0,
    recErr: 0,
    posPct: 0,
    perfPct: 0,
    spikeSum: 20,
    spikePts: 10,
    spikeKillPct: 50,
    spikeEffPct: 30,
  });

  const [rated] = rateTeam([playerNoRec], DEFAULT_CONFIG, { "oh-no-rec": "OH" });
  assert.equal(rated.breakdown.subScores.receptionImpact, 0);
  assert.equal(rated.breakdown.reception, 0);
});

test("2b. Distinguish missing stats (undefined) from actual zeros (0) for Libero", () => {
  const libMissing = makePlayer({
    id: "lib-missing",
    isLibero: true,
    sets: ["*", "*", "*", "", ""],
    recSum: 20,
    recErr: 1,
    posPct: 60,
    perfPct: 30,
    dig: undefined,
  });
  const libZero = makePlayer({
    ...libMissing,
    id: "lib-zero",
    dig: 0,
  });

  const [ratedMissing, ratedZero] = rateTeam([libMissing, libZero], DEFAULT_CONFIG);
  assert.notEqual(
    ratedMissing.exactRating,
    ratedZero.exactRating,
    "Missing dig (undefined) and actual zero dig (0) should follow distinct Libero formulas"
  );
});

test("2c. Additional assists or digs must never reduce a setter's rating", () => {
  const assistValues = [undefined, 0, 5, 15, 25, 45];
  const ratingsByAssist = assistValues.map((assist) => {
    const s = makePlayer({
      id: "setter",
      sets: ["1", "1", "1", "1", ""],
      serveSum: 16,
      serveErr: 1,
      ace: 1,
      serveEffPct: 10,
      spikeSum: 2,
      spikePts: 1,
      pts: 3,
      blockPts: 1,
      blockTouch: 2,
      assist,
      dig: undefined,
    });
    return rateTeam([s], DEFAULT_CONFIG, { setter: "S" })[0].exactRating;
  });

  for (let i = 1; i < ratingsByAssist.length; i++) {
    assert.ok(
      ratingsByAssist[i] >= ratingsByAssist[i - 1],
      `Expected non-decreasing rating as assist rises: ${ratingsByAssist.join(", ")}`
    );
  }

  const digValues = [undefined, 0, 1, 3, 8, 14];
  const ratingsByDig = digValues.map((dig) => {
    const s = makePlayer({
      id: "setter",
      sets: ["1", "1", "1", "1", ""],
      serveSum: 16,
      serveErr: 1,
      ace: 1,
      serveEffPct: 10,
      spikeSum: 2,
      spikePts: 1,
      pts: 3,
      blockPts: 1,
      blockTouch: 2,
      assist: 20,
      dig,
    });
    return rateTeam([s], DEFAULT_CONFIG, { setter: "S" })[0].exactRating;
  });

  for (let i = 1; i < ratingsByDig.length; i++) {
    assert.ok(
      ratingsByDig[i] >= ratingsByDig[i - 1],
      `Expected non-decreasing rating as dig rises: ${ratingsByDig.join(", ")}`
    );
  }
});

test("3. Position detection classifies Stysiak as OPP and persists player-level overrides", () => {
  const posMap = detectTeamPositions(DEMO_MATCH.home.players);
  const stysiak = DEMO_MATCH.home.players.find((p) => p.name.includes("Stysiak"));
  const vargas = DEMO_MATCH.home.players.find((p) => p.name.includes("Vargas"));
  const gizem = DEMO_MATCH.home.players.find((p) => p.name.includes("Gizem"));
  const drca = DEMO_MATCH.home.players.find((p) => p.name.includes("Drča"));
  const eda = DEMO_MATCH.home.players.find((p) => p.name.includes("Eda Erdem"));

  assert.ok(stysiak && vargas && gizem && drca && eda);
  assert.equal(posMap[stysiak.id], "OPP", "Magdalena Stysiak must be detected as OPP, not MB");
  assert.equal(posMap[vargas.id], "OPP");
  assert.equal(posMap[gizem.id], "L");
  assert.equal(posMap[drca.id], "S");
  assert.equal(posMap[eda.id], "MB");

  // Player-level override persists across matches in season aggregation
  const m1 = makeMatch(
    2001,
    [makePlayer({ id: "p1", name: "Override Star", recSum: 10, posPct: 50, spikeSum: 10, spikePts: 5, spikeKillPct: 50, spikeEffPct: 30 })],
    [makePlayer({ id: "p2", name: "Opponent One", pts: 5, spikeSum: 10, spikePts: 5, spikeKillPct: 50, spikeEffPct: 30 })]
  );
  const m2 = makeMatch(
    2002,
    [makePlayer({ id: "p1-new", name: "Override Star", recSum: 12, posPct: 55, spikeSum: 14, spikePts: 7, spikeKillPct: 50, spikeEffPct: 30 })],
    [makePlayer({ id: "p2-new", name: "Opponent Two", pts: 6, spikeSum: 12, spikePts: 6, spikeKillPct: 50, spikeEffPct: 30 })]
  );
  const e1 = buildHistoryEntry(m1, "Test", rateTeam(m1.home.players, DEFAULT_CONFIG), rateTeam(m1.away.players, DEFAULT_CONFIG), {}, {});
  const e2 = buildHistoryEntry(m2, "Test", rateTeam(m2.home.players, DEFAULT_CONFIG), rateTeam(m2.away.players, DEFAULT_CONFIG), {}, {});

  const globalOverrides = { [getPlayerOverrideKey("Team A", "Override Star")]: "OPP" as const };
  const season = aggregateSeasonStats([e1, e2], DEFAULT_CONFIG, globalOverrides);
  const star = season.players.find((p) => p.name === "Override Star");
  assert.ok(star);
  assert.equal(star.position, "OPP");
  assert.equal(star.matches, 2);
});

test("4. Incomplete single-team matches are excluded from season stats, MVP, and Dream Team; min criteria apply", () => {
  const completeMatch = DEMO_MATCH;
  const completeEntry = buildHistoryEntry(
    completeMatch,
    "Complete",
    rateTeam(completeMatch.home.players, DEFAULT_CONFIG),
    rateTeam(completeMatch.away.players, DEFAULT_CONFIG),
    {},
    {}
  );

  const singleTeamMatch = makeMatch(
    3001,
    [makePlayer({ id: "solo", name: "Single Team Superstar", sets: ["1", "1", "1", "", ""], pts: 35, bp: 15, bal: 20, spikeSum: 40, spikePts: 30, spikeKillPct: 75, spikeEffPct: 65, ace: 5 })],
    [] // Away team missing!
  );
  const incompleteEntry = buildHistoryEntry(
    singleTeamMatch,
    "Incomplete",
    rateTeam(singleTeamMatch.home.players, DEFAULT_CONFIG),
    [],
    {},
    {}
  );

  assert.equal(isCompleteMatch(completeMatch), true);
  assert.equal(isCompleteMatch(singleTeamMatch), false);

  const season = aggregateSeasonStats([completeEntry, incompleteEntry], DEFAULT_CONFIG);
  assert.equal(season.totalMatches, 1);
  assert.equal(season.incompleteMatches, 1);
  assert.equal(
    season.players.some((p) => p.name === "Single Team Superstar"),
    false,
    "Players from single-team imports must be excluded from season stats/MVP/Dream Team"
  );

  // Deduplication across /tr/ and /en/ URLs keeps the complete 2-team version
  const trId = getMatchHistoryId({
    ...singleTeamMatch,
    sourceUrl: "https://sultanlar.volleystation.com/tr/matches/9999/",
  });
  const enId = getMatchHistoryId({
    ...singleTeamMatch,
    sourceUrl: "https://sultanlar.volleystation.com/en/matches/9999?tab=stats",
  });
  assert.equal(trId, enId);

  const dup1 = { ...incompleteEntry, id: trId, match: { ...singleTeamMatch, sourceUrl: "https://sultanlar.volleystation.com/tr/matches/9999/" } };
  const dup2 = { ...completeEntry, id: enId, match: { ...completeMatch, sourceUrl: "https://sultanlar.volleystation.com/en/matches/9999/" } };
  const deduped = deduplicateHistory([dup1, dup2]);
  assert.equal(deduped.length, 1);
  assert.equal(isCompleteMatch(deduped[0].match), true);

  // Minimum participation criteria filter qualifiedPlayers & topRated
  const m2 = makeMatch(
    4002,
    [makePlayer({ id: "reg", name: "Regular Starter", sets: ["1", "1", "1", "", ""], pts: 12, spikeSum: 20, spikePts: 10, spikeKillPct: 50, spikeEffPct: 30 })],
    [makePlayer({ id: "opp-a", name: "Opp Starter", sets: ["1", "1", "1", "", ""], pts: 10, spikeSum: 20, spikePts: 8, spikeKillPct: 40, spikeEffPct: 20 })]
  );
  const m3 = makeMatch(
    4003,
    [
      makePlayer({ id: "reg-2", name: "Regular Starter", sets: ["1", "1", "1", "", ""], pts: 14, spikeSum: 22, spikePts: 12, spikeKillPct: 55, spikeEffPct: 35 }),
      makePlayer({ id: "cameo", name: "One Point Cameo", sets: ["*", "", "", "", ""], pts: 5, spikeSum: 5, spikePts: 5, spikeKillPct: 100, spikeEffPct: 100 }),
    ],
    [makePlayer({ id: "opp-b", name: "Opp Starter", sets: ["1", "1", "1", "", ""], pts: 9, spikeSum: 20, spikePts: 7, spikeKillPct: 35, spikeEffPct: 15 })]
  );
  const s2 = buildHistoryEntry(m2, "T", rateTeam(m2.home.players, DEFAULT_CONFIG), rateTeam(m2.away.players, DEFAULT_CONFIG), {}, {});
  const s3 = buildHistoryEntry(m3, "T", rateTeam(m3.home.players, DEFAULT_CONFIG), rateTeam(m3.away.players, DEFAULT_CONFIG), {}, {});

  const qualifiedSeason = aggregateSeasonStats([s2, s3], DEFAULT_CONFIG, {}, { minMatches: 2, minEffSets: 3 });
  assert.equal(qualifiedSeason.qualifiedPlayers.some((p) => p.name === "One Point Cameo"), false);
  assert.equal(qualifiedSeason.topRated?.name, "Regular Starter");
});
