import {
  LIBERO_V1_ENGINE_VERSION,
  LIBERO_V1_VALIDATION_NOTE,
  LiberoPriorHistory,
  rateLiberoV1Frozen,
} from "./scoring-libero-v1";
import {
  LiberoProfileEnrichmentRow,
  NextGenBaseline,
} from "./scoring-nextgen-pilot";
import {
  rateVBLineupPlayer,
  VBLineupBaseline,
} from "./scoring-vblineup-v2";
import { VBLineupNormalizedMatch } from "./vblineup-adapter";

export interface LiberoEnrichmentFile {
  schema_version?: string;
  liberos_count?: number;
  expected_libero_match_rows?: number;
  matched_libero_match_rows?: number;
  clean_pct_present_rows?: number;
  coverage_pct?: number;
  rows: Record<string, LiberoProfileEnrichmentRow>;
}

export interface LiberoMatchComparisonRow {
  playerId: string;
  name: string;
  team: string;
  matchId: string;
  matchDate: string;
  opponent: string;
  setsPlayed: number;
  roleTag: "neutral" | "rec" | "def";
  oldRating: number;
  pilotRating: number;
  delta: number;
  coverage: number;
  confidence: number;
  recErrorPctUsed: number | null;
  skills: {
    recQ: number;
    recW: number;
    digQ: number;
    digW: number;
  };
}

export interface LiberoSeasonComparisonRow {
  playerId: string;
  name: string;
  team: string;
  matches: number;
  oldAvg: number;
  pilotAvg: number;
  delta: number;
  avgCoverage: number;
  avgConfidence: number;
  primaryRole: "neutral" | "rec" | "def";
  logs: LiberoMatchComparisonRow[];
}

export interface LiberoComparisonReport {
  engineVersion: string;
  validationNote: string;
  seasons: LiberoSeasonComparisonRow[];
  totalRows: number;
}

function r2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function buildLiberoComparisonReport(
  matches: VBLineupNormalizedMatch[],
  v2Baseline: VBLineupBaseline,
  liberoEnrichment: LiberoEnrichmentFile,
  liberoBaseline: NextGenBaseline
): LiberoComparisonReport {
  const ordered = matches
    .filter((m) => m.boxscoreComplete && Boolean(m.home && m.away))
    .sort((a, b) => a.matchDate.localeCompare(b.matchDate) || a.matchId.localeCompare(b.matchId));

  const dates = Array.from(new Set(ordered.map((m) => m.matchDate))).sort();
  const priorHist = new Map<string, LiberoPriorHistory>();
  const byPlayer = new Map<string, LiberoMatchComparisonRow[]>();
  let totalRows = 0;

  for (const date of dates) {
    const dayMatches = ordered.filter((m) => m.matchDate === date);
    for (const m of dayMatches) {
      const pairs = [
        { side: m.home, opp: m.away.name },
        { side: m.away, opp: m.home.name },
      ];
      for (const { side, opp } of pairs) {
        for (const pl of side.players) {
          if (!pl.isActive || pl.position !== "L") continue;
          const lr = liberoEnrichment.rows[`${pl.playerId}::${m.matchId}`] ?? null;
          const oldR = rateVBLineupPlayer(pl, v2Baseline);
          const pilotR = rateLiberoV1Frozen(
            pl,
            liberoBaseline,
            lr,
            priorHist.get(pl.playerId) ?? null
          );
          const row: LiberoMatchComparisonRow = {
            playerId: pl.playerId,
            name: pl.name,
            team: side.name,
            matchId: m.matchId,
            matchDate: m.matchDate,
            opponent: opp,
            setsPlayed: pl.setsPlayed ?? 0,
            roleTag: pilotR.roleTag,
            oldRating: r2(oldR.exactRating),
            pilotRating: r2(pilotR.exactRating),
            delta: r2(pilotR.exactRating - oldR.exactRating),
            coverage: r2(pilotR.coverage),
            confidence: r2(pilotR.confidence),
            recErrorPctUsed: pilotR.diagnostics.recErrorPctUsed,
            skills: {
              recQ: r2(pilotR.skills.reception_quality?.contribution ?? 0),
              recW: r2(pilotR.skills.reception_workload?.contribution ?? 0),
              digQ: r2(pilotR.skills.dig_quality?.contribution ?? 0),
              digW: r2(pilotR.skills.dig_workload?.contribution ?? 0),
            },
          };
          const list = byPlayer.get(pl.playerId) ?? [];
          list.push(row);
          byPlayer.set(pl.playerId, list);
          totalRows += 1;
        }
      }
    }

    // Update causal opportunity history strictly AFTER scoring this date
    for (const m of dayMatches) {
      for (const side of [m.home, m.away]) {
        for (const pl of side.players) {
          if (!pl.isActive || pl.position !== "L") continue;
          const prev = priorHist.get(pl.playerId) ?? { matches: 0, recAtt: 0, digs: 0 };
          prev.matches += 1;
          prev.recAtt += pl.receptionAttempts ?? 0;
          prev.digs += pl.digs ?? 0;
          priorHist.set(pl.playerId, prev);
        }
      }
    }
  }

  const seasons: LiberoSeasonComparisonRow[] = Array.from(byPlayer.values())
    .map((logs) => {
      const n = logs.length;
      const latest = logs[logs.length - 1];
      const oldAvg = r2(logs.reduce((s, r) => s + r.oldRating, 0) / n);
      const pilotAvg = r2(logs.reduce((s, r) => s + r.pilotRating, 0) / n);
      return {
        playerId: latest.playerId,
        name: latest.name,
        team: latest.team,
        matches: n,
        oldAvg,
        pilotAvg,
        delta: r2(pilotAvg - oldAvg),
        avgCoverage: r2(logs.reduce((s, r) => s + r.coverage, 0) / n),
        avgConfidence: r2(logs.reduce((s, r) => s + r.confidence, 0) / n),
        primaryRole: latest.roleTag,
        logs: [...logs].reverse(),
      };
    })
    .sort((a, b) => b.pilotAvg - a.pilotAvg);

  return {
    engineVersion: LIBERO_V1_ENGINE_VERSION,
    validationNote: LIBERO_V1_VALIDATION_NOTE,
    seasons,
    totalRows,
  };
}
