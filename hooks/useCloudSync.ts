"use client";

import { useCallback, useEffect, useRef } from "react";
import {
  isCloudEpochActive,
  isCloudSnapshotUpToDate,
  LocalDatasetsBundle,
} from "@/lib/cloud-snapshot";
import {
  fetchCloudManifest,
  fetchVerifiedCloudBundle,
  loadStoredCloudSession,
  refreshCloudSession,
  STORAGE_CLOUD_LAST_SHA_KEY,
  STORAGE_CLOUD_ORIGIN_KEY,
} from "@/lib/cloud-sync";
import { classifyAndPlanImportFiles } from "@/lib/data-center";
import {
  CloudSnapshotRecord,
  DataCenterMeta,
  dbClearCloudSnapshotAtomic,
  dbSaveCloudSnapshotAtomic,
} from "@/lib/db";
import { isLoopbackOrigin } from "@/lib/local-sync";
import { VBLineupMatchRaw } from "@/lib/vblineup-adapter";

interface UseCloudSyncOptions {
  isBootstrapping: boolean;
  localDatasetsRef: React.MutableRefObject<LocalDatasetsBundle>;
  cloudSnapshotRef: React.MutableRefObject<CloudSnapshotRecord | null>;
  rawMatchesRef: React.MutableRefObject<VBLineupMatchRaw[]>;
  applyCombinedToState: (
    local: LocalDatasetsBundle,
    cloud: CloudSnapshotRecord | null,
    wasEmpty: boolean
  ) => void;
  setDcMeta: (meta: DataCenterMeta) => void;
}

/**
 * Root-level private cloud sync controller:
 * - Captures sync epoch BEFORE auth refresh, manifest fetch, and bundle download.
 * - Persists all 6 cloud datasets + authoritative SHA inside one IndexedDB transaction.
 * - Rejects conflicting frozen baselines across v2, Setter, and Libero.
 * - On sign-out without retention, deletes ONLY the cloud snapshot and rebuilds UI
 *   immediately from manual/local storage without swallowing errors.
 */
