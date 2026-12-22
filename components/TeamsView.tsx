"use client";

import { useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowUpDown,
  BarChart3,
  ChevronRight,
  Info,
  Scale,
  TrendingUp,
} from "lucide-react";
import {
  getPositionBadgeClasses,
  getRatingBadgeClasses,
} from "@/lib/scoring";
import {
  getTeamStrengthsAndWeaknesses,
  LeagueTeamAverages,
  TEAM_METRIC_PROVENANCE,
  TeamAnalyticsSummary,
} from "@/lib/team-analytics";
import {
  buildTeamRatingSeasonSummaries,
  TEAM_RATING_ENGINE_VERSION,
  TeamMatchRatingV1,
} from "@/lib/scoring-team-v1";
import { VBLineupNormalizedMatch } from "@/lib/vblineup-adapter";

type TeamSubView = "rankings" | "profile" | "compare";
type TeamSortKey =
  | "avgPlayerRating"
  | "wins"
  | "attackEffPct"
  | "recPosPct"
  | "blocksPerSet"
  | "acesPerSet"
  | "digsPerSet";

interface TeamsViewProps {
  teams: TeamAnalyticsSummary[];
  leagueAvg: LeagueTeamAverages;
  allMatches: VBLineupNormalizedMatch[];
  teamRatings?: TeamMatchRatingV1[];
  onOpenMatch: (matchId: string) => void;
  onOpenPlayer: (teamName: string, playerId: string) => void;
}

