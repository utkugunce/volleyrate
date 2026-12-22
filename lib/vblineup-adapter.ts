import type { Position } from "./types";
import type { SourceMatchRecord, SourceSemantics } from "./bulk-import";

/**
 * Exact shape produced by tools/vblineup_importer/vblineup_import.py
 * (schema_version: "vblineup-boxscore-0.1").
 */
export interface VBLineupPlayerRaw {
  player_id: string;
  name: string;
  jersey_number: number;
  position: Position | null;
  source_position: string | null;
  sets_played: number | null;
  points: number | null;
  balance_source: number | null;
  block_points: number | null;
  aces: number | null;
  /** Aggregate total errors — MUST NOT be copied into attack/serve/reception errors. */
  errors_total_source: number | null;
  attack_kills: number | null;
  attack_kill_pct: number | null;
  attack_attempts: number | null;
  attack_eff_pct: number | null;
  reception_attempts: number | null;
  reception_positive_pct: number | null;
  reception_perfect_pct: number | null;
  digs: number | null;
  dig_success_pct: number | null;
  warning?: string;
}

export interface VBLineupTeamRaw {
  name: string;
  players: VBLineupPlayerRaw[];
}

export interface VBLineupMatchRaw {
  schema_version: "vblineup-boxscore-0.1";
  source: "VBLineup";
  source_url: string;
  match_id: string;
  competition: string;
  season: string;
  match_date: string;
  week: number | null;
  title: string;
  home_sets: number;
  away_sets: number;
  status: string;
  boxscore_complete: boolean;
  rating_ready: boolean;
  unavailable_metrics: string[];
  teams: [VBLineupTeamRaw, VBLineupTeamRaw] | VBLineupTeamRaw[];
  imported_at?: string;
}

export interface VBLineupNormalizedPlayer {
  playerId: string;
  name: string;
  jerseyNumber: number;
  position: Position | null;
  sourcePosition: string | null;
  setsPlayed: number | null;
  isActive: boolean;
  points: number | null;
  balanceSource: number | null;
  blockPoints: number | null;
  aces: number | null;
  /** Kept strictly separate from skill errors. */
  errorsTotalSource: number | null;
  attackKills: number | null;
  attackKillPct: number | null;
  attackAttempts: number | null;
  attackEffPct: number | null;
  /** Always null/missing in vblineup-boxscore-0.1 (never coerced to 0). */
  attackErrors: null;
  attackBlocked: null;
  serveAttempts: null;
  serveErrors: null;
  receptionAttempts: number | null;
  receptionPositivePct: number | null;
  receptionPerfectPct: number | null;
  receptionErrors: null;
  blockTouches: null;
  settingAttempts: null;
  settingErrors: null;
  assists: null;
  digs: number | null;
  digSuccessPct: number | null;
  warning?: string;
}

export interface VBLineupNormalizedMatch {
  matchId: string;
  sourceUrl: string;
  competition: string;
  season: string;
  matchDate: string;
  week: number | null;
  title: string;
  homeSets: number;
  awaySets: number;
  boxscoreComplete: boolean;
  ratingReady: boolean;
  unavailableMetrics: string[];
  home: { name: string; players: VBLineupNormalizedPlayer[] };
  away: { name: string; players: VBLineupNormalizedPlayer[] };
  discrepancies: string[];
}

export const VBLINEUP_SEMANTICS: SourceSemantics = {
  attackErrExcludesBlock: "unknown", // Individual attack errors/blocks absent in vblineup-boxscore-0.1
  receptionPosIncludesPerf: "unknown", // Verify independently (README notes İlkin Aydın perf% discrepancy vs VS)
  blockTouchMeaning: "unknown", // block_touches unavailable
  hasExactReceptionCounts: false,
  hasDig: true, // Raw dig count & dig_success_pct present (dig_attempts absent)
  hasAssist: false, // Setting attempts/errors/assists absent
};

export function isVBLineupMatch(obj: unknown): obj is VBLineupMatchRaw {
  return (
    typeof obj === "object" &&
    obj !== null &&
    (obj as VBLineupMatchRaw).schema_version === "vblineup-boxscore-0.1" &&
    Array.isArray((obj as VBLineupMatchRaw).teams)
  );
}

/**
 * Normalizes a vblineup-boxscore-0.1 match while strictly preserving:
 * - actual source position (null if unknown)
 * - null for every unavailable/missing metric (never replaced with 0)
 * - errors_total_source kept separate from individual skill errors
 * - ratingReady = false until verified source-specific field mapping exists
 */
