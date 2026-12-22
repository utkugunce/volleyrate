"use client";

import { useMemo, useState } from "react";
import {
  Activity,
  BarChart3,
  Info,
  Shield,
  Swords,
  TrendingUp,
} from "lucide-react";
import {
  TacticalAnalyticsReport,
  TacticalTeamProfile,
} from "@/lib/tactical-analytics";
import {
  buildTeamRatingSeasonSummaries,
  TEAM_RATING_ENGINE_VERSION,
  TeamMatchRatingV1,
} from "@/lib/scoring-team-v1";
import { Position } from "@/lib/types";

interface TacticalAnalyticsViewProps {
  report: TacticalAnalyticsReport;
  teamRatings?: TeamMatchRatingV1[];
}

const POS_LIST: Position[] = ["OH", "OPP", "MB", "S"];
const POS_COLOR: Record<Position, string> = {
  OH: "bg-cyan-500",
  OPP: "bg-emerald-500",
  MB: "bg-amber-500",
  S: "bg-blue-500",
  L: "bg-purple-500",
};

function pctBadgeClass(pct: number): string {
  if (pct >= 75) return "bg-emerald-500/15 text-emerald-300 border-emerald-500/35";
  if (pct >= 50) return "bg-cyan-500/15 text-cyan-300 border-cyan-500/30";
  if (pct >= 25) return "bg-amber-500/15 text-amber-300 border-amber-500/30";
  return "bg-rose-500/15 text-rose-300 border-rose-500/30";
}

function CompareBar({
  label,
  valA,
  valB,
  league,
  unit = "",
}: {
  label: string;
  valA: number | null;
  valB: number | null;
  league: number;
  unit?: string;
}) {
  const a = valA ?? 0;
  const b = valB ?? 0;
  const maxVal = Math.max(a, b, league, 0.01) * 1.15;
  const wA = Math.max(2, Math.round((a / maxVal) * 100));
  const wB = Math.max(2, Math.round((b / maxVal) * 100));
  const wL = Math.round((league / maxVal) * 100);

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px] font-mono">
        <span className={a >= b ? "text-emerald-300 font-bold" : "text-zinc-300"}>
          {valA !== null ? `${valA}${unit}` : "—"}
        </span>
        <span className="font-sans text-zinc-400 text-[10px] font-semibold">
          {label} (Lig: {league}
          {unit})
        </span>
        <span className={b > a ? "text-cyan-300 font-bold" : "text-zinc-300"}>
          {valB !== null ? `${valB}${unit}` : "—"}
        </span>
      </div>
      <div className="relative grid grid-cols-2 gap-1 h-2">
        <div className="bg-zinc-800/80 rounded-l overflow-hidden flex justify-end relative">
          <div className="bg-emerald-500/80 h-full" style={{ width: `${wA}%` }} />
          <div
            className="absolute top-0 bottom-0 w-px bg-zinc-200/70"
            style={{ right: `${wL}%` }}
          />
        </div>
        <div className="bg-zinc-800/80 rounded-r overflow-hidden flex justify-start relative">
          <div className="bg-cyan-500/80 h-full" style={{ width: `${wB}%` }} />
          <div
            className="absolute top-0 bottom-0 w-px bg-zinc-200/70"
            style={{ left: `${wL}%` }}
          />
        </div>
      </div>
    </div>
  );
}

