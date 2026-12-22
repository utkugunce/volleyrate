"use client";

import { useState, useRef, useEffect } from "react";
import { Check, ClipboardCopy, ChevronDown, Info } from "lucide-react";
import { Position, RatedPlayer } from "@/lib/types";
import { getPositionBadgeClasses, getRatingBadgeClasses } from "@/lib/scoring";
import { POSITION_LABELS } from "@/lib/positions";
import { BreakdownPanel } from "./BreakdownPanel";

interface TeamCardProps {
  teamName: string;
  setsWon?: number;
  players: RatedPlayer[];
  sortByRating: boolean;
  showInactive: boolean;
  onCyclePosition: (playerId: string) => void;
  onQuickPaste?: (rawText: string) => boolean;
}

function getSummaryText(player: RatedPlayer): { primary: string; secondary: string } {
  if (player.position === "L") {
    return {
      primary: player.recSum > 0 ? `%${player.posPct} Manşet` : "—",
      secondary:
        player.recSum > 0
          ? `${player.recSum} top · %${player.perfPct} mük.${player.dig !== undefined ? ` · ${player.dig} dig` : ""}`
          : "Veri yok",
    };
  }
  if (player.position === "S") {
    return {
      primary: `${player.pts} sayı`,
      secondary:
        player.assist !== undefined
          ? `${player.assist} ast · ${player.blockPts} blk · ${player.ace} ace`
          : `${player.blockPts} blk · ${player.ace} ace · ${player.serveSum} srv`,
    };
  }
  return {
    primary: `${player.pts} sayı`,
    secondary:
      player.spikeSum > 0
        ? `Eff %${player.spikeEffPct} · ${player.spikePts}/${player.spikeSum}${player.position === "OH" && player.recSum > 0 ? ` · M %${player.posPct}` : ""}`
        : `${player.blockPts} blk · ${player.ace} ace`,
  };
}

