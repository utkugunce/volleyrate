"use client";

import { useState } from "react";
import { Check, ClipboardCopy, Crown } from "lucide-react";
import { SeasonPlayerStats } from "@/lib/season";
import {
  getPositionBadgeClasses,
  getRatingBadgeClasses,
} from "@/lib/scoring";
import { Position } from "@/lib/types";

interface DreamTeamCardProps {
  players: SeasonPlayerStats[];
  title: string;
}

interface LineupSlot {
  label: string;
  position: Position;
  player: SeasonPlayerStats | null;
}

export function DreamTeamCard({ players, title }: DreamTeamCardProps) {
  const [copied, setCopied] = useState(false);

  const pickBest = (pos: Position, count: number): SeasonPlayerStats[] =>
    players
      .filter((p) => p.position === pos)
      .sort((a, b) => b.avgRating - a.avgRating)
      .slice(0, count);

  const setter = pickBest("S", 1)[0] ?? null;
  const opp = pickBest("OPP", 1)[0] ?? null;
  const ohs = pickBest("OH", 2);
  const mbs = pickBest("MB", 2);
  const libero = pickBest("L", 1)[0] ?? null;

  const slots: LineupSlot[] = [
    { label: "Pasör", position: "S", player: setter },
    { label: "Pasör Çaprazı", position: "OPP", player: opp },
    { label: "Smaçör", position: "OH", player: ohs[0] ?? null },
    { label: "Smaçör", position: "OH", player: ohs[1] ?? null },
    { label: "Orta Oyuncu", position: "MB", player: mbs[0] ?? null },
    { label: "Orta Oyuncu", position: "MB", player: mbs[1] ?? null },
    { label: "Libero", position: "L", player: libero },
  ];

  const filled = slots.filter((s) => s.player !== null);
  if (filled.length < 3) return null;

  const avgLineup =
    filled.reduce((acc, s) => acc + (s.player?.avgRating ?? 0), 0) /
    filled.length;

  const handleCopy = async () => {
    const lines = [
      `🏆 ${title} (Ort. ${avgLineup.toFixed(1)})`,
      ...filled.map(
        (s) =>
          `${s.position} - ${s.player!.name} (${s.player!.team}) — ${s.player!.avgRating.toFixed(1)}`
      ),
    ];
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  return (
    <section className="rounded-2xl bg-gradient-to-br from-emerald-950/35 via-zinc-900/80 to-cyan-950/30 border border-emerald-500/25 p-4 sm:p-5 space-y-4 shadow-xl shadow-black/25">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-amber-500/15 text-amber-300 border border-amber-500/30">
            <Crown className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-zinc-100">{title}</h3>
            <p className="text-[11px] text-zinc-400">
              Pozisyonlarına göre en yüksek puanlı 7&apos;li · Ort.{" "}
              <span className="font-mono text-emerald-300 font-semibold">
                {avgLineup.toFixed(1)}
              </span>
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-zinc-900/90 hover:bg-zinc-800 text-zinc-200 border border-zinc-700/80 transition-colors cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-400" />
              <span className="text-emerald-300">Kopyalandı</span>
            </>
          ) : (
            <>
              <ClipboardCopy className="w-3.5 h-3.5 text-zinc-400" />
              7&apos;liyi Kopyala
            </>
          )}
        </button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-2.5">
        {slots.map((slot, idx) => (
          <div
            key={`${slot.position}-${idx}`}
            className={`rounded-xl border p-3 flex flex-col justify-between gap-2 min-h-[104px] ${
              slot.player
                ? "bg-zinc-950/70 border-zinc-800 hover:border-emerald-500/35 transition-colors"
                : "bg-zinc-950/30 border-dashed border-zinc-800/70 opacity-50"
            }`}
          >
            <div className="flex items-center justify-between gap-1.5">
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold border ${getPositionBadgeClasses(
                  slot.position
                )}`}
              >
                {slot.position}
              </span>
              {slot.player && (
                <span
                  className={`px-1.5 py-0.5 rounded-md border font-mono text-[11px] font-bold ${getRatingBadgeClasses(
                    slot.player.avgRatingRounded
                  )}`}
                >
                  {slot.player.avgRating.toFixed(1)}
                </span>
              )}
            </div>

            {slot.player ? (
              <div className="min-w-0">
                <div className="text-xs font-semibold text-zinc-100 leading-tight line-clamp-2">
                  {slot.player.name}
                </div>
                <div className="text-[10px] text-zinc-400 truncate mt-0.5">
                  {slot.player.team}
                </div>
              </div>
            ) : (
              <div className="text-[10px] text-zinc-600">{slot.label} yok</div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
