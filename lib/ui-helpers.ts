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