export function TacticalAnalyticsView({
  report,
  teamRatings,
}: TacticalAnalyticsViewProps) {
  const { teams, league, unavailableMetrics } = report;
  const [teamAName, setTeamAName] = useState<string>(teams[0]?.team ?? "");
  const [teamBName, setTeamBName] = useState<string>(
    teams[1]?.team ?? teams[0]?.team ?? ""
  );

  const v1ByTeam = useMemo(() => {
    const map = new Map<string, ReturnType<typeof buildTeamRatingSeasonSummaries>[number]>();
    if (teamRatings && teamRatings.length > 0) {
      for (const s of buildTeamRatingSeasonSummaries(teamRatings)) {
        map.set(s.team, s);
      }
    }
    return map;
  }, [teamRatings]);

  const teamA: TacticalTeamProfile | undefined = useMemo(
    () => teams.find((t) => t.team === teamAName) ?? teams[0],
    [teams, teamAName]
  );
  const teamB: TacticalTeamProfile | undefined = useMemo(
    () => teams.find((t) => t.team === teamBName) ?? teams[1] ?? teams[0],
    [teams, teamBName]
  );

  if (teams.length === 0) {
    return (
      <div className="py-16 text-center text-xs text-zinc-400">
        Taktik analiz için tamamlanmış maç verisi bulunamadı.
      </div>
    );
  }

  return (
    <div className="space-y-4 min-w-0">
      {/* Header */}
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h2 className="text-sm font-bold text-zinc-100 flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-cyan-400" />
            Taktik Analitik (Box-Score Tabanlı)
          </h2>
          <p className="text-[11px] text-zinc-400 mt-0.5">
            {league.matchCount} tamamlanmış maç · {league.teamCount} takım ·
            Hücum dağılımı, manşet kalitesi, set başı blok/ace/savunma ve
            eşleşme kıyaslaması.
          </p>
        </div>
        <span className="text-[10px] font-mono px-2.5 py-1 rounded-full bg-zinc-900 text-zinc-300 border border-zinc-800">
          Lig Ort: Hüc %{league.attackEffPct} · Manş %{league.receptionPosPct} ·
          Blk {league.blocksPerSet}/s
        </span>
      </div>

      {/* Shared Team Rating v1 Pilot Context Strip */}
      {v1ByTeam.size > 0 && teamA && teamB && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {[teamA.team, teamB.team].map((tName, i) => {
            const s = v1ByTeam.get(tName);
            if (!s) return null;
            const avgExp =
              s.history.reduce((sum, r) => sum + r.expectedWinProb, 0) /
              Math.max(1, s.history.length);
            return (
              <div
                key={`${tName}-${i}`}
                className="rounded-xl bg-zinc-900/70 border border-cyan-500/20 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="text-[9px] font-bold uppercase tracking-wider text-cyan-300">
                    Takım Puanı v1 (Deneysel) · {TEAM_RATING_ENGINE_VERSION}
                  </div>
                  <div className="font-semibold text-zinc-100 truncate mt-0.5">
                    {s.team}{" "}
                    <span className="text-[10px] font-mono text-zinc-400">
                      ({s.wins}G–{s.losses}M · Son 5: {(s.last5AvgRating ?? 0).toFixed(2)} · Bekl. %{Math.round(avgExp * 100)})
                    </span>
                  </div>
                </div>
                <span className="font-mono text-sm font-bold text-emerald-300 px-2 py-0.5 rounded-lg bg-emerald-500/10 border border-emerald-500/25 shrink-0">
                  {s.avgRating.toFixed(2)}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* Head-to-Head Matchup Comparison */}
      {teamA && teamB && (
        <section className="rounded-xl bg-zinc-900/75 border border-zinc-800 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h3 className="text-xs font-bold text-zinc-100 flex items-center gap-1.5">
              <Swords className="w-3.5 h-3.5 text-emerald-400" />
              Eşleşme Kıyaslaması &amp; Güçlü/Zayıf Yönler
            </h3>
            <div className="flex items-center gap-2 flex-wrap">
              <select
                value={teamA.team}
                onChange={(e) => setTeamAName(e.target.value)}
                aria-label="Birinci takım"
                className="bg-zinc-950 border border-emerald-500/40 rounded-lg px-2.5 py-1 text-xs text-zinc-100"
              >
                {teams.map((t) => (
                  <option key={t.team} value={t.team}>
                    {t.team}
                  </option>
                ))}
              </select>
              <span className="text-[10px] font-mono text-zinc-500">vs</span>
              <select
                value={teamB.team}
                onChange={(e) => setTeamBName(e.target.value)}
                aria-label="İkinci takım"
                className="bg-zinc-950 border border-cyan-500/40 rounded-lg px-2.5 py-1 text-xs text-zinc-100"
              >
                {teams.map((t) => (
                  <option key={t.team} value={t.team}>
                    {t.team}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-2.5 pt-1">
            <CompareBar
              label="Hücum Verim%"
              valA={teamA.attackEffPct}
              valB={teamB.attackEffPct}
              league={league.attackEffPct}
              unit="%"
            />
            <CompareBar
              label="Manşet Poz%"
              valA={teamA.receptionPosPct}
              valB={teamB.receptionPosPct}
              league={league.receptionPosPct}
              unit="%"
            />
            <CompareBar
              label="Manşet Mük%"
              valA={teamA.receptionPerfPct}
              valB={teamB.receptionPerfPct}
              league={league.receptionPerfPct}
              unit="%"
            />
            <CompareBar
              label="Blok / Set"
              valA={teamA.blocksPerSet}
              valB={teamB.blocksPerSet}
              league={league.blocksPerSet}
            />
            <CompareBar
              label="Ace / Set"
              valA={teamA.acesPerSet}
              valB={teamB.acesPerSet}
              league={league.acesPerSet}
            />
            <CompareBar
              label="Savunma (Dig) / Set"
              valA={teamA.digsPerSet}
              valB={teamB.digsPerSet}
              league={league.digsPerSet}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-zinc-800/80">
            {[
              { t: teamA, accent: "text-emerald-300" },
              { t: teamB, accent: "text-cyan-300" },
            ].map(({ t, accent }) => (
              <div key={t.team} className="space-y-1.5 text-[11px]">
                <div className={`font-bold ${accent}`}>{t.team}</div>
                <div className="text-zinc-400">
                  <strong className="text-emerald-300/90">Güçlü:</strong>{" "}
                  {t.strengths.length ? t.strengths.join(", ") : "Dengeli"}
                </div>
                <div className="text-zinc-400">
                  <strong className="text-rose-300/90">Gelişim alanı:</strong>{" "}
                  {t.weaknesses.length ? t.weaknesses.join(", ") : "Belirgin zayıflık yok"}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Team Attack Volume & Position Distribution Table */}
      <section className="rounded-xl bg-zinc-900/75 border border-zinc-800 overflow-hidden">
        <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between gap-2 flex-wrap">
          <h3 className="text-xs font-bold text-zinc-100 flex items-center gap-1.5">
            <Shield className="w-3.5 h-3.5 text-cyan-400" />
            Takım Hücum Dağılımı &amp; Lig Yüzdelikleri
          </h3>
          <div className="flex items-center gap-2 text-[10px] font-mono text-zinc-400">
            {POS_LIST.map((pos) => (
              <span key={pos} className="inline-flex items-center gap-1">
                <span className={`w-2 h-2 rounded-sm ${POS_COLOR[pos]}`} />
                {pos}
              </span>
            ))}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-[11px] font-mono">
            <thead className="bg-zinc-950/60 text-zinc-400 border-b border-zinc-800">
              <tr>
                <th className="text-left px-3 py-2 font-sans font-semibold">Takım</th>
                <th className="text-right px-2 py-2">M</th>
                <th className="text-right px-2 py-2">Hüc%</th>
                <th className="text-right px-2 py-2">Hüc/S</th>
                <th className="text-left px-3 py-2 min-w-[160px] font-sans font-semibold">
                  Pozisyon Hücum Payı
                </th>
                <th className="text-right px-2 py-2">Manş%</th>
                <th className="text-right px-2 py-2">Blk/S</th>
                <th className="text-right px-2 py-2">Ace/S</th>
                <th className="text-right px-2 py-2">Dig/S</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/70">
              {teams.map((t) => (
                <tr key={t.team} className="hover:bg-zinc-800/35">
                  <td className="px-3 py-2 font-sans font-semibold text-zinc-100 whitespace-nowrap">
                    {t.team}
                  </td>
                  <td className="text-right px-2 py-2 text-zinc-400">{t.matches}</td>
                  <td className="text-right px-2 py-2 whitespace-nowrap">
                    <span
                      className={`px-1.5 py-0.5 rounded border text-[10px] ${pctBadgeClass(
                        t.percentiles.attackEffPct
                      )}`}
                    >
                      {t.attackEffPct !== null ? `%${t.attackEffPct}` : "—"}
                    </span>
                  </td>
                  <td className="text-right px-2 py-2 text-zinc-300">
                    {t.attackAttemptsPerSet}
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex h-3 w-full rounded overflow-hidden bg-zinc-800">
                      {POS_LIST.map((pos) => {
                        const share = t.positionDistribution[pos].attemptSharePct;
                        return (
                          <div
                            key={pos}
                            title={`${pos}: %${share} (${t.positionDistribution[pos].attempts} deneme)`}
                            className={`${POS_COLOR[pos]} h-full`}
                            style={{ width: `${share}%` }}
                          />
                        );
                      })}
                    </div>
                  </td>
                  <td className="text-right px-2 py-2 text-zinc-200">
                    {t.receptionPosPct !== null ? `%${t.receptionPosPct}` : "—"}
                  </td>
                  <td className="text-right px-2 py-2 text-zinc-200">{t.blocksPerSet}</td>
                  <td className="text-right px-2 py-2 text-zinc-200">{t.acesPerSet}</td>
                  <td className="text-right px-2 py-2 text-zinc-200">{t.digsPerSet}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Rolling Form Trend for Team A */}
      {teamA && teamA.formTrend.length > 0 && (
        <section className="rounded-xl bg-zinc-900/75 border border-zinc-800 p-4 space-y-2.5">
          <h3 className="text-xs font-bold text-zinc-100 flex items-center gap-1.5">
            <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
            Son Maç Hücum Verimliliği Trendi — {teamA.team}
          </h3>
          <div className="grid grid-cols-5 sm:grid-cols-10 gap-1.5 items-end h-24 pt-2">
            {teamA.formTrend.slice(-10).map((fp) => {
              const eff = fp.attackEffPct ?? 0;
              const h = Math.max(8, Math.min(100, Math.round(((eff + 10) / 55) * 100)));
              return (
                <div
                  key={fp.matchId}
                  title={`${fp.matchDate} vs ${fp.opponent} (${fp.score}): Hüc %${fp.attackEffPct ?? "—"}`}
                  className="flex flex-col items-center gap-1 h-full justify-end"
                >
                  <span className="text-[9px] font-mono text-zinc-400">
                    {fp.attackEffPct !== null ? `${Math.round(fp.attackEffPct)}` : "—"}
                  </span>
                  <div
                    className={`w-full rounded-t ${
                      fp.result === "W" ? "bg-emerald-500/80" : "bg-rose-500/70"
                    }`}
                    style={{ height: `${h}%` }}
                  />
                  <span className="text-[9px] font-mono text-zinc-500">
                    {fp.result}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Explicit Unavailable Rally-Level Metrics Notice */}
      <section className="rounded-xl bg-zinc-900/50 border border-amber-500/25 p-4 space-y-2">
        <h3 className="text-xs font-bold text-amber-200 flex items-center gap-1.5">
          <Info className="w-3.5 h-3.5" />
          Ralli Bazlı Veri Gerektiren (Hesaplanmayan) Metrikler
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {unavailableMetrics.map((m) => (
            <div
              key={m.key}
              className="rounded-lg bg-zinc-950/60 border border-zinc-800 px-3 py-2 text-[11px]"
            >
              <div className="font-semibold text-zinc-200 flex items-center gap-1.5">
                <Activity className="w-3 h-3 text-amber-400" />
                {m.label}
                <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400">
                  Veri Yok
                </span>
              </div>
              <p className="text-zinc-400 mt-0.5">{m.reason}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
