export interface LocalBundleStatusResponse {
  ok: boolean;
  localOnly?: boolean;
  format?: string;
  schemaVersion?: number;
  generatedAt?: string;
  bundleHash?: string;
  bundleSize?: number;
  error?: string;
  summary?: {
    matchCount: number;
    uniqueMatchIds: number;
    dateRange: string;
    setterMatchedRows: number;
    setterExpectedRows: number;
    pendingProfileRows: number;
    baselineVersion: string | null;
    setterBaselineVersion: string | null;
  };
  lastRun?: {
    lastRunAt: string | null;
    ok: boolean | null;
    newMatches: number;
    partialErrors: string[];
  } | null;
}

export interface LocalSyncUiState {
  isLocalOrigin: boolean;
  status: "idle" | "checking" | "syncing" | "up-to-date" | "synced" | "offline" | "error";
  message: string | null;
  lastSyncedAt: string | null;
  lastRunAt: string | null;
  pendingProfileRows: number;
  baselineHeld: boolean;
  partialErrorCount: number;
}

export const STORAGE_LAST_BUNDLE_HASH = "vr_last_bundle_hash_v1";

export function isLoopbackOrigin(): boolean {
  if (typeof window === "undefined") return false;
  const h = window.location.hostname;
  return h === "127.0.0.1" || h === "localhost" || h === "::1";
}
