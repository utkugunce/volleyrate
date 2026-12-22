"use client";

import { VBLineupRatedPlayer } from "@/lib/scoring-vblineup-v2";
import { getFmPosClasses, getFmRatingBadgeClasses } from "@/lib/ui-helpers";
import { Position } from "@/lib/types";

export interface CourtSlot {
  position: Position;
  player: VBLineupRatedPlayer | null;
  provisional: boolean;
  /** Optional explicit lookup keys for click navigation */
  teamName?: string;
  playerId?: string;
}

interface VolleyballCourtProps {
  slots: CourtSlot[];
  onSelectPlayer?: (slot: CourtSlot) => void;
  title?: string;
}

/**
 * Interactive 2D Volleyball Court displaying the Dream Team in accurate
 * front-row / back-row positional slots (OH, MB, OPP, S, L).
 */
export function VolleyballCourt({
  slots,
  onSelectPlayer,
  title = "Haftanın Rüya Takımı — Saha Dizilimi",
}: VolleyballCourtProps) {
  // Map slots cleanly into the 7 standard positions
  const byPos: Record<Position, CourtSlot[]> = {
    OH: [],
    MB: [],
    OPP: [],
    S: [],
    L: [],
  };
  for (const s of slots) {
    byPos[s.position].push(s);
  }

  // Visual coordinates (percentage-based over a clean 16:9 court container)
  const placed: Array<{ key: string; slot: CourtSlot | undefined; left: string; top: string }> = [
    // Front Row (near net at top ~22%)
    { key: "OH-1", slot: byPos.OH[0], left: "20%", top: "24%" },
    { key: "MB-1", slot: byPos.MB[0], left: "50%", top: "20%" },
    { key: "OPP", slot: byPos.OPP[0], left: "80%", top: "24%" },
    // Back Row
    { key: "OH-2", slot: byPos.OH[1], left: "22%", top: "68%" },
    { key: "L", slot: byPos.L[0], left: "50%", top: "78%" },
    { key: "S", slot: byPos.S[0], left: "78%", top: "68%" },
    // Second MB (middle-right/front rotation anchor)
    { key: "MB-2", slot: byPos.MB[1], left: "50%", top: "48%" },
  ];

  return (
    <section className="vr-panel rounded-xl overflow-hidden flex flex-col">
      <div className="px-3.5 py-2.5 border-b vr-divider flex items-center justify-between gap-2">
        <h3 className="text-xs font-bold tracking-tight">{title}</h3>
        <span className="text-[10px] vr-text-subtle">
          Tıklayarak profile git · Geçici rozetler korunur
        </span>
      </div>

      <div
        className="relative w-full h-[300px] sm:h-[320px] select-none overflow-hidden"
        style={{ backgroundColor: "var(--vr-court-bg)" }}
      >
        {/* Crisp SVG Volleyball Court Lines */}
        <svg
          viewBox="0 0 600 320"
          preserveAspectRatio="none"
          className="absolute inset-0 w-full h-full pointer-events-none"
          aria-hidden="true"
        >
          {/* Main playable half-court rectangle */}
          <rect
            x="36"
            y="22"
            width="528"
            height="276"
            rx="4"
            fill="var(--vr-court-fill)"
            stroke="var(--vr-court-line)"
            strokeWidth="2"
          />
          {/* Net line at top */}
          <line
            x1="18"
            y1="22"
            x2="582"
            y2="22"
            stroke="var(--vr-accent)"
            strokeWidth="4"
          />
          {/* 3-meter attack line */}
          <line
            x1="36"
            y1="118"
            x2="564"
            y2="118"
            stroke="var(--vr-court-line)"
            strokeWidth="1.5"
            strokeDasharray="6 6"
          />
          {/* Subtle zone guides */}
          <line
            x1="212"
            y1="22"
            x2="212"
            y2="298"
            stroke="var(--vr-court-line)"
            strokeWidth="0.75"
            strokeOpacity="0.28"
          />
          <line
            x1="388"
            y1="22"
            x2="388"
            y2="298"
            stroke="var(--vr-court-line)"
            strokeWidth="0.75"
            strokeOpacity="0.28"
          />
          <text
            x="300"
            y="14"
            textAnchor="middle"
            className="text-[9px] font-mono uppercase tracking-widest"
            fill="var(--vr-text-subtle)"
          >
            File (Net)
          </text>
        </svg>

        {/* Positioned Player Cards */}
        {placed.map(({ key, slot, left, top }) => {
          if (!slot || !slot.player) {
            return (
              <div
                key={key}
                style={{ left, top }}
                className="absolute -translate-x-1/2 -translate-y-1/2 w-[100px] sm:w-[120px] rounded-lg border border-dashed vr-divider bg-black/20 px-2 py-2 text-center text-[10px] vr-text-subtle"
              >
                —
              </div>
            );
          }

          const rawName = slot.player.name.replace(/\s*\([^)]*\)\s*$/, "");
          const clubMatch = slot.player.name.match(/\(([^)]+)\)$/);
          const clubLabel = slot.teamName ?? (clubMatch ? clubMatch[1] : "");

          return (
            <button
              key={key}
              type="button"
              onClick={() => onSelectPlayer?.(slot)}
              className="absolute -translate-x-1/2 -translate-y-1/2 w-[106px] sm:w-[128px] vr-panel rounded-lg px-2 py-1.5 shadow-sm hover:border-[var(--vr-accent)] hover:-translate-y-[54%] transition-all duration-150 cursor-pointer text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vr-accent)]"
              style={{ left, top }}
            >
              <div className="flex items-center justify-between gap-1 mb-0.5">
                <span
                  className={`px-1 py-0.2 rounded text-[8px] font-mono font-bold border ${getFmPosClasses(
                    slot.position
                  )}`}
                >
                  {slot.position}
                </span>
                <span
                  className={`px-1.5 py-0.2 rounded font-mono text-[10px] font-bold border tabular-nums ${getFmRatingBadgeClasses(
                    slot.player.exactRating
                  )}`}
                >
                  {slot.player.exactRating.toFixed(2)}
                </span>
              </div>
              <div className="text-[10px] sm:text-[11px] font-bold truncate leading-tight">
                {rawName}
              </div>
              <div className="flex items-center justify-between gap-1 mt-0.5">
                <span className="text-[8px] sm:text-[9px] vr-text-subtle truncate">
                  {clubLabel}
                </span>
                {slot.provisional && (
                  <span className="text-[7px] font-bold px-1 rounded bg-amber-500/20 text-amber-500 dark:text-amber-300 border border-amber-500/35 shrink-0">
                    Geçici
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