export function normalizeVBLineupMatch(
  raw: VBLineupMatchRaw
): VBLineupNormalizedMatch {
  if (raw.teams.length !== 2) {
    throw new Error(
      `Expected exactly 2 teams in ${raw.match_id}, got ${raw.teams.length}`
    );
  }

  const discrepancies: string[] = [
    "AGGREGATE_ERRORS_ONLY: errors_total_source is not split into attack/serve/reception/blocked errors.",
    "MISSING_SETTING_DATA: setting_attempts, setting_errors, and assists are unavailable.",
    "MISSING_SERVE_ATTEMPTS: serve_attempts and serve_errors are unavailable.",
    "MISSING_BLOCK_TOUCHES: block_touches are unavailable.",
    "UNVERIFIED_RECEPTION_OVERLAP: Verify reception_positive_pct vs reception_perfect_pct against VolleyStation before mixing.",
  ];

  const mapPlayer = (p: VBLineupPlayerRaw): VBLineupNormalizedPlayer => {
    if (p.warning) {
      discrepancies.push(`PLAYER_WARNING (${p.name}): ${p.warning}`);
    }
    const setsPlayed = p.sets_played;
    const isActive = typeof setsPlayed === "number" && setsPlayed > 0;
    return {
      playerId: p.player_id,
      name: p.name,
      jerseyNumber: p.jersey_number,
      position: p.position ?? null,
      sourcePosition: p.source_position ?? null,
      setsPlayed,
      isActive,
      points: p.points,
      balanceSource: p.balance_source,
      blockPoints: p.block_points,
      aces: p.aces,
      errorsTotalSource: p.errors_total_source,
      attackKills: p.attack_kills,
      attackKillPct: p.attack_kill_pct,
      attackAttempts: p.attack_attempts,
      attackEffPct: p.attack_eff_pct,
      attackErrors: null,
      attackBlocked: null,
      serveAttempts: null,
      serveErrors: null,
      receptionAttempts: p.reception_attempts,
      receptionPositivePct: p.reception_positive_pct,
      receptionPerfectPct: p.reception_perfect_pct,
      receptionErrors: null,
      blockTouches: null,
      settingAttempts: null,
      settingErrors: null,
      assists: null,
      digs: p.digs,
      digSuccessPct: p.dig_success_pct,
      warning: p.warning,
    };
  };

  const homePlayers = raw.teams[0].players.map(mapPlayer);
  const awayPlayers = raw.teams[1].players.map(mapPlayer);

  return {
    matchId: raw.match_id,
    sourceUrl: raw.source_url,
    competition: raw.competition,
    season: raw.season,
    matchDate: raw.match_date,
    week: raw.week,
    title: raw.title,
    homeSets: raw.home_sets,
    awaySets: raw.away_sets,
    boxscoreComplete:
      raw.boxscore_complete &&
      homePlayers.some((p) => p.isActive) &&
      awayPlayers.some((p) => p.isActive),
    ratingReady: false,
    unavailableMetrics: [...(raw.unavailable_metrics ?? [])],
    home: { name: raw.teams[0].name, players: homePlayers },
    away: { name: raw.teams[1].name, players: awayPlayers },
    discrepancies,
  };
}

/**
 * Converts a VBLineup match into a SourceMatchRecord compatible with the
 * existing bulk-import pipeline WITHOUT fabricating unavailable zero values.
 * Because `PlayerRawStats` requires numeric fields in v1, unavailable fields
 * are strictly isolated in `vblineupRaw` and flagged in `discrepancies`, and
 * `ratingReady` stays false.
 */
export function vblineupToSourceMatchRecord(
  raw: VBLineupMatchRaw
): SourceMatchRecord & {
  ratingReady: false;
  vblineupNormalized: VBLineupNormalizedMatch;
} {
  const norm = normalizeVBLineupMatch(raw);

  const toStubStats = (
    p: VBLineupNormalizedPlayer,
    idx: number,
    teamPrefix: string
  ) => ({
    id: `${teamPrefix}-${p.playerId || idx}`,
    no: p.jerseyNumber,
    name: p.name,
    isLibero: p.position === "L",
    // Do NOT fabricate starter/sub rotation markers from sets_played
    sets: ["", "", "", "", ""] as [string, string, string, string, string],
    pts: p.points ?? 0,
    bp: 0, // Unavailable — see vblineupNormalized
    bal: p.balanceSource ?? 0,
    serveSum: 0, // Unavailable — see vblineupNormalized
    serveErr: 0, // Unavailable — see vblineupNormalized
    ace: p.aces ?? 0,
    serveEffPct: 0, // Unavailable — see vblineupNormalized
    recSum: p.receptionAttempts ?? 0,
    recErr: 0, // Unavailable — see vblineupNormalized
    posPct: p.receptionPositivePct ?? 0,
    perfPct: p.receptionPerfectPct ?? 0,
    spikeSum: p.attackAttempts ?? 0,
    spikeErr: 0, // Unavailable (NOT errors_total_source!) — see vblineupNormalized
    spikeBlock: 0, // Unavailable — see vblineupNormalized
    spikePts: p.attackKills ?? 0,
    spikeKillPct: p.attackKillPct ?? 0,
    spikeEffPct: p.attackEffPct ?? 0,
    blockPts: p.blockPoints ?? 0,
    blockTouch: 0, // Unavailable — see vblineupNormalized
    dig: p.digs === null ? undefined : p.digs,
    assist: undefined, // Unavailable
    detectedFormat: "A" as const,
  });

  const homeActive = norm.home.players.some((p) => p.isActive);
  const awayActive = norm.away.players.some((p) => p.isActive);

  return {
    id: norm.matchId,
    source: "vblineup",
    sourceSemantics: VBLINEUP_SEMANTICS,
    matchDate: norm.matchDate,
    week: norm.week ?? undefined,
    match: {
      matchTitle: norm.title,
      sourceUrl: norm.sourceUrl,
      home: {
        name: norm.home.name,
        setsWon: norm.homeSets,
        players: norm.home.players.map((p, i) => toStubStats(p, i, "h")),
      },
      away: {
        name: norm.away.name,
        setsWon: norm.awaySets,
        players: norm.away.players.map((p, i) => toStubStats(p, i, "a")),
      },
      fetchedAt: raw.imported_at,
    },
    isComplete: norm.boxscoreComplete && homeActive && awayActive,
    ratingReady: false,
    discrepancies: norm.discrepancies,
    importedAt: raw.imported_at ?? new Date().toISOString(),
    vblineupNormalized: norm,
  };
}
