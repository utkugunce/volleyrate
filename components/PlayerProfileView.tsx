"use client";

import { useMemo, useState } from "react";
import {
  ArrowLeft,
  ChevronRight,
  Scale,
  TrendingUp,
} from "lucide-react";
import {
  getPositionBadgeClasses,
  getRatingBadgeClasses,
} from "@/lib/scoring";
import { Position } from "@/lib/types";

export interface PlayerMatchLog {
  matchId: string;
  matchDate: string;
  week: number | null;
  opponent: string;
  scoreLabel: string;
  setsPlayed: number;
  exactRating: number;
  displayRating: number;
  coverage: number;
  limitedCoverage: boolean;
  pts: number;
  blocks: number;
  aces: number;
  digs: number;
}

export interface PlayerProfileSummary {
  key: string;
  playerId: string;
  name: string;
  team: string;
  position: Position;
  matches: number;
  setsTotal: number;
  avgRating: number;
  avgCoverage: number;
  isLimited: boolean;
  limitedMatchesCount?: number;
  provisionalMatchesCount?: number;
  ptsPerMatch: number;
  blocksPerMatch: number;
  acesPerMatch: number;
  digsPerMatch: number;
  logs: PlayerMatchLog[];
}

interface PlayerProfileViewProps {
  player: PlayerProfileSummary;
  allPlayers: PlayerProfileSummary[];
  onBack: () => void;
  onOpenMatch: (matchId: string) => void;
}