export function TeamCard({
  teamName,
  setsWon,
  players,
  sortByRating,
  showInactive,
  onCyclePosition,
  onQuickPaste,
}: TeamCardProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [copyMenuOpen, setCopyMenuOpen] = useState(false);
  const [copiedMode, setCopiedMode] = useState<"plain" | "md" | null>(null);
  const [pasteBoxOpen, setPasteBoxOpen] = useState(false);
  const [quickPasteText, setQuickPasteText] = useState("");
  const [quickPasteErr, setQuickPasteErr] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setCopyMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const visiblePlayers = players
    .filter((p) => showInactive || p.isActive)
    .sort((a, b) => {
      if (sortByRating) {
        if (b.finalRating !== a.finalRating) return b.finalRating - a.finalRating;
        if (b.exactRating !== a.exactRating) return b.exactRating - a.exactRating;
      }
      return a.no - b.no;
    });

  const inactiveCount = players.filter((p) => !p.isActive).length;
  const activeCount = players.filter((p) => p.isActive).length;

  const avgRating =
    activeCount > 0
      ? players
          .filter((p) => p.isActive)
          .reduce((acc, p) => acc + p.exactRating, 0) / activeCount
      : 0;

  const handleCopy = async (mode: "plain" | "md") => {
    let text = "";
    if (mode === "plain") {
      text = [
        `${teamName}${setsWon !== undefined ? ` (${setsWon})` : ""}`,
        ...visiblePlayers.map((p) => `${p.no} - ${p.name} - ${p.finalRating}`),
      ].join("\n");
    } else {
      text = [
        `### ${teamName}${setsWon !== undefined ? ` (${setsWon})` : ""}`,
        `| No | Oyuncu | Poz. | Puan |`,
        `| ---: | :--- | :---: | :---: |`,
        ...visiblePlayers.map(
          (p) => `| ${p.no} | ${p.name} | ${p.position} | **${p.finalRating}** |`
        ),
      ].join("\n");
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMode(mode);
      setCopyMenuOpen(false);
      setTimeout(() => setCopiedMode(null), 2000);
    } catch {
      // Clipboard fallback ignored
    }
  };

  return (
    <section className="rounded-2xl bg-zinc-900/70 border border-zinc-800/90 overflow-visible shadow-xl shadow-black/25 flex flex-col">
      {/* Card Header */}
      <div className="px-4 py-3.5 border-b border-zinc-800/90 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <h2 className="text-base font-bold text-zinc-100 truncate">
              {teamName}
            </h2>
            {setsWon !== undefined && (
              <span className="px-2 py-0.5 rounded-md bg-zinc-800 text-zinc-200 font-mono text-xs font-bold border border-zinc-700">
                {setsWon}
              </span>
            )}
          </div>
          <p className="text-[11px] text-zinc-400 mt-0.5">
            {activeCount} aktif oyuncu
            {inactiveCount > 0 && !showInactive
              ? ` · ${inactiveCount} süre almayan gizli`
              : ""}
            {activeCount > 0 ? ` · Ort. ${avgRating.toFixed(1)}` : ""}
          </p>
        </div>

        {/* Copy List Dropdown */}
        <div className="relative shrink-0" ref={menuRef}>
          <button
            onClick={() => setCopyMenuOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-zinc-800/90 hover:bg-zinc-700 text-zinc-200 border border-zinc-700/80 transition-colors cursor-pointer"
          >
            {copiedMode ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                <span className="text-emerald-300">Kopyalandı</span>
              </>
            ) : (
              <>
                <ClipboardCopy className="w-3.5 h-3.5 text-zinc-400" />
                <span>Listeyi Kopyala</span>
                <ChevronDown className="w-3 h-3 text-zinc-400" />
              </>
            )}
          </button>

          {copyMenuOpen && (
            <div className="absolute right-0 mt-1.5 w-48 rounded-xl bg-zinc-900 border border-zinc-700 shadow-2xl shadow-black/60 py-1 z-30">
              <button
                onClick={() => handleCopy("plain")}
                className="w-full text-left px-3 py-2 text-xs text-zinc-200 hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                <div className="font-medium">Düz Metin</div>
                <div className="text-[10px] text-zinc-400 font-mono">
                  No - Oyuncu - Puan
                </div>
              </button>
              <button
                onClick={() => handleCopy("md")}
                className="w-full text-left px-3 py-2 text-xs text-zinc-200 hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                <div className="font-medium">Markdown Tablo</div>
                <div className="text-[10px] text-zinc-400 font-mono">
                  | No | Oyuncu | Poz. | Puan |
                </div>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-zinc-800/80 text-[11px] uppercase tracking-wider text-zinc-500">
              <th className="py-2.5 pl-4 pr-2 w-12 font-medium">No</th>
              <th className="py-2.5 px-2 font-medium">Oyuncu</th>
              <th className="py-2.5 px-2 w-16 text-center font-medium">Poz.</th>
              <th className="py-2.5 px-2 font-medium">Özet</th>
              <th className="py-2.5 pl-2 pr-4 w-16 text-right font-medium">Puan</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/50">
            {visiblePlayers.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-8 px-4 text-center">
                  <div className="space-y-3 max-w-sm mx-auto">
                    <p className="text-xs text-zinc-400">
                      <strong className="text-zinc-200">{teamName}</strong>{" "}
                      verisi henüz yüklenmedi.
                    </p>
                    {onQuickPaste && !pasteBoxOpen && (
                      <div className="flex items-center justify-center gap-2 flex-wrap">
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const clip = await navigator.clipboard.readText();
                              if (clip && onQuickPaste(clip)) {
                                setQuickPasteErr(false);
                                return;
                              }
                            } catch {
                              // Fallback to manual paste box
                            }
                            setPasteBoxOpen(true);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 text-xs font-semibold border border-emerald-500/35 transition-colors cursor-pointer"
                        >
                          Panodan Yapıştır
                        </button>
                        <button
                          type="button"
                          onClick={() => setPasteBoxOpen(true)}
                          className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs border border-zinc-700 transition-colors cursor-pointer"
                        >
                          Tablo Kutusu Aç
                        </button>
                      </div>
                    )}
                    {onQuickPaste && pasteBoxOpen && (
                      <div className="space-y-2 text-left">
                        <textarea
                          rows={4}
                          value={quickPasteText}
                          onChange={(e) => {
                            setQuickPasteText(e.target.value);
                            setQuickPasteErr(false);
                          }}
                          placeholder={`${teamName} tablosunu buraya yapıştırın (Ctrl+V)...`}
                          className="w-full px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-700 text-xs font-mono text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                        />
                        {quickPasteErr && (
                          <p className="text-[11px] text-rose-300">
                            Geçerli oyuncu satırı algılanamadı.
                          </p>
                        )}
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setPasteBoxOpen(false)}
                            className="px-2.5 py-1 rounded-md text-[11px] text-zinc-400 hover:text-zinc-200 cursor-pointer"
                          >
                            İptal
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const ok = onQuickPaste(quickPasteText);
                              if (ok) {
                                setQuickPasteText("");
                                setPasteBoxOpen(false);
                                setQuickPasteErr(false);
                              } else {
                                setQuickPasteErr(true);
                              }
                            }}
                            className="px-3 py-1 rounded-md bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-[11px] font-semibold cursor-pointer"
                          >
                            Ekle &amp; Puanla
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </td>
              </tr>
            ) : (
              visiblePlayers.map((player) => {
                const summary = getSummaryText(player);
                const isSelected = selectedId === player.id;
                const isHovered = hoveredId === player.id;

                return (
                  <tr
                    key={player.id}
                    className={`group transition-colors ${
                      !player.isActive
                        ? "opacity-50"
                        : isSelected
                          ? "bg-zinc-800/70"
                          : "hover:bg-zinc-800/40"
                    }`}
                  >
                    <td className="py-2.5 pl-4 pr-2 font-mono text-xs text-zinc-400">
                      {player.no}
                    </td>

                    <td
                      className="py-2.5 px-2 cursor-pointer"
                      onClick={() =>
                        setSelectedId((prev) =>
                          prev === player.id ? null : player.id
                        )
                      }
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-sm font-medium text-zinc-100 truncate">
                          {player.name}
                        </span>
                        {player.isLibero && (
                          <span className="text-[9px] font-bold px-1 py-0.2 rounded bg-fuchsia-500/20 text-fuchsia-300 border border-fuchsia-500/30 shrink-0">
                            L
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1 mt-0.5">
                        {player.sets.map((s, idx) =>
                          s ? (
                            <span
                              key={idx}
                              className="text-[9px] font-mono px-1 rounded bg-zinc-800/90 text-zinc-400 border border-zinc-700/60"
                              title={`Set ${idx + 1}: ${s === "*" ? "Sonradan girdi" : `İlk 6 (Rotasyon ${s})`}`}
                            >
                              {s}
                            </span>
                          ) : (
                            <span
                              key={idx}
                              className="text-[9px] font-mono px-1 rounded bg-zinc-950/60 text-zinc-700"
                            >
                              ·
                            </span>
                          )
                        )}
                      </div>
                    </td>

                    <td className="py-2.5 px-2 text-center">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onCyclePosition(player.id);
                        }}
                        title={`${POSITION_LABELS[player.position]} — değiştirmek için tıklayın (OH → OPP → MB → S → L)`}
                        className={`inline-flex items-center justify-center min-w-[42px] px-1.5 py-1 rounded-md text-[11px] font-mono font-bold border transition-all cursor-pointer ${getPositionBadgeClasses(
                          player.position as Position
                        )} ${player.isManualPosition ? "ring-1 ring-white/40" : ""}`}
                      >
                        {player.position}
                      </button>
                    </td>

                    <td
                      className="py-2.5 px-2 cursor-pointer"
                      onClick={() =>
                        setSelectedId((prev) =>
                          prev === player.id ? null : player.id
                        )
                      }
                    >
                      <div className="text-xs font-medium text-zinc-200 leading-tight">
                        {summary.primary}
                      </div>
                      <div className="text-[11px] text-zinc-400 font-mono leading-tight mt-0.5">
                        {summary.secondary}
                      </div>
                    </td>

                    <td className="py-2.5 pl-2 pr-4 text-right relative">
                      <div
                        className="inline-block relative"
                        onMouseEnter={() => setHoveredId(player.id)}
                        onMouseLeave={() => setHoveredId(null)}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedId((prev) =>
                              prev === player.id ? null : player.id
                            )
                          }
                          className={`w-9 h-9 rounded-xl border font-mono text-sm font-bold inline-flex items-center justify-center transition-transform hover:scale-105 cursor-pointer ${getRatingBadgeClasses(
                            player.finalRating
                          )}`}
                          aria-label={`${player.name} puan detayı`}
                        >
                          {player.finalRating}
                        </button>

                        {/* Hover popover (desktop) */}
                        {isHovered && !isSelected && (
                          <div className="hidden lg:block absolute right-0 bottom-full mb-2 w-72 z-40 pointer-events-none">
                            <BreakdownPanel player={player} compact />
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Click-expanded breakdown panel inside card */}
      {selectedId && (() => {
        const selectedPlayer = players.find((p) => p.id === selectedId);
        if (!selectedPlayer) return null;
        return (
          <div className="p-3 border-t border-zinc-800 bg-zinc-950/60">
            <div className="flex items-center justify-between mb-2 px-1">
              <span className="inline-flex items-center gap-1.5 text-[11px] text-zinc-400">
                <Info className="w-3.5 h-3.5 text-emerald-400" />
                Seçili oyuncu alt kırılımı (kapatmak için satıra tekrar tıklayın)
              </span>
              <button
                onClick={() => setSelectedId(null)}
                className="text-[11px] text-zinc-400 hover:text-zinc-200 cursor-pointer"
              >
                Kapat
              </button>
            </div>
            <BreakdownPanel player={selectedPlayer} />
          </div>
        );
      })()}
    </section>
  );
}
