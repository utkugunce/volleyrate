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
  updatedDatesCount: number;
  skippedDuplicates: number;
  incompleteCount: number;
  invalidCount: number;
  newMatches: VBLineupMatchRaw[];
}

export function computeIncrementalMerge(
  existing: VBLineupMatchRaw[],
  incomingRawList: unknown[]
): IncrementalMergeResult {
  const merged = [...existing];
  const indexById = new Map<string, number>();
  merged.forEach((m, idx) => indexById.set(m.match_id, idx));

  const newMatches: VBLineupMatchRaw[] = [];
  let updatedDatesCount = 0;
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
    const existingIdx = indexById.get(item.match_id);
    if (existingIdx !== undefined) {
      const prev = merged[existingIdx];
      // Safely reconcile postponed match date updates without duplicating or overwriting stats
      if (
        item.match_date &&
        prev.match_date !== item.match_date &&
        /^\d{4}-\d{2}-\d{2}$/.test(item.match_date)
      ) {
        merged[existingIdx] = {
          ...prev,
          match_date: item.match_date,
        };
        updatedDatesCount += 1;
      } else {
        skippedDuplicates += 1;
      }
      continue;
    }
    try {
      const normalized = normalizeVBLineupMatch(item);
      if (!normalized.boxscoreComplete) {
        incompleteCount += 1;
        continue;
      }
      indexById.set(item.match_id, merged.length);
      merged.push(item);
      newMatches.push(item);
    } catch {
      invalidCount += 1;
    }
  }

  return {
    merged,
    addedCount: newMatches.length,
    updatedDatesCount,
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
