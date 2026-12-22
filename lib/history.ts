import { MatchData, Position, RatedPlayer } from "./types";

export const HISTORY_STORAGE_KEY = "volleyrate_match_history_v1";
const MAX_HISTORY_ITEMS = 50;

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

export function getMatchHistoryId(match: MatchData): string {
  if (match.sourceUrl && match.sourceUrl.trim()) {
    return `url:${match.sourceUrl.trim().replace(/\/+$/, "").toLowerCase()}`;
  }
  const h = match.home.name.trim().toLowerCase();
  const a = match.away.name.trim().toLowerCase();
  const sig = `${match.home.players.length}-${match.away.players.length}-${match.home.players
    .slice(0, 3)
    .map((p) => p.pts)
    .join(",")}`;
  return `match:${h}__${a}__${sig}`;
}

export function loadHistory(): SavedMatchEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed as SavedMatchEntry[];
  } catch {
    return [];
  }
}

export function persistHistory(entries: SavedMatchEntry[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      HISTORY_STORAGE_KEY,
      JSON.stringify(entries.slice(0, MAX_HISTORY_ITEMS))
    );
  } catch {
    // Handle quota exceeded gracefully by trimming oldest entries
    try {
      window.localStorage.setItem(
        HISTORY_STORAGE_KEY,
        JSON.stringify(entries.slice(0, 15))
      );
    } catch {
      // Ignore storage errors
    }
  }
}

export function buildHistoryEntry(
  match: MatchData,
  sourceLabel: string,
  ratedHome: RatedPlayer[],
  ratedAway: RatedPlayer[],
  homeOverrides: Record<string, Position>,
  awayOverrides: Record<string, Position>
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
  const filtered = existing.filter((e) => e.id !== entry.id);
  return [entry, ...filtered].slice(0, MAX_HISTORY_ITEMS);
}
