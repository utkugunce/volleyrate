"use client";

import { useMemo, useState } from "react";
import {
  ChevronRight,
  Crown,
  Download,
  FileText,
  Printer,
  TrendingDown,
  TrendingUp,
  Trophy,
} from "lucide-react";
import {
  SetterEnrichmentFile,
  SetterFrozenBaselineBundle,
  UnifiedRatedPlayer,
} from "@/lib/rating-router";
import { PreMatchTeamContext } from "@/lib/scoring-setter-v1-context";
import { ScoutingPlayerRecord } from "@/lib/player-scouting";
import {
  getPositionBadgeClasses,
  getRatingBadgeClasses,
} from "@/lib/scoring";
import { VBLineupBaseline } from "@/lib/scoring-vblineup-v2";
import { TeamMatchRatingV1 } from "@/lib/scoring-team-v1";
import { VBLineupNormalizedMatch } from "@/lib/vblineup-adapter";
import {
  buildWeeklyReport,
  buildWeeklyReportCsv,
} from "@/lib/weekly-reports";

interface WeeklyReportViewProps {
  allMatches: VBLineupNormalizedMatch[];
  availableWeeks: number[];
  selectedWeek: number | null;
  onSelectWeek: (week: number) => void;
  baseline: VBLineupBaseline;
  scoutingProfiles: ScoutingPlayerRecord[];
  preCtx?: Map<string, PreMatchTeamContext>;
  setterEnrichment?: SetterEnrichmentFile | null;
  setterBaseline?: SetterFrozenBaselineBundle | null;
  teamRatings?: TeamMatchRatingV1[];
  ratingCache?: Map<string, UnifiedRatedPlayer>;
  onOpenMatch: (matchId: string) => void;
  onOpenPlayer: (teamName: string, playerId: string) => void;
}

