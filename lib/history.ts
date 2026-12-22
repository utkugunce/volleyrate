import { MatchData, Position, RatedPlayer } from "./types";

export const HISTORY_STORAGE_KEY = "volleyrate_match_history_v1";

export interface BackupPayload {
  version: number;
  exportedAt: string;
  matches: SavedMatchEntry[];
  playerOverrides: Record<string, Position>;
}

export function getPlayerOverrideKey(
  teamName: string,
  playerName: string
): string {
  const norm = (s: string) =>
    s.trim().toLocaleLowerCase("tr-TR").replace(/\s+/g, " ");
  return `${norm(teamName)}::${norm(playerName)}`;
}

export function createBackupPayload(
  matches: SavedMatchEntry[],
  playerOverrides: Record<string, Position> = {}
): BackupPayload {
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    matches,
    playerOverrides,
  };
}

export function parseBackupPayload(rawJson: string): BackupPayload {
  const parsed = JSON.parse(rawJson) as unknown;
  // Accept both full backup envelope and raw array of SavedMatchEntry
  if (Array.isArray(parsed)) {
    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      matches: deduplicateHistory(parsed as SavedMatchEntry[]),
      playerOverrides: {},
    };
  }
  if (
    parsed &&
    typeof parsed === "object" &&
    Array.isArray((parsed as BackupPayload).matches)
  ) {
    const obj = parsed as BackupPayload;
    const validOverrides: Record<string, Position> = {};
    if (obj.playerOverrides && typeof obj.playerOverrides === "object") {
      for (const [k, v] of Object.entries(obj.playerOverrides)) {
        if (v === "OH" || v === "OPP" || v === "MB" || v === "S" || v === "L") {
          validOverrides[k] = v;
        }
      }
    }
    return {
      version: obj.version ?? 1,
      exportedAt: obj.exportedAt ?? new Date().toISOString(),
      matches: deduplicateHistory(obj.matches),
      playerOverrides: validOverrides,
    };
  }
  throw new Error("Geçersiz yedek dosyası formatı.");
}

export interface SavedPlayerRating {
  id: string;
  no: number;
  name: string;
  position: Position;
  finalRating: number;
  exactRating: number;
}

export interface SavedMatchEntry {
  id: string;
  savedAt: string;
  sourceLabel: string;
  week?: number; // e.g. 1..30 (optional user/auto assigned league week)
  match: MatchData;
  homeOverrides: Record<string, Position>;
  awayOverrides: Record<string, Position>;
  summary: {
    homeName: string;
    awayName: string;
    homeAvg: number;
    awayAvg: number;
    mvpName: string;
    mvpRating: number;
    activeCount: number;
  };
  ratings: {
    home: SavedPlayerRating[];
    away: SavedPlayerRating[];
  };
}

/**
 * Attempts to detect league week number from match title or metadata.
 * Matches patterns like "20. Hafta", "Hafta 20", "Round 12", "Week 5".
 */
export function detectWeekFromMatch(match: MatchData): number | undefined {
  const text = `${match.matchTitle ?? ""}`;
  const patterns = [
    /(\d{1,2})\s*\.\s*hafta/i,
    /hafta\s*(\d{1,2})/i,
    /round\s*(\d{1,2})/i,
    /week\s*(\d{1,2})/i,
  ];
  for (const pat of patterns) {
    const m = text.match(pat);
    if (m?.[1]) {
      const n = parseInt(m[1], 10);
      if (n >= 1 && n <= 40) return n;
    }
  }
  return undefined;
}

