"use client";

import { Fragment, useMemo, useState } from "react";
import {
  BarChart3,
  Calendar,
  ChevronDown,
  ChevronUp,
  Download,
  Flame,
  History,
  Search,
  Shield,
  Trash2,
  Trophy,
  Users,
} from "lucide-react";
import { SavedMatchEntry } from "@/lib/history";
import { aggregateSeasonStats, SeasonPlayerStats } from "@/lib/season";
import {
  getPositionBadgeClasses,
  getRatingBadgeClasses,
} from "@/lib/scoring";
import { Position, ScoringConfig } from "@/lib/types";
import { DreamTeamCard } from "./DreamTeamCard";

interface SeasonViewProps {
  entries: SavedMatchEntry[];
  config: ScoringConfig;
  playerOverrides: Record<string, Position>;
  onOpenHistory: () => void;
  onClearHistory: () => void;
}

type SortKey =
  | "avgRating"
  | "pts"
  | "ptsPerSet"
  | "spikeEffPct"
  | "blockPts"
  | "ace"
  | "posPct"
  | "matches"
  | "mvpCount";

const POS_FILTERS: Array<"ALL" | Position> = [
  "ALL",
  "OH",
  "OPP",
  "MB",
  "S",
  "L",
];

function formatShortDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString("tr-TR", {
      day: "2-digit",
      month: "short",
    });
  } catch {
    return "";
  }
}

