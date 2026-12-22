"use client";

import { useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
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
  onApplyCloudBundle?: (rawBundleText: string) => Promise<void>;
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
  onApplyCloudBundle,
  onClearCloudCache,
  onRestoreBackup,
  onClearAll,
}: DataCenterViewProps) {
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isApplying, setIsApplying] = useState(false);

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
        setErrorMsg(
          "Seçilen dosyalarda içe aktarılabilir geçerli VolleyRate verisi bulunamadı."
        );
        return;
      }

      setStagedPlan(plan);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Dosyalar okunamadı."
      );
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
        parts.push("Tam yedek geri yüklendi");
      } else {
        if (stagedPlan.matchesMerge) {
          await onCommitMatches(stagedPlan.matchesMerge.merged, meta);
          parts.push(
            `+${stagedPlan.matchesMerge.addedCount} yeni maç, ${stagedPlan.matchesMerge.updatedDatesCount} tarih güncellendi, ${stagedPlan.matchesMerge.skippedDuplicates} mükerrer korundu`
          );
        }
        if (stagedPlan.setterMerge && onCommitSetterEnrichment) {
          await onCommitSetterEnrichment(stagedPlan.setterMerge.merged);
          parts.push(
            `Pasör satırları: +${stagedPlan.setterMerge.addedRows} yeni, ${stagedPlan.setterMerge.updatedRows} güncellendi`
          );
        }
        if (
          stagedPlan.baselineV2Change &&
          !stagedPlan.baselineV2Change.isSameAsCurrent &&
          (!stagedPlan.baselineV2Change.requiresConfirmation ||
            allowReplaceV2Baseline)
        ) {
          await onCommitBaseline(stagedPlan.baselineV2Change.next);
          parts.push(
            `v2 baseline güncellendi (${stagedPlan.baselineV2Change.nextVersion})`
          );
        }
        if (
          stagedPlan.setterBaselineChange &&
          !stagedPlan.setterBaselineChange.isSameAsCurrent &&
          (!stagedPlan.setterBaselineChange.requiresConfirmation ||
            allowReplaceSetterBaseline) &&
          onCommitSetterBaseline
        ) {
          await onCommitSetterBaseline(stagedPlan.setterBaselineChange.next);
          parts.push(
            `Setter v1 baseline güncellendi (${stagedPlan.setterBaselineChange.nextVersion})`
          );
        }
      }

      if (
        stagedPlan.baselineV2Change?.requiresConfirmation &&
        !allowReplaceV2Baseline
      ) {
        parts.push("Mevcut v2 baseline korundu");
      }
      if (
        stagedPlan.setterBaselineChange?.requiresConfirmation &&
        !allowReplaceSetterBaseline
      ) {
        parts.push("Mevcut Setter v1 baseline korundu");
      }
      if (stagedPlan.hasErrors) {
        parts.push("Hatalı dosyalar atlandı");
      }

      setStagedPlan(null);
      setStatusMsg(parts.join(" · ") || "İçe aktarma tamamlandı.");
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "İçe aktarma sırasında hata oluştu."
      );
    } finally {
      setIsApplying(false);
    }
  };

  const handleExportBackup = () => {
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
      type: "application/json;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const stamp = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `volleyrate-yedek-v3-${stamp}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg(
      "Tam kişisel yedek (v3: 4 veri seti + izleme notları + tercihler) indirildi."
    );
  };

  const hasBaselineReplacementWarning = Boolean(
    stagedPlan?.baselineV2Change?.requiresConfirmation ||
      stagedPlan?.setterBaselineChange?.requiresConfirmation
  );

  return (
    <div className="space-y-4 max-w-4xl mx-auto min-w-0">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <h2 className="text-sm font-bold text-zinc-100 flex items-center gap-2">
            <Database className="w-4 h-4 text-cyan-400" />
            Veri Merkezi 2.0
          </h2>
          <p className="text-[11px] text-zinc-400 mt-0.5">
            Tek paketle güncelleme, sürükle-bırak içe aktarım, dondurulmuş
            baseline koruması ve tam kişisel yedekleme. Hiçbir veri depoya
            gömülmez.
          </p>
        </div>
        <span className="text-[10px] font-mono px-2.5 py-1 rounded-full bg-zinc-900 text-zinc-300 border border-zinc-800">
          {VBLINEUP_ENGINE_VERSION}
        </span>
      </div>

      {/* Private Cross-Device Cloud Sync (Owner-only) */}
      <CloudSyncCard
        onClearCloudCache={onClearCloudCache}
        onApplyCloudBundle={async (rawBundleText) => {
          if (onApplyCloudBundle) {
            await onApplyCloudBundle(rawBundleText);
            return;
          }
          const plan = classifyAndPlanImportFiles({
            inputs: [{ fileName: "volleyrate-bundle.json", rawText: rawBundleText }],
            currentMatches: rawMatches,
            currentBaselineV2: baseline.calibrated ? baseline : null,
            currentSetterEnrichment: setterEnrichment ?? null,
            currentSetterBaseline: setterBaseline ?? null,
          });
          if (!plan.hasValidData) {
            throw new Error("Bulut paketinde geçerli VolleyRate verisi bulunamadı.");
          }
          // Reject conflicting frozen baselines automatically (preserve existing frozen baselines)
          const baselineConflict = Boolean(
            (plan.baselineV2Change &&
              !plan.baselineV2Change.isSameAsCurrent &&
              plan.baselineV2Change.requiresConfirmation) ||
              (plan.setterBaselineChange &&
                !plan.setterBaselineChange.isSameAsCurrent &&
                plan.setterBaselineChange.requiresConfirmation)
          );
          if (baselineConflict) {
            throw new Error(
              "Dondurulmuş baseline çakışması nedeniyle otomatik içe aktarım reddedildi (mevcut baseline korundu)."
            );
          }
          const meta: DataCenterMeta = {
            lastUpdatedAt: new Date().toISOString(),
            lastImportSource: "Özel Bulut Senkronizasyonu",
            lastAddedCount: plan.matchesMerge?.addedCount ?? 0,
            lastSkippedDuplicates: plan.matchesMerge?.skippedDuplicates ?? 0,
          };
          if (plan.matchesMerge) {
            await onCommitMatches(plan.matchesMerge.merged, meta);
          }
          if (plan.setterMerge && onCommitSetterEnrichment) {
            await onCommitSetterEnrichment(plan.setterMerge.merged);
          }
          if (
            plan.baselineV2Change &&
            !plan.baselineV2Change.isSameAsCurrent &&
            !plan.baselineV2Change.requiresConfirmation
          ) {
            await onCommitBaseline(plan.baselineV2Change.next);
          }
          if (
            plan.setterBaselineChange &&
            !plan.setterBaselineChange.isSameAsCurrent &&
            !plan.setterBaselineChange.requiresConfirmation &&
            onCommitSetterBaseline
          ) {
            await onCommitSetterBaseline(plan.setterBaselineChange.next);
          }
        }}
      />

      {/* Feedback */}
      {localSync?.isLocalOrigin && (
        <section
          aria-label="Yerel otomatik senkronizasyon durumu"
          className="rounded-xl bg-zinc-900/70 border border-cyan-500/30 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
        >
          <div className="space-y-0.5 text-[11px]">
            <div className="font-bold text-zinc-100 flex items-center gap-1.5 flex-wrap">
              <span
                className={`inline-block w-2 h-2 rounded-full ${
                  localSync.status === "offline" || localSync.status === "error"
                    ? "bg-rose-400"
                    : localSync.status === "checking" || localSync.status === "syncing"
                      ? "bg-amber-400 animate-pulse"
                      : "bg-emerald-400"
                }`}
              />
              Yerel Otomatik Senkron (127.0.0.1)
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-300 border border-zinc-700">
                {localSync.status === "checking"
                  ? "Kontrol ediliyor..."
                  : localSync.status === "syncing"
                    ? "Eşitleniyor..."
                    : localSync.status === "offline"
                      ? "Çevrimdışı"
                      : localSync.status === "error"
                        ? "Hata"
                        : "Bağlı"}
              </span>
              {localSync.pendingProfileRows > 0 && (
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/35">
                  Bekleyen pasör satırı: {localSync.pendingProfileRows}
                </span>
              )}
              {localSync.partialErrorCount > 0 && (
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-300 border border-rose-500/35">
                  {localSync.partialErrorCount} kısmi uyarı
                </span>
              )}
            </div>
            <div className="text-zinc-400 font-mono text-[10px]">
              {localSync.message ?? "Aynı köken üzerinden otomatik eşitleme hazır."}
              {localSync.lastRunAt
                ? ` · Son görev: ${localSync.lastRunAt.slice(0, 16).replace("T", " ")}`
                : ""}
            </div>
          </div>
          {onManualLocalSync && (
            <button
              type="button"
              onClick={onManualLocalSync}
              disabled={localSync.status === "checking" || localSync.status === "syncing"}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 text-xs font-semibold border border-cyan-500/35 shrink-0 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Şimdi Eşitle
            </button>
          )}
        </section>
      )}
      {statusMsg && (
        <div
          role="status"
          className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 rounded-xl px-3.5 py-2.5 flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}
      {errorMsg && (
        <div
          role="alert"
          className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/25 rounded-xl px-3.5 py-2.5 flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Unified Single Drag-and-Drop Zone */}
      <section
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsDragging(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsDragging(false);
          if (e.dataTransfer.files?.length) {
            void stageFiles(e.dataTransfer.files);
          }
        }}
        onClick={() => dropFileRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            dropFileRef.current?.click();
          }
        }}
        role="button"
        tabIndex={0}
        aria-label="VolleyRate JSON paketini veya dosyalarını sürükleyip bırakın"
        className={`rounded-xl border-2 border-dashed p-5 sm:p-6 text-center transition-colors cursor-pointer select-none ${
          isDragging
            ? "border-emerald-400 bg-emerald-500/10"
            : "border-zinc-700 hover:border-cyan-500/50 bg-zinc-900/60"
        }`}
      >
        <div className="mx-auto w-10 h-10 rounded-full bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center mb-2.5">
          <Package className="w-5 h-5 text-cyan-300" />
        </div>
        <div className="text-xs sm:text-sm font-bold text-zinc-100">
          Tek Dosya veya Çoklu JSON Sürükle &amp; Bırak
        </div>
        <p className="text-[11px] text-zinc-400 mt-1 max-w-xl mx-auto">
          <code className="font-mono text-emerald-300">
            volleyrate-bundle.json
          </code>{" "}
          (güncelleme paketi),{" "}
          <code className="font-mono text-cyan-300">
            volleyrate-yedek-v3.json
          </code>{" "}
          (tam kişisel yedek / eski v2) veya 4 ayrı JSON dosyasını aynı anda
          bırakın. Dosya türü içeriğinden otomatik tanınır.
        </p>
        <div className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs font-semibold border border-zinc-700">
          <Upload className="w-3.5 h-3.5 text-cyan-300" />
          Dosya Seç (Çoklu)
        </div>
      </section>

      {/* Unified Staging Preview & Confirmation */}
      {stagedPlan && (
        <section
          aria-label="İçe aktarma önizlemesi"
          className="rounded-xl bg-zinc-900 border border-cyan-500/40 p-4 space-y-3"
        >
          <div className="flex items-start justify-between gap-2 flex-wrap">
            <div>
              <h3 className="text-xs font-bold text-cyan-200 flex items-center gap-1.5">
                <RefreshCw className="w-3.5 h-3.5" />
                İçe Aktarma Önizlemesi
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-300 border border-zinc-700">
                  {stagedPlan.kindSummary === "bundle"
                    ? "Veri Güncelleme Paketi"
                    : stagedPlan.kindSummary === "backup"
                      ? "Tam Kişisel Yedek"
                      : stagedPlan.kindSummary === "mixed"
                        ? "Karma Dosyalar"
                        : "Tekil JSON"}
                </span>
              </h3>
              {!stagedPlan.isPersonalBackupIncluded && stagedPlan.hasValidData && (
                <p className="text-[11px] text-emerald-300/90 mt-1">
                  Bu bir veri güncelleme işlemidir: yerel izleme listeniz,
                  notlarınız ve tercihleriniz <strong>korunur</strong>.
                </p>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {stagedPlan.hasValidData && (
                <button
                  type="button"
                  disabled={isApplying}
                  onClick={() => void handleConfirmPlan()}
                  className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {isApplying ? "Uygulanıyor..." : "Onayla ve Uygula"}
                </button>
              )}
              <button
                type="button"
                disabled={isApplying}
                onClick={() => setStagedPlan(null)}
                className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs border border-zinc-700 cursor-pointer"
              >
                İptal
              </button>
            </div>
          </div>

          {/* Per-file classification list */}
          <ul className="space-y-1.5">
            {stagedPlan.files.map((f, idx) => (
              <li
                key={`${f.fileName}-${idx}`}
                className="flex items-center justify-between gap-2 flex-wrap rounded-lg bg-zinc-950/60 border border-zinc-800 px-3 py-2 text-[11px]"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`text-[10px] font-mono px-2 py-0.5 rounded-full border shrink-0 ${
                      KIND_BADGE[f.kind] ?? KIND_BADGE.invalid
                    }`}
                  >
                    {f.label}
                  </span>
                  <span className="font-mono text-zinc-200 truncate">
                    {f.fileName}
                  </span>
                </div>
                <span
                  className={`text-[11px] ${
                    f.kind === "invalid" ? "text-rose-300" : "text-zinc-400"
                  }`}
                >
                  {f.error ? f.error : f.detail}
                </span>
              </li>
            ))}
          </ul>

          {/* Aggregated delta summary */}
          {stagedPlan.hasValidData && (
            <div className="rounded-lg bg-zinc-950/50 border border-zinc-800/80 p-3 space-y-1 text-[11px] font-mono">
              {stagedPlan.matchesMerge && (
                <div className="text-zinc-200">
                  Maçlar:{" "}
                  <span className="text-emerald-300">
                    +{stagedPlan.matchesMerge.addedCount} yeni
                  </span>{" "}
                  · {stagedPlan.matchesMerge.updatedDatesCount} tarih güncel ·{" "}
                  {stagedPlan.matchesMerge.skippedDuplicates} mükerrer atlandı ·{" "}
                  {stagedPlan.matchesMerge.incompleteCount} eksik ·{" "}
                  {stagedPlan.matchesMerge.invalidCount} geçersiz
                </div>
              )}
              {stagedPlan.setterMerge && (
                <div className="text-zinc-200">
                  Pasör satırları:{" "}
                  <span className="text-blue-300">
                    +{stagedPlan.setterMerge.addedRows} yeni
                  </span>{" "}
                  · {stagedPlan.setterMerge.updatedRows} güncellendi ·{" "}
                  {stagedPlan.setterMerge.unchangedRows} korundu (toplam{" "}
                  {stagedPlan.setterMerge.merged.matched_setter_match_rows}/
                  {stagedPlan.setterMerge.merged.expected_setter_match_rows})
                </div>
              )}
              {stagedPlan.baselineV2Change && (
                <div className="text-zinc-300">
                  v2 Baseline:{" "}
                  {stagedPlan.baselineV2Change.isSameAsCurrent
                    ? `Değişiklik yok (${stagedPlan.baselineV2Change.nextVersion})`
                    : stagedPlan.baselineV2Change.requiresConfirmation
                      ? `⚠ Değişiklik bekleniyor: ${stagedPlan.baselineV2Change.currentVersion} → ${stagedPlan.baselineV2Change.nextVersion}`
                      : `İlk yükleme (${stagedPlan.baselineV2Change.nextVersion})`}
                </div>
              )}
              {stagedPlan.setterBaselineChange && (
                <div className="text-zinc-300">
                  Setter v1 Baseline:{" "}
                  {stagedPlan.setterBaselineChange.isSameAsCurrent
                    ? `Değişiklik yok (${stagedPlan.setterBaselineChange.nextVersion})`
                    : stagedPlan.setterBaselineChange.requiresConfirmation
                      ? `⚠ Değişiklik bekleniyor: ${stagedPlan.setterBaselineChange.currentVersion} → ${stagedPlan.setterBaselineChange.nextVersion}`
                      : `İlk yükleme (${stagedPlan.setterBaselineChange.nextVersion})`}
                </div>
              )}
              {stagedPlan.isPersonalBackupIncluded && (
                <div className="text-cyan-300">
                  Kişisel veri:{" "}
                  {Object.keys(stagedPlan.watchlistToMerge ?? {}).length} izleme
                  notu ·{" "}
                  {Object.keys(stagedPlan.overridesToMerge ?? {}).length}{" "}
                  pozisyon düzeltmesi
                  {stagedPlan.preferencesToRestore
                    ? ` · Tercihler (${stagedPlan.preferencesToRestore.theme}/${stagedPlan.preferencesToRestore.density})`
                    : ""}
                </div>
              )}
            </div>
          )}

          {/* Explicit frozen baseline replacement checkboxes */}
          {hasBaselineReplacementWarning && (
            <div className="rounded-lg bg-amber-950/35 border border-amber-500/40 p-3 space-y-2">
              <div className="text-xs font-bold text-amber-200 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5" />
                Dondurulmuş Baseline Değişikliği Onayı
              </div>
              {stagedPlan.baselineV2Change?.requiresConfirmation && (
                <label className="flex items-start gap-2 text-[11px] text-amber-100 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowReplaceV2Baseline}
                    onChange={(e) => setAllowReplaceV2Baseline(e.target.checked)}
                    className="mt-0.5 accent-amber-400"
                  />
                  <span>
                    Mevcut v2 baseline (
                    <code className="font-mono">
                      {stagedPlan.baselineV2Change.currentVersion}
                    </code>
                    ) yerine{" "}
                    <code className="font-mono">
                      {stagedPlan.baselineV2Change.nextVersion}
                    </code>{" "}
                    sürümünü yükle (işaretlenmezse mevcut korunur).
                  </span>
                </label>
              )}
              {stagedPlan.setterBaselineChange?.requiresConfirmation && (
                <label className="flex items-start gap-2 text-[11px] text-amber-100 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowReplaceSetterBaseline}
                    onChange={(e) =>
                      setAllowReplaceSetterBaseline(e.target.checked)
                    }
                    className="mt-0.5 accent-amber-400"
                  />
                  <span>
                    Mevcut Setter v1 baseline (
                    <code className="font-mono">
                      {stagedPlan.setterBaselineChange.currentVersion}
                    </code>
                    ) yerine{" "}
                    <code className="font-mono">
                      {stagedPlan.setterBaselineChange.nextVersion}
                    </code>{" "}
                    sürümünü yükle (işaretlenmezse mevcut korunur).
                  </span>
                </label>
              )}
            </div>
          )}
        </section>
      )}

      {/* Status Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {/* Dataset Card */}
        <section className="rounded-xl bg-zinc-900/75 border border-zinc-800 p-4 flex flex-col justify-between gap-4">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-zinc-100">
                Maç Veri Seti
              </span>
              <span
                className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                  completeCount > 0
                    ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/35"
                    : "bg-zinc-800 text-zinc-400 border-zinc-700"
                }`}
              >
                {completeCount} tam maç
              </span>
            </div>
            <dl className="space-y-1 text-[11px] font-mono">
              <div className="flex justify-between gap-2">
                <dt className="text-zinc-500">Sezon</dt>
                <dd className="text-zinc-200">{datasetMeta.seasons}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-zinc-500">Tarih aralığı</dt>
                <dd className="text-zinc-200 truncate">{datasetMeta.dateRange}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-zinc-500">Hafta / Eksik</dt>
                <dd className="text-zinc-200">
                  {datasetMeta.weeksCount} hafta · {incompleteCount} eksik
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-zinc-500">Son güncelleme</dt>
                <dd className="text-zinc-300 truncate">
                  {dcMeta?.lastUpdatedAt
                    ? dcMeta.lastUpdatedAt.slice(0, 16).replace("T", " ")
                    : "—"}
                </dd>
              </div>
            </dl>
          </div>
          <button
            type="button"
            onClick={() => matchFileRef.current?.click()}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 text-xs font-semibold border border-emerald-500/35 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            {rawMatches.length > 0
              ? "Artımlı matches.json Ekle"
              : `matches.json Yükle (${completeCount})`}
          </button>
        </section>

        {/* Baseline Card */}
        <section className="rounded-xl bg-zinc-900/75 border border-zinc-800 p-4 flex flex-col justify-between gap-4">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-zinc-100 flex items-center gap-1.5">
                Kalibrasyon Baseline
                {baseline.calibrated && (
                  <Lock className="w-3 h-3 text-emerald-400" />
                )}
              </span>
              <span
                className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                  baseline.calibrated
                    ? "bg-cyan-500/15 text-cyan-300 border-cyan-500/35"
                    : "bg-amber-500/15 text-amber-300 border-amber-500/35"
                }`}
              >
                {baseline.calibrated ? "Dondurulmuş" : "Prior"}
              </span>
            </div>
            <dl className="space-y-1 text-[11px] font-mono">
              <div className="flex justify-between gap-2">
                <dt className="text-zinc-500">Sürüm</dt>
                <dd className="text-zinc-200 truncate">
                  {baseline.baselineVersion}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-zinc-500">Kalibrasyon</dt>
                <dd className="text-zinc-200">
                  {baseline.calibrated
                    ? `${baseline.calibrationMatches} maç`
                    : "eğitilmemiş prior"}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-zinc-500">İzleme Listesi</dt>
                <dd className="text-zinc-200">
                  {Object.keys(watchlist).length} oyuncu notu
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-zinc-500">Motor</dt>
                <dd className="text-zinc-300 truncate">
                  {VBLINEUP_ENGINE_VERSION}
                </dd>
              </div>
            </dl>
          </div>
          <button
            type="button"
            onClick={() => baselineFileRef.current?.click()}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 text-xs font-semibold border border-cyan-500/35 cursor-pointer"
          >
            <FileJson className="w-3.5 h-3.5" />
            baseline.json Yükle
          </button>
        </section>
      </div>

      {/* Setter Rating v1 Enrichment & Frozen Baseline */}
      <section className="rounded-xl bg-zinc-900/65 border border-blue-500/25 p-4 space-y-3">
        <div className="flex items-start justify-between gap-2 flex-wrap">
          <div>
            <h3 className="text-xs font-bold text-zinc-100 flex items-center gap-1.5">
              <Database className="w-4 h-4 text-blue-400" />
              Setter Rating v1 (Dondurulmuş λ=0.50 Pilotu)
            </h3>
            <p className="text-[11px] text-zinc-400 mt-0.5">
              λ=0.50 holdout incelemesi sonrası donduruldu; bağımsız olarak
              doğrulanmamıştır. Yeni gelecek maçlar taze doğrulama kümesi olarak
              saklanmalıdır.
            </p>
          </div>
          <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-300 border border-blue-500/30 shrink-0">
            {setterEnrichment && setterBaseline ? "Aktif" : "Pasif"}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11px] font-mono">
          <div className="rounded-lg bg-zinc-950/60 border border-zinc-800 p-3 flex flex-col justify-between gap-2">
            <div className="space-y-0.5">
              <div className="text-zinc-500 font-sans text-[10px]">
                Pasör Profil Zenginleştirme
              </div>
              <div className="text-zinc-200 font-bold">
                {setterEnrichment
                  ? `${setterEnrichment.matched_setter_match_rows ?? Object.keys(setterEnrichment.rows).length} / ${setterEnrichment.expected_setter_match_rows ?? "?"} satır`
                  : "Yüklenmedi"}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setterEnrichRef.current?.click()}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-500/15 hover:bg-blue-500/25 text-blue-300 text-xs font-sans font-semibold border border-blue-500/35 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              setter_profiles.json Yükle
            </button>
          </div>

          <div className="rounded-lg bg-zinc-950/60 border border-zinc-800 p-3 flex flex-col justify-between gap-2">
            <div className="space-y-0.5">
              <div className="text-zinc-500 font-sans text-[10px]">
                Setter v1 Baseline (Dondurulmuş)
              </div>
              <div className="text-zinc-200 font-bold truncate">
                {setterBaseline ? setterBaseline.baselineVersion : "Yüklenmedi"}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setterBaselineRef.current?.click()}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 text-xs font-sans font-semibold border border-cyan-500/35 cursor-pointer"
            >
              <FileJson className="w-3.5 h-3.5" />
              setter-v1-baseline.json Yükle
            </button>
          </div>
        </div>
      </section>

      {/* Full Personal Backup / Restore (v3) */}
      <section className="rounded-xl bg-zinc-900/60 border border-zinc-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-xs font-bold text-zinc-100 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            Tam Kişisel Yedekleme &amp; Geri Yükleme (v3)
          </h3>
          <p className="text-[11px] text-zinc-400 mt-0.5">
            4 veri seti (maçlar, v2 baseline, pasör profilleri, pasör baseline)
            + izleme listesi, notlar ve tercihler tek JSON yedeğinde saklanır.
            Eski v2 yedekleri de desteklenir.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <button
            type="button"
            onClick={handleExportBackup}
            disabled={
              rawMatches.length === 0 &&
              Object.keys(watchlist).length === 0 &&
              !setterEnrichment
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs font-semibold border border-zinc-700 cursor-pointer disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5" />
            Tam Yedek İndir (v3)
          </button>
          <button
            type="button"
            onClick={() => backupFileRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-cyan-300 text-xs font-semibold border border-cyan-500/30 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Yedek Geri Yükle
          </button>
        </div>
      </section>

      {/* Local Companion Script Info */}
      <section className="rounded-xl bg-zinc-900/45 border border-zinc-800/80 p-3.5 space-y-1.5 text-[11px]">
        <h3 className="font-semibold text-zinc-200 flex items-center gap-1.5">
          <Terminal className="w-3.5 h-3.5 text-zinc-400" />
          Masaüstü Tek Tık Güncelleyici (<code className="font-mono text-emerald-300">VolleyRate-Guncelle.bat</code>)
        </h3>
        <p className="text-zinc-400 leading-relaxed">
          Yeni maçları çeker, eksik veya yeni pasör profillerini yeniler,
          dondurulmuş baseline dosyalarını korur ve yukarıya sürükleyip
          bırakabileceğiniz tek{" "}
          <code className="font-mono text-zinc-200">volleyrate-bundle.json</code>{" "}
          dosyasını atomik olarak üretir.
        </p>
      </section>

      {/* Sources & Methodology Credits */}
      <section
        aria-label="Kaynaklar ve Metodoloji"
        className="rounded-xl bg-zinc-900/45 border border-zinc-800/80 p-4 space-y-2 text-[11px]"
      >
        <h3 className="font-bold text-zinc-200 flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-cyan-400" />
          Kaynaklar &amp; Metodoloji (Sources &amp; Methodology)
        </h3>
        <ul className="space-y-1.5 text-zinc-400 leading-relaxed">
          <li>
            <strong className="text-zinc-200">Birincil İstatistik Sağlayıcısı:</strong>{" "}
            <a
              href="https://vblineup.com/"
              target="_blank"
              rel="noopener noreferrer"
              className="text-cyan-300 hover:underline"
            >
              VBLineup
            </a>{" "}
            — Sultanlar Ligi maç box-score ve pasör profil istatistikleri.
          </li>
          <li>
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
            — taktik analiz ve rakibe göre düzeltilmiş metrik yaklaşımından ilham alınmıştır.
          </li>
          <li className="text-zinc-500 text-[10px]">
            Veri kaynağı ve ilham birbirinden ayrıdır: resmî bir ortaklık bulunmaz ve
            SultanlarStat&apos;ın veri seti izinsiz olarak yeniden kullanılmaz. İleride
            doğrudan veri yeniden kullanımı yetkilendirilirse kaynağı ve atfı burada
            açıkça belgelenir.
          </li>
        </ul>
      </section>

      {/* Hidden inputs */}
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

      {/* Danger Zone */}
      {(rawMatches.length > 0 || baseline.calibrated || setterEnrichment) && (
        <section className="rounded-xl bg-zinc-900/50 border border-rose-500/20 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-xs font-semibold text-zinc-200">
              Yerel Depolamayı Temizle
            </h3>
            <p className="text-[11px] text-zinc-500 mt-0.5">
              Tarayıcıdaki kayıtlı maçları, pasör verilerini ve baseline
              dosyalarını kaldırır.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void onClearAll()}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-xs font-semibold border border-rose-500/30 shrink-0 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Temizle
          </button>
        </section>
      )}
    </div>
  );
}
