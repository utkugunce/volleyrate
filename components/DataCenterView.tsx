"use client";

import { useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Database,
  Download,
  FileJson,
  Lock,
  Package,
  RefreshCw,
  ShieldCheck,
  Terminal,
  Trash2,
  Upload,
} from "lucide-react";
import {
  buildLocalBackupPayload,
  classifyAndPlanImportFiles,
  StagedImportPlan,
  VolleyRatePreferences,
} from "@/lib/data-center";
import { LocalSyncUiState } from "@/lib/local-sync";
import { LiberoEnrichmentFile } from "@/lib/libero-comparison";
import { NextGenBaseline } from "@/lib/scoring-nextgen-pilot";
import { CloudSyncCard } from "./CloudSyncCard";
import {
  SetterEnrichmentFile,
  SetterFrozenBaselineBundle,
} from "@/lib/rating-router";
import { DataCenterMeta, WatchlistItem } from "@/lib/db";
import {
  VBLINEUP_ENGINE_VERSION,
  VBLineupBaseline,
} from "@/lib/scoring-vblineup-v2";
import { Position } from "@/lib/types";
import { VBLineupMatchRaw } from "@/lib/vblineup-adapter";

interface DataCenterViewProps {
  rawMatches: VBLineupMatchRaw[];
  completeCount: number;
  incompleteCount: number;
  datasetMeta: {
    dateRange: string;
    seasons: string;
    weeksCount: number;
  };
  baseline: VBLineupBaseline;
  setterEnrichment?: SetterEnrichmentFile | null;
  setterBaseline?: SetterFrozenBaselineBundle | null;
  liberoEnrichment?: LiberoEnrichmentFile | null;
  liberoBaseline?: NextGenBaseline | null;
  watchlist: Record<string, WatchlistItem>;
  playerOverrides?: Record<string, Position>;
  preferences?: VolleyRatePreferences;
  localSync?: LocalSyncUiState;
  onManualLocalSync?: () => void;
  dcMeta: DataCenterMeta | null;
  onCommitMatches: (
    nextMatches: VBLineupMatchRaw[],
    meta: DataCenterMeta
  ) => Promise<void>;
  onCommitBaseline: (next: VBLineupBaseline) => Promise<void>;
  onCommitSetterEnrichment?: (next: SetterEnrichmentFile) => Promise<void>;
  onCommitSetterBaseline?: (next: SetterFrozenBaselineBundle) => Promise<void>;
  getCloudEpoch?: () => number;
  onApplyCloudBundle?: (
    rawBundleText: string,
    sha256: string,
    expectedEpoch?: number
  ) => Promise<{ applied: boolean; reason?: string }>;
  onClearCloudCache?: () => Promise<void>;
  onRestoreBackup: (params: {
    matches: VBLineupMatchRaw[];
    baseline: VBLineupBaseline | null;
    setterEnrichment?: SetterEnrichmentFile | null;
    setterBaseline?: SetterFrozenBaselineBundle | null;
    watchlist: Record<string, WatchlistItem>;
    playerOverrides?: Record<string, Position>;
    preferences?: VolleyRatePreferences | null;
    meta: DataCenterMeta;
  }) => Promise<void>;
  onClearAll: () => Promise<void>;
}

const KIND_BADGE: Record<string, string> = {
  "bundle-v1": "bg-emerald-500/15 text-emerald-300 border-emerald-500/35",
  "backup-v3": "bg-cyan-500/15 text-cyan-300 border-cyan-500/35",
  "backup-v2": "bg-amber-500/15 text-amber-300 border-amber-500/35",
  matches: "bg-emerald-500/10 text-emerald-300 border-emerald-500/25",
  "baseline-v2": "bg-cyan-500/10 text-cyan-300 border-cyan-500/25",
  "setter-enrichment": "bg-blue-500/15 text-blue-300 border-blue-500/30",
  "setter-baseline": "bg-indigo-500/15 text-indigo-300 border-indigo-500/30",
  invalid: "bg-rose-500/15 text-rose-300 border-rose-500/35",
};