export function useCloudSync({
  isBootstrapping,
  localDatasetsRef,
  cloudSnapshotRef,
  rawMatchesRef,
  applyCombinedToState,
  setDcMeta,
}: UseCloudSyncOptions) {
  const cloudSyncInFlightRef = useRef(false);
  const cloudEpochRef = useRef(0);

  const getCloudEpoch = useCallback(() => cloudEpochRef.current, []);

  const applyCloudBundleText = useCallback(
    async (
      rawText: string,
      sha256: string,
      expectedEpoch?: number
    ): Promise<{ applied: boolean; reason?: string }> => {
      const startEpoch = expectedEpoch ?? cloudEpochRef.current;
      if (!isCloudEpochActive(startEpoch, cloudEpochRef.current)) {
        return { applied: false, reason: "epoch_aborted" };
      }

      const local = localDatasetsRef.current;
      // Classify cloud bundle standalone (never bake local matches into the cloud snapshot)
      const plan = classifyAndPlanImportFiles({
        inputs: [{ fileName: "volleyrate-bundle.json", rawText }],
        currentMatches: [],
        currentBaselineV2: local.baseline?.calibrated ? local.baseline : null,
        currentSetterEnrichment: null,
        currentSetterBaseline: local.setterBaseline,
      });
      if (!plan.hasValidData) {
        throw new Error("Bulut paketinde geçerli VolleyRate verisi bulunamadı.");
      }

      // Reject conflicting frozen baselines across ALL THREE frozen baselines
      const existingLibBaseVersion = local.liberoBaseline?.baselineVersion;
      const incomingLibBaseVersion = plan.liberoBaselineToSave?.baselineVersion;
      const liberoBaselineConflict = Boolean(
        existingLibBaseVersion &&
          incomingLibBaseVersion &&
          existingLibBaseVersion !== incomingLibBaseVersion
      );
      const baselineConflict = Boolean(
        (plan.baselineV2Change &&
          !plan.baselineV2Change.isSameAsCurrent &&
          plan.baselineV2Change.requiresConfirmation) ||
          (plan.setterBaselineChange &&
            !plan.setterBaselineChange.isSameAsCurrent &&
            plan.setterBaselineChange.requiresConfirmation) ||
          liberoBaselineConflict
      );
      if (baselineConflict) {
        throw new Error(
          "Dondurulmuş baseline çakışması nedeniyle otomatik içe aktarım reddedildi (mevcut baseline korundu)."
        );
      }

      if (!isCloudEpochActive(startEpoch, cloudEpochRef.current)) {
        return { applied: false, reason: "epoch_aborted" };
      }

      const savedAt = new Date().toISOString();
      const snapshot: CloudSnapshotRecord = {
        sha256,
        savedAt,
        matches: plan.matchesMerge?.merged ?? [],
        baseline:
          plan.baselineV2Change && !plan.baselineV2Change.requiresConfirmation
            ? plan.baselineV2Change.next
            : null,
        setterEnrichment: plan.setterMerge?.merged ?? null,
        setterBaseline:
          plan.setterBaselineChange && !plan.setterBaselineChange.requiresConfirmation
            ? plan.setterBaselineChange.next
            : null,
        liberoEnrichment: plan.liberoEnrichmentToSave ?? null,
        liberoBaseline:
          plan.liberoBaselineToSave && !liberoBaselineConflict
            ? plan.liberoBaselineToSave
            : null,
      };

      // Single REAL IndexedDB transaction persisting all 6 cloud datasets + authoritative SHA
      await dbSaveCloudSnapshotAtomic(snapshot);

      // Abort UI update & SHA marker if user signed out during transaction
      if (!isCloudEpochActive(startEpoch, cloudEpochRef.current)) {
        try {
          await dbClearCloudSnapshotAtomic();
        } catch {
          // best effort cleanup after concurrent logout
        }
        return { applied: false, reason: "epoch_aborted" };
      }

      const wasEmpty = rawMatchesRef.current.length === 0;
      cloudSnapshotRef.current = snapshot;
      applyCombinedToState(localDatasetsRef.current, snapshot, wasEmpty);
      setDcMeta({
        lastUpdatedAt: savedAt,
        lastImportSource: "Özel Bulut Senkronizasyonu",
        lastAddedCount: plan.matchesMerge?.addedCount ?? 0,
        lastSkippedDuplicates: plan.matchesMerge?.skippedDuplicates ?? 0,
      });
      try {
        window.localStorage.setItem(STORAGE_CLOUD_LAST_SHA_KEY, sha256);
        window.localStorage.setItem(STORAGE_CLOUD_ORIGIN_KEY, "true");
      } catch {
        // ignore
      }
      return { applied: true };
    },
    [applyCombinedToState, cloudSnapshotRef, localDatasetsRef, rawMatchesRef, setDcMeta]
  );

  const handleClearCloudCache = useCallback(async () => {
    // Invalidate BOTH root and manual/card sync immediately
    cloudEpochRef.current += 1;
    // Do NOT swallow errors — let CloudSyncCard surface failure accurately
    await dbClearCloudSnapshotAtomic();
    cloudSnapshotRef.current = null;
    try {
      window.localStorage.removeItem(STORAGE_CLOUD_LAST_SHA_KEY);
      window.localStorage.removeItem(STORAGE_CLOUD_ORIGIN_KEY);
    } catch {
      // ignore
    }
    // Immediately rebuild ALL SIX displayed datasets from manual/local storage ONLY
    applyCombinedToState(localDatasetsRef.current, null, false);
  }, [applyCombinedToState, cloudSnapshotRef, localDatasetsRef]);

  // Always-mounted root cloud auto-sync (startup, focus, visibilitychange)
  useEffect(() => {
    if (isBootstrapping || isLoopbackOrigin()) return;
    const runRootCloudSync = async () => {
      const stored = loadStoredCloudSession();
      if (!stored || cloudSyncInFlightRef.current) return;
      // Capture epoch BEFORE auth refresh, manifest fetch, and bundle download
      const startEpoch = cloudEpochRef.current;
      cloudSyncInFlightRef.current = true;
      try {
        const fresh = await refreshCloudSession(stored);
        if (!isCloudEpochActive(startEpoch, cloudEpochRef.current)) return;
        const manifest = await fetchCloudManifest(fresh.accessToken);
        if (!isCloudEpochActive(startEpoch, cloudEpochRef.current)) return;
        // Authoritative SHA check against the atomic IndexedDB snapshot itself
        if (isCloudSnapshotUpToDate(cloudSnapshotRef.current, manifest.sha256, false)) {
          return;
        }
        const rawText = await fetchVerifiedCloudBundle(fresh.accessToken, manifest);
        if (!isCloudEpochActive(startEpoch, cloudEpochRef.current)) return;
        await applyCloudBundleText(rawText, manifest.sha256, startEpoch);
      } catch {
        // Retain last good local/cloud data on offline/auth/validation failure
      } finally {
        cloudSyncInFlightRef.current = false;
      }
    };
    void runRootCloudSync();
    const onFocus = () => void runRootCloudSync();
    const onVisibility = () => {
      if (document.visibilityState === "visible") void runRootCloudSync();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [isBootstrapping, applyCloudBundleText, cloudSnapshotRef]);

  return {
    getCloudEpoch,
    applyCloudBundleText,
    handleClearCloudCache,
  };
}
