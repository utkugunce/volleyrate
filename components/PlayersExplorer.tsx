"use client";

import { useMemo, useState } from "react";
import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  ChevronRight,
  Filter,
  Scale,
  Search,
  TrendingDown,
  TrendingUp,
  Minus,
} from "lucide-react";
import { WatchlistItem } from "@/lib/db";
import { ScoutingPlayerRecord } from "@/lib/player-scouting";
import {
  getPositionBadgeClasses,
  getRatingBadgeClasses,
} from "@/lib/scoring";
import { VBLINEUP_ALL_SKILLS, VBLineupSkillKey } from "@/lib/scoring-vblineup-v2";
import { Position } from "@/lib/types";

type ExplorerSortKey =
  | "avgRating"
  | "last5Avg"
  | "posPercentile"
  | "ptsPerMatch"
  | "attackEffPct"
  | "recPosPct"
  | "blocksPerSet"
  | "acesPerSet"
  | "digsPerSet";

const SKILL_LABELS: Record<VBLineupSkillKey, string> = {
  attack: "Hücum",
  reception: "Manşet",
  serve: "Servis",
  block: "Blok",
  dig: "Dig",
};

interface PlayersExplorerProps {
  players: ScoutingPlayerRecord[];
  watchlist: Record<string, WatchlistItem>;
  onToggleWatchlist: (playerKey: string) => void;
  onUpdateWatchlistNote: (playerKey: string, note: string) => void;
  selectedProfileKey: string | null;
  onSelectProfile: (key: string | null) => void;
  onOpenMatch: (matchId: string) => void;
}

