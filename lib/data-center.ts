import { DataCenterMeta, WatchlistItem } from "./db";
import { VBLineupBaseline } from "./scoring-vblineup-v2";
import {
  isVBLineupMatch,
  normalizeVBLineupMatch,
  VBLineupMatchRaw,
} from "./vblineup-adapter";

export interface IncrementalMergeResult {
  merged: VBLineupMatchRaw[];
  addedCount: number;
  skippedDuplicates: number;
  incompleteCount: number;
  invalidCount: number;
  newMatches: VBLineupMatchRaw[];
}

export function computeIncrementalMerge(
  existing: VBLineupMatchRaw[],
  incomingRawList: unknown[]
): IncrementalMergeResult {
  const existingIds = new Set(existing.map((m) => m.match_id));
  const newMatches: VBLineupMatchRaw[] = [];
  let skippedDuplicates = 0;
  let incompleteCount = 0;
  let invalidCount = 0;

  for (const item of incomingRawList) {
    if (!isVBLineupMatch(item)) {
      invalidCount += 1;
      continue;
    }
    if (!item.match_id || item.teams.length !== 2) {
      invalidCount += 1;
      continue;
    }
    if (existingIds.has(item.match_id)) {
      skippedDuplicates += 1;
      continue;
    }
    try {
      const normalized = normalizeVBLineupMatch(item);
      if (!normalized.boxscoreComplete) {
        incompleteCount += 1;
        continue;
      }
      existingIds.add(item.match_id);
      newMatches.push(item);
    } catch {
      invalidCount += 1;
    }
  }

  return {
    merged: [...existing, ...newMatches],
    addedCount: newMatches.length,
    skippedDuplicates,
    incompleteCount,
    invalidCount,
    newMatches,
  };
}

export interface VolleyRateV2BackupPayload {
  format: "volleyrate-backup-v2";
  exportedAt: string;
  matches: VBLineupMatchRaw[];
  baseline: VBLineupBaseline | null;
  watchlist: Record<string, WatchlistItem>;
  meta: DataCenterMeta | null;
}

export function buildLocalBackupPayload(params: {
  matches: VBLineupMatchRaw[];
  baseline: VBLineupBaseline | null;
  watchlist: Record<string, WatchlistItem>;
  meta: DataCenterMeta | null;
}): VolleyRateV2BackupPayload {
  return {
    format: "volleyrate-backup-v2",
    exportedAt: new Date().toISOString(),
    matches: params.matches,
    baseline: params.baseline,
    watchlist: params.watchlist,
    meta: params.meta,
  };
}

export function parseLocalBackupPayload(
  rawJson: string
): VolleyRateV2BackupPayload {
  const parsed = JSON.parse(rawJson) as Partial<VolleyRateV2BackupPayload>;
  if (
    !parsed ||
    typeof parsed !== "object" ||
    parsed.format !== "volleyrate-backup-v2" ||
    !Array.isArray(parsed.matches)
  ) {
    throw new Error("Geçersiz VolleyRate v2 yedek dosyası formatı.");
  }
  return {
    format: "volleyrate-backup-v2",
    exportedAt:
      typeof parsed.exportedAt === "string"
        ? parsed.exportedAt
        : new Date().toISOString(),
    matches: parsed.matches.filter(isVBLineupMatch),
    baseline:
      parsed.baseline &&
      typeof parsed.baseline === "object" &&
      parsed.baseline.baselineVersion
        ? parsed.baseline
        : null,
    watchlist:
      parsed.watchlist && typeof parsed.watchlist === "object"
        ? parsed.watchlist
        : {},
    meta:
      parsed.meta && typeof parsed.meta === "object" ? parsed.meta : null,
  };
}
