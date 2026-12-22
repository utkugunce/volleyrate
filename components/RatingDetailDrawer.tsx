"use client";

import { useEffect } from "react";
import { AlertCircle, ChevronRight, X } from "lucide-react";
import {
  VBLINEUP_ALL_SKILLS,
  VBLineupRatedPlayer,
  VBLineupSkillKey,
} from "@/lib/scoring-vblineup-v2";
import { UnifiedRatedPlayer } from "@/lib/rating-router";
import {
  getPositionBadgeClasses,
  getRatingBadgeClasses,
} from "@/lib/scoring";
import { VBLineupNormalizedPlayer } from "@/lib/vblineup-adapter";

const SKILL_LABELS: Record<VBLineupSkillKey, string> = {
  attack: "Hücum",
  reception: "Manşet",
  serve: "Servis",
  block: "Blok",
  dig: "Dig",
};

interface RatingDetailDrawerProps {
  open: boolean;
  onClose: () => void;
  player: UnifiedRatedPlayer | VBLineupRatedPlayer | null;
  rawPlayer: VBLineupNormalizedPlayer | null;
  teamName: string;
  matchTitle: string;
  matchDate: string;
  onOpenProfile?: (teamName: string, playerId: string) => void;
}

export function RatingDetailDrawer({
  open,
  onClose,
  player,
  rawPlayer,
  teamName,
  matchTitle,
  matchDate,
  onOpenProfile,
}: RatingDetailDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open || !player) return null;

  const maxAbsContribution = Math.max(
    0.5,
    ...VBLINEUP_ALL_SKILLS.map((k) => Math.abs(player.skills[k].contribution))
  );

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end items-end sm:items-stretch"
      role="dialog"
      aria-modal="true"
      aria-label={`${player.name} puan dökümü`}
    >
      {/* Backdrop */}
      <button
        type="button"
        aria-label="Çekmeceyi kapat"
        onClick={onClose}
        className="fixed inset-0 bg-black/65 backdrop-blur-[2px] cursor-pointer"
      />

      {/* Panel: Bottom Sheet on mobile, Slide-over Drawer on desktop */}
      <div className="relative z-10 w-full max-w-full sm:max-w-md max-h-[88vh] sm:max-h-full bg-zinc-950 border-t sm:border-t-0 sm:border-l border-zinc-800 rounded-t-2xl sm:rounded-none shadow-2xl flex flex-col overflow-hidden">
        {/* Mobile grab handle */}
        <div className="sm:hidden flex justify-center pt-2 pb-1">
          <span className="w-10 h-1 rounded-full bg-zinc-700" />
        </div>

        {/* Header */}
        <div className="px-4 py-3 border-b border-zinc-800 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              {player.jerseyNumber > 0 && (
                <span className="text-[11px] font-mono text-zinc-500">
                  #{player.jerseyNumber}
                </span>
              )}
              <h3 className="text-sm font-bold text-white truncate">
                {player.name}
              </h3>
              {player.position && (
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold border ${getPositionBadgeClasses(
                    player.position
                  )}`}
                >
                  {player.position}
                </span>
              )}
              {player.limitedCoverage && (
                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/35">
                  Geçici
                </span>
              )}
            </div>
            <p className="text-[11px] text-zinc-400 mt-0.5 truncate">
              {teamName} · {matchDate}
            </p>
            <p className="text-[10px] text-zinc-500 truncate">{matchTitle}</p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="p-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-100 border border-zinc-800 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
          {/* Rating Hero */}
          <div className="rounded-xl bg-zinc-900/75 border border-zinc-800 p-3.5 flex items-center justify-between gap-3">
            <div className="space-y-1">
              <span className="text-[10px] uppercase tracking-wider text-zinc-500 block">
                Maç Puanı (v2)
              </span>
              <div className="flex items-center gap-2 font-mono text-[11px] text-zinc-300">
                <span>{player.setsPlayed ?? 0} set</span>
                <span className="text-zinc-600">·</span>
                <span>Kapsam %{Math.round(player.coverage * 100)}</span>
                <span className="text-zinc-600">·</span>
                <span>Güven {player.confidence.toFixed(2)}</span>
              </div>
            </div>
            <div
              className={`px-3.5 py-2 rounded-xl border font-mono text-2xl font-bold leading-none ${getRatingBadgeClasses(
                player.displayRating
              )}`}
            >
              {player.exactRating.toFixed(2)}
            </div>
          </div>

          {/* Provisional reasons */}
          {player.limitedCoverage && player.provisionalReasons.length > 0 && (
            <div className="rounded-lg bg-amber-500/10 border border-amber-500/25 px-3 py-2 flex items-start gap-2 text-[11px] text-amber-200">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-400" />
              <span>
                <strong>Sınırlı kapsam / Geçici:</strong>{" "}
                {player.provisionalReasons.join(" · ")}
              </span>
            </div>
          )}

          {/* Raw Box-score Stat Chips */}
          {rawPlayer && (
            <div className="grid grid-cols-4 gap-1.5 font-mono text-center">
              <div className="rounded-lg bg-zinc-900/70 border border-zinc-800 py-2 px-1">
                <div className="text-[9px] uppercase text-zinc-500">Sayı</div>
                <div className="text-xs font-bold text-zinc-100 mt-0.5">
                  {rawPlayer.points ?? "—"}
                </div>
              </div>
              <div className="rounded-lg bg-zinc-900/70 border border-zinc-800 py-2 px-1">
                <div className="text-[9px] uppercase text-zinc-500">Blok</div>
                <div className="text-xs font-bold text-zinc-100 mt-0.5">
                  {rawPlayer.blockPoints ?? "—"}
                </div>
              </div>
              <div className="rounded-lg bg-zinc-900/70 border border-zinc-800 py-2 px-1">
                <div className="text-[9px] uppercase text-zinc-500">Ace</div>
                <div className="text-xs font-bold text-zinc-100 mt-0.5">
                  {rawPlayer.aces ?? "—"}
                </div>
              </div>
              <div className="rounded-lg bg-zinc-900/70 border border-zinc-800 py-2 px-1">
                <div className="text-[9px] uppercase text-zinc-500">Dig</div>
                <div className="text-xs font-bold text-zinc-100 mt-0.5">
                  {rawPlayer.digs ?? "—"}
                </div>
              </div>
            </div>
          )}

          {/* Separate Setting Breakdown when Setter v1 enrichment is active */}
          {"setterV1" in player && player.setterV1 && (
            <section className="rounded-lg bg-blue-500/10 border border-blue-500/30 p-3 space-y-2 text-[11px]">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-blue-300">
                  Pas Katkısı (Setter v1 · λ=0.50 Dondurulmuş)
                </span>
                <span className="text-[9px] font-mono text-zinc-400">
                  {player.setterV1.sufficientCoverage
                    ? "Yeterli kapsam"
                    : "Geçici"}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 font-mono text-[10px]">
                <div className="rounded bg-zinc-950/60 border border-zinc-800 px-2 py-1.5">
                  <div className="text-zinc-500">Asist Verimliliği (%45)</div>
                  <div className="text-zinc-100 font-bold">
                    {player.setterV1.rawSetting.assistPct !== null
                      ? `%${player.setterV1.rawSetting.assistPct.toFixed(1)}`
                      : "eksik"}{" "}
                    <span className="text-emerald-300">
                      ({player.setterV1.breakdown.assistEffContrib >= 0 ? "+" : ""}
                      {player.setterV1.breakdown.assistEffContrib.toFixed(2)})
                    </span>
                  </div>
                </div>
                <div className="rounded bg-zinc-950/60 border border-zinc-800 px-2 py-1.5">
                  <div className="text-zinc-500">Pas Hatası / Set (%20)</div>
                  <div className="text-zinc-100 font-bold">
                    {player.setterV1.rawSetting.settingErrors !== null
                      ? player.setterV1.rawSetting.settingErrors
                      : "eksik"}{" "}
                    <span className="text-cyan-300">
                      ({player.setterV1.breakdown.settingErrContrib >= 0 ? "+" : ""}
                      {player.setterV1.breakdown.settingErrContrib.toFixed(2)})
                    </span>
                  </div>
                </div>
              </div>
              {(player.setterV1.missingSkills.length > 0 ||
                player.setterV1.lowExposure) && (
                <div className="flex items-center gap-1.5 flex-wrap text-[9px] font-mono">
                  {player.setterV1.missingSkills.length > 0 && (
                    <span className="px-1.5 py-0.5 rounded bg-zinc-900 text-zinc-300 border border-zinc-700">
                      eksik: {player.setterV1.missingSkills.join(", ")}
                    </span>
                  )}
                  {player.setterV1.lowExposure && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                      düşük süre (&lt;3 set)
                    </span>
                  )}
                </div>
              )}
            </section>
          )}

          {/* 5-Skill Contribution Breakdown */}
          <section className="space-y-2.5">
            <h4 className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
              Beceri Katkıları (z &amp; ağırlıklı etki)
            </h4>
            <div className="space-y-2">
              {VBLINEUP_ALL_SKILLS.map((k) => {
                const s = player.skills[k];
                const barWidthPct = Math.min(
                  100,
                  (Math.abs(s.contribution) / maxAbsContribution) * 100
                );
                const isPos = s.contribution > 0.02;
                const isNeg = s.contribution < -0.02;

                return (
                  <div
                    key={k}
                    className="rounded-lg bg-zinc-900/60 border border-zinc-800/80 p-2.5 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-zinc-200">
                        {SKILL_LABELS[k]}
                      </span>
                      <span className="font-mono text-[10px] text-zinc-400">
                        {s.observed
                          ? s.neutralized
                            ? "nötr (0 deneme)"
                            : `${s.rawValue !== null ? s.rawValue.toFixed(1) : "—"} · ${s.perSet?.toFixed(2)}/set`
                          : "eksik veri"}
                      </span>
                      <span
                        className={`font-mono text-[11px] font-bold shrink-0 ${
                          isPos
                            ? "text-emerald-300"
                            : isNeg
                              ? "text-rose-300"
                              : "text-zinc-500"
                        }`}
                      >
                        {s.contribution >= 0 ? "+" : ""}
                        {s.contribution.toFixed(2)}
                      </span>
                    </div>

                    {/* Centered Diverging Bar */}
                    <div className="grid grid-cols-2 h-1.5 rounded-full bg-zinc-950 overflow-hidden">
                      <div className="flex justify-end border-r border-zinc-800">
                        {isNeg && (
                          <div
                            className="h-full bg-rose-500/80 rounded-l-full"
                            style={{ width: `${barWidthPct}%` }}
                          />
                        )}
                      </div>
                      <div className="flex justify-start">
                        {isPos && (
                          <div
                            className="h-full bg-emerald-400/85 rounded-r-full"
                            style={{ width: `${barWidthPct}%` }}
                          />
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-[9px] font-mono text-zinc-500">
                      <span>z = {s.zClipped.toFixed(2)}</span>
                      <span>
                        ağırlık %{Math.round(s.weight * 100)}
                        {k === "attack" &&
                        s.derivation === "interval_estimate" &&
                        s.uncertaintyRange
                          ? ` · aralık [${s.uncertaintyRange[0]}, ${s.uncertaintyRange[1]}]`
                          : ""}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Version & Metadata Footer */}
          <div className="rounded-lg bg-zinc-900/40 border border-zinc-800/70 px-3 py-2 text-[10px] font-mono text-zinc-500 space-y-0.5">
            <div>Motor: {player.engineVersion}</div>
            <div>Baseline: {player.baselineVersion}</div>
            <div>
              rawZ: {player.rawZ.toFixed(3)} · calZ:{" "}
              {player.calibratedZ.toFixed(3)}
            </div>
          </div>
        </div>

        {/* Footer CTA */}
        {onOpenProfile && (
          <div className="px-4 py-3 border-t border-zinc-800 bg-zinc-950">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenProfile(teamName, player.playerId);
              }}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 text-xs font-bold border border-emerald-500/35 transition-colors cursor-pointer"
            >
              Oyuncu Profilini ve Formunu Gör
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
