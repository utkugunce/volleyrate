import type { Position } from "./types";

/** Deterministic 2-3 letter club monogram crest (never fabricates club logos). */
export function getClubMonogram(teamName: string): string {
  const words = teamName
    .trim()
    .split(/\s+/)
    .filter((w) => !["SK", "VC", "VB", "İSTANBUL", "ISTANBUL", "ANKARA", "İZMİR", "IZMIR"].includes(w.toUpperCase()));
  if (words.length === 0) return teamName.slice(0, 2).toUpperCase();
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

const CLUB_SWATCHES = [
  "bg-blue-600/20 text-blue-500 dark:text-blue-300 border-blue-500/35",
  "bg-emerald-600/20 text-emerald-600 dark:text-emerald-300 border-emerald-500/35",
  "bg-amber-600/20 text-amber-600 dark:text-amber-300 border-amber-500/35",
  "bg-rose-600/20 text-rose-600 dark:text-rose-300 border-rose-500/35",
  "bg-cyan-600/20 text-cyan-600 dark:text-cyan-300 border-cyan-500/35",
  "bg-indigo-600/20 text-indigo-600 dark:text-indigo-300 border-indigo-500/35",
];

export function getClubBadgeClasses(teamName: string): string {
  let hash = 0;
  for (let i = 0; i < teamName.length; i++) {
    hash = (hash * 31 + teamName.charCodeAt(i)) >>> 0;
  }
  return CLUB_SWATCHES[hash % CLUB_SWATCHES.length];
}

/** Semantic rating badge classes (SofaScore-inspired, crisp in dark & light themes). */
export function getFmRatingBadgeClasses(rating: number): string {
  if (rating >= 8.5) {
    return "bg-emerald-600 text-white border-emerald-500";
  }
  if (rating >= 7.0) {
    return "bg-blue-600 text-white border-blue-500";
  }
  if (rating >= 6.0) {
    return "bg-amber-500 text-zinc-950 border-amber-400";
  }
  return "bg-rose-600 text-white border-rose-500";
}

export function getFmPosClasses(pos: Position): string {
  switch (pos) {
    case "OH":
      return "bg-blue-500/15 text-blue-600 dark:text-blue-300 border-blue-500/35";
    case "OPP":
      return "bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/35";
    case "MB":
      return "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35";
    case "S":
      return "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35";
    case "L":
      return "bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border-cyan-500/35";
  }
}

export type MatchTableSortKey = "rating" | "points" | "jersey";
export type SortDirection = "asc" | "desc";

export interface MatchSortableEntry {
  jerseyNumber: number | null | undefined;
  points: number | null | undefined;
  exactRating: number;
}

/**
 * Numeric jersey number comparator where missing/invalid/<=0 numbers ALWAYS
 * sort last regardless of ascending or descending direction.
 */
export function compareJerseyNumbers(
  a: number | null | undefined,
  b: number | null | undefined,
  dir: SortDirection
): number {
  const aValid = typeof a === "number" && Number.isFinite(a) && a > 0;
  const bValid = typeof b === "number" && Number.isFinite(b) && b > 0;
  if (!aValid && !bValid) return 0;
  if (!aValid) return 1;
  if (!bValid) return -1;
  return dir === "asc" ? a - b : b - a;
}

export function sortMatchEntries<T extends MatchSortableEntry>(
  entries: T[],
  key: MatchTableSortKey,
  dir: SortDirection
): T[] {
  return [...entries].sort((a, b) => {
    if (key === "jersey") {
      const cmp = compareJerseyNumbers(a.jerseyNumber, b.jerseyNumber, dir);
      if (cmp !== 0) return cmp;
      return b.exactRating - a.exactRating;
    }
    if (key === "points") {
      const diff = (a.points ?? 0) - (b.points ?? 0);
      return dir === "asc" ? diff : -diff;
    }
    const diff = a.exactRating - b.exactRating;
    return dir === "asc" ? diff : -diff;
  });
}
