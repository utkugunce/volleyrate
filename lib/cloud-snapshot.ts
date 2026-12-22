import { computeIncrementalMerge, mergeSetterEnrichment } from "./data-center";
import { LiberoEnrichmentFile } from "./libero-comparison";
import {
  SetterEnrichmentFile,
  SetterFrozenBaselineBundle,
} from "./rating-router";
import { NextGenBaseline } from "./scoring-nextgen-pilot";
import { VBLineupBaseline } from "./scoring-vblineup-v2";
import { VBLineupMatchRaw } from "./vblineup-adapter";

export interface LocalDatasetsBundle {
  matches: VBLineupMatchRaw[];
  baseline: VBLineupBaseline | null;
  setterEnrichment: SetterEnrichmentFile | null;
  setterBaseline: SetterFrozenBaselineBundle | null;
  liberoEnrichment: LiberoEnrichmentFile | null;
  liberoBaseline: NextGenBaseline | null;
}

export interface CombinedDatasetsView {
  matches: VBLineupMatchRaw[];
  baseline: VBLineupBaseline | null;
  setterEnrichment: SetterEnrichmentFile | null;
  setterBaseline: SetterFrozenBaselineBundle | null;
  liberoEnrichment: LiberoEnrichmentFile | null;
  liberoBaseline: NextGenBaseline | null;
  source: "local-only" | "cloud-only" | "combined";
}

/**
 * Non-destructively derives the displayed 6 datasets from independent
 * manual/local storage and the separate atomic cloud snapshot.
 *
 * Rules:
 * - Never mutates either input.
 * - Local frozen baselines always take precedence over conflicting cloud baselines.
 * - Matches merge idempotently via computeIncrementalMerge (no duplicates).
 * - Setter enrichment merges row-by-row via mergeSetterEnrichment.
 * - Libero enrichment combines rows non-destructively (local row wins on conflict).
 */
export function deriveCombinedDatasets(
  local: LocalDatasetsBundle,
  cloud: LocalDatasetsBundle | null
): CombinedDatasetsView {
  const hasLocal =
    local.matches.length > 0 ||
    Boolean(local.baseline?.calibrated) ||
    Boolean(local.setterEnrichment) ||
    Boolean(local.setterBaseline) ||
    Boolean(local.liberoEnrichment) ||
    Boolean(local.liberoBaseline);

  if (!cloud) {
    return {
      matches: [...local.matches],
      baseline: local.baseline,
      setterEnrichment: local.setterEnrichment,
      setterBaseline: local.setterBaseline,
      liberoEnrichment: local.liberoEnrichment,
      liberoBaseline: local.liberoBaseline,
      source: "local-only",
    };
  }

  const hasCloud =
    cloud.matches.length > 0 ||
    Boolean(cloud.baseline?.calibrated) ||
    Boolean(cloud.setterEnrichment) ||
    Boolean(cloud.setterBaseline) ||
    Boolean(cloud.liberoEnrichment) ||
    Boolean(cloud.liberoBaseline);

  if (!hasCloud) {
    return {
      matches: [...local.matches],
      baseline: local.baseline,
      setterEnrichment: local.setterEnrichment,
      setterBaseline: local.setterBaseline,
      liberoEnrichment: local.liberoEnrichment,
      liberoBaseline: local.liberoBaseline,
      source: "local-only",
    };
  }

  const mergedMatches =
    local.matches.length === 0
      ? [...cloud.matches]
      : cloud.matches.length === 0
        ? [...local.matches]
        : computeIncrementalMerge(local.matches, cloud.matches).merged;

  const mergedSetterEnrichment =
    local.setterEnrichment && cloud.setterEnrichment
      ? mergeSetterEnrichment(local.setterEnrichment, cloud.setterEnrichment).merged
      : local.setterEnrichment ?? cloud.setterEnrichment;

  let mergedLiberoEnrichment: LiberoEnrichmentFile | null =
    local.liberoEnrichment ?? cloud.liberoEnrichment;
  if (local.liberoEnrichment && cloud.liberoEnrichment) {
    const mergedRows = {
      ...(cloud.liberoEnrichment.rows ?? {}),
      ...(local.liberoEnrichment.rows ?? {}),
    };
    mergedLiberoEnrichment = {
      ...cloud.liberoEnrichment,
      ...local.liberoEnrichment,
      rows: mergedRows,
      matched_libero_match_rows: Object.keys(mergedRows).length,
    };
  }

  return {
    matches: mergedMatches,
    baseline: local.baseline?.calibrated ? local.baseline : cloud.baseline,
    setterEnrichment: mergedSetterEnrichment,
    setterBaseline: local.setterBaseline ?? cloud.setterBaseline,
    liberoEnrichment: mergedLiberoEnrichment,
    liberoBaseline: local.liberoBaseline ?? cloud.liberoBaseline,
    source: hasLocal ? "combined" : "cloud-only",
  };
}

/**
 * Treats the atomic cloud snapshot's own SHA as authoritative.
 */
export function isCloudSnapshotUpToDate(
  cloud: { sha256: string; matches: unknown[] } | null,
  manifestSha: string,
  force: boolean
): boolean {
  if (force) return false;
  if (!cloud || !cloud.sha256) return false;
  if (!Array.isArray(cloud.matches) || cloud.matches.length === 0) return false;
  return cloud.sha256 === manifestSha;
}

/**
 * Guards an async cloud operation against concurrent sign-out or reset.
 */
export function isCloudEpochActive(startEpoch: number, currentEpoch: number): boolean {
  return startEpoch === currentEpoch;
}
