import { DataCenterMeta, WatchlistItem } from "./db";
import { LiberoEnrichmentFile } from "./libero-comparison";
import {
  SetterEnrichmentFile,
  SetterFrozenBaselineBundle,
} from "./rating-router";
import { NextGenBaseline } from "./scoring-nextgen-pilot";
import { VBLineupBaseline } from "./scoring-vblineup-v2";
import { Position } from "./types";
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

export interface VolleyRatePreferences {
  theme: "dark" | "light";
  density: "compact" | "comfortable";
  posFilter?: string;
  minMatches?: number;
}

/**
 * Versioned public/derived data update bundle (`volleyrate-bundle.json`).
 * Intentionally excludes personal watchlist, notes, position overrides, and UI preferences.
 */
export interface VolleyRateBundleV1 {
  format: "volleyrate-bundle-v1";
  schemaVersion: 1;
  generatedAt: string;
  source?: string;
  summary: {
    matchCount: number;
    uniqueMatchIds: number;
    dateRange: string;
    setterMatchedRows: number;
    setterExpectedRows: number;
    baselineVersion: string | null;
    setterBaselineVersion: string | null;
  };
  matches: VBLineupMatchRaw[];
  baseline: VBLineupBaseline | null;
  setterEnrichment: SetterEnrichmentFile | null;
  setterBaseline: SetterFrozenBaselineBundle | null;
  liberoEnrichment?: LiberoEnrichmentFile | null;
  liberoBaseline?: NextGenBaseline | null;
}

/**
 * Legacy v2 backup payload (kept for backward-compatible restore).
 */
export interface VolleyRateV2BackupPayload {
  format: "volleyrate-backup-v2";
  exportedAt: string;
  matches: VBLineupMatchRaw[];
  baseline: VBLineupBaseline | null;
  watchlist: Record<string, WatchlistItem>;
  meta: DataCenterMeta | null;
}

/**
 * Full personal backup payload v3: covers all 4 datasets PLUS watchlist/notes,
 * player position overrides, and UI preferences.
 */
export interface VolleyRateV3BackupPayload {
  format: "volleyrate-backup-v3";
  exportedAt: string;
  matches: VBLineupMatchRaw[];
  baseline: VBLineupBaseline | null;
  setterEnrichment: SetterEnrichmentFile | null;
  setterBaseline: SetterFrozenBaselineBundle | null;
  liberoEnrichment?: LiberoEnrichmentFile | null;
  liberoBaseline?: NextGenBaseline | null;
  watchlist: Record<string, WatchlistItem>;
  playerOverrides: Record<string, Position>;
  preferences: VolleyRatePreferences | null;
  meta: DataCenterMeta | null;
}

export type ParsedBackupPayload =
  | VolleyRateV3BackupPayload
  | VolleyRateV2BackupPayload;

export function isValidBaselineV2(value: unknown): value is VBLineupBaseline {
  if (!value || typeof value !== "object") return false;
  const v = value as Partial<VBLineupBaseline>;
  return (
    typeof v.baselineVersion === "string" &&
    v.baselineVersion.length > 0 &&
    Boolean(v.skills && typeof v.skills === "object") &&
    Boolean(v.roleZShift && typeof v.roleZShift === "object")
  );
}

export function isValidSetterBaseline(
  value: unknown
): value is SetterFrozenBaselineBundle {
  if (!value || typeof value !== "object") return false;
  const v = value as Partial<SetterFrozenBaselineBundle>;
  return (
    typeof v.baselineVersion === "string" &&
    v.baselineVersion.length > 0 &&
    Boolean(v.assistPct && typeof v.assistPct === "object") &&
    Boolean(v.settingErrPerSet && typeof v.settingErrPerSet === "object")
  );
}

