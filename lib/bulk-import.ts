import { isCompleteMatch } from "./season";
import { FormatType, MatchData, PlayerRawStats } from "./types";
import {
  isVBLineupMatch,
  VBLineupNormalizedMatch,
  vblineupToSourceMatchRecord,
} from "./vblineup-adapter";

export type DataSourceType =
  | "volleystation_format_a"
  | "volleystation_format_b"
  | "vblineup"
  | "csv"
  | "json";

export interface SourceSemantics {
  attackErrExcludesBlock: boolean | "unknown";
  receptionPosIncludesPerf: boolean | "unknown";
  blockTouchMeaning: "controlled_positive" | "all_touches" | "unknown";
  hasExactReceptionCounts: boolean;
  hasDig: boolean;
  hasAssist: boolean;
}

export interface SourceMatchRecord {
  id: string;
  source: DataSourceType;
  sourceSemantics: SourceSemantics;
  matchDate?: string;
  week?: number;
  match: MatchData;
  isComplete: boolean;
  /** Explicitly false when required per-skill fields (errors, serve attempts, setting) are absent. */
  ratingReady?: boolean;
  vblineupNormalized?: VBLineupNormalizedMatch;
  discrepancies: string[];
  importedAt: string;
}

export interface BulkImportReport {
  totalRecords: number;
  completeRecords: number;
  incompleteRecords: number;
  recordsWithDiscrepancies: number;
  records: SourceMatchRecord[];
}

export const DEFAULT_SOURCE_SEMANTICS: Record<DataSourceType, SourceSemantics> = {
  volleystation_format_a: {
    attackErrExcludesBlock: true, // Verified against Akimova 20 Dec GAL-THY: (20-3-5)/39 = 30.77% -> 31%
    receptionPosIncludesPerf: true, // Verified per VolleyStation official reception-code docs
    blockTouchMeaning: "unknown", // Kept weight = 0 until semantics confirmed
    hasExactReceptionCounts: false,
    hasDig: false,
    hasAssist: false,
  },
  volleystation_format_b: {
    attackErrExcludesBlock: "unknown",
    receptionPosIncludesPerf: "unknown",
    blockTouchMeaning: "unknown",
    hasExactReceptionCounts: false,
    hasDig: true,
    hasAssist: true,
  },
  vblineup: {
    attackErrExcludesBlock: "unknown",
    receptionPosIncludesPerf: "unknown",
    blockTouchMeaning: "unknown",
    hasExactReceptionCounts: false,
    hasDig: false,
    hasAssist: false,
  },
  csv: {
    attackErrExcludesBlock: "unknown",
    receptionPosIncludesPerf: "unknown",
    blockTouchMeaning: "unknown",
    hasExactReceptionCounts: false,
    hasDig: false,
    hasAssist: false,
  },
  json: {
    attackErrExcludesBlock: "unknown",
    receptionPosIncludesPerf: "unknown",
    blockTouchMeaning: "unknown",
    hasExactReceptionCounts: false,
    hasDig: false,
    hasAssist: false,
  },
};

/**
 * Checks imported player stats for semantic discrepancies against
 * VolleyStation Format A definitions so sources are never mixed silently.
 */