function deltaBadge(delta: number) {
  const pos = delta >= 0;
  return (
    <span
      className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded border ${
        pos
          ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
          : "bg-rose-500/15 text-rose-300 border-rose-500/30"
      }`}
    >
      {pos ? "+" : ""}
      {delta.toFixed(2)}
    </span>
  );
}

export function PlayerProfileView({
  player,
  allPlayers,
  onBack,
  onOpenMatch,
}: PlayerProfileViewProps) {
  const peers = useMemo(() => {
    return allPlayers
      .filter((p) => p.position === player.position)
      .sort((a, b) => b.avgRating - a.avgRating);
  }, [allPlayers, player.position]);

  const compareCandidates = useMemo(() => {
    return [...allPlayers]
      .filter((p) => p.key !== player.key)
      .sort((a, b) => {
        const aSame = a.position === player.position ? 0 : 1;
        const bSame = b.position === player.position ? 0 : 1;
        if (aSame !== bSame) return aSame - bSame;
        return b.avgRating - a.avgRating;
      });
  }, [allPlayers, player.key, player.position]);

  const [compareKey, setCompareKey] = useState<string>("");

  const comparePlayer = useMemo(() => {
    if (!compareKey) return null;
    return allPlayers.find((p) => p.key === compareKey) ?? null;
  }, [allPlayers, compareKey]);

  const posAvg =
    peers.length > 0
      ? peers.reduce((acc, p) => acc + p.avgRating, 0) / peers.length
      : player.avgRating;
  const posBest = peers.length > 0 ? peers[0].avgRating : player.avgRating;
  const posRank = peers.findIndex((p) => p.key === player.key) + 1;

  const sortedLogs = useMemo(
    () =>
      [...player.logs].sort((a, b) => b.matchDate.localeCompare(a.matchDate)),
    [player.logs]
  );

  const last5 = sortedLogs.slice(0, 5);
  const last5Avg =
    last5.length > 0
      ? last5.reduce((acc, l) => acc + l.exactRating, 0) / last5.length
      : 0;

  const peakRating =
    sortedLogs.length > 0
      ? Math.max(...sortedLogs.map((l) => l.exactRating))
      : 0;
  const lowRating =
    sortedLogs.length > 0
      ? Math.min(...sortedLogs.map((l) => l.exactRating))
      : 0;

  const renderCompareRow = (
    label: string,
    aVal: number,
    bVal: number,
    decimals = 2,
    suffix = ""
  ) => {
    const aWins = aVal > bVal + 0.001;
    const bWins = bVal > aVal + 0.001;
    return (
      <div className="grid grid-cols-3 items-center gap-2 py-2 px-3 border-b border-zinc-800/60 last:border-b-0 text-xs font-mono">
        <div
          className={`text-left font-bold ${
            aWins ? "text-emerald-300" : "text-zinc-300"
          }`}
        >
          {aVal.toFixed(decimals)}
          {suffix}
        </div>
        <div className="text-center text-[10px] font-sans text-zinc-500 uppercase tracking-wider">
          {label}
        </div>
        <div
          className={`text-right font-bold ${
            bWins ? "text-cyan-300" : "text-zinc-300"
          }`}
        >
          {bVal.toFixed(decimals)}
          {suffix}
        </div>
      </div>
    );
  };

  const compareLast5Avg = comparePlayer
    ? (() => {
        const c5 = [...comparePlayer.logs]
          .sort((a, b) => b.matchDate.localeCompare(a.matchDate))
          .slice(0, 5);
        return c5.length > 0
          ? c5.reduce((acc, l) => acc + l.exactRating, 0) / c5.length
          : 0;
      })()
    : 0;

  return (
    <div className="space-y-4">
      {/* Back Button */}
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-zinc-100 cursor-pointer"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        Oyuncu Listesine Dön
      </button>

      {/* Hero Card */}
      <section className="rounded-xl bg-zinc-900/80 border border-zinc-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-lg font-bold text-white leading-tight">
              {player.name}
            </h2>
            <span
              className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold border ${getPositionBadgeClasses(
                player.position
              )}`}
            >
              {player.position}
            </span>
            {player.isLimited && (() => {
              const lim = player.limitedMatchesCount ?? 0;
              const allLimited = lim === 0 || lim >= player.matches;
              return (
                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/35">
                  {allLimited ? "Geçici" : `${lim} eksik maç`}
                </span>
              );
            })()}
          </div>
          <div className="text-xs text-zinc-400">
            {player.team} · {player.matches} maç ({player.setsTotal} set) ·{" "}
            {player.matches - (player.limitedMatchesCount ?? 0)}/{player.matches} yeterli ·
            Kapsam %{Math.round(player.avgCoverage * 100)}
          </div>
          <div className="flex items-center gap-2 flex-wrap pt-0.5">
            <span className="text-[10px] font-mono text-zinc-400">
              {player.position} Sıralaması:{" "}
              <strong className="text-zinc-100">
                #{posRank} / {peers.length}
              </strong>
            </span>
            {deltaBadge(player.avgRating - posAvg)}
            <span className="text-[10px] text-zinc-500">pozisyon ort.</span>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="text-right">
            <div className="text-[10px] uppercase tracking-wider text-zinc-500">
              Sezon Ort.
            </div>
            <div className="text-[10px] font-mono text-zinc-400 mt-0.5">
              Poz. Ort. {posAvg.toFixed(2)}
            </div>
          </div>
          <div
            className={`px-3.5 py-2 rounded-xl border font-mono text-2xl font-bold leading-none ${getRatingBadgeClasses(
              Math.round(player.avgRating)
            )}`}
          >
            {player.avgRating.toFixed(2)}
          </div>
        </div>
      </section>

      {/* KPI Tiles */}
      <section className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="rounded-xl bg-zinc-900/70 border border-zinc-800 p-3">
          <div className="text-[10px] uppercase tracking-wider text-zinc-500">
            Son 5 Form
          </div>
          <div className="text-lg font-bold font-mono text-emerald-300 mt-0.5">
            {last5Avg.toFixed(2)}
          </div>
        </div>
        <div className="rounded-xl bg-zinc-900/70 border border-zinc-800 p-3">
          <div className="text-[10px] uppercase tracking-wider text-zinc-500">
            Zirve / Dip
          </div>
          <div className="text-lg font-bold font-mono text-zinc-100 mt-0.5">
            {peakRating.toFixed(2)}{" "}
            <span className="text-xs text-zinc-500 font-normal">
              / {lowRating.toFixed(2)}
            </span>
          </div>
        </div>
        <div className="rounded-xl bg-zinc-900/70 border border-zinc-800 p-3">
          <div className="text-[10px] uppercase tracking-wider text-zinc-500">
            Sayı / Maç
          </div>
          <div className="text-lg font-bold font-mono text-zinc-100 mt-0.5">
            {player.ptsPerMatch.toFixed(1)}
          </div>
        </div>
        <div className="rounded-xl bg-zinc-900/70 border border-zinc-800 p-3">
          <div className="text-[10px] uppercase tracking-wider text-zinc-500">
            Blk / Ace / Dig
          </div>
          <div className="text-sm font-bold font-mono text-zinc-200 mt-1.5">
            {player.blocksPerMatch.toFixed(1)} /{" "}
            {player.acesPerMatch.toFixed(1)} / {player.digsPerMatch.toFixed(1)}
          </div>
        </div>
      </section>

      {/* Last 5 Matches Form Chart + Position Benchmark */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {/* Last 5 Matches Form */}
        <section className="rounded-xl bg-zinc-900/70 border border-zinc-800 p-4 space-y-3">
          <h3 className="text-xs font-bold text-zinc-100 flex items-center gap-1.5">
            <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
            Son {last5.length} Maç Formu
          </h3>
          <div className="grid grid-cols-5 gap-2 items-end h-32 pt-2">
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
                  className="flex flex-col items-center gap-1.5 h-full justify-end group cursor-pointer"
                >
                  <span className="font-mono text-[10px] font-bold text-zinc-200 group-hover:text-white">
                    {l.exactRating.toFixed(2)}
                  </span>
                  <div className="w-full flex-1 flex items-end">
                    <div
                      className={`w-full rounded-t-md transition-opacity group-hover:opacity-100 opacity-90 ${colorClass}`}
                      style={{ height: `${heightPct}%` }}
                    />
                  </div>
                  <span className="text-[9px] font-mono text-zinc-500 truncate max-w-full">
                    {l.week ? `${l.week}.H` : l.matchDate.slice(5)}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Position Comparison Bar */}
        <section className="rounded-xl bg-zinc-900/70 border border-zinc-800 p-4 space-y-3 flex flex-col justify-between">
          <div className="space-y-1">
            <h3 className="text-xs font-bold text-zinc-100">
              Pozisyon Karşılaştırması ({player.position})
            </h3>
            <p className="text-[11px] text-zinc-400">
              Ligdeki {peers.length} {player.position} oyuncusuna göre konum.
            </p>
          </div>
          <div className="space-y-2.5">
            {[
              { label: player.name, val: player.avgRating, cls: "bg-emerald-400" },
              {
                label: `${player.position} Ort.`,
                val: posAvg,
                cls: "bg-zinc-500",
              },
              {
                label: `${player.position} En İyi`,
                val: posBest,
                cls: "bg-cyan-400",
              },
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

      {/* Player Comparison Selector */}
      <section className="rounded-xl bg-zinc-900/70 border border-zinc-800 overflow-hidden">
        <div className="px-4 py-3 border-b border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h3 className="text-xs font-bold text-zinc-100 flex items-center gap-1.5">
            <Scale className="w-3.5 h-3.5 text-cyan-400" />
            Oyuncu Karşılaştır
          </h3>
          <select
            value={compareKey}
            onChange={(e) => setCompareKey(e.target.value)}
            aria-label="Karşılaştırılacak oyuncu"
            className="px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-700 text-xs text-zinc-200 max-w-full sm:max-w-xs cursor-pointer"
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
                {player.name}
              </div>
              <div className="text-center text-[10px] text-zinc-500">vs</div>
              <div className="font-bold text-cyan-300 text-right truncate">
                {comparePlayer.name}
              </div>
            </div>
            {renderCompareRow(
              "Sezon Ort.",
              player.avgRating,
              comparePlayer.avgRating
            )}
            {renderCompareRow("Son 5 Form", last5Avg, compareLast5Avg)}
            {renderCompareRow("Maç Sayısı", player.matches, comparePlayer.matches, 0)}
            {renderCompareRow(
              "Sayı / Maç",
              player.ptsPerMatch,
              comparePlayer.ptsPerMatch,
              1
            )}
            {renderCompareRow(
              "Blok / Maç",
              player.blocksPerMatch,
              comparePlayer.blocksPerMatch,
              1
            )}
            {renderCompareRow(
              "Ace / Maç",
              player.acesPerMatch,
              comparePlayer.acesPerMatch,
              1
            )}
            {renderCompareRow(
              "Dig / Maç",
              player.digsPerMatch,
              comparePlayer.digsPerMatch,
              1
            )}
            {renderCompareRow(
              "Kapsam",
              player.avgCoverage * 100,
              comparePlayer.avgCoverage * 100,
              0,
              "%"
            )}
          </div>
        ) : (
          <div className="px-4 py-5 text-center text-[11px] text-zinc-500">
            Yukarıdan aynı veya farklı pozisyonda bir oyuncu seçerek yan yana
            istatistik ve puan karşılaştırmasını görün.
          </div>
        )}
      </section>

      {/* Match History */}
      <section className="rounded-xl bg-zinc-900/70 border border-zinc-800 overflow-hidden">
        <div className="px-4 py-2.5 border-b border-zinc-800">
          <h3 className="text-xs font-bold text-zinc-100">
            Maç Geçmişi ({sortedLogs.length})
          </h3>
        </div>
        <div className="divide-y divide-zinc-800/50">
          {sortedLogs.map((l) => (
            <button
              key={l.matchId}
              type="button"
              onClick={() => onOpenMatch(l.matchId)}
              className="w-full px-4 py-2 flex items-center justify-between gap-2 hover:bg-zinc-800/40 transition-colors text-left cursor-pointer"
            >
              <div className="min-w-0">
                <div className="text-xs font-medium text-zinc-100 truncate">
                  vs {l.opponent}
                </div>
                <div className="text-[10px] font-mono text-zinc-500">
                  {l.matchDate}
                  {l.week ? ` · ${l.week}.H` : ""} · {l.scoreLabel} ·{" "}
                  {l.pts}s / {l.blocks}b / {l.aces}a / {l.digs}d
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {l.limitedCoverage && (
                  <span className="text-[9px] font-bold px-1 py-0.2 rounded bg-amber-500/20 text-amber-300 border border-amber-500/35">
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