export function isValidSetterEnrichment(
  value: unknown
): value is SetterEnrichmentFile {
  if (!value || typeof value !== "object") return false;
  const v = value as Partial<SetterEnrichmentFile>;
  if (!v.rows || typeof v.rows !== "object" || Array.isArray(v.rows)) {
    return false;
  }
  const hasSchema = v.schema_version === "vblineup-setter-enrichment-0.1";
  const entries = Object.entries(v.rows);
  if (entries.length === 0) return hasSchema;
  // Validate at least the first row looks like a setter enrichment record
  const [sampleKey, sampleVal] = entries[0];
  return (
    sampleKey.includes("::") &&
    Boolean(sampleVal && typeof sampleVal === "object") &&
    ("assists" in sampleVal ||
      "assist_pct" in sampleVal ||
      "setting_errors" in sampleVal)
  );
}

function stableJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableJson(obj[k])}`).join(",")}}`;
}

export function areBaselinesEqual(a: unknown, b: unknown): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return stableJson(a) === stableJson(b);
}

export function buildLocalBackupPayload(params: {
  matches: VBLineupMatchRaw[];
  baseline: VBLineupBaseline | null;
  setterEnrichment?: SetterEnrichmentFile | null;
  setterBaseline?: SetterFrozenBaselineBundle | null;
  watchlist: Record<string, WatchlistItem>;
  playerOverrides?: Record<string, Position>;
  preferences?: VolleyRatePreferences | null;
  meta: DataCenterMeta | null;
}): VolleyRateV3BackupPayload {
  return {
    format: "volleyrate-backup-v3",
    exportedAt: new Date().toISOString(),
    matches: params.matches,
    baseline: params.baseline,
    setterEnrichment: params.setterEnrichment ?? null,
    setterBaseline: params.setterBaseline ?? null,
    watchlist: params.watchlist,
    playerOverrides: params.playerOverrides ?? {},
    preferences: params.preferences ?? null,
    meta: params.meta,
  };
}

export function parseLocalBackupPayload(rawJson: string): VolleyRateV3BackupPayload {
  const parsed = JSON.parse(rawJson) as Record<string, unknown>;
  if (!parsed || typeof parsed !== "object") {
    throw new Error("Geçersiz yedek dosyası formatı.");
  }

  const fmt = parsed.format;
  if (fmt !== "volleyrate-backup-v3" && fmt !== "volleyrate-backup-v2") {
    throw new Error(
      "Geçersiz VolleyRate yedek dosyası formatı (v2 veya v3 bekleniyor)."
    );
  }
  if (!Array.isArray(parsed.matches)) {
    throw new Error("Yedek dosyasında geçerli maç dizisi bulunamadı.");
  }

  const rawPrefs = parsed.preferences as Partial<VolleyRatePreferences> | null | undefined;
  const preferences: VolleyRatePreferences | null =
    rawPrefs &&
    typeof rawPrefs === "object" &&
    (rawPrefs.theme === "dark" || rawPrefs.theme === "light") &&
    (rawPrefs.density === "compact" || rawPrefs.density === "comfortable")
      ? {
          theme: rawPrefs.theme,
          density: rawPrefs.density,
          posFilter:
            typeof rawPrefs.posFilter === "string"
              ? rawPrefs.posFilter
              : undefined,
          minMatches:
            typeof rawPrefs.minMatches === "number" &&
            Number.isFinite(rawPrefs.minMatches)
              ? rawPrefs.minMatches
              : undefined,
        }
      : null;

  const validPositions = new Set<Position>(["OH", "OPP", "MB", "S", "L"]);
  const playerOverrides: Record<string, Position> = {};
  if (parsed.playerOverrides && typeof parsed.playerOverrides === "object") {
    for (const [k, v] of Object.entries(
      parsed.playerOverrides as Record<string, unknown>
    )) {
      if (typeof v === "string" && validPositions.has(v as Position)) {
        playerOverrides[k] = v as Position;
      }
    }
  }

  return {
    format: "volleyrate-backup-v3",
    exportedAt:
      typeof parsed.exportedAt === "string"
        ? parsed.exportedAt
        : new Date().toISOString(),
    matches: parsed.matches.filter(isVBLineupMatch),
    baseline: isValidBaselineV2(parsed.baseline) ? parsed.baseline : null,
    setterEnrichment: isValidSetterEnrichment(parsed.setterEnrichment)
      ? parsed.setterEnrichment
      : null,
    setterBaseline: isValidSetterBaseline(parsed.setterBaseline)
      ? parsed.setterBaseline
      : null,
    watchlist:
      parsed.watchlist && typeof parsed.watchlist === "object"
        ? (parsed.watchlist as Record<string, WatchlistItem>)
        : {},
    playerOverrides,
    preferences,
    meta:
      parsed.meta && typeof parsed.meta === "object"
        ? (parsed.meta as DataCenterMeta)
        : null,
  };
}