function TrendIcon({ trend, delta }: { trend: ScoutingPlayerRecord["trend"]; delta: number }) {
  if (trend === "up") {
    return (
      <span className="inline-flex items-center gap-0.5 text-[10px] font-mono text-emerald-400">
        <TrendingUp className="w-3 h-3" />+{delta.toFixed(2)}
      </span>
    );
  }
  if (trend === "down") {
    return (
      <span className="inline-flex items-center gap-0.5 text-[10px] font-mono text-rose-400">
        <TrendingDown className="w-3 h-3" />
        {delta.toFixed(2)}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-0.5 text-[10px] font-mono text-zinc-500">
      <Minus className="w-3 h-3" />
      {delta >= 0 ? "+" : ""}
      {delta.toFixed(2)}
    </span>
  );
}

export function PlayersExplorer({
  players,
  watchlist,
  onToggleWatchlist,
  onUpdateWatchlistNote,
  selectedProfileKey,
  onSelectProfile,
  onOpenMatch,
}: PlayersExplorerProps) {
  const [query, setQuery] = useState("");
  const [posFilter, setPosFilter] = useState<"ALL" | Position>("ALL");
  const [teamFilter, setTeamFilter] = useState("ALL");
  const [minMatches, setMinMatches] = useState(1);
  const [minRating, setMinRating] = useState(0);
  const [minForm, setMinForm] = useState(0);
  const [watchlistOnly, setWatchlistOnly] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [sortKey, setSortKey] = useState<ExplorerSortKey>("avgRating");
  const [compareKey, setCompareKey] = useState("");

  const availableTeams = useMemo(() => {
    return Array.from(new Set(players.map((p) => p.team))).sort();
  }, [players]);

  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("tr-TR");
    return players
      .filter((p) => {
        if (watchlistOnly && !watchlist[p.key]) return false;
        if (posFilter !== "ALL" && p.position !== posFilter) return false;
        if (teamFilter !== "ALL" && p.team !== teamFilter) return false;
        if (p.matches < minMatches) return false;
        if (minRating > 0 && p.avgRating < minRating) return false;
        if (minForm > 0 && p.last5Avg < minForm) return false;
        if (!q) return true;
        return (
          p.name.toLocaleLowerCase("tr-TR").includes(q) ||
          p.team.toLocaleLowerCase("tr-TR").includes(q)
        );
      })
      .sort((a, b) => {
        const av = a[sortKey] ?? -999;
        const bv = b[sortKey] ?? -999;
        return bv - av;
      });
  }, [
    players,
    query,
    posFilter,
    teamFilter,
    minMatches,
    minRating,
    minForm,
    watchlistOnly,
    watchlist,
    sortKey,
  ]);

  const activeProfile = useMemo(() => {
    if (!selectedProfileKey) return null;
    return players.find((p) => p.key === selectedProfileKey) ?? null;
  }, [players, selectedProfileKey]);

  const watchlistCount = Object.keys(watchlist).length;

  // Profile View
  if (activeProfile) {
    const peers = players
      .filter((p) => p.position === activeProfile.position)
      .sort((a, b) => b.avgRating - a.avgRating);
    const posAvg =
      peers.length > 0
        ? peers.reduce((acc, p) => acc + p.avgRating, 0) / peers.length
        : activeProfile.avgRating;
    const posBest = peers.length > 0 ? peers[0].avgRating : activeProfile.avgRating;
    const last5 = activeProfile.logs.slice(0, 5);
    const peak =
      activeProfile.logs.length > 0
        ? Math.max(...activeProfile.logs.map((l) => l.exactRating))
        : 0;
    const low =
      activeProfile.logs.length > 0
        ? Math.min(...activeProfile.logs.map((l) => l.exactRating))
        : 0;
    const isWatched = Boolean(watchlist[activeProfile.key]);
    const watchNote = watchlist[activeProfile.key]?.note ?? "";

    const compareCandidates = [...players]
      .filter((p) => p.key !== activeProfile.key)
      .sort((a, b) => {
        const aSame = a.position === activeProfile.position ? 0 : 1;
        const bSame = b.position === activeProfile.position ? 0 : 1;
        if (aSame !== bSame) return aSame - bSame;
        return b.avgRating - a.avgRating;
      });
    const comparePlayer = compareKey
      ? players.find((p) => p.key === compareKey) ?? null
      : null;

    const renderCmpRow = (
      label: string,
      aVal: number | null,
      bVal: number | null,
      dec = 2,
      suf = ""
    ) => {
      const av = aVal ?? 0;
      const bv = bVal ?? 0;
      return (
        <div className="grid grid-cols-3 items-center gap-2 py-1.5 px-3 border-b border-zinc-800/50 last:border-b-0 text-[11px] font-mono">
          <span
            className={
              aVal !== null && bVal !== null && av > bv + 0.001
                ? "font-bold text-emerald-300"
                : "text-zinc-300"
            }
          >
            {aVal !== null ? `${aVal.toFixed(dec)}${suf}` : "—"}
          </span>
          <span className="text-center text-[9px] font-sans text-zinc-500 uppercase tracking-wider">
            {label}
          </span>
          <span
            className={`text-right ${
              aVal !== null && bVal !== null && bv > av + 0.001
                ? "font-bold text-cyan-300"
                : "text-zinc-300"
            }`}
          >
            {bVal !== null ? `${bVal.toFixed(dec)}${suf}` : "—"}
          </span>
        </div>
      );
    };

    return (
      <div className="space-y-3.5 min-w-0">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => onSelectProfile(null)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-zinc-100 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Scouting Listesine Dön
          </button>

          <button
            type="button"
            onClick={() => onToggleWatchlist(activeProfile.key)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
              isWatched
                ? "bg-amber-500/20 text-amber-300 border-amber-500/40"
                : "bg-zinc-900 text-zinc-300 border-zinc-800 hover:bg-zinc-800"
            }`}
          >
            {isWatched ? (
              <BookmarkCheck className="w-3.5 h-3.5" />
            ) : (
              <Bookmark className="w-3.5 h-3.5" />
            )}
            {isWatched ? "İzleme Listesinde" : "Listeye Ekle"}
          </button>
        </div>

        {/* Hero */}
        <section className="rounded-xl bg-zinc-900/80 border border-zinc-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-lg font-bold text-white leading-tight">
                {activeProfile.name}
              </h2>
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold border ${getPositionBadgeClasses(
                  activeProfile.position
                )}`}
              >
                {activeProfile.position}
              </span>
              <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                P{activeProfile.posPercentile}
              </span>
              {activeProfile.isLimited && (() => {
                const lim = activeProfile.limitedMatchesCount ?? 0;
                const allLimited = lim === 0 || lim >= activeProfile.matches;
                return (
                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/35">
                    {allLimited ? "Geçici" : `${lim} eksik maç`}
                  </span>
                );
              })()}
              {!activeProfile.sampleMeaningful && (
                <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400 border border-zinc-700">
                  Düşük örneklem ({activeProfile.matches}m)
                </span>
              )}
            </div>
            <div className="text-xs text-zinc-400">
              {activeProfile.team} · {activeProfile.matches} maç (
              {activeProfile.setsTotal} set) · Kapsam %
              {Math.round(activeProfile.avgCoverage * 100)}
            </div>
            <div className="flex items-center gap-2 flex-wrap pt-0.5 text-[10px] font-mono text-zinc-400">
              <span>
                {activeProfile.position} Sırası:{" "}
                <strong className="text-zinc-100">
                  #{activeProfile.posRank} / {activeProfile.posCount}
                </strong>
              </span>
              <span>·</span>
              <TrendIcon
                trend={activeProfile.trend}
                delta={activeProfile.trendDelta}
              />
              <span className="text-zinc-500">son 5 vs sezon</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="text-right">
              <div className="text-[9px] uppercase tracking-wider text-zinc-500">
                Sezon Ort.
              </div>
              <div className="text-[10px] font-mono text-zinc-400 mt-0.5">
                Poz. Ort. {posAvg.toFixed(2)}
              </div>
            </div>
            <div
              className={`px-3.5 py-2 rounded-xl border font-mono text-2xl font-bold leading-none ${getRatingBadgeClasses(
                Math.round(activeProfile.avgRating)
              )}`}
            >
              {activeProfile.avgRating.toFixed(2)}
            </div>
          </div>
        </section>

        {/* Personal Watchlist Note */}
        {isWatched && (
          <section className="rounded-xl bg-amber-500/5 border border-amber-500/25 p-3 space-y-1.5">
            <label className="text-[10px] font-bold uppercase tracking-wider text-amber-300 block">
              Kişisel Scouting Notu
            </label>
            <textarea
              value={watchNote}
              onChange={(e) =>
                onUpdateWatchlistNote(activeProfile.key, e.target.value)
              }
              rows={2}
              placeholder="Güçlü yönler, transfer/izleme notu ekle..."
              className="w-full rounded-lg bg-zinc-950/80 border border-zinc-800 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-amber-500/50"
            />
          </section>
        )}

        {/* KPIs */}
        <section className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div className="rounded-xl bg-zinc-900/70 border border-zinc-800 p-3">
            <div className="text-[9px] uppercase tracking-wider text-zinc-500">
              Son 5 Form
            </div>
            <div className="text-lg font-bold font-mono text-emerald-300 mt-0.5">
              {activeProfile.last5Avg.toFixed(2)}
            </div>
          </div>
          <div className="rounded-xl bg-zinc-900/70 border border-zinc-800 p-3">
            <div className="text-[9px] uppercase tracking-wider text-zinc-500">
              Zirve / Dip
            </div>
            <div className="text-base font-bold font-mono text-zinc-100 mt-1">
              {peak.toFixed(2)}{" "}
              <span className="text-xs text-zinc-500 font-normal">
                / {low.toFixed(2)}
              </span>
            </div>
          </div>
          <div className="rounded-xl bg-zinc-900/70 border border-zinc-800 p-3">
            <div className="text-[9px] uppercase tracking-wider text-zinc-500">
              Hücum / Manşet
            </div>
            <div className="text-sm font-bold font-mono text-zinc-100 mt-1.5">
              {activeProfile.attackEffPct !== null
                ? `%${activeProfile.attackEffPct.toFixed(1)}`
                : "—"}{" "}
              /{" "}
              {activeProfile.recPosPct !== null
                ? `%${activeProfile.recPosPct.toFixed(1)}`
                : "—"}
            </div>
          </div>
          <div className="rounded-xl bg-zinc-900/70 border border-zinc-800 p-3">
            <div className="text-[9px] uppercase tracking-wider text-zinc-500">
              Sayı/M · B/A/D (Set)
            </div>
            <div className="text-xs font-bold font-mono text-zinc-200 mt-2">
              {activeProfile.ptsPerMatch.toFixed(1)} ·{" "}
              {activeProfile.blocksPerSet.toFixed(2)}/
              {activeProfile.acesPerSet.toFixed(2)}/
              {activeProfile.digsPerSet.toFixed(2)}
            </div>
          </div>
        </section>

        {/* Last 5 Form + Position Benchmark */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <section className="rounded-xl bg-zinc-900/70 border border-zinc-800 p-3.5 space-y-2.5">
            <h3 className="text-xs font-bold text-zinc-100 flex items-center gap-1.5">
              <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
              Son {last5.length} Maç Formu
            </h3>
            <div className="grid grid-cols-5 gap-2 items-end h-28 pt-1">
              {[...last5].reverse().map((l) => {
                const heightPct = Math.max(
                  18,
                  Math.min(100, ((l.exactRating - 1) / 9) * 100)
                );
                const colorClass =
                  l.displayRating >= 9
                    ? "bg-emerald-400/85"
                    : l.displayRating >= 7
                      ? "bg-cyan-400/80"
                      : l.displayRating >= 6
                        ? "bg-amber-400/80"
                        : "bg-rose-400/75";
                return (
                  <button
                    key={l.matchId}
                    type="button"
                    onClick={() => onOpenMatch(l.matchId)}
                    title={`${l.matchDate} vs ${l.opponent} (${l.scoreLabel})`}
                    className="flex flex-col items-center gap-1 h-full justify-end group cursor-pointer"
                  >
                    <span className="font-mono text-[10px] font-bold text-zinc-200">
                      {l.exactRating.toFixed(2)}
                    </span>
                    <div className="w-full flex-1 flex items-end">
                      <div
                        className={`w-full rounded-t-md ${colorClass}`}
                        style={{ height: `${heightPct}%` }}
                      />
                    </div>
                    <span className="text-[9px] font-mono text-zinc-500">
                      {l.week ? `${l.week}H` : l.matchDate.slice(5)}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="rounded-xl bg-zinc-900/70 border border-zinc-800 p-3.5 space-y-2.5">
            <h3 className="text-xs font-bold text-zinc-100">
              Pozisyon Karşılaştırması ({activeProfile.position})
            </h3>
            <div className="space-y-2">
              {[
                { label: activeProfile.name, val: activeProfile.avgRating, cls: "bg-emerald-400" },
                { label: `${activeProfile.position} Ort.`, val: posAvg, cls: "bg-zinc-500" },
                { label: `${activeProfile.position} En İyi`, val: posBest, cls: "bg-cyan-400" },
              ].map((row) => (
                <div key={row.label} className="space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-zinc-300 truncate">{row.label}</span>
                    <span className="font-mono font-bold text-zinc-100">
                      {row.val.toFixed(2)}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-zinc-950 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${row.cls}`}
                      style={{
                        width: `${Math.max(10, Math.min(100, (row.val / 10) * 100))}%`,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>

        {/* Side-by-Side Comparison with Skill Profiles */}
        <section className="rounded-xl bg-zinc-900/70 border border-zinc-800 overflow-hidden">
          <div className="px-3.5 py-2.5 border-b border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h3 className="text-xs font-bold text-zinc-100 flex items-center gap-1.5">
              <Scale className="w-3.5 h-3.5 text-cyan-400" />
              Oyuncu Karşılaştır (Beceri Profili &amp; Sezon)
            </h3>
            <select
              value={compareKey}
              onChange={(e) => setCompareKey(e.target.value)}
              aria-label="Karşılaştırılacak oyuncu"
              className="px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-700 text-xs text-zinc-200 w-full sm:max-w-xs cursor-pointer"
            >
              <option value="">Karşılaştırmak için oyuncu seçin...</option>
              {compareCandidates.map((c) => (
                <option key={c.key} value={c.key}>
                  [{c.position}] {c.name} ({c.team}) — {c.avgRating.toFixed(2)}
                </option>
              ))}
            </select>
          </div>

          {comparePlayer ? (
            <div>
              <div className="grid grid-cols-3 items-center gap-2 px-3 py-2 bg-zinc-950/60 border-b border-zinc-800 text-[11px]">
                <div className="font-bold text-emerald-300 truncate">
                  {activeProfile.name}{" "}
                  {activeProfile.isLimited && (
                    <span className="text-[8px] px-1 rounded bg-amber-500/20 text-amber-300">
                      Geçici
                    </span>
                  )}
                </div>
                <div className="text-center text-[10px] text-zinc-500">vs</div>
                <div className="font-bold text-cyan-300 text-right truncate">
                  {comparePlayer.name}{" "}
                  {comparePlayer.isLimited && (
                    <span className="text-[8px] px-1 rounded bg-amber-500/20 text-amber-300">
                      Geçici
                    </span>
                  )}
                </div>
              </div>
              {renderCmpRow("Sezon Ort.", activeProfile.avgRating, comparePlayer.avgRating)}
              {renderCmpRow("Son 5 Form", activeProfile.last5Avg, comparePlayer.last5Avg)}
              {renderCmpRow("Persentil", activeProfile.posPercentile, comparePlayer.posPercentile, 0, "P")}
              {renderCmpRow("Maç Sayısı", activeProfile.matches, comparePlayer.matches, 0)}
              {renderCmpRow("Kapsam", activeProfile.avgCoverage * 100, comparePlayer.avgCoverage * 100, 0, "%")}
              {renderCmpRow("Hücum Eff%", activeProfile.attackEffPct, comparePlayer.attackEffPct, 1, "%")}
              {renderCmpRow("Manşet Pos%", activeProfile.recPosPct, comparePlayer.recPosPct, 1, "%")}
              {renderCmpRow("Sayı / Maç", activeProfile.ptsPerMatch, comparePlayer.ptsPerMatch, 1)}
              {renderCmpRow("Blok / Set", activeProfile.blocksPerSet, comparePlayer.blocksPerSet, 2)}
              {renderCmpRow("Ace / Set", activeProfile.acesPerSet, comparePlayer.acesPerSet, 2)}
              {renderCmpRow("Dig / Set", activeProfile.digsPerSet, comparePlayer.digsPerSet, 2)}
              <div className="px-3 py-1.5 bg-zinc-950/40 text-[9px] uppercase tracking-wider text-zinc-500 border-t border-zinc-800">
                Ortalama Beceri Katkıları
              </div>
              {VBLINEUP_ALL_SKILLS.map((k) =>
                renderCmpRow(
                  SKILL_LABELS[k],
                  activeProfile.avgSkillContributions[k],
                  comparePlayer.avgSkillContributions[k],
                  2
                )
              )}
            </div>
          ) : (
            <div className="px-4 py-5 text-center text-[11px] text-zinc-500">
              Yukarıdan bir oyuncu seçerek beceri katkıları, form, kapsam ve
              istatistikleri yan yana karşılaştırın.
            </div>
          )}
        </section>

        {/* Match History */}
        <section className="rounded-xl bg-zinc-900/70 border border-zinc-800 overflow-hidden">
          <div className="px-3.5 py-2.5 border-b border-zinc-800">
            <h3 className="text-xs font-bold text-zinc-100">
              Maç Geçmişi ({activeProfile.logs.length})
            </h3>
          </div>
          <div className="divide-y divide-zinc-800/50">
            {activeProfile.logs.map((l) => (
              <button
                key={l.matchId}
                type="button"
                onClick={() => onOpenMatch(l.matchId)}
                className="w-full px-3.5 py-2 flex items-center justify-between gap-2 hover:bg-zinc-800/40 text-left cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium text-zinc-100 truncate">
                    vs {l.opponent}
                  </div>
                  <div className="text-[10px] font-mono text-zinc-500">
                    {l.matchDate}
                    {l.week ? ` · ${l.week}H` : ""} · {l.scoreLabel} · {l.pts}s /{" "}
                    {l.blocks}b / {l.aces}a / {l.digs}d
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {l.limitedCoverage && (
                    <span className="text-[8px] font-bold px-1 rounded bg-amber-500/20 text-amber-300 border border-amber-500/35">
                      Geçici
                    </span>
                  )}
                  <span
                    className={`px-2 py-0.5 rounded-lg border font-mono text-xs font-bold ${getRatingBadgeClasses(
                      l.displayRating
                    )}`}
                  >
                    {l.exactRating.toFixed(2)}
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 text-zinc-600" />
                </div>
              </button>
            ))}
          </div>
        </section>
      </div>
    );
  }

  // Scouting Explorer List
  return (
    <div className="space-y-3 min-w-0">
      {/* Top Search + Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="relative flex-1 sm:max-w-xs">
          <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Oyuncu veya takım ara..."
            aria-label="Oyuncu veya takım ara"
            className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-cyan-500/50"
          />
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => setWatchlistOnly((v) => !v)}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
              watchlistOnly
                ? "bg-amber-500/20 text-amber-300 border-amber-500/40"
                : "bg-zinc-900 text-zinc-300 border-zinc-800 hover:bg-zinc-800"
            }`}
          >
            <Bookmark className="w-3 h-3" />
            İzleme ({watchlistCount})
          </button>

          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
              showFilters
                ? "bg-cyan-500/15 text-cyan-300 border-cyan-500/35"
                : "bg-zinc-900 text-zinc-300 border-zinc-800 hover:bg-zinc-800"
            }`}
          >
            <Filter className="w-3 h-3" />
            Filtreler
          </button>

          <select
            value={sortKey}
            onChange={(e) => setSortKey(e.target.value as ExplorerSortKey)}
            aria-label="Oyuncu sıralama"
            className="px-2 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-[11px] text-zinc-200 cursor-pointer"
          >
            <option value="avgRating">Sıra: Ort. Puan</option>
            <option value="last5Avg">Sıra: Son 5 Form</option>
            <option value="posPercentile">Sıra: Persentil</option>
            <option value="ptsPerMatch">Sıra: Sayı / Maç</option>
            <option value="attackEffPct">Sıra: Hücum Eff%</option>
            <option value="recPosPct">Sıra: Manşet Pos%</option>
            <option value="blocksPerSet">Sıra: Blok / Set</option>
            <option value="acesPerSet">Sıra: Ace / Set</option>
            <option value="digsPerSet">Sıra: Dig / Set</option>
          </select>
        </div>
      </div>

      {/* Position Chips */}
      <div className="flex items-center gap-1.5 flex-wrap">
        {(["ALL", "OH", "OPP", "MB", "S", "L"] as const).map((pf) => (
          <button
            key={pf}
            type="button"
            onClick={() => setPosFilter(pf)}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-semibold border cursor-pointer ${
              posFilter === pf
                ? "bg-zinc-800 text-cyan-300 border-cyan-500/40"
                : "bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-zinc-200"
            }`}
          >
            {pf === "ALL" ? "Tümü" : pf}
          </button>
        ))}
        <span className="text-[10px] font-mono text-zinc-500 ml-auto">
          {filtered.length} / {players.length} oyuncu
        </span>
      </div>

      {/* Combined Collapsible Filters */}
      {showFilters && (
        <section className="rounded-xl bg-zinc-900/80 border border-zinc-800 p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-[11px]">
          <label className="space-y-1">
            <span className="text-zinc-400 block">Takım</span>
            <select
              value={teamFilter}
              onChange={(e) => setTeamFilter(e.target.value)}
              className="w-full px-2 py-1.5 rounded-lg bg-zinc-950 border border-zinc-700 text-zinc-200 cursor-pointer"
            >
              <option value="ALL">Tüm Takımlar</option>
              {availableTeams.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-zinc-400 block">Min. Maç</span>
            <select
              value={minMatches}
              onChange={(e) => setMinMatches(Number(e.target.value))}
              className="w-full px-2 py-1.5 rounded-lg bg-zinc-950 border border-zinc-700 text-zinc-200 cursor-pointer"
            >
              <option value={1}>En az 1</option>
              <option value={3}>En az 3</option>
              <option value={5}>En az 5 (anlamlı)</option>
              <option value={8}>En az 8</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-zinc-400 block">Min. Ort. Puan</span>
            <select
              value={minRating}
              onChange={(e) => setMinRating(Number(e.target.value))}
              className="w-full px-2 py-1.5 rounded-lg bg-zinc-950 border border-zinc-700 text-zinc-200 cursor-pointer"
            >
              <option value={0}>Sınır yok</option>
              <option value={6}>6.00+</option>
              <option value={6.5}>6.50+</option>
              <option value={7}>7.00+</option>
              <option value={7.5}>7.50+</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-zinc-400 block">Min. Son 5 Form</span>
            <select
              value={minForm}
              onChange={(e) => setMinForm(Number(e.target.value))}
              className="w-full px-2 py-1.5 rounded-lg bg-zinc-950 border border-zinc-700 text-zinc-200 cursor-pointer"
            >
              <option value={0}>Sınır yok</option>
              <option value={6}>6.00+</option>
              <option value={6.5}>6.50+</option>
              <option value={7}>7.00+</option>
              <option value={7.5}>7.50+</option>
            </select>
          </label>
        </section>
      )}

      {/* Scouting Table */}
      <div className="rounded-xl bg-zinc-900/75 border border-zinc-800 overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-zinc-800 text-[9px] uppercase tracking-wider text-zinc-500">
              <th className="py-2 pl-2.5 pr-1 w-8 text-center">★</th>
              <th className="py-2 px-1.5">Oyuncu</th>
              <th className="py-2 px-1 text-center">Poz.</th>
              <th className="py-2 px-1 text-center hidden sm:table-cell">Pers.</th>
              <th className="py-2 px-1 text-center hidden md:table-cell">Trend</th>
              <th className="py-2 px-1 text-right hidden lg:table-cell">Hücum%</th>
              <th className="py-2 px-1 text-right hidden lg:table-cell">Manşet%</th>
              <th className="py-2 pl-1 pr-3 text-right">Ort. / S5</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/50">
            {filtered.map((p) => {
              const watched = Boolean(watchlist[p.key]);
              return (
                <tr
                  key={p.key}
                  onClick={() => onSelectProfile(p.key)}
                  className="hover:bg-zinc-800/50 cursor-pointer transition-colors"
                >
                  <td className="py-2 pl-2.5 pr-1 text-center">
                    <button
                      type="button"
                      aria-label={`${p.name} izleme listesine ekle/çıkar`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleWatchlist(p.key);
                      }}
                      className={`p-1 rounded cursor-pointer ${
                        watched
                          ? "text-amber-400"
                          : "text-zinc-600 hover:text-zinc-300"
                      }`}
                    >
                      {watched ? (
                        <BookmarkCheck className="w-3.5 h-3.5" />
                      ) : (
                        <Bookmark className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </td>
                  <td className="py-2 px-1.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-medium text-zinc-100">
                        {p.name}
                      </span>
                      {p.isLimited && (() => {
                        const lim = p.limitedMatchesCount ?? 0;
                        const allLimited = lim === 0 || lim >= p.matches;
                        return (
                          <span className="text-[8px] font-bold px-1 rounded bg-amber-500/20 text-amber-300 border border-amber-500/35">
                            {allLimited ? "Geçici" : `${lim} eksik maç`}
                          </span>
                        );
                      })()}
                      {!p.sampleMeaningful && (
                        <span className="text-[8px] font-mono px-1 rounded bg-zinc-800 text-zinc-400">
                          {p.matches}m
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] text-zinc-400 truncate max-w-[160px] sm:max-w-none">
                      {p.team} · {p.matches}m ({p.setsTotal}s)
                    </div>
                  </td>
                  <td className="py-2 px-1 text-center">
                    <span
                      className={`inline-flex px-1 py-0.5 rounded text-[9px] font-mono font-bold border ${getPositionBadgeClasses(
                        p.position
                      )}`}
                    >
                      {p.position}
                    </span>
                  </td>
                  <td className="py-2 px-1 text-center hidden sm:table-cell font-mono text-[10px] text-cyan-300">
                    P{p.posPercentile}
                  </td>
                  <td className="py-2 px-1 text-center hidden md:table-cell">
                    <TrendIcon trend={p.trend} delta={p.trendDelta} />
                  </td>
                  <td className="py-2 px-1 text-right hidden lg:table-cell font-mono text-[11px] text-zinc-300">
                    {p.attackEffPct !== null
                      ? `%${p.attackEffPct.toFixed(1)}`
                      : "—"}
                  </td>
                  <td className="py-2 px-1 text-right hidden lg:table-cell font-mono text-[11px] text-zinc-300">
                    {p.recPosPct !== null ? `%${p.recPosPct.toFixed(1)}` : "—"}
                  </td>
                  <td className="py-2 pl-1 pr-3 text-right">
                    <div className="inline-flex flex-col items-end gap-0.5">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-md border font-mono text-xs font-bold ${getRatingBadgeClasses(
                          Math.round(p.avgRating)
                        )}`}
                      >
                        {p.avgRating.toFixed(2)}
                      </span>
                      <span className="text-[9px] font-mono text-zinc-500">
                        S5 {p.last5Avg.toFixed(2)}
                      </span>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