export function detectDiscrepancies(
  match: MatchData,
  source: DataSourceType,
  semantics: SourceSemantics
): string[] {
  const issues: string[] = [];
  const allPlayers = [...match.home.players, ...match.away.players];

  if (!isCompleteMatch(match)) {
    issues.push("INCOMPLETE_MATCH: One or both teams have no active players.");
  }

  if (semantics.attackErrExcludesBlock === "unknown") {
    issues.push(
      `UNVERIFIED_ATTACK_SEMANTICS (${source}): Confirm whether spikeErr excludes spikeBlock before mixing with VS Format A.`
    );
  }

  if (semantics.receptionPosIncludesPerf === "unknown") {
    issues.push(
      `UNVERIFIED_RECEPTION_SEMANTICS (${source}): Confirm whether posPct includes perfPct before mixing with VS Format A.`
    );
  }

  // Empirical cross-check: if spikeEffPct is reported, verify against (pts - err - blk) / sum
  let effMismatchCount = 0;
  let effOnlyErrMatchCount = 0;
  let posLessThanPerfCount = 0;

  for (const p of allPlayers) {
    if (p.spikeSum >= 5) {
      const calcBoth =
        ((p.spikePts - p.spikeErr - p.spikeBlock) / p.spikeSum) * 100;
      const calcErrOnly = ((p.spikePts - p.spikeErr) / p.spikeSum) * 100;
      if (Math.abs(calcBoth - p.spikeEffPct) > 3.5) {
        effMismatchCount++;
        if (Math.abs(calcErrOnly - p.spikeEffPct) <= 2.5) {
          effOnlyErrMatchCount++;
        }
      }
    }
    if (p.recSum >= 3 && p.posPct + 1 < p.perfPct) {
      posLessThanPerfCount++;
    }
  }

  if (effOnlyErrMatchCount > 0) {
    issues.push(
      `LIKELY_ERR_INCLUDES_BLOCK: ${effOnlyErrMatchCount} player(s) match (Pts - Err)/Sum rather than (Pts - Err - Block)/Sum.`
    );
  } else if (effMismatchCount > 0) {
    issues.push(
      `ATTACK_EFF_MISMATCH: ${effMismatchCount} player(s) deviate >3.5% from (Pts - Err - Block)/Sum.`
    );
  }

  if (posLessThanPerfCount > 0) {
    issues.push(
      `POS_PCT_LESS_THAN_PERF_PCT: ${posLessThanPerfCount} player(s) report posPct < perfPct (source likely separates pos-only from perf).`
    );
  }

  return issues;
}

function cleanNum(val: string | undefined): number {
  if (!val) return 0;
  const t = val.trim().replace(/[%\s\u00a0]/g, "").replace(",", ".");
  if (!t || t === "-" || t === "—") return 0;
  const n = parseFloat(t);
  return Number.isFinite(n) ? n : 0;
}