function deltaChip(diff: number | null, suffix = "", decimals = 2) {
  if (diff === null || Number.isNaN(diff)) return null;
  const pos = diff >= 0;
  return (
    <span
      className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded border ${
        pos
          ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
          : "bg-rose-500/15 text-rose-300 border-rose-500/30"
      }`}
    >
      {pos ? "+" : ""}
      {diff.toFixed(decimals)}
      {suffix}
    </span>
  );
}

export function TeamsView({
  teams,
  leagueAvg,
  allMatches,
  teamRatings,
  onOpenMatch,
  onOpenPlayer,
}: TeamsViewProps) {
  const [subView, setSubView] = useState<TeamSubView>("rankings");
  const [sortKey, setSortKey] = useState<TeamSortKey>("avgPlayerRating");
  const [selectedTeamName, setSelectedTeamName] = useState<string>("");
  const [compareAName, setCompareAName] = useState<string>("");
  const [compareBName, setCompareBName] = useState<string>("");

  const teamV1Summaries = useMemo(
    () => (teamRatings && teamRatings.length > 0 ? buildTeamRatingSeasonSummaries(teamRatings) : []),
    [teamRatings]
  );

  const sortedTeams = useMemo(() => {
    return [...teams].sort((a, b) => {
      const av = a[sortKey] ?? -999;
      const bv = b[sortKey] ?? -999;
      return bv - av;
    });
  }, [teams, sortKey]);

  const activeTeam = useMemo(() => {
    if (selectedTeamName) {
      return teams.find((t) => t.name === selectedTeamName) ?? teams[0] ?? null;
    }
    return teams[0] ?? null;
  }, [teams, selectedTeamName]);

  const compareA =
    teams.find((t) => t.name === compareAName) ?? teams[0] ?? null;
  const compareB =
    teams.find((t) => t.name === compareBName) ?? teams[1] ?? teams[0] ?? null;

  const h2hMatches = useMemo(() => {
    if (!compareA || !compareB || compareA.name === compareB.name) return [];
    return allMatches
      .filter(
        (m) =>
          (m.home.name === compareA.name && m.away.name === compareB.name) ||
          (m.home.name === compareB.name && m.away.name === compareA.name)
      )
      .sort((a, b) => b.matchDate.localeCompare(a.matchDate));
  }, [allMatches, compareA, compareB]);

  if (teams.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-zinc-800 bg-zinc-900/30 p-10 text-center text-xs text-zinc-400">
        Takım analizi için önce veri yükleyin.
      </div>
    );
  }

  const renderTrendChart = (team: TeamAnalyticsSummary) => {
    const chron = [...team.logs].reverse();
    if (chron.length === 0) return null;
    const width = 460;
    const height = 120;
    const padX = 24;
    const padY = 18;
    const minY = 4.5;
    const maxY = 8.5;
    const pts = chron.map((l, idx) => {
      const x =
        chron.length === 1
          ? width / 2
          : padX + (idx / (chron.length - 1)) * (width - padX * 2);
      const clamped = Math.max(minY, Math.min(maxY, l.avgRating));
      const y = height - padY - ((clamped - minY) / (maxY - minY)) * (height - padY * 2);
      return { x, y, log: l };
    });
    const pathD = pts
      .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(" ");
    const leagueY =
      height -
      padY -
      ((Math.max(minY, Math.min(maxY, leagueAvg.avgPlayerRating)) - minY) /
        (maxY - minY)) *
        (height - padY * 2);

    return (
      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-32 min-w-[280px]"
          role="img"
          aria-label={`${team.name} sezon puan trendi`}
        >
          {/* League avg dashed line */}
          <line
            x1={padX}
            y1={leagueY}
            x2={width - padX}
            y2={leagueY}
            stroke="#52525b"
            strokeDasharray="4 4"
            strokeWidth="1"
          />
          <text
            x={width - padX}
            y={leagueY - 4}
            textAnchor="end"
            className="fill-zinc-500 text-[9px] font-mono"
          >
            Lig {leagueAvg.avgPlayerRating.toFixed(2)}
          </text>
          <path
            d={pathD}
            fill="none"
            stroke="#34d399"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {pts.map((p) => (
            <g key={p.log.matchId}>
              <circle
                cx={p.x}
                cy={p.y}
                r="3.5"
                className={p.log.won ? "fill-emerald-400" : "fill-rose-400"}
              />
              <text
                x={p.x}
                y={height - 4}
                textAnchor="middle"
                className="fill-zinc-500 text-[8px] font-mono"
              >
                {p.log.week ? `${p.log.week}H` : ""}
              </text>
            </g>
          ))}
        </svg>
      </div>
    );
  };

  const renderRankings = () => (
    <div className="space-y-3 min-w-0">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
          <ArrowUpDown className="w-3.5 h-3.5 text-cyan-400" />
          <span>Sıralama:</span>
          <select
            value={sortKey}
            onChange={(e) => setSortKey(e.target.value as TeamSortKey)}
            aria-label="Takım sıralama ölçütü"
            className="px-2 py-1 rounded-lg bg-zinc-900 border border-zinc-800 text-[11px] text-zinc-200 cursor-pointer"
          >
            <option value="avgPlayerRating">Ort. Oyuncu Puanı</option>
            <option value="wins">Galibiyet</option>
            <option value="attackEffPct">Hücum Eff%</option>
            <option value="recPosPct">Manşet Pos%</option>
            <option value="blocksPerSet">Blok / Set</option>
            <option value="acesPerSet">Ace / Set</option>
            <option value="digsPerSet">Dig / Set</option>
          </select>
        </div>
        <span className="text-[10px] font-mono text-zinc-500">
          Lig Ort. {leagueAvg.avgPlayerRating.toFixed(2)} · Hücum %
          {leagueAvg.attackEffPct?.toFixed(1) ?? "—"} · Manşet %
          {leagueAvg.recPosPct?.toFixed(1) ?? "—"}
        </span>
      </div>

      <div className="rounded-xl bg-zinc-900/75 border border-zinc-800 overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-zinc-800 text-[9px] uppercase tracking-wider text-zinc-500">
              <th className="py-2 pl-3 pr-1.5">#</th>
              <th className="py-2 px-1.5">Takım</th>
              <th className="py-2 px-1.5 text-center">G-M</th>
              <th className="py-2 px-1.5 text-right">Hücum%</th>
              <th className="py-2 px-1.5 text-right hidden sm:table-cell">
                Manşet%
              </th>
              <th className="py-2 px-1.5 text-right hidden md:table-cell">
                Blk/s
              </th>
              <th className="py-2 px-1.5 text-right hidden md:table-cell">
                Ace/s
              </th>
              <th className="py-2 px-1.5 text-right hidden lg:table-cell">
                Dig/s
              </th>
              <th className="py-2 pl-1.5 pr-3 text-right">Ort. Puan</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/50">
            {sortedTeams.map((t, idx) => (
              <tr
                key={t.name}
                onClick={() => {
                  setSelectedTeamName(t.name);
                  setSubView("profile");
                }}
                className="hover:bg-zinc-800/50 cursor-pointer transition-colors"
              >
                <td className="py-2 pl-3 pr-1.5 font-mono text-[11px] text-zinc-500">
                  {idx + 1}
                </td>
                <td className="py-2 px-1.5">
                  <div className="text-xs font-semibold text-zinc-100">
                    {t.name}
                  </div>
                  <div className="text-[9px] font-mono text-zinc-500">
                    {t.matches} maç · {t.setsWon}–{t.setsLost} set
                  </div>
                </td>
                <td className="py-2 px-1.5 text-center font-mono text-[11px] text-zinc-200">
                  <span className="text-emerald-300">{t.wins}</span>–
                  <span className="text-rose-300">{t.losses}</span>
                </td>
                <td className="py-2 px-1.5 text-right font-mono text-[11px] text-zinc-200">
                  {t.attackEffPct !== null
                    ? `%${t.attackEffPct.toFixed(1)}`
                    : "—"}
                </td>
                <td className="py-2 px-1.5 text-right font-mono text-[11px] text-zinc-300 hidden sm:table-cell">
                  {t.recPosPct !== null ? `%${t.recPosPct.toFixed(1)}` : "—"}
                </td>
                <td className="py-2 px-1.5 text-right font-mono text-[11px] text-zinc-300 hidden md:table-cell">
                  {t.blocksPerSet.toFixed(2)}
                </td>
                <td className="py-2 px-1.5 text-right font-mono text-[11px] text-zinc-300 hidden md:table-cell">
                  {t.acesPerSet.toFixed(2)}
                </td>
                <td className="py-2 px-1.5 text-right font-mono text-[11px] text-zinc-300 hidden lg:table-cell">
                  {t.digsPerSet.toFixed(2)}
                </td>
                <td className="py-2 pl-1.5 pr-3 text-right">
                  <span
                    className={`inline-flex px-2 py-0.5 rounded-lg border font-mono text-xs font-bold ${getRatingBadgeClasses(
                      Math.round(t.avgPlayerRating)
                    )}`}
                  >
                    {t.avgPlayerRating.toFixed(2)}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );

  const renderProfile = () => {
    if (!activeTeam) return null;
    const sw = getTeamStrengthsAndWeaknesses(activeTeam, leagueAvg);
    const last5 = activeTeam.logs.slice(0, 5);

    return (
      <div className="space-y-3 min-w-0">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setSubView("rankings")}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-zinc-100 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Takım Sıralamasına Dön
          </button>
          <select
            value={activeTeam.name}
            onChange={(e) => setSelectedTeamName(e.target.value)}
            aria-label="Takım seç"
            className="px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-xs text-zinc-200 max-w-full sm:max-w-xs cursor-pointer"
          >
            {teams.map((t) => (
              <option key={t.name} value={t.name}>
                {t.name}
              </option>
            ))}
          </select>
        </div>

        {/* Hero */}
        <section className="rounded-xl bg-zinc-900/80 border border-zinc-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <h2 className="text-lg font-bold text-white truncate">
              {activeTeam.name}
            </h2>
            <p className="text-xs text-zinc-400 font-mono">
              {activeTeam.matches} maç · {activeTeam.wins}G–{activeTeam.losses}M
              (%{activeTeam.winPct.toFixed(0)}) · Set {activeTeam.setsWon}–
              {activeTeam.setsLost}
            </p>
            <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
              {last5.map((l) => (
                <button
                  key={l.matchId}
                  type="button"
                  onClick={() => onOpenMatch(l.matchId)}
                  title={`${l.matchDate} vs ${l.opponent} (${l.setsWon}-${l.setsLost})`}
                  className={`w-6 h-6 rounded-md text-[10px] font-bold font-mono border cursor-pointer ${
                    l.won
                      ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/35"
                      : "bg-rose-500/20 text-rose-300 border-rose-500/35"
                  }`}
                >
                  {l.won ? "G" : "M"}
                </button>
              ))}
              <span className="text-[10px] text-zinc-500 ml-1">
                Son 5 Form:{" "}
                <strong className="text-zinc-200 font-mono">
                  {activeTeam.last5AvgRating.toFixed(2)}
                </strong>
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="text-right">
              <div className="text-[9px] uppercase tracking-wider text-zinc-500">
                Ort. Puan
              </div>
              {deltaChip(activeTeam.avgPlayerRating - leagueAvg.avgPlayerRating)}
            </div>
            <div
              className={`px-3.5 py-2 rounded-xl border font-mono text-2xl font-bold leading-none ${getRatingBadgeClasses(
                Math.round(activeTeam.avgPlayerRating)
              )}`}
            >
              {activeTeam.avgPlayerRating.toFixed(2)}
            </div>
          </div>
        </section>

        {/* Normalized Metrics vs League Average */}
        <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          {[
            {
              label: "Hücum Eff%",
              val:
                activeTeam.attackEffPct !== null
                  ? `%${activeTeam.attackEffPct.toFixed(1)}`
                  : "—",
              diff:
                activeTeam.attackEffPct !== null &&
                leagueAvg.attackEffPct !== null
                  ? activeTeam.attackEffPct - leagueAvg.attackEffPct
                  : null,
              suf: "%",
            },
            {
              label: "Manşet Pos%",
              val:
                activeTeam.recPosPct !== null
                  ? `%${activeTeam.recPosPct.toFixed(1)}`
                  : "—",
              diff:
                activeTeam.recPosPct !== null && leagueAvg.recPosPct !== null
                  ? activeTeam.recPosPct - leagueAvg.recPosPct
                  : null,
              suf: "%",
            },
            {
              label: "Blok / Set",
              val: activeTeam.blocksPerSet.toFixed(2),
              diff: activeTeam.blocksPerSet - leagueAvg.blocksPerSet,
              suf: "",
            },
            {
              label: "Ace / Set",
              val: activeTeam.acesPerSet.toFixed(2),
              diff: activeTeam.acesPerSet - leagueAvg.acesPerSet,
              suf: "",
            },
            {
              label: "Dig / Set",
              val: activeTeam.digsPerSet.toFixed(2),
              diff: activeTeam.digsPerSet - leagueAvg.digsPerSet,
              suf: "",
            },
            {
              label: "Sayı / Set",
              val: activeTeam.ptsPerSet.toFixed(2),
              diff: activeTeam.ptsPerSet - leagueAvg.ptsPerSet,
              suf: "",
            },
          ].map((m) => (
            <div
              key={m.label}
              className="rounded-xl bg-zinc-900/70 border border-zinc-800 p-2.5 flex flex-col justify-between gap-1.5"
            >
              <span className="text-[9px] uppercase tracking-wider text-zinc-500">
                {m.label}
              </span>
              <span className="text-base font-bold font-mono text-zinc-100">
                {m.val}
              </span>
              <div>{deltaChip(m.diff, m.suf, 1)}</div>
            </div>
          ))}
        </section>

        {/* Trend Chart + Home/Away Splits */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <section className="rounded-xl bg-zinc-900/70 border border-zinc-800 p-3.5 space-y-2">
            <h3 className="text-xs font-bold text-zinc-100 flex items-center gap-1.5">
              <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
              Sezon Puan Trendi (Maç Bazlı Ort.)
            </h3>
            {renderTrendChart(activeTeam)}
          </section>

          <section className="rounded-xl bg-zinc-900/70 border border-zinc-800 p-3.5 space-y-2.5">
            <h3 className="text-xs font-bold text-zinc-100">
              Ev / Deplasman Ayrımı
            </h3>
            <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
              {[
                { label: "Ev Sahibi", sp: activeTeam.home },
                { label: "Deplasman", sp: activeTeam.away },
              ].map(({ label, sp }) => (
                <div
                  key={label}
                  className="rounded-lg bg-zinc-950/70 border border-zinc-800 p-2.5 space-y-1"
                >
                  <div className="text-[10px] font-sans font-semibold text-zinc-400">
                    {label}
                  </div>
                  <div className="text-sm font-bold text-zinc-100">
                    {sp.wins}G–{sp.losses}M{" "}
                    <span className="text-[10px] text-zinc-500">
                      ({sp.matches}m)
                    </span>
                  </div>
                  <div className="text-[10px] text-zinc-300">
                    Puan: <strong>{sp.avgRating.toFixed(2)}</strong>
                  </div>
                  <div className="text-[10px] text-zinc-400">
                    Hücum:{" "}
                    {sp.attackEffPct !== null
                      ? `%${sp.attackEffPct.toFixed(1)}`
                      : "—"}
                  </div>
                  <div className="text-[10px] text-zinc-400">
                    Blk/s: {sp.blocksPerSet.toFixed(2)} · Ace/s:{" "}
                    {sp.acesPerSet.toFixed(2)}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>

        {/* Strengths/Weaknesses + Key Players */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <section className="rounded-xl bg-zinc-900/70 border border-zinc-800 p-3.5 space-y-2.5">
            <h3 className="text-xs font-bold text-zinc-100">
              Lig Ortalamasına Göre Güçlü / Zayıf Yönler
            </h3>
            <div className="space-y-2 text-[11px]">
              <div>
                <div className="text-[10px] font-semibold text-emerald-400 mb-1">
                  Güçlü Yönler
                </div>
                {sw.strengths.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {sw.strengths.map((s) => (
                      <span
                        key={s}
                        className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-mono text-[10px]"
                      >
                        {s}
                      </span>
                    ))}
                  </div>
                ) : (
                  <span className="text-zinc-500 text-[10px]">
                    Belirgin pozitif sapma yok (lig ort. civarı)
                  </span>
                )}
              </div>
              <div>
                <div className="text-[10px] font-semibold text-rose-400 mb-1">
                  Gelişime Açık Alanlar
                </div>
                {sw.weaknesses.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {sw.weaknesses.map((w) => (
                      <span
                        key={w}
                        className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-500/30 font-mono text-[10px]"
                      >
                        {w}
                      </span>
                    ))}
                  </div>
                ) : (
                  <span className="text-zinc-500 text-[10px]">
                    Belirgin negatif sapma yok (lig ort. civarı)
                  </span>
                )}
              </div>
            </div>
          </section>

          <section className="rounded-xl bg-zinc-900/70 border border-zinc-800 overflow-hidden">
            <div className="px-3.5 py-2.5 border-b border-zinc-800">
              <h3 className="text-xs font-bold text-zinc-100">Öne Çıkan Oyuncular</h3>
            </div>
            <div className="divide-y divide-zinc-800/50">
              {activeTeam.keyPlayers.map((kp) => (
                <button
                  key={kp.playerId}
                  type="button"
                  onClick={() => onOpenPlayer(activeTeam.name, kp.playerId)}
                  className="w-full px-3.5 py-2 flex items-center justify-between gap-2 hover:bg-zinc-800/40 text-left cursor-pointer"
                >
                  <div className="min-w-0 flex items-center gap-2">
                    <span
                      className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold border ${getPositionBadgeClasses(
                        kp.position
                      )}`}
                    >
                      {kp.position}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-zinc-100 truncate">
                        {kp.name}{" "}
                        {kp.isLimited && (
                          <span className="text-[8px] font-bold px-1 py-0.2 rounded bg-amber-500/20 text-amber-300 border border-amber-500/35">
                            Geçici
                          </span>
                        )}
                      </div>
                      <div className="text-[9px] font-mono text-zinc-500">
                        {kp.matches} maç · {kp.ptsTotal} sayı
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span
                      className={`px-1.5 py-0.5 rounded border font-mono text-[11px] font-bold ${getRatingBadgeClasses(
                        Math.round(kp.avgRating)
                      )}`}
                    >
                      {kp.avgRating.toFixed(2)}
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 text-zinc-600" />
                  </div>
                </button>
              ))}
            </div>
          </section>
        </div>

        {/* Data Provenance Box */}
        <section className="rounded-xl bg-zinc-900/45 border border-zinc-800/80 p-3.5 grid grid-cols-1 md:grid-cols-2 gap-3 text-[10px]">
          <div>
            <div className="font-semibold text-cyan-300 flex items-center gap-1.5 mb-1">
              <Info className="w-3.5 h-3.5" />
              Mevcut Box-Score Metrikleri
            </div>
            <ul className="space-y-0.5 text-zinc-400 list-disc list-inside">
              {TEAM_METRIC_PROVENANCE.available.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
          <div>
            <div className="font-semibold text-amber-300 mb-1">
              Eksik Rally-Seviyesi Metrikler (VBLineup&apos;ta Yok)
            </div>
            <ul className="space-y-0.5 text-zinc-500 list-disc list-inside">
              {TEAM_METRIC_PROVENANCE.unavailable.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        </section>
      </div>
    );
  };

  const renderCompare = () => {
    if (!compareA || !compareB) return null;
    const rows: Array<{
      label: string;
      a: number | null;
      b: number | null;
      suf?: string;
      dec?: number;
    }> = [
      { label: "Ort. Puan", a: compareA.avgPlayerRating, b: compareB.avgPlayerRating, dec: 2 },
      { label: "Son 5 Form", a: compareA.last5AvgRating, b: compareB.last5AvgRating, dec: 2 },
      { label: "Galibiyet %", a: compareA.winPct, b: compareB.winPct, suf: "%", dec: 0 },
      { label: "Hücum Eff%", a: compareA.attackEffPct, b: compareB.attackEffPct, suf: "%", dec: 1 },
      { label: "Manşet Pos%", a: compareA.recPosPct, b: compareB.recPosPct, suf: "%", dec: 1 },
      { label: "Blok / Set", a: compareA.blocksPerSet, b: compareB.blocksPerSet, dec: 2 },
      { label: "Ace / Set", a: compareA.acesPerSet, b: compareB.acesPerSet, dec: 2 },
      { label: "Dig / Set", a: compareA.digsPerSet, b: compareB.digsPerSet, dec: 2 },
      { label: "Sayı / Set", a: compareA.ptsPerSet, b: compareB.ptsPerSet, dec: 2 },
    ];

    return (
      <div className="space-y-3 min-w-0">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <select
            value={compareA.name}
            onChange={(e) => setCompareAName(e.target.value)}
            aria-label="Takım A"
            className="px-3 py-2 rounded-lg bg-zinc-900 border border-emerald-500/40 text-xs font-semibold text-emerald-200 cursor-pointer"
          >
            {teams.map((t) => (
              <option key={t.name} value={t.name}>
                {t.name} ({t.wins}G–{t.losses}M)
              </option>
            ))}
          </select>
          <select
            value={compareB.name}
            onChange={(e) => setCompareBName(e.target.value)}
            aria-label="Takım B"
            className="px-3 py-2 rounded-lg bg-zinc-900 border border-cyan-500/40 text-xs font-semibold text-cyan-200 cursor-pointer"
          >
            {teams.map((t) => (
              <option key={t.name} value={t.name}>
                {t.name} ({t.wins}G–{t.losses}M)
              </option>
            ))}
          </select>
        </div>

        <section className="rounded-xl bg-zinc-900/75 border border-zinc-800 overflow-hidden">
          <div className="px-3.5 py-2.5 border-b border-zinc-800 grid grid-cols-3 text-xs font-bold">
            <span className="text-emerald-300 truncate">{compareA.name}</span>
            <span className="text-center text-[10px] uppercase tracking-wider text-zinc-500 self-center">
              Metrik
            </span>
            <span className="text-cyan-300 text-right truncate">
              {compareB.name}
            </span>
          </div>
          <div className="divide-y divide-zinc-800/50">
            {rows.map((r) => {
              const av = r.a ?? 0;
              const bv = r.b ?? 0;
              const total = Math.max(0.01, Math.abs(av) + Math.abs(bv));
              const aPct = Math.round((Math.max(0, av) / total) * 100);
              const bPct = Math.round((Math.max(0, bv) / total) * 100);
              const dec = r.dec ?? 2;
              const suf = r.suf ?? "";
              return (
                <div key={r.label} className="px-3.5 py-2 space-y-1">
                  <div className="grid grid-cols-3 text-xs font-mono items-center">
                    <span
                      className={
                        av > bv
                          ? "font-bold text-emerald-300"
                          : "text-zinc-300"
                      }
                    >
                      {r.a !== null ? `${av.toFixed(dec)}${suf}` : "—"}
                    </span>
                    <span className="text-center text-[10px] font-sans text-zinc-400">
                      {r.label}
                    </span>
                    <span
                      className={`text-right ${
                        bv > av ? "font-bold text-cyan-300" : "text-zinc-300"
                      }`}
                    >
                      {r.b !== null ? `${bv.toFixed(dec)}${suf}` : "—"}
                    </span>
                  </div>
                  <div className="flex h-1.5 rounded-full overflow-hidden bg-zinc-950 gap-0.5">
                    <div
                      className="h-full bg-emerald-400/80"
                      style={{ width: `${aPct}%` }}
                    />
                    <div
                      className="h-full bg-cyan-400/80"
                      style={{ width: `${bPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Direct H2H Matches */}
        <section className="rounded-xl bg-zinc-900/70 border border-zinc-800 overflow-hidden">
          <div className="px-3.5 py-2.5 border-b border-zinc-800">
            <h3 className="text-xs font-bold text-zinc-100">
              İki Takım Arasındaki Maçlar ({h2hMatches.length})
            </h3>
          </div>
          {h2hMatches.length > 0 ? (
            <div className="divide-y divide-zinc-800/50">
              {h2hMatches.map((m) => (
                <button
                  key={m.matchId}
                  type="button"
                  onClick={() => onOpenMatch(m.matchId)}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 hover:bg-zinc-800/40 cursor-pointer text-left"
                >
                  <div className="text-xs text-zinc-200 truncate">
                    {m.home.name} <span className="text-zinc-500">vs</span>{" "}
                    {m.away.name}
                    <div className="text-[10px] font-mono text-zinc-500">
                      {m.matchDate}
                      {m.week ? ` · ${m.week}. Hafta` : ""}
                    </div>
                  </div>
                  <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-zinc-950 border border-zinc-800 text-zinc-100 shrink-0">
                    {m.homeSets}–{m.awaySets}
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <div className="px-4 py-5 text-center text-[11px] text-zinc-500">
              Yüklü veri setinde bu iki takım arasında oynanmış maç bulunamadı.
            </div>
          )}
        </section>
      </div>
    );
  };

  return (
    <div className="space-y-3 min-w-0">
      <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-zinc-900 border border-zinc-800 flex-wrap">
        <button
          type="button"
          onClick={() => setSubView("rankings")}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
            subView === "rankings"
              ? "bg-zinc-800 text-emerald-300"
              : "text-zinc-400 hover:text-zinc-200"
          }`}
        >
          <BarChart3 className="w-3.5 h-3.5" />
          Sıralama
        </button>
        <button
          type="button"
          onClick={() => setSubView("profile")}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
            subView === "profile"
              ? "bg-zinc-800 text-cyan-300"
              : "text-zinc-400 hover:text-zinc-200"
          }`}
        >
          Takım Profili
        </button>
        <button
          type="button"
          onClick={() => setSubView("compare")}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
            subView === "compare"
              ? "bg-zinc-800 text-amber-300"
              : "text-zinc-400 hover:text-zinc-200"
          }`}
        >
          <Scale className="w-3.5 h-3.5" />
          H2H Kıyas
        </button>
      </div>

      {subView === "rankings" && teamV1Summaries.length > 0 && (
        <section className="rounded-xl bg-zinc-900/70 border border-cyan-500/20 overflow-hidden">
          <div className="px-3.5 py-2.5 border-b border-zinc-800 flex items-center justify-between gap-2 flex-wrap">
            <div>
              <h3 className="text-xs font-bold text-zinc-100 flex items-center gap-1.5">
                Takım Puanı v1 (Deneysel · Analitik Sıralama)
              </h3>
              <p className="text-[10px] text-zinc-500 mt-0.5">
                {TEAM_RATING_ENGINE_VERSION} · Simetrik 2.5–9.5 ölçek · Resmî puan durumunu değiştirmez
              </p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-[10px] text-zinc-500 border-b border-zinc-800/70">
                  <th className="py-1.5 px-3 text-left font-medium">#</th>
                  <th className="py-1.5 px-2 text-left font-medium">Takım</th>
                  <th className="py-1.5 px-2 text-center font-medium">G–M</th>
                  <th className="py-1.5 px-2 text-right font-medium">Sezon</th>
                  <th className="py-1.5 px-2 text-right font-medium">Son 5</th>
                  <th className="py-1.5 px-2 text-right font-medium hidden sm:table-cell">Ev</th>
                  <th className="py-1.5 px-2 text-right font-medium hidden sm:table-cell">Dep</th>
                  <th className="py-1.5 px-3 text-right font-medium">Elo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/40 font-mono">
                {teamV1Summaries.map((s, idx) => (
                  <tr
                    key={s.team}
                    onClick={() => {
                      setSelectedTeamName(s.team);
                      setSubView("profile");
                    }}
                    className="hover:bg-zinc-800/35 cursor-pointer"
                  >
                    <td className="py-1.5 px-3 text-zinc-500">{idx + 1}</td>
                    <td className="py-1.5 px-2 font-sans font-semibold text-zinc-100 truncate max-w-[160px]">
                      {s.team}
                    </td>
                    <td className="py-1.5 px-2 text-center text-zinc-300">
                      {s.wins}–{s.losses}
                    </td>
                    <td className="py-1.5 px-2 text-right font-bold text-emerald-300">
                      {s.avgRating.toFixed(2)}
                    </td>
                    <td className="py-1.5 px-2 text-right text-cyan-300">
                      {s.last5AvgRating !== null ? s.last5AvgRating.toFixed(2) : "—"}
                    </td>
                    <td className="py-1.5 px-2 text-right text-zinc-300 hidden sm:table-cell">
                      {s.homeAvgRating !== null ? s.homeAvgRating.toFixed(2) : "—"}
                    </td>
                    <td className="py-1.5 px-2 text-right text-zinc-300 hidden sm:table-cell">
                      {s.awayAvgRating !== null ? s.awayAvgRating.toFixed(2) : "—"}
                    </td>
                    <td className="py-1.5 px-3 text-right text-zinc-400">
                      {Math.round(s.currentElo)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {subView === "rankings"
        ? renderRankings()
        : subView === "profile"
          ? renderProfile()
          : renderCompare()}
    </div>
  );
}