export function mergeWatchlists(
  existing: Record<string, WatchlistItem>,
  incoming: Record<string, WatchlistItem>
): Record<string, WatchlistItem> {
  const merged: Record<string, WatchlistItem> = { ...existing };
  for (const [key, item] of Object.entries(incoming)) {
    if (!item || typeof item !== "object") continue;
    const prev = merged[key];
    if (!prev) {
      merged[key] = item;
      continue;
    }
    const prevTs = Date.parse(prev.updatedAt || "");
    const nextTs = Date.parse(item.updatedAt || "");
    // Keep newer entry; preserve non-empty note if incoming note is blank
    if (!Number.isNaN(nextTs) && (Number.isNaN(prevTs) || nextTs >= prevTs)) {
      merged[key] = {
        ...prev,
        ...item,
        note: item.note?.trim() ? item.note : prev.note,
      };
    }
  }
  return merged;
}

export interface SetterMergeResult {
  merged: SetterEnrichmentFile;
  addedRows: number;
  updatedRows: number;
  unchangedRows: number;
}

function rowCompleteness(row: {
  assists?: number | null;
  assist_pct?: number | null;
  setting_errors?: number | null;
  digs?: number | null;
}): number {
  let score = 0;
  if (row.assists !== null && row.assists !== undefined) score += 1;
  if (row.assist_pct !== null && row.assist_pct !== undefined) score += 1;
  if (row.setting_errors !== null && row.setting_errors !== undefined) score += 1;
  if (row.digs !== null && row.digs !== undefined) score += 1;
  return score;
}

export function mergeSetterEnrichment(
  existing: SetterEnrichmentFile | null | undefined,
  incoming: SetterEnrichmentFile
): SetterMergeResult {
  const rows: SetterEnrichmentFile["rows"] = { ...(existing?.rows ?? {}) };
  let addedRows = 0;
  let updatedRows = 0;
  let unchangedRows = 0;

  for (const [key, incRow] of Object.entries(incoming.rows ?? {})) {
    if (!incRow || typeof incRow !== "object") continue;
    const prev = rows[key];
    if (!prev) {
      rows[key] = incRow;
      addedRows += 1;
      continue;
    }
    const prevComp = rowCompleteness(prev);
    const incComp = rowCompleteness(incRow);
    const prevSame = stableJson(prev) === stableJson(incRow);
    if (prevSame) {
      unchangedRows += 1;
      continue;
    }
    const prevTime = Date.parse(prev.fetched_at || "");
    const incTime = Date.parse(incRow.fetched_at || "");
    const isFresher =
      incComp > prevComp ||
      (incComp === prevComp &&
        !Number.isNaN(incTime) &&
        (Number.isNaN(prevTime) || incTime > prevTime));
    if (isFresher) {
      rows[key] = incRow;
      updatedRows += 1;
    } else {
      unchangedRows += 1;
    }
  }

  const profiles = {
    ...(existing?.profiles ?? {}),
    ...(incoming.profiles ?? {}),
  };

  const matchedCount = Object.keys(rows).length;
  const expectedCount = Math.max(
    incoming.expected_setter_match_rows ?? 0,
    existing?.expected_setter_match_rows ?? 0,
    matchedCount
  );

  return {
    merged: {
      schema_version:
        incoming.schema_version ??
        existing?.schema_version ??
        "vblineup-setter-enrichment-0.1",
      setters_count: Object.keys(profiles).length || incoming.setters_count,
      expected_setter_match_rows: expectedCount,
      matched_setter_match_rows: matchedCount,
      coverage_pct:
        expectedCount > 0
          ? Math.round((matchedCount / expectedCount) * 1000) / 10
          : 0,
      profiles,
      rows,
    },
    addedRows,
    updatedRows,
    unchangedRows,
  };
}