export function DataCenterView({
  rawMatches,
  completeCount,
  incompleteCount,
  datasetMeta,
  baseline,
  setterEnrichment,
  setterBaseline,
  liberoEnrichment,
  liberoBaseline,
  watchlist,
  playerOverrides,
  preferences,
  localSync,
  onManualLocalSync,
  dcMeta,
  onCommitMatches,
  onCommitBaseline,
  onCommitSetterEnrichment,
  onCommitSetterBaseline,
  getCloudEpoch,
  onApplyCloudBundle,
  onClearCloudCache,
  onRestoreBackup,
  onClearAll,
}: DataCenterViewProps) {
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  const [stagedPlan, setStagedPlan] = useState<StagedImportPlan | null>(null);
  const [allowReplaceV2Baseline, setAllowReplaceV2Baseline] = useState(false);
  const [allowReplaceSetterBaseline, setAllowReplaceSetterBaseline] =
    useState(false);

  const dropFileRef = useRef<HTMLInputElement>(null);
  const matchFileRef = useRef<HTMLInputElement>(null);
  const baselineFileRef = useRef<HTMLInputElement>(null);
  const setterEnrichRef = useRef<HTMLInputElement>(null);
  const setterBaselineRef = useRef<HTMLInputElement>(null);
  const backupFileRef = useRef<HTMLInputElement>(null);

  const stageFiles = async (fileList: FileList | File[]) => {
    setErrorMsg(null);
    setStatusMsg(null);
    const arr = Array.from(fileList);
    if (arr.length === 0) return;

    try {
      const inputs = await Promise.all(
        arr.map(async (f) => ({
          fileName: f.name,
          rawText: await f.text(),
        }))
      );
      const plan = classifyAndPlanImportFiles({
        inputs,
        currentMatches: rawMatches,
        currentBaselineV2: baseline.calibrated ? baseline : null,
        currentSetterEnrichment: setterEnrichment ?? null,
        currentSetterBaseline: setterBaseline ?? null,
      });

      setAllowReplaceV2Baseline(false);
      setAllowReplaceSetterBaseline(false);

      if (!plan.hasValidData) {
        setStagedPlan(plan);
        setErrorMsg("Seçilen dosyalarda geçerli VolleyRate verisi bulunamadı.");
        return;
      }

      setStagedPlan(plan);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Dosyalar okunamadı.");
    }
  };

  const handleConfirmPlan = async () => {
    if (!stagedPlan || !stagedPlan.hasValidData) return;
    setIsApplying(true);
    setErrorMsg(null);
    try {
      const parts: string[] = [];
      const sourceNames = stagedPlan.files
        .filter((f) => f.kind !== "invalid")
        .map((f) => f.fileName)
        .join(", ");

      const nextBaselineV2 =
        stagedPlan.baselineV2Change &&
        !stagedPlan.baselineV2Change.isSameAsCurrent &&
        (!stagedPlan.baselineV2Change.requiresConfirmation ||
          allowReplaceV2Baseline)
          ? stagedPlan.baselineV2Change.next
          : baseline.calibrated
            ? baseline
            : null;

      const nextSetterBaseline =
        stagedPlan.setterBaselineChange &&
        !stagedPlan.setterBaselineChange.isSameAsCurrent &&
        (!stagedPlan.setterBaselineChange.requiresConfirmation ||
          allowReplaceSetterBaseline)
          ? stagedPlan.setterBaselineChange.next
          : setterBaseline ?? null;

      const shouldApplyBackupRestore =
        stagedPlan.isPersonalBackupIncluded &&
        (stagedPlan.watchlistToMerge !== null ||
          stagedPlan.overridesToMerge !== null ||
          stagedPlan.preferencesToRestore !== null);

      const meta: DataCenterMeta = {
        lastUpdatedAt: new Date().toISOString(),
        lastImportSource: sourceNames || "Veri Merkezi",
        lastAddedCount: stagedPlan.matchesMerge?.addedCount ?? 0,
        lastSkippedDuplicates: stagedPlan.matchesMerge?.skippedDuplicates ?? 0,
      };

      if (shouldApplyBackupRestore) {
        const mergedWatchlist = stagedPlan.watchlistToMerge
          ? { ...watchlist, ...stagedPlan.watchlistToMerge }
          : watchlist;
        const mergedOverrides = stagedPlan.overridesToMerge
          ? { ...(playerOverrides ?? {}), ...stagedPlan.overridesToMerge }
          : playerOverrides ?? {};
        await onRestoreBackup({
          matches: stagedPlan.matchesMerge?.merged ?? rawMatches,
          baseline: nextBaselineV2,
          setterEnrichment:
            stagedPlan.setterMerge?.merged ?? setterEnrichment ?? null,
          setterBaseline: nextSetterBaseline,
          watchlist: mergedWatchlist,
          playerOverrides: mergedOverrides,
          preferences: stagedPlan.preferencesToRestore ?? null,
          meta,
        });
        parts.push("Yedek geri yüklendi");
      } else {
        if (stagedPlan.matchesMerge) {
          await onCommitMatches(stagedPlan.matchesMerge.merged, meta);
          parts.push(
            `+${stagedPlan.matchesMerge.addedCount} yeni maç, ${stagedPlan.matchesMerge.skippedDuplicates} mükerrer korundu`
          );
        }
        if (stagedPlan.setterMerge && onCommitSetterEnrichment) {
          await onCommitSetterEnrichment(stagedPlan.setterMerge.merged);
          parts.push(
            `Pasör: +${stagedPlan.setterMerge.addedRows} yeni`
          );
        }
        if (
          stagedPlan.baselineV2Change &&
          !stagedPlan.baselineV2Change.isSameAsCurrent &&
          (!stagedPlan.baselineV2Change.requiresConfirmation ||
            allowReplaceV2Baseline)
        ) {
          await onCommitBaseline(stagedPlan.baselineV2Change.next);
          parts.push(`v2 baseline güncellendi`);
        }
        if (
          stagedPlan.setterBaselineChange &&
          !stagedPlan.setterBaselineChange.isSameAsCurrent &&
          (!stagedPlan.setterBaselineChange.requiresConfirmation ||
            allowReplaceSetterBaseline) &&
          onCommitSetterBaseline
        ) {
          await onCommitSetterBaseline(stagedPlan.setterBaselineChange.next);
          parts.push(`Setter baseline güncellendi`);
        }
      }

      setStatusMsg(parts.join(" · ") || "Aktarım tamamlandı.");
      setStagedPlan(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Aktarım başarısız.");
    } finally {
      setIsApplying(false);
    }
  };

  const handleDownloadBackup = () => {
    const payload = buildLocalBackupPayload({
      matches: rawMatches,
      baseline: baseline.calibrated ? baseline : null,
      setterEnrichment: setterEnrichment ?? null,
      setterBaseline: setterBaseline ?? null,
      watchlist,
      playerOverrides: playerOverrides ?? {},
      preferences: preferences ?? null,
      meta: dcMeta,
    });
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const stamp = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `volleyrate-yedek-v3-${stamp}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg("Kişisel yedek (v3) indirildi.");
  };

  const setterMatched = setterEnrichment?.matched_setter_match_rows ?? 0;
  const setterExpected = setterEnrichment?.expected_setter_match_rows ?? 0;
  const liberoMatched =
    liberoEnrichment?.matched_libero_match_rows ??
    (liberoEnrichment?.rows ? Object.keys(liberoEnrichment.rows).length : 0);
  const liberoExpected =
    liberoEnrichment?.expected_libero_match_rows ?? liberoMatched;

  const hasAnyFrozenBaseline = Boolean(
    baseline.calibrated || setterBaseline || liberoBaseline
  );

  return (
    <div className="max-w-4xl mx-auto space-y-4">
      {/* Header */}
      <div>
        <h2 className="text-lg font-bold tracking-tight flex items-center gap-2">
          <Database className="w-5 h-5 text-blue-400" />
          Veri Merkezi
        </h2>
        <p className="text-xs text-zinc-400 mt-0.5">
          Verilerinizi eşitleyin, yedekleyin veya manuel içe aktarın.
        </p>
      </div>

      {/* Global feedback banners */}
      {statusMsg && (
        <div
          role="status"
          className="text-xs text-emerald-200 bg-emerald-500/10 border border-emerald-500/30 rounded-xl px-3.5 py-2.5 flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span className="min-w-0 break-words">{statusMsg}</span>
        </div>
      )}
      {errorMsg && (
        <div
          role="alert"
          className="text-xs text-rose-200 bg-rose-500/10 border border-rose-500/30 rounded-xl px-3.5 py-2.5 flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          <span className="min-w-0 break-words">{errorMsg}</span>
        </div>
      )}

      {/* 1. Primary Cloud Sync Card */}
      <CloudSyncCard
        getCloudEpoch={getCloudEpoch}
        lastSyncedAt={dcMeta?.lastUpdatedAt ?? null}
        onClearCloudCache={onClearCloudCache}
        onApplyCloudBundle={async (rawBundleText, sha256, expectedEpoch) => {
          if (onApplyCloudBundle) {
            return onApplyCloudBundle(rawBundleText, sha256, expectedEpoch);
          }
          return { applied: false, reason: "no_handler" };
        }}
      />

      {/* 2. Compact Data Summary Card (3 metrics) */}
      <section
        aria-label="Veri Özeti"
        className="rounded-xl vr-panel border border-zinc-800/90 p-4 sm:p-5 space-y-3"
      >
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-lg bg-zinc-950/50 border border-zinc-800/80 px-3.5 py-3">
            <div className="text-[11px] text-zinc-400">Tam Maç</div>
            <div className="text-xl font-bold font-mono tabular-nums text-zinc-100 mt-0.5">
              {completeCount}
            </div>
            {incompleteCount > 0 && (
              <div className="text-[10px] text-amber-300 mt-0.5">
                {incompleteCount} eksik maç
              </div>
            )}
          </div>
          <div className="rounded-lg bg-zinc-950/50 border border-zinc-800/80 px-3.5 py-3">
            <div className="text-[11px] text-zinc-400">Pasör Kapsamı</div>
            <div className="text-xl font-bold font-mono tabular-nums text-zinc-100 mt-0.5">
              {setterExpected > 0 ? `${setterMatched}/${setterExpected}` : "—"}
            </div>
          </div>
          <div className="rounded-lg bg-zinc-950/50 border border-zinc-800/80 px-3.5 py-3">
            <div className="text-[11px] text-zinc-400">Libero Kapsamı</div>
            <div className="text-xl font-bold font-mono tabular-nums text-zinc-100 mt-0.5">
              {liberoExpected > 0 ? `${liberoMatched}/${liberoExpected}` : "—"}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 flex-wrap text-[11px] text-zinc-500 pt-1">
          <span>
            {datasetMeta.dateRange
              ? `${datasetMeta.dateRange} · ${datasetMeta.weeksCount} hafta`
              : "Henüz tarih aralığı yok"}
          </span>
          <span className="inline-flex items-center gap-1 text-zinc-400">
            <Lock className="w-3 h-3 text-emerald-400/80" />
            {hasAnyFrozenBaseline ? "Dondurulmuş baseline aktif" : "Baseline bekleniyor"}
          </span>
        </div>
      </section>

      {/* Always-visible Import Preview (stays visible even when accordion is collapsed) */}
      {stagedPlan && (
        <section
          aria-label="Aktarım Önizlemesi"
          className="rounded-xl bg-cyan-950/25 border border-cyan-500/35 p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h3 className="text-xs font-bold text-cyan-200 flex items-center gap-1.5">
              <Package className="w-4 h-4" />
              Aktarım Önizlemesi
            </h3>
            <div className="flex flex-wrap gap-1.5">
              {stagedPlan.files.map((f, idx) => (
                <span
                  key={`${f.fileName}-${idx}`}
                  className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${KIND_BADGE[f.kind] ?? "bg-zinc-800 text-zinc-300 border-zinc-700"}`}
                >
                  {f.fileName}
                </span>
              ))}
            </div>
          </div>

          <div className="space-y-1.5 text-xs text-zinc-300">
            {stagedPlan.matchesMerge && (
              <div>
                Maçlar: <strong>+{stagedPlan.matchesMerge.addedCount}</strong> yeni,{" "}
                {stagedPlan.matchesMerge.skippedDuplicates} mükerrer korundu.
              </div>
            )}
            {stagedPlan.setterMerge && (
              <div>
                Pasör satırları:{" "}
                <strong>+{stagedPlan.setterMerge.addedRows}</strong> yeni,{" "}
                {stagedPlan.setterMerge.updatedRows} güncellendi.
              </div>
            )}
            {stagedPlan.baselineV2Change?.requiresConfirmation &&
              !stagedPlan.baselineV2Change.isSameAsCurrent && (
                <label className="flex items-start gap-2 text-amber-200 bg-amber-500/10 border border-amber-500/25 rounded-lg p-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowReplaceV2Baseline}
                    onChange={(e) => setAllowReplaceV2Baseline(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    Farklı v2 baseline algılandı ({stagedPlan.baselineV2Change.nextVersion}).
                    Mevcut dondurulmuş baseline&apos;ı değiştirmeyi onaylıyorum.
                  </span>
                </label>
              )}
            {stagedPlan.setterBaselineChange?.requiresConfirmation &&
              !stagedPlan.setterBaselineChange.isSameAsCurrent && (
                <label className="flex items-start gap-2 text-amber-200 bg-amber-500/10 border border-amber-500/25 rounded-lg p-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowReplaceSetterBaseline}
                    onChange={(e) =>
                      setAllowReplaceSetterBaseline(e.target.checked)
                    }
                    className="mt-0.5"
                  />
                  <span>
                    Farklı Setter baseline algılandı (
                    {stagedPlan.setterBaselineChange.nextVersion}). Değiştirmeyi
                    onaylıyorum.
                  </span>
                </label>
              )}
          </div>

          <div className="flex items-center gap-2 flex-wrap pt-1">
            <button
              type="button"
              onClick={() => void handleConfirmPlan()}
              disabled={isApplying || !stagedPlan.hasValidData}
              className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {isApplying ? "Aktarılıyor..." : "Onayla ve Aktar"}
            </button>
            <button
              type="button"
              onClick={() => setStagedPlan(null)}
              disabled={isApplying}
              className="min-h-[40px] inline-flex items-center justify-center px-4 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-semibold border border-zinc-700 cursor-pointer"
            >
              Vazgeç
            </button>
          </div>
        </section>
      )}

      {/* 3. Collapsed Accessible Sections */}
      <div className="space-y-2.5">
        {/* Backup & Restore */}
        <details className="group rounded-xl vr-panel border border-zinc-800/90 overflow-hidden">
          <summary className="list-none cursor-pointer px-4 py-3.5 flex items-center justify-between gap-2 text-xs font-bold text-zinc-100 select-none hover:bg-zinc-800/30">
            <span className="inline-flex items-center gap-2">
              <Download className="w-4 h-4 text-cyan-400" />
              Yedekleme &amp; Geri Yükleme
            </span>
            <ChevronDown className="w-4 h-4 text-zinc-500 transition-transform group-open:rotate-180" />
          </summary>
          <div className="px-4 pb-4 pt-2 border-t border-zinc-800/70 space-y-3">
            <p className="text-xs text-zinc-400">
              Maçları, dondurulmuş baseline&apos;ları, izleme listesini ve kişisel
              notlarınızı tek JSON yedeği olarak saklayın.
            </p>
            <div className="flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                onClick={handleDownloadBackup}
                className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 text-xs font-semibold border border-cyan-500/35 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Tam Yedek İndir (v3)
              </button>
              <button
                type="button"
                onClick={() => backupFileRef.current?.click()}
                className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs font-semibold border border-zinc-700 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                Yedek Geri Yükle
              </button>
            </div>
          </div>
        </details>

        {/* Manual Data Import */}
        <details className="group rounded-xl vr-panel border border-zinc-800/90 overflow-hidden">
          <summary className="list-none cursor-pointer px-4 py-3.5 flex items-center justify-between gap-2 text-xs font-bold text-zinc-100 select-none hover:bg-zinc-800/30">
            <span className="inline-flex items-center gap-2">
              <Upload className="w-4 h-4 text-emerald-400" />
              Manuel Veri Aktarımı
            </span>
            <ChevronDown className="w-4 h-4 text-zinc-500 transition-transform group-open:rotate-180" />
          </summary>
          <div className="px-4 pb-4 pt-2 border-t border-zinc-800/70 space-y-3">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                if (e.dataTransfer.files?.length) void stageFiles(e.dataTransfer.files);
              }}
              onClick={() => dropFileRef.current?.click()}
              className={`rounded-lg border-2 border-dashed p-5 text-center cursor-pointer transition-colors ${
                isDragging
                  ? "border-emerald-400 bg-emerald-500/10"
                  : "border-zinc-700 hover:border-zinc-500 bg-zinc-950/40"
              }`}
            >
              <Package className="w-5 h-5 text-emerald-400 mx-auto mb-1.5" />
              <p className="text-xs font-semibold text-zinc-200">
                Paket veya JSON dosyalarını buraya bırakın
              </p>
              <p className="text-[11px] text-zinc-500 mt-0.5">
                volleyrate-bundle.json veya ayrı JSON dosyalarını seçebilirsiniz
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => matchFileRef.current?.click()}
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 rounded-lg bg-zinc-800/90 hover:bg-zinc-700 text-zinc-200 text-xs font-medium border border-zinc-700 cursor-pointer"
              >
                <FileJson className="w-3.5 h-3.5 text-emerald-400" />
                matches.json Ekle
              </button>
              <button
                type="button"
                onClick={() => baselineFileRef.current?.click()}
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 rounded-lg bg-zinc-800/90 hover:bg-zinc-700 text-zinc-200 text-xs font-medium border border-zinc-700 cursor-pointer"
              >
                <FileJson className="w-3.5 h-3.5 text-cyan-400" />
                v2 Baseline Yükle
              </button>
              <button
                type="button"
                onClick={() => setterEnrichRef.current?.click()}
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 rounded-lg bg-zinc-800/90 hover:bg-zinc-700 text-zinc-200 text-xs font-medium border border-zinc-700 cursor-pointer"
              >
                <FileJson className="w-3.5 h-3.5 text-blue-400" />
                setter_profiles.json
              </button>
              <button
                type="button"
                onClick={() => setterBaselineRef.current?.click()}
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 rounded-lg bg-zinc-800/90 hover:bg-zinc-700 text-zinc-200 text-xs font-medium border border-zinc-700 cursor-pointer"
              >
                <FileJson className="w-3.5 h-3.5 text-indigo-400" />
                setter-v1-baseline.json
              </button>
            </div>
          </div>
        </details>

        {/* Technical Settings */}
        <details className="group rounded-xl vr-panel border border-zinc-800/90 overflow-hidden">
          <summary className="list-none cursor-pointer px-4 py-3.5 flex items-center justify-between gap-2 text-xs font-bold text-zinc-100 select-none hover:bg-zinc-800/30">
            <span className="inline-flex items-center gap-2">
              <Terminal className="w-4 h-4 text-zinc-400" />
              Teknik Ayarlar
            </span>
            <ChevronDown className="w-4 h-4 text-zinc-500 transition-transform group-open:rotate-180" />
          </summary>
          <div className="px-4 pb-4 pt-2 border-t border-zinc-800/70 space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] font-mono">
              <div className="rounded-lg bg-zinc-950/60 border border-zinc-800/80 p-2.5">
                <div className="text-zinc-500">Motor</div>
                <div className="text-zinc-200 mt-0.5 break-all">
                  {VBLINEUP_ENGINE_VERSION}
                </div>
              </div>
              <div className="rounded-lg bg-zinc-950/60 border border-zinc-800/80 p-2.5">
                <div className="text-zinc-500">v2 Baseline</div>
                <div className="text-zinc-200 mt-0.5 break-all">
                  {baseline.calibrated ? baseline.baselineVersion : "Yüklü değil"}
                </div>
              </div>
              <div className="rounded-lg bg-zinc-950/60 border border-zinc-800/80 p-2.5">
                <div className="text-zinc-500">Setter Baseline</div>
                <div className="text-zinc-200 mt-0.5 break-all">
                  {setterBaseline?.baselineVersion ?? "Yüklü değil"}
                </div>
              </div>
              <div className="rounded-lg bg-zinc-950/60 border border-zinc-800/80 p-2.5">
                <div className="text-zinc-500">Libero Baseline</div>
                <div className="text-zinc-200 mt-0.5 break-all">
                  {liberoBaseline?.baselineVersion ?? "Yüklü değil"}
                </div>
              </div>
            </div>

            {localSync?.isLocalOrigin && onManualLocalSync && (
              <div className="flex items-center justify-between gap-2 flex-wrap rounded-lg bg-zinc-950/60 border border-zinc-800/80 p-3">
                <span className="text-[11px] text-zinc-400">
                  Yerel senkronizasyon: {localSync.message ?? localSync.status}
                </span>
                <button
                  type="button"
                  onClick={onManualLocalSync}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs border border-zinc-700 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Yeniden Kontrol Et
                </button>
              </div>
            )}

            <p className="text-[11px] text-zinc-400 leading-relaxed">
              Masaüstü güncelleyici:{" "}
              <code className="font-mono text-emerald-300">
                VolleyRate-Guncelle.bat
              </code>{" "}
              yeni maçları çeker, eksik pasör/libero profillerini yeniler ve
              dondurulmuş baseline&apos;ları korur.
            </p>

            {/* Destructive Action separated & confirmed */}
            {(rawMatches.length > 0 || baseline.calibrated || setterEnrichment) && (
              <div className="pt-3 border-t border-rose-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div>
                  <div className="font-semibold text-rose-200">
                    Yerel Depolamayı Sıfırla
                  </div>
                  <div className="text-[11px] text-zinc-500">
                    Tarayıcıdaki yerel maç ve baseline kayıtlarını kaldırır.
                  </div>
                </div>
                {!confirmClearOpen ? (
                  <button
                    type="button"
                    onClick={() => setConfirmClearOpen(true)}
                    className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-xs font-semibold border border-rose-500/30 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Temizle
                  </button>
                ) : (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={async () => {
                        setConfirmClearOpen(false);
                        await onClearAll();
                      }}
                      className="min-h-[40px] px-3.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer"
                    >
                      Evet, Sil
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearOpen(false)}
                      className="min-h-[40px] px-3 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs border border-zinc-700 cursor-pointer"
                    >
                      İptal
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </details>

        {/* Sources & Methodology */}
        <details className="group rounded-xl vr-panel border border-zinc-800/90 overflow-hidden">
          <summary className="list-none cursor-pointer px-4 py-3.5 flex items-center justify-between gap-2 text-xs font-bold text-zinc-100 select-none hover:bg-zinc-800/30">
            <span className="inline-flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-cyan-400" />
              Kaynaklar &amp; Metodoloji
            </span>
            <ChevronDown className="w-4 h-4 text-zinc-500 transition-transform group-open:rotate-180" />
          </summary>
          <div className="px-4 pb-4 pt-2 border-t border-zinc-800/70 space-y-2 text-[11px] text-zinc-400 leading-relaxed">
            <p>
              <strong className="text-zinc-200">Birincil İstatistik Sağlayıcısı:</strong>{" "}
              <a
                href="https://vblineup.com/"
                target="_blank"
                rel="noopener noreferrer"
                className="text-cyan-300 hover:underline"
              >
                VBLineup
              </a>{" "}
              — Sultanlar Ligi maç box-score ve pasör/libero profil istatistikleri.
            </p>
            <p>
              <strong className="text-zinc-200">Taktik &amp; Metodolojik İlham:</strong>{" "}
              <a
                href="https://x.com/SultanlarStat"
                target="_blank"
                rel="noopener noreferrer"
                className="text-cyan-300 hover:underline"
              >
                SultanlarLigi İstatistik (@SultanlarStat)
              </a>{" "}
              ve{" "}
              <a
                href="https://sultanlarstat.github.io/"
                target="_blank"
                rel="noopener noreferrer"
                className="text-cyan-300 hover:underline"
              >
                sultanlarstat.github.io
              </a>{" "}
              — taktik analiz ve rakibe göre düzeltilmiş metrik yaklaşımından ilham
              alınmıştır.
            </p>
            <p className="text-zinc-500 text-[10px]">
              Veri kaynağı ve ilham birbirinden ayrıdır: resmî bir ortaklık bulunmaz ve
              SultanlarStat&apos;ın veri seti izinsiz olarak yeniden kullanılmaz.
            </p>
          </div>
        </details>
      </div>

      {/* Hidden file inputs */}
      <input
        ref={dropFileRef}
        type="file"
        multiple
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) void stageFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        ref={matchFileRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) void stageFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        ref={baselineFileRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) void stageFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        ref={setterEnrichRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) void stageFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        ref={setterBaselineRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) void stageFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        ref={backupFileRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) void stageFiles(e.target.files);
          e.target.value = "";
        }}
      />
    </div>
  );
}
