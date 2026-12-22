"use client";

import { RatedPlayer } from "@/lib/types";
import { POSITION_LABELS } from "@/lib/positions";
import { getRatingBadgeClasses } from "@/lib/scoring";

interface BreakdownPanelProps {
  player: RatedPlayer;
  compact?: boolean;
}

function barColor(value: number): string {
  if (value >= 0.65) return "bg-emerald-400";
  if (value >= 0.15) return "bg-cyan-400";
  if (value >= -0.25) return "bg-amber-400";
  return "bg-rose-400";
}

function formatContribution(value: number): string {
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(2)}`;
}

export function BreakdownPanel({ player, compact = false }: BreakdownPanelProps) {
  const { breakdown, exactRating, finalRating, position } = player;

  return (
    <div
      className={`${
        compact ? "p-3" : "p-3.5"
      } rounded-xl bg-zinc-900/95 border border-zinc-700/80 shadow-2xl shadow-black/60 backdrop-blur-md text-xs space-y-3`}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-3 border-b border-zinc-800 pb-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-mono text-zinc-400">#{player.no}</span>
            <span className="font-semibold text-zinc-100 truncate">
              {player.name}
            </span>
          </div>
          <p className="text-[11px] text-zinc-400 mt-0.5">
            {POSITION_LABELS[position]} · {breakdown.effSets.toFixed(1)} etkin set ·{" "}
            {breakdown.totalActions} aksiyon
          </p>
        </div>
        <div
          className={`shrink-0 px-2.5 py-1 rounded-lg border font-mono font-bold text-xs ${getRatingBadgeClasses(
            finalRating
          )}`}
        >
          {finalRating} ({exactRating.toFixed(1)})
        </div>
      </div>

      {/* Horizontal bars */}
      <div className="space-y-2">
        {breakdown.items.map((item) => (
          <div key={item.key} className="grid grid-cols-[88px_1fr_48px] items-center gap-2">
            <span className="text-[11px] text-zinc-400 truncate">
              {item.label}
            </span>
            <div className="h-2 w-full rounded-full bg-zinc-800 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${barColor(
                  item.value
                )}`}
                style={{ width: `${item.normalized}%` }}
              />
            </div>
            <span
              className={`text-[11px] font-mono text-right ${
                item.value > 0.05
                  ? "text-emerald-300"
                  : item.value < -0.05
                    ? "text-rose-300"
                    : "text-zinc-500"
              }`}
            >
              {formatContribution(item.value)}
            </span>
          </div>
        ))}
      </div>

      {/* Quick stat summary */}
      <div className="grid grid-cols-3 gap-1.5 pt-2 border-t border-zinc-800 text-[10px]">
        <div className="rounded-md bg-zinc-950/70 px-2 py-1.5">
          <div className="text-zinc-500">Sayı / BP</div>
          <div className="font-mono text-zinc-200 font-medium">
            {player.pts} / {player.bp} (Bal {player.bal >= 0 ? `+${player.bal}` : player.bal})
          </div>
        </div>
        <div className="rounded-md bg-zinc-950/70 px-2 py-1.5">
          <div className="text-zinc-500">Hücum</div>
          <div className="font-mono text-zinc-200 font-medium">
            {player.spikePts}/{player.spikeSum} (%{player.spikeEffPct})
          </div>
        </div>
        <div className="rounded-md bg-zinc-950/70 px-2 py-1.5">
          <div className="text-zinc-500">Manşet</div>
          <div className="font-mono text-zinc-200 font-medium">
            {player.recSum > 0
              ? `%${player.posPct} (${player.recErr}h)`
              : "—"}
          </div>
        </div>
        <div className="rounded-md bg-zinc-950/70 px-2 py-1.5">
          <div className="text-zinc-500">Servis</div>
          <div className="font-mono text-zinc-200 font-medium">
            {player.ace} ace · {player.serveErr}h
          </div>
        </div>
        <div className="rounded-md bg-zinc-950/70 px-2 py-1.5">
          <div className="text-zinc-500">Blok</div>
          <div className="font-mono text-zinc-200 font-medium">
            {player.blockPts} sayı · {player.blockTouch} tms
          </div>
        </div>
        <div className="rounded-md bg-zinc-950/70 px-2 py-1.5">
          <div className="text-zinc-500">
            {player.dig !== undefined || player.assist !== undefined
              ? "Dig / Ast"
              : "Güven"}
          </div>
          <div className="font-mono text-zinc-200 font-medium">
            {player.dig !== undefined || player.assist !== undefined
              ? `${player.dig ?? 0} / ${player.assist ?? 0}`
              : `%${Math.round(breakdown.volumeConfidence * 100)}`}
          </div>
        </div>
      </div>
    </div>
  );
}