export type ClassifiedFileKind =
  | "bundle-v1"
  | "backup-v3"
  | "backup-v2"
  | "matches"
  | "baseline-v2"
  | "setter-enrichment"
  | "setter-baseline"
  | "invalid";

export interface ClassifiedFileResult {
  fileName: string;
  kind: ClassifiedFileKind;
  label: string;
  detail: string;
  error?: string;
}

export interface StagedBaselineChange<T> {
  next: T;
  fileName: string;
  requiresConfirmation: boolean;
  isSameAsCurrent: boolean;
  currentVersion: string | null;
  nextVersion: string;
}

export interface StagedImportPlan {
  files: ClassifiedFileResult[];
  hasValidData: boolean;
  hasErrors: boolean;
  kindSummary: "bundle" | "backup" | "standalone" | "mixed";
  matchesMerge: IncrementalMergeResult | null;
  setterMerge: SetterMergeResult | null;
  liberoEnrichmentToSave: LiberoEnrichmentFile | null;
  liberoBaselineToSave: NextGenBaseline | null;
  baselineV2Change: StagedBaselineChange<VBLineupBaseline> | null;
  setterBaselineChange: StagedBaselineChange<SetterFrozenBaselineBundle> | null;
  watchlistToMerge: Record<string, WatchlistItem> | null;
  overridesToMerge: Record<string, Position> | null;
  preferencesToRestore: VolleyRatePreferences | null;
  isPersonalBackupIncluded: boolean;
}