function optNum(val: string | undefined): number | undefined {
  if (val === undefined) return undefined;
  const t = val.trim();
  if (t === "" || t === "-" || t === "—" || t.toLowerCase() === "null") {
    return undefined;
  }
  const n = parseFloat(t.replace(/[%\s]/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : undefined;
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

/**
 * Imports flat player-row CSV files (comma or semicolon delimited) into
 * SourceMatchRecord[] with discrepancy flags preserved.
 */
export function importMatchesFromCsv(
  rawCsv: string,
  defaultSource: DataSourceType = "csv"
): BulkImportReport {
  const clean = rawCsv.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").trim();
  if (!clean) {
    return {
      totalRecords: 0,
      completeRecords: 0,
      incompleteRecords: 0,
      recordsWithDiscrepancies: 0,
      records: [],
    };
  }

  const lines = clean.split("\n").filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    throw new Error("CSV must contain a header row and at least one data row.");
  }

  const delimiter = lines[0].includes(";") ? ";" : ",";
  const headers = splitCsvLine(lines[0], delimiter).map((h) =>
    h.toLowerCase().replace(/[^a-z0-9]/g, "")
  );

  const col = (row: string[], ...names: string[]): string | undefined => {
    for (const name of names) {
      const idx = headers.indexOf(name.toLowerCase().replace(/[^a-z0-9]/g, ""));
      if (idx !== -1) return row[idx];
    }
    return undefined;
  };

  const groups = new Map<
    string,
    {
      id: string;
      matchDate?: string;
      week?: number;
      homeName: string;
      awayName: string;
      homePlayers: PlayerRawStats[];
      awayPlayers: PlayerRawStats[];
      source: DataSourceType;
      sourceUrl?: string;
    }
  >();

  for (let i = 1; i < lines.length; i++) {
    const row = splitCsvLine(lines[i], delimiter);
    const matchId = col(row, "matchId", "match_id", "id") || "match-1";
    const homeName = col(row, "homeTeam", "home", "evSahibi") || "Home";
    const awayName = col(row, "awayTeam", "away", "deplasman") || "Away";
    const team = col(row, "team", "takim") || homeName;
    const matchDate = col(row, "matchDate", "date", "tarih");
    const weekRaw = optNum(col(row, "week", "hafta"));
    const sourceRaw = (col(row, "source") as DataSourceType | undefined) || defaultSource;
    const sourceUrl = col(row, "sourceUrl", "url");

    let g = groups.get(matchId);
    if (!g) {
      g = {
        id: matchId,
        matchDate: matchDate || undefined,
        week: weekRaw,
        homeName,
        awayName,
        homePlayers: [],
        awayPlayers: [],
        source: sourceRaw,
        sourceUrl: sourceUrl || undefined,
      };
      groups.set(matchId, g);
    }

    const no = cleanNum(col(row, "no", "number", "jersey"));
    const name = col(row, "name", "player", "oyuncu") || `Player ${no}`;
    const isLibRaw = (col(row, "isLibero", "libero") || "").toLowerCase();
    const isLibero =
      isLibRaw === "true" || isLibRaw === "1" || isLibRaw === "l" || isLibRaw === "yes";

    const dig = optNum(col(row, "dig"));
    const assist = optNum(col(row, "assist", "ast"));
    const detectedFormat: FormatType =
      dig !== undefined || assist !== undefined ? "B" : "A";

    const player: PlayerRawStats = {
      id: `${matchId}-${team}-${no}-${i}`,
      no,
      name,
      isLibero,
      sets: [
        col(row, "s1") ?? "",
        col(row, "s2") ?? "",
        col(row, "s3") ?? "",
        col(row, "s4") ?? "",
        col(row, "s5") ?? "",
      ],
      pts: cleanNum(col(row, "pts", "points", "sum")),
      bp: cleanNum(col(row, "bp", "breakpoints")),
      bal: cleanNum(col(row, "bal", "balance", "ratio")),
      serveSum: cleanNum(col(row, "serveSum", "servesum")),
      serveErr: cleanNum(col(row, "serveErr", "serveerr")),
      ace: cleanNum(col(row, "ace", "aces")),
      serveEffPct: cleanNum(col(row, "serveEffPct", "serveeff")),
      recSum: cleanNum(col(row, "recSum", "recsum")),
      recErr: cleanNum(col(row, "recErr", "recerr")),
      posPct: cleanNum(col(row, "posPct", "recpos")),
      perfPct: cleanNum(col(row, "perfPct", "recperf")),
      spikeSum: cleanNum(col(row, "spikeSum", "attacks", "attacksum")),
      spikeErr: cleanNum(col(row, "spikeErr", "attackerr")),
      spikeBlock: cleanNum(col(row, "spikeBlock", "attackblock", "blocked")),
      spikePts: cleanNum(col(row, "spikePts", "kills", "attackpts")),
      spikeKillPct: cleanNum(col(row, "spikeKillPct", "killpct")),
      spikeEffPct: cleanNum(col(row, "spikeEffPct", "attackeff")),
      blockPts: cleanNum(col(row, "blockPts", "blocks")),
      blockTouch: cleanNum(col(row, "blockTouch", "touches")),
      dig,
      assist,
      detectedFormat,
    };

    if (team.trim().toLowerCase() === awayName.trim().toLowerCase()) {
      g.awayPlayers.push(player);
    } else {
      g.homePlayers.push(player);
    }
  }

  const records: SourceMatchRecord[] = [];
  for (const g of groups.values()) {
    const hasDig = [...g.homePlayers, ...g.awayPlayers].some(
      (p) => p.dig !== undefined
    );
    const hasAssist = [...g.homePlayers, ...g.awayPlayers].some(
      (p) => p.assist !== undefined
    );
    const baseSem = DEFAULT_SOURCE_SEMANTICS[g.source] ?? DEFAULT_SOURCE_SEMANTICS.csv;
    const semantics: SourceSemantics = {
      ...baseSem,
      hasDig: baseSem.hasDig || hasDig,
      hasAssist: baseSem.hasAssist || hasAssist,
    };

    const match: MatchData = {
      matchTitle: `${g.homeName} vs ${g.awayName}`,
      sourceUrl: g.sourceUrl,
      home: { name: g.homeName, players: g.homePlayers },
      away: { name: g.awayName, players: g.awayPlayers },
    };

    records.push({
      id: g.id,
      source: g.source,
      sourceSemantics: semantics,
      matchDate: g.matchDate,
      week: g.week,
      match,
      isComplete: isCompleteMatch(match),
      discrepancies: detectDiscrepancies(match, g.source, semantics),
      importedAt: new Date().toISOString(),
    });
  }

  return summarizeReport(records);
}

/**
 * Imports JSON files containing MatchData[], SavedMatchEntry[],
 * VolleyRate BackupPayload, or SourceMatchRecord[].
 */
export function importMatchesFromJson(
  rawJson: string,
  defaultSource: DataSourceType = "json"
): BulkImportReport {
  const parsed = JSON.parse(rawJson) as unknown;
  let items: unknown[] = [];

  if (Array.isArray(parsed)) {
    items = parsed;
  } else if (
    parsed &&
    typeof parsed === "object" &&
    Array.isArray((parsed as { matches?: unknown[] }).matches)
  ) {
    items = (parsed as { matches: unknown[] }).matches;
  } else if (
    parsed &&
    typeof parsed === "object" &&
    Array.isArray((parsed as { records?: unknown[] }).records)
  ) {
    items = (parsed as { records: unknown[] }).records;
  } else if (parsed && typeof parsed === "object" && "home" in parsed && "away" in parsed) {
    items = [parsed];
  } else {
    throw new Error("Unsupported JSON format for bulk import.");
  }

  const records: SourceMatchRecord[] = [];
  items.forEach((raw, idx) => {
    if (!raw || typeof raw !== "object") return;
    if (isVBLineupMatch(raw)) {
      records.push(vblineupToSourceMatchRecord(raw));
      return;
    }
    const obj = raw as Record<string, unknown>;
    const match = (
      obj.match && typeof obj.match === "object" ? obj.match : obj
    ) as MatchData;
    if (!match?.home?.players || !match?.away?.players) return;

    const source = (obj.source as DataSourceType | undefined) ?? defaultSource;
    const baseSem =
      (obj.sourceSemantics as SourceSemantics | undefined) ??
      DEFAULT_SOURCE_SEMANTICS[source] ??
      DEFAULT_SOURCE_SEMANTICS.json;
    const allP = [...match.home.players, ...match.away.players];
    const semantics: SourceSemantics = {
      ...baseSem,
      hasDig: baseSem.hasDig || allP.some((p) => typeof p.dig === "number"),
      hasAssist:
        baseSem.hasAssist || allP.some((p) => typeof p.assist === "number"),
    };

    const id =
      typeof obj.id === "string"
        ? obj.id
        : match.sourceUrl || `json-match-${idx + 1}`;

    records.push({
      id,
      source,
      sourceSemantics: semantics,
      matchDate:
        typeof obj.matchDate === "string"
          ? obj.matchDate
          : typeof obj.savedAt === "string"
            ? obj.savedAt
            : match.fetchedAt,
      week: typeof obj.week === "number" ? obj.week : undefined,
      match,
      isComplete: isCompleteMatch(match),
      discrepancies: detectDiscrepancies(match, source, semantics),
      importedAt: new Date().toISOString(),
    });
  });

  return summarizeReport(records);
}

function summarizeReport(records: SourceMatchRecord[]): BulkImportReport {
  const completeRecords = records.filter((r) => r.isComplete).length;
  const recordsWithDiscrepancies = records.filter(
    (r) => r.discrepancies.length > 0
  ).length;
  return {
    totalRecords: records.length,
    completeRecords,
    incompleteRecords: records.length - completeRecords,
    recordsWithDiscrepancies,
    records,
  };
}