export function SeasonView({
  entries,
  config,
  playerOverrides,
  onOpenHistory,
  onClearHistory,
}: SeasonViewProps) {
  const [search, setSearch] = useState("");
  const [posFilter, setPosFilter] = useState<"ALL" | Position>("ALL");
  const [teamFilter, setTeamFilter] = useState<string>("ALL");
  const [weekFilter, setWeekFilter] = useState<"ALL" | "NONE" | number>("ALL");
  const [minMatches, setMinMatches] = useState<number>(1);
  const [minEffSets, setMinEffSets] = useState<number>(0);
  const [sortBy, setSortBy] = useState<SortKey>("avgRating");
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const availableWeeks = useMemo(() => {
    const set = new Set<number>();
    let hasNone = false;
    for (const e of entries) {
      if (e.week) set.add(e.week);
      else hasNone = true;
    }
    return {
      weeks: Array.from(set).sort((a, b) => a - b),
      hasNone,
    };
  }, [entries]);

  const scopedEntries = useMemo(() => {
    if (weekFilter === "ALL") return entries;
    if (weekFilter === "NONE") return entries.filter((e) => e.week === undefined);
    return entries.filter((e) => e.week === weekFilter);
  }, [entries, weekFilter]);

  const season = useMemo(
    () =>
      aggregateSeasonStats(scopedEntries, config, playerOverrides, {
        minMatches,
        minEffSets,
      }),
    [scopedEntries, config, playerOverrides, minMatches, minEffSets]
  );

  const dreamTitle =
    typeof weekFilter === "number"
      ? `${weekFilter}. Haftanın En İyi 7'lisi`
      : weekFilter === "NONE"
        ? "Haftasız Maçların En İyi 7'lisi"
        : "Sezonun En İyi 7'lisi";

  const filteredPlayers = useMemo(() => {
    const q = search.trim().toLocaleLowerCase("tr-TR");
    return season.players
      .filter((p) => (posFilter === "ALL" ? true : p.position === posFilter))
      .filter((p) => (teamFilter === "ALL" ? true : p.team === teamFilter))
      .filter((p) => p.matches >= minMatches && p.effSets >= minEffSets)
      .filter((p) =>
        q
          ? p.name.toLocaleLowerCase("tr-TR").includes(q) ||
            p.team.toLocaleLowerCase("tr-TR").includes(q)
          : true
      )
      .sort((a, b) => {
        if (sortBy === "avgRating") {
          if (b.avgRating !== a.avgRating) return b.avgRating - a.avgRating;
          return b.pts - a.pts;
        }
        return b[sortBy] - a[sortBy];
      });
  }, [
    season.players,
    posFilter,
    teamFilter,
    minMatches,
    minEffSets,
    search,
    sortBy,
  ]);

  const handleExportCsv = () => {
    const headers = [
      "Sıra",
      "Oyuncu",
      "Takım",
      "Pozisyon",
      "Maç",
      "Etkin Set",
      "MVP",
      "Toplam Sayı",
      "Sayı/Set",
      "BP",
      "Bal",
      "Ace",
      "Servis Hata",
      "Servis Eff%",
      "Manşet Top",
      "Manşet Hata",
      "Manşet Pos%",
      "Manşet Perf%",
      "Hücum Top",
      "Hücum Sayı",
      "Hücum Hata",
      "Hücum Kill%",
      "Hücum Eff%",
      "Blok Sayı",
      "Blok Temas",
      "Ort. Puan",
      "En Yüksek",
      "En Düşük",
    ];

    const rows = filteredPlayers.map((p, idx) => [
      idx + 1,
      `"${p.name.replace(/"/g, '""')}"`,
      `"${p.team.replace(/"/g, '""')}"`,
      p.position,
      p.matches,
      p.effSets,
      p.mvpCount,
      p.pts,
      p.ptsPerSet,
      p.bp,
      p.bal,
      p.ace,
      p.serveErr,
      p.serveEffPct,
      p.recSum,
      p.recErr,
      p.posPct,
      p.perfPct,
      p.spikeSum,
      p.spikePts,
      p.spikeErr,
      p.spikeKillPct,
      p.spikeEffPct,
      p.blockPts,
      p.blockTouch,
      p.avgRating.toFixed(2),
      p.bestRating,
      p.worstRating,
    ]);

    const csvContent =
      "\uFEFF" +
      [headers.join(";"), ...rows.map((r) => r.join(";"))].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download =
      typeof weekFilter === "number"
        ? `volleyrate-hafta-${weekFilter}.csv`
        : `volleyrate-sezon-istatistikleri.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (entries.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 p-10 sm:p-14 text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center justify-center mx-auto text-cyan-400">
          <BarChart3 className="w-6 h-6" />
        </div>
        <div className="space-y-1.5 max-w-md mx-auto">
          <h2 className="text-base font-semibold text-zinc-100">
            Sezon Tablosu Henüz Boş
          </h2>
          <p className="text-xs text-zinc-400 leading-relaxed">
            <strong>Tek Tık Yer İmi</strong> ile maç ekledikçe oyuncuların toplam
            sayıları, verimlilik yüzdeleri, form grafiği ve ortalama puanları
            burada otomatik birikecek.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Week Filter Bar */}
      {(availableWeeks.weeks.length > 0 || availableWeeks.hasNone) && (
        <div className="flex items-center gap-2 flex-wrap px-0.5">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-zinc-400 mr-1">
            <Calendar className="w-3.5 h-3.5 text-emerald-400" />
            Hafta:
          </span>
          <button
            type="button"
            onClick={() => setWeekFilter("ALL")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
              weekFilter === "ALL"
                ? "bg-emerald-500/20 text-emerald-200 border-emerald-500/40"
                : "bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-zinc-200"
            }`}
          >
            Tüm Haftalar ({entries.length})
          </button>
          {availableWeeks.weeks.map((w) => {
            const cnt = entries.filter((e) => e.week === w).length;
            return (
              <button
                key={w}
                type="button"
                onClick={() => setWeekFilter(w)}
                className={`px-3 py-1.5 rounded-lg text-xs font-mono font-semibold border transition-colors cursor-pointer ${
                  weekFilter === w
                    ? "bg-cyan-500/20 text-cyan-200 border-cyan-500/40"
                    : "bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-zinc-200"
                }`}
              >
                {w}. Hafta ({cnt})
              </button>
            );
          })}
          {availableWeeks.hasNone && availableWeeks.weeks.length > 0 && (
            <button
              type="button"
              onClick={() => setWeekFilter("NONE")}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                weekFilter === "NONE"
                  ? "bg-amber-500/20 text-amber-200 border-amber-500/40"
                  : "bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-zinc-200"
              }`}
            >
              Haftasız ({entries.filter((e) => e.week === undefined).length})
            </button>
          )}
        </div>
      )}

      {/* Excluded incomplete matches notice */}
      {season.incompleteMatches > 0 && (
        <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 px-4 py-2.5 text-xs text-amber-200 flex items-center justify-between gap-2">
          <span>
            <strong>{season.incompleteMatches}</strong> eksik / tek takımlı maç
            sezon istatistikleri, MVP ve Rüya Takım hesaplarından hariç tutuldu.
          </span>
          <button
            type="button"
            onClick={onOpenHistory}
            className="underline text-amber-300 hover:text-white shrink-0 cursor-pointer"
          >
            Geçmişte Gör
          </button>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl bg-zinc-900/70 border border-zinc-800 p-4 space-y-1">
          <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
            <BarChart3 className="w-3.5 h-3.5 text-cyan-400" />
            Toplam Maç
          </div>
          <div className="text-2xl font-bold font-mono text-zinc-100">
            {season.totalMatches}
          </div>
          <div className="text-[11px] text-zinc-500">
            {season.teams.length} takım · {season.players.length} oyuncu
          </div>
        </div>

        <div className="rounded-2xl bg-zinc-900/70 border border-zinc-800 p-4 space-y-1">
          <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
            <Trophy className="w-3.5 h-3.5 text-emerald-400" />
            Sezon Lideri (Puan)
          </div>
          <div className="text-sm font-bold text-zinc-100 truncate">
            {season.topRated?.name ?? "—"}
          </div>
          <div className="text-[11px] text-emerald-300 font-mono">
            {season.topRated
              ? `Ort. ${season.topRated.avgRating.toFixed(2)} · ${season.topRated.matches} maç`
              : "—"}
          </div>
        </div>

        <div className="rounded-2xl bg-zinc-900/70 border border-zinc-800 p-4 space-y-1">
          <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
            <Flame className="w-3.5 h-3.5 text-amber-400" />
            En Skorer
          </div>
          <div className="text-sm font-bold text-zinc-100 truncate">
            {season.topScorer?.name ?? "—"}
          </div>
          <div className="text-[11px] text-amber-300 font-mono">
            {season.topScorer
              ? `${season.topScorer.pts} sayı (${season.topScorer.ptsPerSet}/set)`
              : "—"}
          </div>
        </div>

        <div className="rounded-2xl bg-zinc-900/70 border border-zinc-800 p-4 space-y-1">
          <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
            <Shield className="w-3.5 h-3.5 text-teal-400" />
            Blok Lideri
          </div>
          <div className="text-sm font-bold text-zinc-100 truncate">
            {season.topBlocker?.name ?? "—"}
          </div>
          <div className="text-[11px] text-teal-300 font-mono">
            {season.topBlocker
              ? `${season.topBlocker.blockPts} blok · ${season.topBlocker.blockTouch} temas`
              : "—"}
          </div>
        </div>
      </div>

      {/* Dream Team (En İyi 7) */}
      <DreamTeamCard players={season.qualifiedPlayers} title={dreamTitle} />

      {/* Team Summary Strip */}
      {season.teams.length > 0 && (
        <div className="flex items-stretch gap-3 overflow-x-auto pb-1">
          {season.teams.map((t) => (
            <button
              key={t.name}
              type="button"
              onClick={() =>
                setTeamFilter((prev) => (prev === t.name ? "ALL" : t.name))
              }
              className={`min-w-[200px] shrink-0 text-left rounded-xl border px-3.5 py-2.5 transition-colors cursor-pointer ${
                teamFilter === t.name
                  ? "bg-emerald-500/10 border-emerald-500/40"
                  : "bg-zinc-900/60 border-zinc-800 hover:border-zinc-700"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-zinc-100 truncate">
                  {t.name}
                </span>
                <span className="font-mono text-xs font-bold text-emerald-300">
                  {t.avgRating.toFixed(1)}
                </span>
              </div>
              <div className="text-[10px] text-zinc-400 font-mono mt-1 flex items-center gap-2">
                <span>{t.matches} maç</span>
                <span>·</span>
                <span>Hüc %{t.spikeEffPct}</span>
                <span>·</span>
                <span>{t.totalBlockPts} blk</span>
                <span>·</span>
                <span>{t.totalAce} ace</span>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Filter Toolbar */}
      <div className="rounded-2xl bg-zinc-900/60 border border-zinc-800 p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          {/* Search */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Oyuncu veya takım ara..."
              className="pl-8 pr-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 w-44"
            />
          </div>

          {/* Position filter pills */}
          <div className="flex items-center gap-1 bg-zinc-950 border border-zinc-800 rounded-lg p-0.5">
            {POS_FILTERS.map((pf) => (
              <button
                key={pf}
                type="button"
                onClick={() => setPosFilter(pf)}
                className={`px-2 py-1 rounded-md text-[11px] font-mono font-semibold transition-colors cursor-pointer ${
                  posFilter === pf
                    ? "bg-zinc-800 text-emerald-300"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {pf === "ALL" ? "Tümü" : pf}
              </button>
            ))}
          </div>

          {/* Min matches */}
          <select
            value={minMatches}
            onChange={(e) => setMinMatches(Number(e.target.value))}
            aria-label="Minimum maç"
            className="px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-200 focus:outline-none cursor-pointer"
          >
            <option value={1}>En az 1 maç</option>
            <option value={2}>En az 2 maç</option>
            <option value={3}>En az 3 maç</option>
            <option value={5}>En az 5 maç</option>
          </select>

          {/* Min effective sets */}
          <select
            value={minEffSets}
            onChange={(e) => setMinEffSets(Number(e.target.value))}
            aria-label="Minimum etkin set"
            className="px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-200 focus:outline-none cursor-pointer"
          >
            <option value={0}>Min 0 set</option>
            <option value={1.5}>Min 1.5 set</option>
            <option value={3}>Min 3 set</option>
            <option value={6}>Min 6 set</option>
          </select>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5">
            <span className="text-[11px] text-zinc-500">Sırala:</span>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortKey)}
              className="bg-transparent text-xs font-medium text-zinc-100 focus:outline-none cursor-pointer"
            >
              <option value="avgRating" className="bg-zinc-900">
                Ort. Puan
              </option>
              <option value="pts" className="bg-zinc-900">
                Toplam Sayı
              </option>
              <option value="ptsPerSet" className="bg-zinc-900">
                Sayı / Set
              </option>
              <option value="spikeEffPct" className="bg-zinc-900">
                Hücum Eff%
              </option>
              <option value="blockPts" className="bg-zinc-900">
                Blok Sayısı
              </option>
              <option value="ace" className="bg-zinc-900">
                Ace
              </option>
              <option value="posPct" className="bg-zinc-900">
                Manşet Pos%
              </option>
              <option value="matches" className="bg-zinc-900">
                Maç Sayısı
              </option>
              <option value="mvpCount" className="bg-zinc-900">
                MVP Sayısı
              </option>
            </select>
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium border border-zinc-700 transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-emerald-400" />
            CSV İndir
          </button>

          <button
            type="button"
            onClick={onOpenHistory}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium border border-zinc-700 transition-colors cursor-pointer"
          >
            <History className="w-3.5 h-3.5 text-cyan-400" />
            Maçları Yönet
          </button>

          {confirmClear ? (
            <div className="inline-flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  onClearHistory();
                  setConfirmClear(false);
                }}
                className="px-2.5 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                Evet, Tümünü Sil
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-300 text-xs border border-zinc-700 transition-colors cursor-pointer"
              >
                Vazgeç
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-xs font-medium border border-rose-500/30 transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Geçmişi Temizle
            </button>
          )}
        </div>
      </div>

      {/* Leaderboard Table */}
      <div className="rounded-2xl bg-zinc-900/70 border border-zinc-800 overflow-hidden shadow-xl shadow-black/25">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-zinc-800 text-[11px] uppercase tracking-wider text-zinc-500">
                <th className="py-3 pl-4 pr-2 w-10">#</th>
                <th className="py-3 px-2">Oyuncu</th>
                <th className="py-3 px-2 text-center w-14">Poz.</th>
                <th className="py-3 px-2 text-center w-14">Maç</th>
                <th className="py-3 px-2 text-right">Sayı (S/Set)</th>
                <th className="py-3 px-2 text-right">Hücum</th>
                <th className="py-3 px-2 text-right">Blok</th>
                <th className="py-3 px-2 text-right">Ace</th>
                <th className="py-3 px-2 text-right">Manşet</th>
                <th className="py-3 px-2 text-center">Form</th>
                <th className="py-3 pl-2 pr-4 text-right w-20">Ort.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/50">
              {filteredPlayers.length === 0 ? (
                <tr>
                  <td
                    colSpan={11}
                    className="py-12 text-center text-xs text-zinc-500"
                  >
                    <Users className="w-5 h-5 mx-auto mb-2 text-zinc-600" />
                    Filtrelere uygun oyuncu bulunamadı.
                  </td>
                </tr>
              ) : (
                filteredPlayers.map((p: SeasonPlayerStats, idx: number) => {
                  const isExpanded = expandedKey === p.key;
                  const recentLogs = p.logs.slice(-6);
                  return (
                    <Fragment key={p.key}>
                      <tr
                        onClick={() =>
                          setExpandedKey((prev) =>
                            prev === p.key ? null : p.key
                          )
                        }
                        className={`cursor-pointer transition-colors ${
                          isExpanded ? "bg-zinc-800/70" : "hover:bg-zinc-800/40"
                        }`}
                      >
                        <td className="py-2.5 pl-4 pr-2 font-mono text-xs text-zinc-500">
                          {idx + 1}
                        </td>
                        <td className="py-2.5 px-2">
                          <div className="flex items-center gap-1.5">
                            <span className="text-sm font-medium text-zinc-100">
                              {p.name}
                            </span>
                            {p.mvpCount > 0 && (
                              <span
                                className="inline-flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                                title={`${p.mvpCount} kez maçın MVP'si`}
                              >
                                <Trophy className="w-2.5 h-2.5" />
                                {p.mvpCount > 1 ? `x${p.mvpCount}` : "MVP"}
                              </span>
                            )}
                            {isExpanded ? (
                              <ChevronUp className="w-3 h-3 text-zinc-500" />
                            ) : (
                              <ChevronDown className="w-3 h-3 text-zinc-600" />
                            )}
                          </div>
                          <div className="text-[11px] text-zinc-400 truncate max-w-[190px]">
                            {p.team}
                          </div>
                        </td>
                        <td className="py-2.5 px-2 text-center">
                          <span
                            className={`inline-flex items-center justify-center min-w-[38px] px-1.5 py-0.5 rounded-md text-[10px] font-mono font-bold border ${getPositionBadgeClasses(
                              p.position
                            )}`}
                          >
                            {p.position}
                          </span>
                        </td>
                        <td className="py-2.5 px-2 text-center font-mono text-xs text-zinc-300">
                          {p.matches}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono text-xs">
                          <span className="text-zinc-100 font-semibold">
                            {p.pts}
                          </span>
                          <div className="text-[10px] text-zinc-500">
                            {p.ptsPerSet}/set
                          </div>
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono text-xs">
                          {p.spikeSum > 0 ? (
                            <>
                              <span
                                className={
                                  p.spikeEffPct >= 30
                                    ? "text-emerald-300"
                                    : p.spikeEffPct >= 15
                                      ? "text-zinc-200"
                                      : "text-rose-300"
                                }
                              >
                                %{p.spikeEffPct}
                              </span>
                              <div className="text-[10px] text-zinc-500">
                                {p.spikePts}/{p.spikeSum}
                              </div>
                            </>
                          ) : (
                            <span className="text-zinc-600">—</span>
                          )}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono text-xs">
                          <span className="text-zinc-200">{p.blockPts}</span>
                          <div className="text-[10px] text-zinc-500">
                            {p.blockTouch} tms
                          </div>
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono text-xs text-zinc-200">
                          {p.ace}
                          <div className="text-[10px] text-zinc-500">
                            {p.serveErr}h
                          </div>
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono text-xs">
                          {p.recSum > 0 ? (
                            <>
                              <span className="text-zinc-200">%{p.posPct}</span>
                              <div className="text-[10px] text-zinc-500">
                                {p.recSum} top
                              </div>
                            </>
                          ) : (
                            <span className="text-zinc-600">—</span>
                          )}
                        </td>
                        <td className="py-2.5 px-2">
                          <div className="flex items-center justify-center gap-1">
                            {recentLogs.map((log, i) => (
                              <span
                                key={`${log.matchId}-${i}`}
                                title={`${formatShortDate(log.date)} vs ${log.opponent}: ${log.pts} sayı, ${log.rating} (${log.exactRating.toFixed(1)})`}
                                className={`w-5 h-5 rounded-md border font-mono text-[10px] font-bold inline-flex items-center justify-center ${getRatingBadgeClasses(
                                  log.rating
                                )}`}
                              >
                                {log.rating}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="py-2.5 pl-2 pr-4 text-right">
                          <div className="inline-flex flex-col items-end">
                            <span
                              className={`px-2 py-0.5 rounded-lg border font-mono text-xs font-bold ${getRatingBadgeClasses(
                                p.avgRatingRounded
                              )}`}
                            >
                              {p.avgRating.toFixed(1)}
                            </span>
                            <span className="text-[9px] font-mono text-zinc-500 mt-0.5">
                              {p.worstRating}–{p.bestRating}
                            </span>
                          </div>
                        </td>
                      </tr>

                      {/* Expanded Match-by-Match History */}
                      {isExpanded && (
                        <tr className="bg-zinc-950/70">
                          <td colSpan={11} className="px-4 py-3">
                            <div className="text-[11px] font-medium text-zinc-400 mb-2">
                              {p.name} — Maç Bazlı Performans ({p.matches} maç)
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                              {p.logs.map((log, i) => (
                                <div
                                  key={`${log.matchId}-${i}`}
                                  className="rounded-lg bg-zinc-900 border border-zinc-800 px-3 py-2 flex items-center justify-between gap-2 text-[11px]"
                                >
                                  <div className="min-w-0">
                                    <div className="text-zinc-200 font-medium truncate">
                                      vs {log.opponent}
                                    </div>
                                    <div className="text-[10px] text-zinc-500 font-mono">
                                      {formatShortDate(log.date)} · {log.pts}{" "}
                                      sayı · {log.blockPts} blk · {log.ace} ace
                                    </div>
                                  </div>
                                  <span
                                    className={`shrink-0 px-2 py-0.5 rounded-md border font-mono font-bold ${getRatingBadgeClasses(
                                      log.rating
                                    )}`}
                                  >
                                    {log.rating} ({log.exactRating.toFixed(1)})
                                  </span>
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