export function classifyAndPlanImportFiles(params: {
  inputs: Array<{ fileName: string; rawText: string }>;
  currentMatches: VBLineupMatchRaw[];
  currentBaselineV2: VBLineupBaseline | null;
  currentSetterEnrichment: SetterEnrichmentFile | null;
  currentSetterBaseline: SetterFrozenBaselineBundle | null;
}): StagedImportPlan {
  const files: ClassifiedFileResult[] = [];
  const incomingMatches: unknown[] = [];
  let hasMatchesInput = false;
  let workingSetter: SetterEnrichmentFile | null = params.currentSetterEnrichment;
  let setterAdded = 0;
  let setterUpdated = 0;
  let setterUnchanged = 0;
  let hasSetterInput = false;

  let baselineV2Change: StagedBaselineChange<VBLineupBaseline> | null = null;
  let setterBaselineChange: StagedBaselineChange<SetterFrozenBaselineBundle> | null =
    null;
  let liberoEnrichmentToSave: LiberoEnrichmentFile | null = null;
  let liberoBaselineToSave: NextGenBaseline | null = null;
  let watchlistToMerge: Record<string, WatchlistItem> | null = null;
  let overridesToMerge: Record<string, Position> | null = null;
  let preferencesToRestore: VolleyRatePreferences | null = null;

  let sawBundle = false;
  let sawBackup = false;
  let sawStandalone = false;

  const stageBaselineV2 = (next: VBLineupBaseline, fileName: string) => {
    const currentCalibrated =
      params.currentBaselineV2 && params.currentBaselineV2.calibrated
        ? params.currentBaselineV2
        : null;
    const isSame = areBaselinesEqual(currentCalibrated, next);
    const requiresConfirm = Boolean(currentCalibrated && !isSame);
    baselineV2Change = {
      next,
      fileName,
      requiresConfirmation: requiresConfirm,
      isSameAsCurrent: isSame,
      currentVersion: currentCalibrated?.baselineVersion ?? null,
      nextVersion: next.baselineVersion,
    };
  };

  const stageSetterBaseline = (
    next: SetterFrozenBaselineBundle,
    fileName: string
  ) => {
    const current = params.currentSetterBaseline;
    const isSame = areBaselinesEqual(current, next);
    const requiresConfirm = Boolean(current && !isSame);
    setterBaselineChange = {
      next,
      fileName,
      requiresConfirmation: requiresConfirm,
      isSameAsCurrent: isSame,
      currentVersion: current?.baselineVersion ?? null,
      nextVersion: next.baselineVersion,
    };
  };

  const stageSetter = (incoming: SetterEnrichmentFile) => {
    const res = mergeSetterEnrichment(workingSetter, incoming);
    workingSetter = res.merged;
    setterAdded += res.addedRows;
    setterUpdated += res.updatedRows;
    setterUnchanged += res.unchangedRows;
    hasSetterInput = true;
  };

  for (const { fileName, rawText } of params.inputs) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      files.push({
        fileName,
        kind: "invalid",
        label: "Geçersiz JSON",
        detail: "JSON ayrıştırılamadı.",
        error: "Dosya geçerli JSON değil.",
      });
      continue;
    }

    // 1. volleyrate-bundle-v1 (public data update bundle)
    if (
      parsed &&
      typeof parsed === "object" &&
      (parsed as { format?: unknown }).format === "volleyrate-bundle-v1"
    ) {
      const b = parsed as Partial<VolleyRateBundleV1>;
      if (!Array.isArray(b.matches)) {
        files.push({
          fileName,
          kind: "invalid",
          label: "Hatalı Paket",
          detail: "Bundle içinde matches dizisi yok.",
          error: "Geçersiz volleyrate-bundle-v1 şeması.",
        });
        continue;
      }
      sawBundle = true;
      hasMatchesInput = true;
      incomingMatches.push(...b.matches);
      if (isValidSetterEnrichment(b.setterEnrichment)) {
        stageSetter(b.setterEnrichment);
      }
      if (isValidBaselineV2(b.baseline)) {
        stageBaselineV2(b.baseline, fileName);
      }
      if (isValidSetterBaseline(b.setterBaseline)) {
        stageSetterBaseline(b.setterBaseline, fileName);
      }
      if (b.liberoEnrichment && typeof b.liberoEnrichment === "object" && b.liberoEnrichment.rows) {
        liberoEnrichmentToSave = b.liberoEnrichment;
      }
      if (b.liberoBaseline && typeof b.liberoBaseline === "object" && b.liberoBaseline.baselineVersion) {
        liberoBaselineToSave = b.liberoBaseline;
      }
      files.push({
        fileName,
        kind: "bundle-v1",
        label: "Veri Paketi v1",
        detail: `${b.matches.length} maç${b.setterEnrichment ? ` · ${Object.keys(b.setterEnrichment.rows).length} pasör satırı` : ""} · kişisel notlara dokunulmaz`,
      });
      continue;
    }

    // 2. volleyrate-backup-v3 or legacy volleyrate-backup-v2 (personal backup)
    if (
      parsed &&
      typeof parsed === "object" &&
      ((parsed as { format?: unknown }).format === "volleyrate-backup-v3" ||
        (parsed as { format?: unknown }).format === "volleyrate-backup-v2")
    ) {
      const isV3 =
        (parsed as { format?: unknown }).format === "volleyrate-backup-v3";
      try {
        const bk = parseLocalBackupPayload(rawText);
        sawBackup = true;
        hasMatchesInput = true;
        incomingMatches.push(...bk.matches);
        if (bk.setterEnrichment) stageSetter(bk.setterEnrichment);
        if (bk.baseline) stageBaselineV2(bk.baseline, fileName);
        if (bk.setterBaseline) stageSetterBaseline(bk.setterBaseline, fileName);
        if (Object.keys(bk.watchlist).length > 0) {
          watchlistToMerge = watchlistToMerge
            ? mergeWatchlists(watchlistToMerge, bk.watchlist)
            : bk.watchlist;
        }
        if (Object.keys(bk.playerOverrides).length > 0) {
          overridesToMerge = {
            ...(overridesToMerge ?? {}),
            ...bk.playerOverrides,
          };
        }
        if (bk.preferences) {
          preferencesToRestore = bk.preferences;
        }
        files.push({
          fileName,
          kind: isV3 ? "backup-v3" : "backup-v2",
          label: isV3 ? "Tam Yedek v3" : "Eski Yedek v2",
          detail: `${bk.matches.length} maç · ${Object.keys(bk.watchlist).length} not${bk.setterEnrichment ? ` · ${Object.keys(bk.setterEnrichment.rows).length} pasör satırı` : ""}${bk.preferences ? " · tercihler" : ""}`,
        });
      } catch (err) {
        files.push({
          fileName,
          kind: "invalid",
          label: "Hatalı Yedek",
          detail: "Yedek doğrulanamadı.",
          error: err instanceof Error ? err.message : "Geçersiz yedek.",
        });
      }
      continue;
    }

    // 3. Standalone v2 baseline
    if (isValidBaselineV2(parsed)) {
      sawStandalone = true;
      stageBaselineV2(parsed, fileName);
      files.push({
        fileName,
        kind: "baseline-v2",
        label: "v2 Baseline",
        detail: `${parsed.baselineVersion} (${parsed.calibrationMatches} maç)`,
      });
      continue;
    }

    // 4. Standalone setter v1 baseline
    if (isValidSetterBaseline(parsed)) {
      sawStandalone = true;
      stageSetterBaseline(parsed, fileName);
      files.push({
        fileName,
        kind: "setter-baseline",
        label: "Pasör v1 Baseline",
        detail: parsed.baselineVersion,
      });
      continue;
    }

    // 5. Standalone setter_profiles.json
    if (isValidSetterEnrichment(parsed)) {
      sawStandalone = true;
      stageSetter(parsed);
      files.push({
        fileName,
        kind: "setter-enrichment",
        label: "Pasör Profilleri",
        detail: `${Object.keys(parsed.rows).length} satır`,
      });
      continue;
    }

    // 6. Standalone matches.json (array or { matches: [...] })
    const matchArray = Array.isArray(parsed)
      ? parsed
      : parsed &&
          typeof parsed === "object" &&
          Array.isArray((parsed as { matches?: unknown[] }).matches)
        ? (parsed as { matches: unknown[] }).matches
        : null;
    if (matchArray && matchArray.some(isVBLineupMatch)) {
      sawStandalone = true;
      hasMatchesInput = true;
      incomingMatches.push(...matchArray);
      files.push({
        fileName,
        kind: "matches",
        label: "Maç Listesi",
        detail: `${matchArray.length} kayıt`,
      });
      continue;
    }

    files.push({
      fileName,
      kind: "invalid",
      label: "Tanınmayan Dosya",
      detail: "Desteklenen bir VolleyRate JSON şeması ile eşleşmedi.",
      error: "Desteklenmeyen dosya şeması.",
    });
  }

  const matchesMerge = hasMatchesInput
    ? computeIncrementalMerge(params.currentMatches, incomingMatches)
    : null;

  const setterMerge: SetterMergeResult | null =
    hasSetterInput && workingSetter
      ? {
          merged: workingSetter,
          addedRows: setterAdded,
          updatedRows: setterUpdated,
          unchangedRows: setterUnchanged,
        }
      : null;

  const kindsCount = [sawBundle, sawBackup, sawStandalone].filter(Boolean).length;
  const kindSummary =
    kindsCount > 1
      ? "mixed"
      : sawBundle
        ? "bundle"
        : sawBackup
          ? "backup"
          : "standalone";

  const hasValidData = Boolean(
    (matchesMerge &&
      (matchesMerge.addedCount > 0 ||
        matchesMerge.updatedDatesCount > 0 ||
        matchesMerge.skippedDuplicates > 0)) ||
      setterMerge ||
      baselineV2Change ||
      setterBaselineChange ||
      watchlistToMerge ||
      overridesToMerge ||
      preferencesToRestore
  );

  return {
    files,
    hasValidData,
    hasErrors: files.some((f) => f.kind === "invalid"),
    kindSummary,
    matchesMerge,
    setterMerge,
    liberoEnrichmentToSave,
    liberoBaselineToSave,
    baselineV2Change,
    setterBaselineChange,
    watchlistToMerge,
    overridesToMerge,
    preferencesToRestore,
    isPersonalBackupIncluded: sawBackup,
  };
}
