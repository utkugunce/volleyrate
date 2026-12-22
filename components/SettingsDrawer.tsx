"use client";

import { RotateCcw, SlidersHorizontal, X } from "lucide-react";
import { Position, PositionWeights, ScoringConfig } from "@/lib/types";
import { POSITION_LABELS } from "@/lib/positions";

interface SettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  config: ScoringConfig;
  onChange: (next: ScoringConfig) => void;
  onReset: () => void;
}

interface SliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
}

function SliderRow({ label, value, min, max, step, onChange }: SliderRowProps) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="text-zinc-400">{label}</span>
        <span className="font-mono text-zinc-200">{value.toFixed(2)}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="w-full h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-emerald-500"
      />
    </div>
  );
}

export function SettingsDrawer({
  open,
  onClose,
  config,
  onChange,
  onReset,
}: SettingsDrawerProps) {
  if (!open) return null;

  const updateWeight = <P extends Position>(
    pos: P,
    key: keyof PositionWeights[P],
    val: number
  ) => {
    onChange({
      ...config,
      profile: "custom",
      weights: {
        ...config.weights,
        [pos]: {
          ...config.weights[pos],
          [key]: val,
        },
      },
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/70 backdrop-blur-xs"
        onClick={onClose}
      />

      {/* Panel */}
      <aside className="relative z-10 w-full max-w-md h-full bg-zinc-950 border-l border-zinc-800 flex flex-col shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-emerald-500/15 text-emerald-400">
              <SlidersHorizontal className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">
                Katsayı Ayarları
              </h2>
              <p className="text-[11px] text-zinc-400">
                Değişiklikler localStorage&apos;a otomatik kaydedilir
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900 transition-colors cursor-pointer"
            aria-label="Kapat"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-6">
          {/* Slope / Difficulty */}
          <section className="rounded-xl bg-zinc-900/70 border border-zinc-800 p-4 space-y-3">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
                10 Puan Zorluğu (S-Eğrisi Eğimi)
              </h3>
              <p className="text-[11px] text-zinc-400 mt-1">
                Düşük değerler 10 puanı zorlaştırır, yüksek değerler uç puanları
                daha hızlı ayırır. Varsayılan: <code className="text-zinc-200">0.45</code>
              </p>
            </div>
            <SliderRow
              label="slope (tanh eğimi)"
              value={config.slope}
              min={0.2}
              max={0.85}
              step={0.01}
              onChange={(v) =>
                onChange({ ...config, profile: "custom", slope: v })
              }
            />
          </section>

          {/* OH */}
          <section className="space-y-3 rounded-xl bg-zinc-900/50 border border-zinc-800/80 p-4">
            <h3 className="text-xs font-semibold text-sky-300">
              OH — {POSITION_LABELS.OH}
            </h3>
            <div className="space-y-2.5">
              <SliderRow
                label="Hücum Verimliliği (attackImpact)"
                value={config.weights.OH.attackImpact}
                min={0}
                max={1.5}
                step={0.05}
                onChange={(v) => updateWeight("OH", "attackImpact", v)}
              />
              <SliderRow
                label="Skor Hacmi (scoringVolume)"
                value={config.weights.OH.scoringVolume}
                min={0}
                max={1.5}
                step={0.05}
                onChange={(v) => updateWeight("OH", "scoringVolume", v)}
              />
              <SliderRow
                label="Manşet (receptionImpact)"
                value={config.weights.OH.receptionImpact}
                min={0}
                max={1.5}
                step={0.05}
                onChange={(v) => updateWeight("OH", "receptionImpact", v)}
              />
              <SliderRow
                label="Blok (blockScore)"
                value={config.weights.OH.blockScore}
                min={0}
                max={1.5}
                step={0.05}
                onChange={(v) => updateWeight("OH", "blockScore", v)}
              />
              <SliderRow
                label="Servis (serveScore)"
                value={config.weights.OH.serveScore}
                min={0}
                max={1.5}
                step={0.05}
                onChange={(v) => updateWeight("OH", "serveScore", v)}
              />
              <SliderRow
                label="BP & Denge (bpBalScore)"
                value={config.weights.OH.bpBalScore}
                min={0}
                max={1.5}
                step={0.05}
                onChange={(v) => updateWeight("OH", "bpBalScore", v)}
              />
            </div>
          </section>

          {/* OPP */}
          <section className="space-y-3 rounded-xl bg-zinc-900/50 border border-zinc-800/80 p-4">
            <h3 className="text-xs font-semibold text-violet-300">
              OPP — {POSITION_LABELS.OPP}
            </h3>
            <div className="space-y-2.5">
              <SliderRow
                label="Hücum Verimliliği (attackImpact)"
                value={config.weights.OPP.attackImpact}
                min={0}
                max={1.5}
                step={0.05}
                onChange={(v) => updateWeight("OPP", "attackImpact", v)}
              />
              <SliderRow
                label="Skor Hacmi (scoringVolume)"
                value={config.weights.OPP.scoringVolume}
                min={0}
                max={1.5}
                step={0.05}
                onChange={(v) => updateWeight("OPP", "scoringVolume", v)}
              />
              <SliderRow
                label="Blok (blockScore)"
                value={config.weights.OPP.blockScore}
                min={0}
                max={1.5}
                step={0.05}
                onChange={(v) => updateWeight("OPP", "blockScore", v)}
              />
              <SliderRow
                label="Servis (serveScore)"
                value={config.weights.OPP.serveScore}
                min={0}
                max={1.5}
                step={0.05}
                onChange={(v) => updateWeight("OPP", "serveScore", v)}
              />
              <SliderRow
                label="BP & Denge (bpBalScore)"
                value={config.weights.OPP.bpBalScore}
                min={0}
                max={1.5}
                step={0.05}
                onChange={(v) => updateWeight("OPP", "bpBalScore", v)}
              />
            </div>
          </section>

          {/* MB */}
          <section className="space-y-3 rounded-xl bg-zinc-900/50 border border-zinc-800/80 p-4">
            <h3 className="text-xs font-semibold text-teal-300">
              MB — {POSITION_LABELS.MB}
            </h3>
            <div className="space-y-2.5">
              <SliderRow
                label="Hücum Verimliliği (attackImpact)"
                value={config.weights.MB.attackImpact}
                min={0}
                max={1.5}
                step={0.05}
                onChange={(v) => updateWeight("MB", "attackImpact", v)}
              />
              <SliderRow
                label="Skor Hacmi (scoringVolume)"
                value={config.weights.MB.scoringVolume}
                min={0}
                max={1.5}
                step={0.05}
                onChange={(v) => updateWeight("MB", "scoringVolume", v)}
              />
              <SliderRow
                label="Blok (blockScore)"
                value={config.weights.MB.blockScore}
                min={0}
                max={1.5}
                step={0.05}
                onChange={(v) => updateWeight("MB", "blockScore", v)}
              />
              <SliderRow
                label="Servis (serveScore)"
                value={config.weights.MB.serveScore}
                min={0}
                max={1.5}
                step={0.05}
                onChange={(v) => updateWeight("MB", "serveScore", v)}
              />
              <SliderRow
                label="BP & Denge (bpBalScore)"
                value={config.weights.MB.bpBalScore}
                min={0}
                max={1.5}
                step={0.05}
                onChange={(v) => updateWeight("MB", "bpBalScore", v)}
              />
            </div>
          </section>

          {/* S */}
          <section className="space-y-3 rounded-xl bg-zinc-900/50 border border-zinc-800/80 p-4">
            <h3 className="text-xs font-semibold text-amber-300">
              S — {POSITION_LABELS.S}
            </h3>
            <div className="space-y-2.5">
              <SliderRow
                label="Takım Hücum Eff (teamEff)"
                value={config.weights.S.teamEff}
                min={0}
                max={0.25}
                step={0.01}
                onChange={(v) => updateWeight("S", "teamEff", v)}
              />
              <SliderRow
                label="Orta Oyuncu Eff (teamMbEff)"
                value={config.weights.S.teamMbEff}
                min={0}
                max={0.15}
                step={0.01}
                onChange={(v) => updateWeight("S", "teamMbEff", v)}
              />
              <SliderRow
                label="Blok (blockScore)"
                value={config.weights.S.blockScore}
                min={0}
                max={1.5}
                step={0.05}
                onChange={(v) => updateWeight("S", "blockScore", v)}
              />
              <SliderRow
                label="Servis (serveScore)"
                value={config.weights.S.serveScore}
                min={0}
                max={1.5}
                step={0.05}
                onChange={(v) => updateWeight("S", "serveScore", v)}
              />
              <SliderRow
                label="Sayı/Set (pts)"
                value={config.weights.S.pts}
                min={0}
                max={1.2}
                step={0.05}
                onChange={(v) => updateWeight("S", "pts", v)}
              />
              <SliderRow
                label="Asist (assist)"
                value={config.weights.S.assist}
                min={0}
                max={0.35}
                step={0.01}
                onChange={(v) => updateWeight("S", "assist", v)}
              />
              <SliderRow
                label="Defans (dig)"
                value={config.weights.S.dig}
                min={0}
                max={0.4}
                step={0.01}
                onChange={(v) => updateWeight("S", "dig", v)}
              />
            </div>
          </section>

          {/* L */}
          <section className="space-y-3 rounded-xl bg-zinc-900/50 border border-zinc-800/80 p-4">
            <h3 className="text-xs font-semibold text-fuchsia-300">
              L — {POSITION_LABELS.L}
            </h3>
            <div className="space-y-2.5">
              <SliderRow
                label="Manşet (dig yoksa)"
                value={config.weights.L.receptionOnly}
                min={0.2}
                max={2.0}
                step={0.05}
                onChange={(v) => updateWeight("L", "receptionOnly", v)}
              />
              <SliderRow
                label="Manşet (dig varsa)"
                value={config.weights.L.receptionWithDig}
                min={0.2}
                max={1.8}
                step={0.05}
                onChange={(v) => updateWeight("L", "receptionWithDig", v)}
              />
              <SliderRow
                label="Defans (dig)"
                value={config.weights.L.dig}
                min={0}
                max={1.2}
                step={0.05}
                onChange={(v) => updateWeight("L", "dig", v)}
              />
            </div>
          </section>
        </div>

        <div className="p-4 border-t border-zinc-800 flex items-center justify-between gap-3">
          <button
            onClick={onReset}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-white border border-zinc-800 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Varsayılana Sıfırla
          </button>
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-500 text-zinc-950 hover:bg-emerald-400 transition-colors cursor-pointer"
          >
            Tamam
          </button>
        </div>
      </aside>
    </div>
  );
}