export function WeeklyReportView({
  allMatches,
  availableWeeks,
  selectedWeek,
  onSelectWeek,
  baseline,
  scoutingProfiles,
  preCtx,
  setterEnrichment,
  setterBaseline,
  teamRatings,
  ratingCache,
  onOpenMatch,
  onOpenPlayer,
}: WeeklyReportViewProps) {
  const [minSets, setMinSets] = useState(2);
  const [showAllTeams, setShowAllTeams] = useState(false);

  const reportWeek = selectedWeek ?? availableWeeks[0] ?? null;

  const report = useMemo(
    () =>
      buildWeeklyReport(
        allMatches,
        reportWeek,
        baseline,
        scoutingProfiles,
        minSets,
        { preCtx, setterEnrichment, setterBaseline, teamRatings, ratingCache }
      ),
    [
      allMatches,
      reportWeek,
      baseline,
      scoutingProfiles,
      minSets,
      preCtx,
      setterEnrichment,
      setterBaseline,
      teamRatings,
      ratingCache,
    ]
  );

  const handleExportCsv = () => {
    const csv = buildWeeklyReportCsv(report);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `volleyrate-hafta-${reportWeek ?? "rapor"}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (allMatches.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-zinc-800 bg-zinc-900/30 p-10 text-center text-xs text-zinc-400">
        Haftalık rapor oluşturmak için önce yerel maç verisi yükleyin.
      </div>
    );
  }

  return (
    <div className="space-y-4 min-w-0 print:text-black">
      {/* Toolbar (hidden in print) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 print:hidden">
        <div className="flex items-center gap-2 flex-wrap">
          <h2 className="text-sm font-bold text-zinc-100 flex items-center gap-1.5">
            <FileText className="w-4 h-4 text-emerald-400" />
            Haftalık Rapor
          </h2>
          <select
            value={reportWeek ?? ""}
            onChange={(e) => onSelectWeek(Number(e.target.value))}
            aria-label="Rapor haftası"
            className="px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-xs font-mono text-zinc-200 cursor-pointer"
          >
            {availableWeeks.map((w) => (
              <option key={w} value={w}>
                {w}. Hafta
              </option>
            ))}
          </select>
          <select
            value={minSets}
            onChange={(e) => setMinSets(Number(e.target.value))}
            aria-label="Minimum set filtresi"
            className="px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-zinc-200 cursor-pointer"
          >
            <option value={1}>En az 1 set</option>
            <option value={2}>En az 2 set</option>
            <option value={3}>En az 3 set</option>
          </select>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 text-xs font-semibold border border-emerald-500/35 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            CSV / Excel
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 text-xs font-semibold border border-cyan-500/35 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            Yazdır / PDF
          </button>
        </div>
      </div>

      {/* Print-only Header */}
      <div className="hidden print:block border-b border-zinc-400 pb-2 mb-3">
        <h1 className="text-lg font-bold">
          VolleyRate — {reportWeek}. Hafta Analiz Raporu
        </h1>
        <p className="text-xs text-zinc-600">
          {report.matchesCount} maç · Baseline: {baseline.baselineVersion} · Min.{" "}
          {minSets} set
        </p>
      </div>

      {/* MVP Card */}
      {report.mvp && (
        <section className="rounded-xl bg-gradient-to-br from-emerald-950/45 via-zinc-900/90 to-zinc-900 border border-emerald-500/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
              <Trophy className="w-3.5 h-3.5" />
              {reportWeek}. Haftanın MVP&apos;si (Yeterli Kapsam)
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => onOpenPlayer(report.mvp!.team, report.mvp!.playerId)}
                className="text-lg font-bold text-white hover:text-emerald-300 cursor-pointer text-left"
              >
                {report.mvp.name}
              </button>
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold border ${getPositionBadgeClasses(
                  report.mvp.position
                )}`}
              >
                {report.mvp.position}
              </span>
            </div>
            <div className="text-xs text-zinc-400 font-mono">
              {report.mvp.team} vs {report.mvp.opponent} · {report.mvp.pts} sayı
              · {report.mvp.blocks} blk · {report.mvp.aces} ace ·{" "}
              {report.mvp.digs} dig
            </div>
            <div className="text-[11px] font-mono text-zinc-300">
              Sezon ort. göre:{" "}
              <span className="text-emerald-300 font-bold">
                {report.mvp.vsSeasonDelta >= 0 ? "+" : ""}
                {report.mvp.vsSeasonDelta.toFixed(2)}
              </span>{" "}
              · Poz. ort. göre:{" "}
              <span className="text-cyan-300 font-bold">
                {report.mvp.vsPosDelta >= 0 ? "+" : ""}
                {report.mvp.vsPosDelta.toFixed(2)}
              </span>
            </div>
          </div>
          <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
            <span
              className={`px-3.5 py-2 rounded-xl border font-mono text-2xl font-bold leading-none ${getRatingBadgeClasses(
                report.mvp.displayRating
              )}`}
            >
              {report.mvp.exactRating.toFixed(2)}
            </span>
            <button
              type="button"
              onClick={() => onOpenMatch(report.mvp!.matchId)}
              className="text-[11px] font-semibold text-emerald-300 hover:text-emerald-200 inline-flex items-center gap-1 cursor-pointer print:hidden"
            >
              Maçı aç <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </section>
      )}

      {/* Week Dream Team */}
      <section className="rounded-xl bg-zinc-900/70 border border-zinc-800 p-3.5 space-y-2.5">
        <h3 className="text-xs font-bold text-zinc-100 flex items-center gap-1.5">
          <Crown className="w-4 h-4 text-amber-300" />
          Haftanın Rüya Takımı
        </h3>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
          {report.dreamTeam.map((slot, i) => (
            <div
              key={`${slot.position}-${i}`}
              className="rounded-lg bg-zinc-950/70 border border-zinc-800 p-2.5 flex flex-col justify-between gap-1.5 min-h-[84px]"
            >
              <div className="flex items-center justify-between gap-1">
                <span
                  className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold border ${getPositionBadgeClasses(
                    slot.position
                  )}`}
                >
                  {slot.position}
                </span>
                {slot.player && (
                  <span
                    className={`px-1.5 py-0.5 rounded border font-mono text-[10px] font-bold ${getRatingBadgeClasses(
                      Math.round(slot.player.exactRating)
                    )}`}
                  >
                    {slot.player.exactRating.toFixed(2)}
                  </span>
                )}
              </div>
              {slot.player ? (
                <div className="space-y-0.5">
                  <div className="text-[10px] font-semibold text-zinc-100 leading-tight line-clamp-2">
                    {slot.player.name}
                  </div>
                  {slot.provisional && (
                    <span className="inline-block text-[8px] font-bold px-1 rounded bg-amber-500/20 text-amber-300 border border-amber-500/35">
                      Geçici
                    </span>
                  )}
                </div>
              ) : (
                <span className="text-[10px] text-zinc-600">—</span>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Risers & Drops */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <section className="rounded-xl bg-zinc-900/70 border border-zinc-800 overflow-hidden">
          <div className="px-3.5 py-2.5 border-b border-zinc-800">
            <h3 className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
              <TrendingUp className="w-3.5 h-3.5" />
              En Büyük Yükselişler (vs Sezon Ort.)
            </h3>
          </div>
          <div className="divide-y divide-zinc-800/50">
            {report.biggestRisers.map((p) => (
              <button
                key={`${p.matchId}-${p.playerId}`}
                type="button"
                onClick={() => onOpenPlayer(p.team, p.playerId)}
                className="w-full px-3.5 py-2 flex items-center justify-between gap-2 hover:bg-zinc-800/40 text-left cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium text-zinc-100 truncate">
                    {p.name}{" "}
                    <span className="text-[10px] text-zinc-500 font-mono">
                      ({p.position})
                    </span>
                  </div>
                  <div className="text-[10px] text-zinc-400 truncate">
                    {p.team} · Sezon {p.seasonAvg.toFixed(2)} →{" "}
                    <strong className="text-zinc-200">
                      {p.exactRating.toFixed(2)}
                    </strong>
                  </div>
                </div>
                <span className="font-mono text-xs font-bold text-emerald-300 shrink-0">
                  +{p.vsSeasonDelta.toFixed(2)}
                </span>
              </button>
            ))}
          </div>
        </section>

        <section className="rounded-xl bg-zinc-900/70 border border-zinc-800 overflow-hidden">
          <div className="px-3.5 py-2.5 border-b border-zinc-800">
            <h3 className="text-xs font-bold text-rose-300 flex items-center gap-1.5">
              <TrendingDown className="w-3.5 h-3.5" />
              En Büyük Düşüşler (vs Sezon Ort.)
            </h3>
          </div>
          <div className="divide-y divide-zinc-800/50">
            {report.biggestDrops.map((p) => (
              <button
                key={`${p.matchId}-${p.playerId}`}
                type="button"
                onClick={() => onOpenPlayer(p.team, p.playerId)}
                className="w-full px-3.5 py-2 flex items-center justify-between gap-2 hover:bg-zinc-800/40 text-left cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium text-zinc-100 truncate">
                    {p.name}{" "}
                    <span className="text-[10px] text-zinc-500 font-mono">
                      ({p.position})
                    </span>
                  </div>
                  <div className="text-[10px] text-zinc-400 truncate">
                    {p.team} · Sezon {p.seasonAvg.toFixed(2)} →{" "}
                    <strong className="text-zinc-200">
                      {p.exactRating.toFixed(2)}
                    </strong>
                  </div>
                </div>
                <span className="font-mono text-xs font-bold text-rose-300 shrink-0">
                  {p.vsSeasonDelta.toFixed(2)}
                </span>
              </button>
            ))}
          </div>
        </section>
      </div>

      {/* Top Performers + Standout Teams */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <section className="rounded-xl bg-zinc-900/70 border border-zinc-800 overflow-hidden">
          <div className="px-3.5 py-2.5 border-b border-zinc-800">
            <h3 className="text-xs font-bold text-zinc-100">
              Haftanın En İyi Performansları
            </h3>
          </div>
          <div className="divide-y divide-zinc-800/50">
            {report.topPerformers.map((p) => (
              <button
                key={`${p.matchId}-${p.playerId}`}
                type="button"
                onClick={() => onOpenMatch(p.matchId)}
                className="w-full px-3.5 py-2 flex items-center justify-between gap-2 hover:bg-zinc-800/40 text-left cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-medium text-zinc-100 truncate">
                      {p.name}
                    </span>
                    {p.limitedCoverage && (
                      <span className="text-[8px] font-bold px-1 rounded bg-amber-500/20 text-amber-300 border border-amber-500/35 shrink-0">
                        Geçici
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] text-zinc-400 font-mono truncate">
                    {p.team} · vs poz ort.{" "}
                    {p.vsPosDelta >= 0 ? "+" : ""}
                    {p.vsPosDelta.toFixed(2)}
                  </div>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-lg border font-mono text-xs font-bold shrink-0 ${getRatingBadgeClasses(
                    p.displayRating
                  )}`}
                >
                  {p.exactRating.toFixed(2)}
                </span>
              </button>
            ))}
          </div>
        </section>

        <section className="rounded-xl bg-zinc-900/70 border border-zinc-800 overflow-hidden">
          <div className="px-3.5 py-2.5 border-b border-zinc-800 flex items-center justify-between gap-2 flex-wrap">
            <div>
              <h3 className="text-xs font-bold text-zinc-100">
                Öne Çıkan Takım Performansları
              </h3>
              <p className="text-[10px] text-zinc-500 mt-0.5">
                Galibiyet → Set farkı → Sayı farkı/set (varsa) → Oyuncu Puan Ort. (set ağırlıklı)
              </p>
            </div>
            {report.allTeamPerformances.length > 6 && (
              <button
                type="button"
                onClick={() => setShowAllTeams((v) => !v)}
                className="text-[11px] font-semibold text-cyan-300 hover:text-cyan-200 cursor-pointer print:hidden"
              >
                {showAllTeams
                  ? "İlk 6'yı Göster"
                  : `Tümünü Göster (${report.allTeamPerformances.length})`}
              </button>
            )}
          </div>
          <div className="divide-y divide-zinc-800/50">
            {(showAllTeams
              ? report.allTeamPerformances
              : report.standoutTeams
            ).map((t, idx) => (
              <button
                key={`${t.matchId}-${t.team}`}
                type="button"
                onClick={() => onOpenMatch(t.matchId)}
                className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 hover:bg-zinc-800/40 text-left cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[10px] font-mono text-zinc-500 w-4 shrink-0">
                      {idx + 1}.
                    </span>
                    <span
                      className={`text-[9px] font-bold px-1.5 py-0.5 rounded border shrink-0 ${
                        t.won
                          ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/35"
                          : "bg-rose-500/15 text-rose-300 border-rose-500/35"
                      }`}
                    >
                      {t.won ? "G" : "M"}
                    </span>
                    <span className="text-xs font-semibold text-zinc-100 truncate">
                      {t.team}
                    </span>
                    <span className="text-[11px] font-mono font-bold text-zinc-200 shrink-0">
                      {t.scoreLabel}
                    </span>
                    <span
                      className={`text-[10px] font-mono shrink-0 ${
                        t.setDiff > 0 ? "text-emerald-300" : "text-rose-300"
                      }`}
                    >
                      ({t.setDiff > 0 ? `+${t.setDiff}` : t.setDiff})
                    </span>
                  </div>
                  <div className="text-[10px] font-mono text-zinc-400 mt-0.5 pl-5 truncate">
                    vs {t.opponent} · Hücum{" "}
                    {t.attackEffPct !== null
                      ? `%${t.attackEffPct.toFixed(1)}`
                      : "—"}{" "}
                    · Blk/s {t.blocksPerSet.toFixed(2)} · Ace/s{" "}
                    {t.acesPerSet.toFixed(2)}
                    {t.pointDiffPerSet !== null
                      ? ` · Sayı/s ${t.pointDiffPerSet >= 0 ? "+" : ""}${t.pointDiffPerSet.toFixed(1)}`
                      : ""}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  {t.teamRatingV1 ? (
                    <>
                      <div className="text-[9px] text-cyan-400/90 leading-none mb-0.5">
                        Takım v1 · Oyuncu {t.avgRating.toFixed(2)}
                      </div>
                      <span
                        className={`inline-block px-2 py-0.5 rounded-lg border font-mono text-xs font-bold ${getRatingBadgeClasses(
                          t.teamRatingV1.displayRating
                        )}`}
                      >
                        {t.teamRatingV1.exactRating.toFixed(2)}
                      </span>
                    </>
                  ) : (
                    <>
                      <div className="text-[9px] text-zinc-500 leading-none mb-0.5">
                        Oyuncu Puan Ort.
                      </div>
                      <span
                        className={`inline-block px-2 py-0.5 rounded-lg border font-mono text-xs font-bold ${getRatingBadgeClasses(
                          Math.round(t.avgRating)
                        )}`}
                      >
                        {t.avgRating.toFixed(2)}
                      </span>
                    </>
                  )}
                </div>
              </button>
            ))}
          </div>
          {report.strongLosses.length > 0 && (
            <div className="border-t border-zinc-800/80 bg-zinc-950/35 px-3.5 py-2.5 space-y-1.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-amber-300/90">
                Güçlü Mağlubiyetler (Yüksek Oyuncu Puan Ort.)
              </div>
              <div className="divide-y divide-zinc-800/40">
                {report.strongLosses.slice(0, 3).map((t) => (
                  <button
                    key={`loss-${t.matchId}-${t.team}`}
                    type="button"
                    onClick={() => onOpenMatch(t.matchId)}
                    className="w-full py-1.5 flex items-center justify-between gap-2 text-left hover:text-zinc-100 cursor-pointer"
                  >
                    <span className="text-[11px] text-zinc-300 truncate">
                      {t.team}{" "}
                      <span className="text-zinc-500 font-mono">
                        ({t.scoreLabel} vs {t.opponent})
                      </span>
                    </span>
                    <span className="text-[11px] font-mono font-bold text-amber-300 shrink-0">
                      {t.avgRating.toFixed(2)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
