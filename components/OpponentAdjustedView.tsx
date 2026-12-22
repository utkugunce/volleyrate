"use client";

import { useMemo, useState } from "react";
import { AlertCircle, CheckCircle2, Scale, Users } from "lucide-react";
import { OpponentAdjustedReport } from "@/lib/opponent-adjusted";
import { Position } from "@/lib/types";

interface OpponentAdjustedViewProps {
  report: OpponentAdjustedReport;
}

function deltaBadge(val: number | null): string {
  if (val === null) return "text-zinc-500";
  if (val >= 3) return "text-emerald-300 font-bold";
  if (val >= 0.5) return "text-cyan-300";
  if (val <= -3) return "text-rose-300 font-bold";
  if (val <= -0.5) return "text-amber-300";
  return "text-zinc-300";
}

function fmtDelta(val: number | null): string {
  if (val === null) return "—";
  return `${val > 0 ? "+" : ""}${val.toFixed(1)} pp`;
}

export function OpponentAdjustedView({ report }: OpponentAdjustedViewProps) {
  const { teams, players, holdout, limitations, parameters } = report;
  const [tab, setTab] = useState<"teams" | "players">("teams");
  const [posFilter, setPosFilter] = useState<"ALL" | Position>("ALL");
  const [minAtt, setMinAtt] = useState<number>(60);

  const filteredPlayers = useMemo(() => {
    return players
      .filter((p) => (posFilter === "ALL" ? true : p.position === posFilter))
      .filter((p) =>
        posFilter === "L"
          ? p.receptionAttempts >= 30
          : p.attackAttempts >= minAtt || p.receptionAttempts >= minAtt
      )
      .slice(0, 60);
  }, [players, posFilter, minAtt]);

  return (
    <div className="space-y-4 min-w-0">
      {/* Header */}
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h2 className="text-sm font-bold text-zinc-100 flex items-center gap-2">
            <Scale className="w-4 h-4 text-emerald-400" />
            Rakibe Göre Düzeltilmiş Performans (Kronolojik / Sızıntısız)
          </h2>
          <p className="text-[11px] text-zinc-400 mt-0.5">
            Yalnızca maç tarihinden önceki (<code className="font-mono">match_date &lt; d</code>)
            rakip güç tahminleriyle beklenen vs gerçekleşen farkı (<strong>yüzde puanı, pp</strong>).
            Bu katman kronolojik rakip düzeltmesidir, nedensel etki kanıtı değildir.
            Resmi v2 / Setter v1 puanlarını <strong>değiştirmez</strong>.
          </p>
        </div>
        <span className="text-[10px] font-mono px-2.5 py-1 rounded-full bg-zinc-900 text-zinc-300 border border-zinc-800">
          {report.engineVersion}
        </span>
      </div>

      {/* Holdout Validation Summary */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 text-[11px] font-mono">
        <div className="rounded-xl bg-zinc-900/75 border border-zinc-800 p-3">
          <div className="text-zinc-500 font-sans text-[10px]">Holdout Bölünmesi</div>
          <div className="text-zinc-100 font-bold mt-0.5">
            {holdout.splitDate ?? "—"}
          </div>
          <div className="text-[10px] text-zinc-400">
            {holdout.trainMatches} eğitim / {holdout.holdoutMatches} test maç
          </div>
        </div>
        <div className="rounded-xl bg-zinc-900/75 border border-zinc-800 p-3">
          <div className="text-zinc-500 font-sans text-[10px]">
            Hücum MAE (Ham vs Rakip-Düzelt.)
          </div>
          <div className="text-emerald-300 font-bold mt-0.5">
            {holdout.rawLeagueMaePct ?? "—"}% → {holdout.oppAdjustedMaePct ?? "—"}%
          </div>
          <div className="text-[10px] text-zinc-400">
            n={holdout.attackSamples} ·{" "}
            {holdout.improvementPct !== null
              ? `${holdout.improvementPct > 0 ? "+" : ""}${holdout.improvementPct}% iyileşme`
              : "—"}
          </div>
        </div>
        <div className="rounded-xl bg-zinc-900/75 border border-zinc-800 p-3">
          <div className="text-zinc-500 font-sans text-[10px]">
            Manşet MAE (Ace/Set Proxy)
          </div>
          <div className="text-cyan-300 font-bold mt-0.5">
            {holdout.recRawLeagueMaePct ?? "—"}% →{" "}
            {holdout.recOppAdjustedMaePct ?? "—"}%
          </div>
          <div className="text-[10px] text-zinc-400">
            n={holdout.recSamples} · vekil ölçüt
          </div>
        </div>
        <div className="rounded-xl bg-zinc-900/75 border border-zinc-800 p-3">
          <div className="text-zinc-500 font-sans text-[10px]">Düzenlileştirme</div>
          <div className="text-zinc-100 font-bold mt-0.5">
            k={parameters.shrinkKMatches} maç
          </div>
          <div className="text-[10px] text-zinc-400">
            β={parameters.attackDefBeta} · γ={parameters.recAceProxyGamma}
          </div>
        </div>
      </section>

      {/* Switcher */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="inline-flex rounded-lg bg-zinc-900 border border-zinc-800 p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setTab("teams")}
            className={`px-3 py-1.5 rounded-md font-semibold cursor-pointer ${
              tab === "teams"
                ? "bg-emerald-500/20 text-emerald-300"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Takımlar ({teams.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("players")}
            className={`px-3 py-1.5 rounded-md font-semibold cursor-pointer inline-flex items-center gap-1 ${
              tab === "players"
                ? "bg-cyan-500/20 text-cyan-300"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            Oyuncular
          </button>
        </div>

        {tab === "players" && (
          <div className="flex items-center gap-2 text-xs flex-wrap">
            <select
              value={posFilter}
              onChange={(e) => setPosFilter(e.target.value as "ALL" | Position)}
              aria-label="Pozisyon filtresi"
              className="bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-zinc-200"
            >
              <option value="ALL">Tüm Pozisyonlar</option>
              <option value="OH">OH</option>
              <option value="OPP">OPP</option>
              <option value="MB">MB</option>
              <option value="L">L</option>
            </select>
            <select
              value={minAtt}
              onChange={(e) => setMinAtt(Number(e.target.value))}
              aria-label="Minimum deneme"
              className="bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-zinc-200"
            >
              <option value={30}>Min 30 deneme</option>
              <option value={60}>Min 60 deneme</option>
              <option value={100}>Min 100 deneme</option>
            </select>
          </div>
        )}
      </div>

      {/* Teams Table */}
      {tab === "teams" ? (
        <section className="rounded-xl bg-zinc-900/75 border border-zinc-800 overflow-x-auto">
          <table className="w-full text-[11px] font-mono">
            <thead className="bg-zinc-950/60 text-zinc-400 border-b border-zinc-800">
              <tr>
                <th className="text-left px-3 py-2 font-sans font-semibold">Takım</th>
                <th className="text-right px-2 py-2">M</th>
                <th className="text-right px-2 py-2">Hüc% (Gerç.)</th>
                <th className="text-right px-2 py-2">Bekl.</th>
                <th className="text-right px-2 py-2">Düz. Δ (pp)</th>
                <th className="text-right px-2 py-2">Manş Δ (pp, Proxy)</th>
                <th className="text-right px-2 py-2">Son 5 Δ (pp)</th>
                <th className="text-right px-2 py-2">Fikstür Zorl.</th>
                <th className="text-right px-2 py-2">Yüzdelik</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/70">
              {teams.map((t) => (
                <tr key={t.team} className="hover:bg-zinc-800/35">
                  <td className="px-3 py-2 font-sans font-semibold text-zinc-100 whitespace-nowrap">
                    {t.team}
                    {t.lowSample && (
                      <span className="ml-1.5 text-[9px] font-mono px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                        Düşük Örn.
                      </span>
                    )}
                  </td>
                  <td className="text-right px-2 py-2 text-zinc-400">{t.matches}</td>
                  <td className="text-right px-2 py-2 text-zinc-200">
                    {t.actualAttackEffPct !== null ? `%${t.actualAttackEffPct}` : "—"}
                  </td>
                  <td className="text-right px-2 py-2 text-zinc-400">
                    {t.expectedAttackEffPct !== null ? `%${t.expectedAttackEffPct}` : "—"}
                  </td>
                  <td className={`text-right px-2 py-2 ${deltaBadge(t.attackAdjDeltaPct)}`}>
                    {fmtDelta(t.attackAdjDeltaPct)}
                  </td>
                  <td className={`text-right px-2 py-2 ${deltaBadge(t.recAdjDeltaPct)}`}>
                    {fmtDelta(t.recAdjDeltaPct)}
                  </td>
                  <td className={`text-right px-2 py-2 ${deltaBadge(t.last5AdjDeltaPct)}`}>
                    {fmtDelta(t.last5AdjDeltaPct)}
                  </td>
                  <td className="text-right px-2 py-2 text-zinc-300">
                    {t.sosIndex > 0 ? `+${t.sosIndex}` : t.sosIndex}
                  </td>
                  <td className="text-right px-2 py-2 text-cyan-300">
                    P{t.attackDeltaPercentile}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : (
        <section className="rounded-xl bg-zinc-900/75 border border-zinc-800 overflow-x-auto">
          <table className="w-full text-[11px] font-mono">
            <thead className="bg-zinc-950/60 text-zinc-400 border-b border-zinc-800">
              <tr>
                <th className="text-left px-3 py-2 font-sans font-semibold">Oyuncu</th>
                <th className="text-center px-2 py-2">Poz.</th>
                <th className="text-right px-2 py-2">M</th>
                <th className="text-right px-2 py-2">Hüc Den.</th>
                <th className="text-right px-2 py-2">Hüc Δ (pp ±SE)</th>
                <th className="text-right px-2 py-2">Manş Den.</th>
                <th className="text-right px-2 py-2">Manş Δ (pp, Proxy)</th>
                <th className="text-right px-2 py-2">Rakip Ace/S</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/70">
              {filteredPlayers.map((p) => (
                <tr key={p.playerId} className="hover:bg-zinc-800/35">
                  <td className="px-3 py-2 font-sans text-zinc-100 whitespace-nowrap">
                    <span className="font-semibold">{p.name}</span>
                    <span className="text-zinc-500 text-[10px] ml-1.5">{p.team}</span>
                  </td>
                  <td className="text-center px-2 py-2 text-zinc-300">{p.position}</td>
                  <td className="text-right px-2 py-2 text-zinc-400">{p.matches}</td>
                  <td className="text-right px-2 py-2 text-zinc-300">{p.attackAttempts}</td>
                  <td className={`text-right px-2 py-2 whitespace-nowrap ${deltaBadge(p.attackAdjDeltaPct)}`}>
                    {fmtDelta(p.attackAdjDeltaPct)}
                    {p.attackUncertaintyPct !== null && (
                      <span className="text-zinc-500 text-[10px] font-normal ml-1">
                        ±{p.attackUncertaintyPct}
                      </span>
                    )}
                  </td>
                  <td className="text-right px-2 py-2 text-zinc-300">{p.receptionAttempts}</td>
                  <td className={`text-right px-2 py-2 whitespace-nowrap ${deltaBadge(p.recAdjDeltaPct)}`}>
                    {fmtDelta(p.recAdjDeltaPct)}
                    {p.recUncertaintyPct !== null && (
                      <span className="text-zinc-500 text-[10px] font-normal ml-1">
                        ±{p.recUncertaintyPct}
                      </span>
                    )}
                  </td>
                  <td className="text-right px-2 py-2 text-zinc-400">
                    {p.avgOppAcePerSetProxy ?? "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {/* Limitations & Formula */}
      <section className="rounded-xl bg-zinc-900/50 border border-zinc-800 p-4 space-y-2 text-[11px]">
        <h3 className="font-bold text-zinc-200 flex items-center gap-1.5">
          <AlertCircle className="w-3.5 h-3.5 text-amber-400" />
          Metodoloji &amp; Kısıtlamalar
        </h3>
        <ul className="space-y-1 text-zinc-400">
          {limitations.map((l, i) => (
            <li key={i} className="flex items-start gap-1.5">
              <CheckCircle2 className="w-3 h-3 text-emerald-400 mt-0.5 shrink-0" />
              <span>{l}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