export function getMatchHistoryId(match: MatchData): string {
  if (match.sourceUrl && match.sourceUrl.trim()) {
    try {
      const u = new URL(match.sourceUrl.trim());
      const vsMatch = u.pathname.match(/\/matches\/(\d+)/i);
      if (vsMatch?.[1]) {
        return `vs:${u.hostname.toLowerCase()}:${vsMatch[1]}`;
      }
      const cleanPath = u.pathname
        .replace(/^\/(tr|en)\//i, "/")
        .replace(/\/+$/, "")
        .toLowerCase();
      return `url:${u.hostname.toLowerCase()}${cleanPath}`;
    } catch {
      return `url:${match.sourceUrl.trim().split(/[?#]/)[0].replace(/\/+$/, "").toLowerCase()}`;
    }
  }
  const h = match.home.name.trim().toLowerCase();
  const a = match.away.name.trim().toLowerCase();
  const sig = `${match.home.players.length}-${match.away.players.length}-${match.home.players
    .slice(0, 3)
    .map((p) => p.pts)
    .join(",")}`;
  return `match:${h}__${a}__${sig}`;
}

export function deduplicateHistory(entries: SavedMatchEntry[]): SavedMatchEntry[] {
  const byId = new Map<string, SavedMatchEntry>();
  for (const entry of entries) {
    const canonicalId = getMatchHistoryId(entry.match);
    const normalizedEntry: SavedMatchEntry = { ...entry, id: canonicalId };
    const existing = byId.get(canonicalId);
    if (!existing) {
      byId.set(canonicalId, normalizedEntry);
    } else {
      // Keep the entry with more active players/teams; tie-break by newer savedAt
      const curCount =
        (existing.match.home.players.length > 0 ? 1 : 0) +
        (existing.match.away.players.length > 0 ? 1 : 0);
      const newCount =
        (normalizedEntry.match.home.players.length > 0 ? 1 : 0) +
        (normalizedEntry.match.away.players.length > 0 ? 1 : 0);
      if (
        newCount > curCount ||
        (newCount === curCount &&
          new Date(normalizedEntry.savedAt).getTime() >
            new Date(existing.savedAt).getTime())
      ) {
        byId.set(canonicalId, normalizedEntry);
      }
    }
  }
  return Array.from(byId.values()).sort(
    (a, b) => new Date(b.savedAt).getTime() - new Date(a.savedAt).getTime()
  );
}

export function loadHistory(): SavedMatchEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return deduplicateHistory(parsed as SavedMatchEntry[]);
  } catch {
    return [];
  }
}

export function persistHistory(entries: SavedMatchEntry[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // IndexedDB is the primary unlimited store; ignore localStorage quota errors
  }
}

export function buildHistoryEntry(
  match: MatchData,
  sourceLabel: string,
  ratedHome: RatedPlayer[],
  ratedAway: RatedPlayer[],
  homeOverrides: Record<string, Position>,
  awayOverrides: Record<string, Position>,
  week?: number
): SavedMatchEntry {
  const activeHome = ratedHome.filter((p) => p.isActive);
  const activeAway = ratedAway.filter((p) => p.isActive);
  const allActive = [...activeHome, ...activeAway];

  const homeAvg =
    activeHome.length > 0
      ? activeHome.reduce((s, p) => s + p.exactRating, 0) / activeHome.length
      : 0;
  const awayAvg =
    activeAway.length > 0
      ? activeAway.reduce((s, p) => s + p.exactRating, 0) / activeAway.length
      : 0;

  const sortedAll = [...allActive].sort((a, b) => b.exactRating - a.exactRating);
  const mvp = sortedAll[0];

  const toSnapshot = (p: RatedPlayer): SavedPlayerRating => ({
    id: p.id,
    no: p.no,
    name: p.name,
    position: p.position,
    finalRating: p.finalRating,
    exactRating: Number(p.exactRating.toFixed(2)),
  });

  return {
    id: getMatchHistoryId(match),
    savedAt: new Date().toISOString(),
    sourceLabel,
    week: week ?? detectWeekFromMatch(match),
    match,
    homeOverrides,
    awayOverrides,
    summary: {
      homeName: match.home.name,
      awayName: match.away.name,
      homeAvg: Number(homeAvg.toFixed(1)),
      awayAvg: Number(awayAvg.toFixed(1)),
      mvpName: mvp?.name ?? "—",
      mvpRating: mvp?.finalRating ?? 0,
      activeCount: allActive.length,
    },
    ratings: {
      home: activeHome.map(toSnapshot),
      away: activeAway.map(toSnapshot),
    },
  };
}

export function upsertHistoryEntry(
  existing: SavedMatchEntry[],
  entry: SavedMatchEntry
): SavedMatchEntry[] {
  const prev = existing.find((e) => e.id === entry.id);
  const merged: SavedMatchEntry = {
    ...entry,
    // Preserve manually assigned week if incoming update has none
    week: entry.week ?? prev?.week,
  };
  const filtered = existing.filter((e) => e.id !== entry.id);
  return [merged, ...filtered];
}
