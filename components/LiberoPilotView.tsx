"use client";

import { useMemo, useRef, useState } from "react";
import { AlertTriangle, FileJson, Scale, Upload } from "lucide-react";
import {
  buildLiberoComparisonReport,
  LiberoEnrichmentFile,
} from "@/lib/libero-comparison";
import { NextGenBaseline } from "@/lib/scoring-nextgen-pilot";
import { VBLineupBaseline } from "@/lib/scoring-vblineup-v2";
import { VBLineupNormalizedMatch } from "@/lib/vblineup-adapter";

interface LiberoPilotViewProps {
  matches: VBLineupNormalizedMatch[];
  v2Baseline: VBLineupBaseline;
  liberoEnrichment: LiberoEnrichmentFile | null;
  liberoBaseline: NextGenBaseline | null;
  onSaveEnrichment: (next: LiberoEnrichmentFile) => Promise<void>;
  onSaveBaseline: (next: NextGenBaseline) => Promise<void>;
}

const ROLE_LABEL: Record<"neutral" | "rec" | "def", string> = {
  neutral: "Dengeli",
  rec: "Manşet",
  def: "Savunma",
};

const ROLE_CLASS: Record<"neutral" | "rec" | "def", string> = {
  neutral: "bg-zinc-800 text-zinc-300 border-zinc-700",
  rec: "bg-cyan-500/15 text-cyan-300 border-cyan-500/35",
  def: "bg-emerald-500/15 text-emerald-300 border-emerald-500/35",
};

