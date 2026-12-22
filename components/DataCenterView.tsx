"use client";

import { useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  FileJson,
  Lock,
  RefreshCw,
  ShieldCheck,
  Terminal,
  Trash2,
  Upload,
} from "lucide-react";
import {
  buildLocalBackupPayload,
  computeIncrementalMerge,
  IncrementalMergeResult,
  parseLocalBackupPayload,
} from "@/lib/data-center";
import {
  SetterEnrichmentFile,
  SetterFrozenBaselineBundle,
} from "@/lib/rating-router";
import { DataCenterMeta, WatchlistItem } from "@/lib/db";
import {
  VBLINEUP_ENGINE_VERSION,
  VBLineupBaseline,
} from "@/lib/scoring-vblineup-v2";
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
  dcMeta: DataCenterMeta | null;
  onCommitMatches: (
    nextMatches: VBLineupMatchRaw[],
    meta: DataCenterMeta
  ) => Promise<void>;
  onCommitBaseline: (next: VBLineupBaseline) => Promise<void>;
  onCommitSetterEnrichment?: (next: SetterEnrichmentFile) => Promise<void>;
  onCommitSetterBaseline?: (next: SetterFrozenBaselineBundle) => Promise<void>;
  onRestoreBackup: (params: {
    matches: VBLineupMatchRaw[];
    baseline: VBLineupBaseline | null;
    watchlist: Record<string, WatchlistItem>;
    meta: DataCenterMeta;
  }) => Promise<void>;
  onClearAll: () => Promise<void>;
}