export function LiberoPilotView({
  matches,
  v2Baseline,
  liberoEnrichment,
  liberoBaseline,
  onSaveEnrichment,
  onSaveBaseline,
}: LiberoPilotViewProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const enrichRef = useRef<HTMLInputElement>(null);
  const baseRef = useRef<HTMLInputElement>(null);

  const report = useMemo(() => {
    if (!liberoEnrichment || !liberoBaseline) return null;
    return buildLiberoComparisonReport(
      matches,
      v2Baseline,
      liberoEnrichment,
      liberoBaseline
    );
  }, [matches, v2Baseline, liberoEnrichment, liberoBaseline]);

  const activePlayer = useMemo(() => {
    if (!report) return null;
    return report.seasons.find((s) => s.playerId === selectedId) ?? report.seasons[0] ?? null;
  }, [report, selectedId]);

  const handleLoadEnrichment = async (file: File) => {
    setErrMsg(null);
    try {
      const parsed = JSON.parse(await file.text()) as LiberoEnrichmentFile;
      if (!parsed || typeof parsed !== "object" || !parsed.rows) {
        setErrMsg("Geçersiz libero_profiles.json formatı.");
        return;
      }
      await onSaveEnrichment(parsed);
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : "Dosya okunamadı.");
    }
  };

  const handleLoadBaseline = async (file: File) => {
    setErrMsg(null);
    try {
      const parsed = JSON.parse(await file.text()) as NextGenBaseline;
      if (!parsed || !parsed.baselineVersion || !parsed.stats?.L) {
        setErrMsg("Geçersiz libero-v1-baseline.json formatı.");
        return;
      }
      await onSaveBaseline(parsed);
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : "Baseline okunamadı.");
    }
  };

  return (
    <div className="space-y-4 min-w-0">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h2 className="text-sm font-bold text-zinc-100 flex items-center gap-2">
            <Scale className="w-4 h-4 text-purple-400" />
            Libero v1 Pilot Karşılaştırma (İsteğe Bağlı · Çevrimdışı)
          </h2>
          <p className="text-[11px] text-zinc-400 mt-0.5">
            Resmî <strong>v2</strong> puanları ve <strong>MVP</strong> değişmez.{" "}
            <code>LA_RoleAware</code> bağımsız doğrulanmamıştır; gelecek maçlar
            taze doğrulama için ayrılmıştır.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => enrichRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-purple-500/15 hover:bg-purple-500/25 text-purple-300 text-xs font-semibold border border-purple-500/35 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            libero_profiles.json
          </button>
          <button
            type="button"
            onClick={() => baseRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 text-xs font-semibold border border-cyan-500/35 cursor-pointer"
          >
            <FileJson className="w-3.5 h-3.5" />
            libero-v1-baseline.json
          </button>
        </div>
      </div>

      {errMsg && (
        <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/25 rounded-xl px-3 py-2 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errMsg}</span>
        </div>
      )}

      {!report ? (
        <section className="rounded-xl bg-zinc-900/60 border border-zinc-800 p-6 text-center text-xs text-zinc-400 space-y-1">
          <div>
            Karşılaştırmayı görmek için yerel{" "}
            <code className="font-mono text-zinc-200">libero_profiles.json</code>{" "}
            ({liberoEnrichment ? `${Object.keys(liberoEnrichment.rows).length} satır yüklü` : "eksik"}) ve{" "}
            <code className="font-mono text-zinc-200">libero-v1-baseline.json</code>{" "}
            ({liberoBaseline ? "yüklü" : "eksik"}) dosyalarını seçin.
          </div>
        </section>
      ) : (
        <>
          <section className="rounded-xl bg-zinc-900/75 border border-zinc-800 overflow-x-auto">
            <table className="w-full text-[11px] font-mono">
              <thead className="bg-zinc-950/60 text-zinc-400 border-b border-zinc-800">
                <tr>
                  <th className="text-left px-3 py-2 font-sans font-semibold">Libero</th>
                  <th className="text-center px-2 py-2">Rol</th>
                  <th className="text-right px-2 py-2">M</th>
                  <th className="text-right px-2 py-2">v2 Ort.</th>
                  <th className="text-right px-2 py-2">Libero v1</th>
                  <th className="text-right px-2 py-2">Fark</th>
                  <th className="text-right px-2 py-2">Kapsam</th>
                  <th className="text-right px-2 py-2">Güven</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70">
                {report.seasons.map((s) => (
                  <tr
                    key={s.playerId}
                    onClick={() => setSelectedId(s.playerId)}
                    className={`cursor-pointer hover:bg-zinc-800/40 ${
                      activePlayer?.playerId === s.playerId ? "bg-purple-500/10" : ""
                    }`}
                  >
                    <td className="px-3 py-2 font-sans text-zinc-100 whitespace-nowrap">
                      <span className="font-semibold">{s.name}</span>
                      <span className="text-zinc-500 text-[10px] ml-1.5">{s.team}</span>
                    </td>
                    <td className="text-center px-2 py-2">
                      <span className={`text-[9px] px-1.5 py-0.5 rounded border ${ROLE_CLASS[s.primaryRole]}`}>
                        {ROLE_LABEL[s.primaryRole]}
                      </span>
                    </td>
                    <td className="text-right px-2 py-2 text-zinc-400">{s.matches}</td>
                    <td className="text-right px-2 py-2 text-zinc-300">{s.oldAvg.toFixed(2)}</td>
                    <td className="text-right px-2 py-2 text-purple-300 font-bold">{s.pilotAvg.toFixed(2)}</td>
                    <td className={`text-right px-2 py-2 font-bold ${s.delta >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
                      {s.delta >= 0 ? `+${s.delta.toFixed(2)}` : s.delta.toFixed(2)}
                    </td>
                    <td className="text-right px-2 py-2 text-zinc-300">%{Math.round(s.avgCoverage * 100)}</td>
                    <td className="text-right px-2 py-2 text-zinc-400">{s.avgConfidence.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {activePlayer && (
            <section className="rounded-xl bg-zinc-900/75 border border-zinc-800 overflow-x-auto">
              <div className="px-4 py-2.5 border-b border-zinc-800 text-xs font-bold text-zinc-100">
                {activePlayer.name} — Maç Bazlı 4 Beceri Katkısı ({activePlayer.logs.length} maç)
              </div>
              <table className="w-full text-[11px] font-mono">
                <thead className="bg-zinc-950/60 text-zinc-400 border-b border-zinc-800">
                  <tr>
                    <th className="text-left px-3 py-2 font-sans font-semibold">Tarih · Rakip</th>
                    <th className="text-center px-2 py-2">Rol</th>
                    <th className="text-right px-2 py-2">v2</th>
                    <th className="text-right px-2 py-2">Lv1</th>
                    <th className="text-right px-2 py-2">Manş K.</th>
                    <th className="text-right px-2 py-2">Manş H.</th>
                    <th className="text-right px-2 py-2">Sav K.</th>
                    <th className="text-right px-2 py-2">Sav H.</th>
                    <th className="text-right px-2 py-2">Kapsam</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70">
                  {activePlayer.logs.map((l) => (
                    <tr key={l.matchId}>
                      <td className="px-3 py-1.5 font-sans text-zinc-200 whitespace-nowrap">
                        {l.matchDate} · {l.opponent}
                      </td>
                      <td className="text-center px-2 py-1.5">
                        <span className={`text-[9px] px-1.5 py-0.5 rounded border ${ROLE_CLASS[l.roleTag]}`}>
                          {ROLE_LABEL[l.roleTag]}
                        </span>
                      </td>
                      <td className="text-right px-2 py-1.5 text-zinc-300">{l.oldRating.toFixed(2)}</td>
                      <td className="text-right px-2 py-1.5 text-purple-300 font-bold">{l.pilotRating.toFixed(2)}</td>
                      <td className="text-right px-2 py-1.5 text-zinc-300">{l.skills.recQ.toFixed(2)}</td>
                      <td className="text-right px-2 py-1.5 text-zinc-400">{l.skills.recW.toFixed(2)}</td>
                      <td className="text-right px-2 py-1.5 text-zinc-300">{l.skills.digQ.toFixed(2)}</td>
                      <td className="text-right px-2 py-1.5 text-zinc-400">{l.skills.digW.toFixed(2)}</td>
                      <td className="text-right px-2 py-1.5 text-zinc-400">%{Math.round(l.coverage * 100)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
        </>
      )}

      <input
        ref={enrichRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleLoadEnrichment(f);
          e.target.value = "";
        }}
      />
      <input
        ref={baseRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleLoadBaseline(f);
          e.target.value = "";
        }}
      />
    </div>
  );
}