export function DataCenterView({
  rawMatches,
  completeCount,
  incompleteCount,
  datasetMeta,
  baseline,
  setterEnrichment,
  setterBaseline,
  watchlist,
  dcMeta,
  onCommitMatches,
  onCommitBaseline,
  onCommitSetterEnrichment,
  onCommitSetterBaseline,
  onRestoreBackup,
  onClearAll,
}: DataCenterViewProps) {
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pendingMerge, setPendingMerge] = useState<{
    result: IncrementalMergeResult;
    fileName: string;
  } | null>(null);
  const [pendingBaseline, setPendingBaseline] = useState<{
    next: VBLineupBaseline;
    fileName: string;
  } | null>(null);

  const matchFileRef = useRef<HTMLInputElement>(null);
  const baselineFileRef = useRef<HTMLInputElement>(null);
  const setterEnrichRef = useRef<HTMLInputElement>(null);
  const setterBaselineRef = useRef<HTMLInputElement>(null);
  const backupFileRef = useRef<HTMLInputElement>(null);

  const handleStageSetterEnrichment = async (file: File) => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as SetterEnrichmentFile;
      if (!parsed || typeof parsed !== "object" || !parsed.rows) {
        setErrorMsg("Geçersiz setter_profiles.json formatı.");
        return;
      }
      if (onCommitSetterEnrichment) {
        await onCommitSetterEnrichment(parsed);
        setStatusMsg(
          `Pasör zenginleştirme yüklendi: ${parsed.matched_setter_match_rows ?? Object.keys(parsed.rows).length} satır.`
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Pasör dosyası okunamadı.");
    }
  };

  const handleStageSetterBaseline = async (file: File) => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as SetterFrozenBaselineBundle;
      if (!parsed || !parsed.baselineVersion || !parsed.assistPct) {
        setErrorMsg("Geçersiz setter-v1-baseline.json formatı.");
        return;
      }
      if (onCommitSetterBaseline) {
        await onCommitSetterBaseline(parsed);
        setStatusMsg(
          `Setter v1 baseline yüklendi: ${parsed.baselineVersion} (λ=0.50 dondurulmuş).`
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Setter baseline okunamadı.");
    }
  };

  const handleStageMatchesFile = async (file: File) => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      const list = Array.isArray(parsed)
        ? parsed
        : parsed &&
            typeof parsed === "object" &&
            Array.isArray((parsed as { matches?: unknown[] }).matches)
          ? (parsed as { matches: unknown[] }).matches
          : [];
      const result = computeIncrementalMerge(rawMatches, list);
      if (
        result.addedCount === 0 &&
        result.updatedDatesCount === 0 &&
        result.skippedDuplicates === 0 &&
        result.incompleteCount === 0
      ) {
        setErrorMsg(
          "Dosyada geçerli vblineup-boxscore-0.1 maç verisi bulunamadı."
        );
        return;
      }
      // If local store is empty, apply immediately on first import for frictionless onboarding
      if (rawMatches.length === 0 && result.addedCount > 0) {
        const meta: DataCenterMeta = {
          lastUpdatedAt: new Date().toISOString(),
          lastImportSource: file.name,
          lastAddedCount: result.addedCount,
          lastSkippedDuplicates: result.skippedDuplicates,
        };
        await onCommitMatches(result.merged, meta);
        setStatusMsg(
          `${result.addedCount} maç içe aktarıldı (${result.skippedDuplicates} mükerrer, ${result.incompleteCount} eksik atlandı).`
        );
        return;
      }
      setPendingMerge({ result, fileName: file.name });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Dosya okunamadı.");
    }
  };

  const handleConfirmMerge = async () => {
    if (!pendingMerge) return;
    const { result, fileName } = pendingMerge;
    const meta: DataCenterMeta = {
      lastUpdatedAt: new Date().toISOString(),
      lastImportSource: fileName,
      lastAddedCount: result.addedCount,
      lastSkippedDuplicates: result.skippedDuplicates,
    };
    await onCommitMatches(result.merged, meta);
    setPendingMerge(null);
    setStatusMsg(
      `Artımlı güncelleme tamamlandı: +${result.addedCount} yeni maç, ${result.updatedDatesCount} tarih güncellendi, ${result.skippedDuplicates} mükerrer korundu.`
    );
  };

  const handleStageBaselineFile = async (file: File) => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as VBLineupBaseline;
      if (!parsed?.baselineVersion || !parsed?.skills || !parsed?.roleZShift) {
        setErrorMsg("Geçersiz baseline JSON formatı.");
        return;
      }
      // Freeze guard: never overwrite an already-calibrated baseline silently
      if (baseline.calibrated) {
        setPendingBaseline({ next: parsed, fileName: file.name });
        return;
      }
      await onCommitBaseline(parsed);
      setStatusMsg(
        `Baseline yüklendi: ${parsed.baselineVersion} (${parsed.calibrationMatches} maç)`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Baseline okunamadı.");
    }
  };

  const handleConfirmBaseline = async () => {
    if (!pendingBaseline) return;
    await onCommitBaseline(pendingBaseline.next);
    setStatusMsg(
      `Baseline güncellendi: ${pendingBaseline.next.baselineVersion} (${pendingBaseline.next.calibrationMatches} maç)`
    );
    setPendingBaseline(null);
  };

  const handleExportBackup = () => {
    const payload = buildLocalBackupPayload({
      matches: rawMatches,
      baseline: baseline.calibrated ? baseline : null,
      watchlist,
      meta: dcMeta,
    });
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const stamp = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `volleyrate-yedek-${stamp}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg("Yerel yedek (.json) indirildi.");
  };

  const handleImportBackup = async (file: File) => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const text = await file.text();
      const payload = parseLocalBackupPayload(text);
      const merge = computeIncrementalMerge(rawMatches, payload.matches);
      const nextMeta: DataCenterMeta = {
        lastUpdatedAt: new Date().toISOString(),
        lastImportSource: `Yedek: ${file.name}`,
        lastAddedCount: merge.addedCount,
        lastSkippedDuplicates: merge.skippedDuplicates,
      };
      await onRestoreBackup({
        matches: merge.merged,
        baseline: payload.baseline,
        watchlist: { ...watchlist, ...payload.watchlist },
        meta: nextMeta,
      });
      setStatusMsg(
        `Yedek geri yüklendi: +${merge.addedCount} yeni maç, ${merge.skippedDuplicates} mevcut maç korundu, ${Object.keys(payload.watchlist).length} izleme notu.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Yedek okunamadı.");
    }
  };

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
            Artımlı yerel güncelleme, dondurulmuş baseline koruması ve
            IndexedDB yedekleme. Hiçbir veri depoya gömülmez.
          </p>
        </div>
        <span className="text-[10px] font-mono px-2.5 py-1 rounded-full bg-zinc-900 text-zinc-300 border border-zinc-800">
          {VBLINEUP_ENGINE_VERSION}
        </span>
      </div>

      {/* Feedback */}
      {statusMsg && (
        <div className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 rounded-xl px-3.5 py-2.5 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}
      {errorMsg && (
        <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/25 rounded-xl px-3.5 py-2.5 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Incremental Merge Preview Confirmation */}
      {pendingMerge && (
        <section className="rounded-xl bg-cyan-950/35 border border-cyan-500/40 p-4 space-y-3">
          <div className="flex items-start justify-between gap-2 flex-wrap">
            <div>
              <h3 className="text-xs font-bold text-cyan-200 flex items-center gap-1.5">
                <RefreshCw className="w-3.5 h-3.5" />
                Artımlı Güncelleme Önizlemesi ({pendingMerge.fileName})
              </h3>
              <p className="text-[11px] text-zinc-300 mt-1 font-mono">
                +{pendingMerge.result.addedCount} yeni maç ·{" "}
                {pendingMerge.result.updatedDatesCount} tarih güncellemesi ·{" "}
                {pendingMerge.result.skippedDuplicates} mükerrer atlandı ·{" "}
                {pendingMerge.result.incompleteCount} eksik ·{" "}
                {pendingMerge.result.invalidCount} geçersiz
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleConfirmMerge()}
                className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-bold cursor-pointer"
              >
                Onayla ve Birleştir
              </button>
              <button
                type="button"
                onClick={() => setPendingMerge(null)}
                className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-300 text-xs border border-zinc-700 cursor-pointer"
              >
                İptal
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Frozen Baseline Confirmation */}
      {pendingBaseline && (
        <section className="rounded-xl bg-amber-950/35 border border-amber-500/40 p-4 space-y-3">
          <div className="flex items-start justify-between gap-2 flex-wrap">
            <div>
              <h3 className="text-xs font-bold text-amber-200 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5" />
                Dondurulmuş Baseline Değişikliği Onayı
              </h3>
              <p className="text-[11px] text-zinc-300 mt-1">
                Mevcut: <code className="font-mono">{baseline.baselineVersion}</code>{" "}
                → Yeni:{" "}
                <code className="font-mono">
                  {pendingBaseline.next.baselineVersion}
                </code>{" "}
                ({pendingBaseline.next.calibrationMatches} maç)
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleConfirmBaseline()}
                className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-bold cursor-pointer"
              >
                Evet, Güncelle
              </button>
              <button
                type="button"
                onClick={() => setPendingBaseline(null)}
                className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-300 text-xs border border-zinc-700 cursor-pointer"
              >
                Vazgeç
              </button>
            </div>
          </div>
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

      {/* Backup / Restore */}
      <section className="rounded-xl bg-zinc-900/60 border border-zinc-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-xs font-bold text-zinc-100 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            Yerel Yedekleme &amp; Geri Yükleme
          </h3>
          <p className="text-[11px] text-zinc-400 mt-0.5">
            Maçlar, baseline ve kişisel izleme notlarını tek bir JSON yedeğinde
            saklayın.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <button
            type="button"
            onClick={handleExportBackup}
            disabled={rawMatches.length === 0 && Object.keys(watchlist).length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs font-semibold border border-zinc-700 cursor-pointer disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5" />
            Yedek İndir
          </button>
          <button
            type="button"
            onClick={() => backupFileRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-cyan-300 text-xs font-semibold border border-cyan-500/30 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Geri Yükle
          </button>
        </div>
      </section>

      {/* Local Companion Script Info */}
      <section className="rounded-xl bg-zinc-900/45 border border-zinc-800/80 p-3.5 space-y-1.5 text-[11px]">
        <h3 className="font-semibold text-zinc-200 flex items-center gap-1.5">
          <Terminal className="w-3.5 h-3.5 text-zinc-400" />
          Yerel Artımlı Veri Toplama (GitHub Pages&apos;den Bağımsız)
        </h3>
        <p className="text-zinc-400 leading-relaxed">
          Yeni tamamlanan maçları çekmek için harici companion script yerel
          bilgisayarınızda çalışır, robots.txt/erişim sınırlarına uyar,
          mükerrerleri atlar ve baseline dosyasını değiştirmez. Üretilen{" "}
          <code className="font-mono text-zinc-200">matches.json</code>{" "}
          dosyasını yukarıdan artımlı olarak birleştirebilirsiniz.
        </p>
      </section>

      {/* Hidden inputs */}
      <input
        ref={matchFileRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleStageMatchesFile(f);
          e.target.value = "";
        }}
      />
      <input
        ref={baselineFileRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleStageBaselineFile(f);
          e.target.value = "";
        }}
      />
      <input
        ref={setterEnrichRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleStageSetterEnrichment(f);
          e.target.value = "";
        }}
      />
      <input
        ref={setterBaselineRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleStageSetterBaseline(f);
          e.target.value = "";
        }}
      />
      <input
        ref={backupFileRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleImportBackup(f);
          e.target.value = "";
        }}
      />

      {/* Danger Zone */}
      {(rawMatches.length > 0 || baseline.calibrated) && (
        <section className="rounded-xl bg-zinc-900/50 border border-rose-500/20 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-xs font-semibold text-zinc-200">
              Yerel Depolamayı Temizle
            </h3>
            <p className="text-[11px] text-zinc-500 mt-0.5">
              Tarayıcıdaki kayıtlı maçları ve baseline dosyasını kaldırır.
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
