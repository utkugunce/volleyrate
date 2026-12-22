"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  Crown,
  Database,
  FileJson,
  Trash2,
  Trophy,
  Upload,
} from "lucide-react";
import {
  dbLoadVBLineupBaseline,
  dbLoadVBLineupDataset,
  dbSaveVBLineupBaseline,
  dbSaveVBLineupDataset,
} from "@/lib/db";
import {
  buildDreamTeamVBLineup,
  rateVBLineupPlayer,
  selectOverallMvpVBLineup,
  VBLINEUP_ALL_SKILLS,
  VBLINEUP_ENGINE_VERSION,
  VBLINEUP_FALLBACK_BASELINE,
  VBLineupBaseline,
  VBLineupRatedPlayer,
} from "@/lib/scoring-vblineup-v2";
import {
  getPositionBadgeClasses,
  getRatingBadgeClasses,
} from "@/lib/scoring";
import { Position } from "@/lib/types";
import {
  isVBLineupMatch,
  normalizeVBLineupMatch,
  VBLineupMatchRaw,
  VBLineupNormalizedMatch,
} from "@/lib/vblineup-adapter";

type SubView = "match" | "season" | "dream";

export function VBLineupV2Panel() {
  const [rawMatches, setRawMatches] = useState<VBLineupMatchRaw[]>([]);
  const [baseline, setBaseline] = useState<VBLineupBaseline>(
    VBLINEUP_FALLBACK_BASELINE
  );
  const [subView, setSubView] = useState<SubView>("match");
  const [selectedMatchId, setSelectedMatchId] = useState<string>("");
  const [weekFilter, setWeekFilter] = useState<"ALL" | number>("ALL");
  const [posFilter, setPosFilter] = useState<"ALL" | Position>("ALL");
  const [minMatches, setMinMatches] = useState<number>(2);
  const [expandedPlayerId, setExpandedPlayerId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const matchFileRef = useRef<HTMLInputElement>(null);
  const baselineFileRef = useRef<HTMLInputElement>(null);

  // Load persisted local dataset & baseline from IndexedDB on mount
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const [mList, bLoaded] = await Promise.all([
        dbLoadVBLineupDataset(),
        dbLoadVBLineupBaseline(),
      ]);
      if (cancelled) return;
      if (mList.length > 0) {
        setRawMatches(mList);
        setSelectedMatchId(mList[0].match_id);
      }
      if (bLoaded) {
        setBaseline(bLoaded);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const normalizedMatches = useMemo<VBLineupNormalizedMatch[]>(() => {
    return rawMatches
      .map((r) => {
        try {
          return normalizeVBLineupMatch(r);
        } catch {
          return null;
        }
      })
      .filter(
        (m): m is VBLineupNormalizedMatch => m !== null && m.boxscoreComplete
      )
      .sort((a, b) => b.matchDate.localeCompare(a.matchDate));
  }, [rawMatches]);

  const availableWeeks = useMemo(() => {
    const set = new Set<number>();
    for (const m of normalizedMatches) {
      if (m.week) set.add(m.week);
    }
    return Array.from(set).sort((a, b) => b - a);
  }, [normalizedMatches]);

  const scopedMatches = useMemo(() => {
    if (weekFilter === "ALL") return normalizedMatches;
    return normalizedMatches.filter((m) => m.week === weekFilter);
  }, [normalizedMatches, weekFilter]);

  const activeMatch = useMemo(() => {
    if (scopedMatches.length === 0) return null;
    return (
      scopedMatches.find((m) => m.matchId === selectedMatchId) ??
      scopedMatches[0]
    );
  }, [scopedMatches, selectedMatchId]);

  const ratedActiveMatch = useMemo(() => {
    if (!activeMatch) return null;
    const home = activeMatch.home.players.map((p) =>
      rateVBLineupPlayer(p, baseline)
    );
    const away = activeMatch.away.players.map((p) =>
      rateVBLineupPlayer(p, baseline)
    );
    const all = [...home, ...away];
    const mvp = selectOverallMvpVBLineup(all);
    return { home, away, all, mvp };
  }, [activeMatch, baseline]);

  // Season aggregation (strictly excludes incomplete matches)
  const seasonPlayers = useMemo(() => {
    const map = new Map<
      string,
      {
        playerId: string;
        name: string;
        team: string;
        position: Position;
        matches: number;
        setsTotal: number;
        ratingSum: number;
        covSum: number;
        limitedCount: number;
        provisionalCount: number;
        ptsTotal: number;
        acesTotal: number;
        blocksTotal: number;
        digsTotal: number;
      }
    >();

    for (const m of scopedMatches) {
      for (const side of [m.home, m.away]) {
        for (const p of side.players) {
          if (!p.isActive || !p.position) continue;
          const r = rateVBLineupPlayer(p, baseline);
          const key = `${side.name}::${p.playerId}`;
          let acc = map.get(key);
          if (!acc) {
            acc = {
              playerId: p.playerId,
              name: p.name,
              team: side.name,
              position: p.position,
              matches: 0,
              setsTotal: 0,
              ratingSum: 0,
              covSum: 0,
              limitedCount: 0,
              provisionalCount: 0,
              ptsTotal: 0,
              acesTotal: 0,
              blocksTotal: 0,
              digsTotal: 0,
            };
            map.set(key, acc);
          }
          acc.matches++;
          acc.setsTotal += p.setsPlayed ?? 0;
          acc.ratingSum += r.exactRating;
          acc.covSum += r.coverage;
          if (r.limitedCoverage) acc.limitedCount++;
          if (r.provisional) acc.provisionalCount++;
          acc.ptsTotal += p.points ?? 0;
          acc.acesTotal += p.aces ?? 0;
          acc.blocksTotal += p.blockPoints ?? 0;
          acc.digsTotal += p.digs ?? 0;
        }
      }
    }

    return Array.from(map.values())
      .map((a) => ({
        ...a,
        avgRating: a.matches > 0 ? a.ratingSum / a.matches : 0,
        avgCoverage: a.matches > 0 ? a.covSum / a.matches : 0,
        isLimited: a.limitedCount > 0 || a.position === "S",
        isProvisional: a.provisionalCount > 0 || a.position === "S",
      }))
      .sort((a, b) => b.avgRating - a.avgRating);
  }, [scopedMatches, baseline]);

  const qualifiedSeasonPlayers = useMemo(() => {
    const effMin = scopedMatches.length < minMatches ? 1 : minMatches;
    return seasonPlayers.filter((p) => p.matches >= effMin);
  }, [seasonPlayers, minMatches, scopedMatches.length]);

  const filteredSeason = useMemo(() => {
    return qualifiedSeasonPlayers.filter((p) =>
      posFilter === "ALL" ? true : p.position === posFilter
    );
  }, [qualifiedSeasonPlayers, posFilter]);

  const seasonMvp = useMemo(() => {
    const eligible = qualifiedSeasonPlayers.filter((p) => !p.isLimited);
    return eligible[0] ?? null;
  }, [qualifiedSeasonPlayers]);

  const dreamTeam = useMemo(() => {
    if (subView === "dream" && scopedMatches.length > 0) {
      const pseudo: VBLineupRatedPlayer[] = qualifiedSeasonPlayers.map((p) => ({
        playerId: p.playerId,
        name: `${p.name} (${p.team})`,
        jerseyNumber: 0,
        position: p.position,
        sourcePosition: p.position,
        setsPlayed: p.setsTotal,
        isActive: true,
        engineVersion: VBLINEUP_ENGINE_VERSION,
        baselineVersion: baseline.baselineVersion,
        coverage: p.avgCoverage,
        confidence: 1,
        limitedCoverage: p.isLimited,
        provisional: p.isProvisional,
        provisionalReasons: p.isLimited ? ["Limited coverage"] : [],
        rawZ: 0,
        calibratedZ: 0,
        exactRating: p.avgRating,
        displayRating: Math.round(p.avgRating),
        skills: {} as VBLineupRatedPlayer["skills"],
      }));
      return buildDreamTeamVBLineup(pseudo);
    }
    return [];
  }, [subView, scopedMatches.length, qualifiedSeasonPlayers, baseline]);

  const handleImportMatches = async (file: File) => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      const list = Array.isArray(parsed)
        ? parsed
        : parsed &&
            typeof parsed === "object" &&
            Array.isArray((parsed as { matches?: unknown[] }).matches)
          ? (parsed as { matches: unknown[] }).matches
          : [];
      const valid = list.filter(isVBLineupMatch);
      if (valid.length === 0) {
        setErrorMsg(
          "Dosyada geçerli vblineup-boxscore-0.1 maç verisi bulunamadı."
        );
        return;
      }
      await dbSaveVBLineupDataset(valid);
      setRawMatches(valid);
      setSelectedMatchId(valid[0].match_id);
      setStatusMsg(`${valid.length} VBLineup maçı yerel olarak kaydedildi.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Dosya okunamadı.");
    }
  };

  const handleImportBaseline = async (file: File) => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as VBLineupBaseline;
      if (!parsed?.baselineVersion || !parsed?.skills || !parsed?.roleZShift) {
        setErrorMsg("Geçersiz baseline JSON formatı.");
        return;
      }
      await dbSaveVBLineupBaseline(parsed);
      setBaseline(parsed);
      setStatusMsg(
        `Baseline yüklendi: ${parsed.baselineVersion} (${parsed.calibrationMatches} maç)`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Baseline okunamadı.");
    }
  };

  const handleClearLocal = async () => {
    await Promise.all([
      dbSaveVBLineupDataset([]),
      dbSaveVBLineupBaseline(null),
    ]);
    setRawMatches([]);
    setBaseline(VBLINEUP_FALLBACK_BASELINE);
    setSelectedMatchId("");
    setStatusMsg("Yerel v2 veri ve baseline temizlendi.");
  };

  const renderTeamTable = (title: string, players: VBLineupRatedPlayer[]) => {
    const active = players
      .filter((p) => p.isActive)
      .sort((a, b) => b.exactRating - a.exactRating);
    return (
      <section className="rounded-2xl bg-zinc-900/70 border border-zinc-800 overflow-hidden">
        <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between">
          <h3 className="text-sm font-bold text-zinc-100">{title}</h3>
          <span className="text-[11px] text-zinc-400 font-mono">
            {active.length} aktif
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-zinc-800/80 text-[10px] uppercase tracking-wider text-zinc-500">
                <th className="py-2 pl-4 pr-2">Oyuncu</th>
                <th className="py-2 px-2 text-center">Poz.</th>
                <th className="py-2 px-2 text-center">Set</th>
                <th className="py-2 px-2 text-right">Kapsam</th>
                <th className="py-2 pl-2 pr-4 text-right">Puan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/50">
              {active.map((p) => {
                const open = expandedPlayerId === `${title}-${p.playerId}`;
                return (
                  <tr
                    key={p.playerId}
                    onClick={() =>
                      setExpandedPlayerId(open ? null : `${title}-${p.playerId}`)
                    }
                    className={`cursor-pointer transition-colors ${
                      open ? "bg-zinc-800/70" : "hover:bg-zinc-800/40"
                    }`}
                  >
                    <td className="py-2 pl-4 pr-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-medium text-zinc-100">
                          {p.name}
                        </span>
                        {p.limitedCoverage && (
                          <span
                            title={p.provisionalReasons.join(" · ")}
                            className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/35"
                          >
                            Geçici
                          </span>
                        )}
                      </div>
                      {open && (
                        <div className="mt-2 grid grid-cols-1 gap-1 text-[10px] font-mono bg-zinc-950/70 p-2 rounded-lg border border-zinc-800">
                          {VBLINEUP_ALL_SKILLS.map((k) => {
                            const s = p.skills[k];
                            return (
                              <div
                                key={k}
                                className="flex items-center justify-between gap-3"
                              >
                                <span className="text-zinc-400 uppercase w-16">
                                  {k}
                                </span>
                                <span className="text-zinc-300">
                                  {s.observed
                                    ? s.neutralized
                                      ? "nötr (0 deneme)"
                                      : `${s.rawValue !== null ? s.rawValue.toFixed(1) : "—"} (${s.perSet?.toFixed(2)}/s)`
                                    : "eksik"}
                                </span>
                                <span
                                  className={
                                    s.contribution > 0.05
                                      ? "text-emerald-300"
                                      : s.contribution < -0.05
                                        ? "text-rose-300"
                                        : "text-zinc-500"
                                  }
                                >
                                  z={s.zClipped.toFixed(2)} ({s.contribution >= 0 ? "+" : ""}
                                  {s.contribution.toFixed(2)})
                                </span>
                              </div>
                            );
                          })}
                          <div className="pt-1 mt-1 border-t border-zinc-800 text-[9px] text-zinc-500">
                            {p.engineVersion} · {p.baselineVersion} · conf=
                            {p.confidence.toFixed(2)}
                            {p.skills.attack.derivation === "interval_estimate" &&
                            p.skills.attack.uncertaintyRange
                              ? ` · atk_aralık=[${p.skills.attack.uncertaintyRange[0]},${p.skills.attack.uncertaintyRange[1]}]`
                              : ""}
                          </div>
                        </div>
                      )}
                    </td>
                    <td className="py-2 px-2 text-center">
                      {p.position && (
                        <span
                          className={`inline-flex px-1.5 py-0.5 rounded text-[10px] font-mono font-bold border ${getPositionBadgeClasses(
                            p.position
                          )}`}
                        >
                          {p.position}
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-2 text-center font-mono text-xs text-zinc-300">
                      {p.setsPlayed}
                    </td>
                    <td className="py-2 px-2 text-right font-mono text-[11px] text-zinc-400">
                      %{Math.round(p.coverage * 100)}
                    </td>
                    <td className="py-2 pl-2 pr-4 text-right">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-lg border font-mono text-xs font-bold ${getRatingBadgeClasses(
                          p.displayRating
                        )}`}
                      >
                        {p.exactRating.toFixed(2)}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    );
  };

  return (
    <div className="space-y-5">
      {/* Pilot Control Bar */}
      <section className="rounded-2xl bg-zinc-900/70 border border-cyan-500/30 p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-cyan-300">
                <Database className="w-3.5 h-3.5" />
                VolleyRate v2 — VBLineup Yerel Pilot
              </span>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-300 border border-zinc-700">
                {VBLINEUP_ENGINE_VERSION}
              </span>
              <span
                className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                  baseline.calibrated
                    ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/35"
                    : "bg-amber-500/15 text-amber-300 border-amber-500/35"
                }`}
              >
                {baseline.baselineVersion}
                {baseline.calibrated
                  ? ` (${baseline.calibrationMatches} maç)`
                  : " (eğitilmemiş prior)"}
              </span>
            </div>
            <p className="text-[11px] text-zinc-400">
              Veriler ve baseline yalnızca tarayıcınızda (IndexedDB) saklanır;
              depoya veya GitHub Pages&apos;e gömülmez.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => matchFileRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 text-xs font-semibold border border-emerald-500/35 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              matches.json Yükle ({normalizedMatches.length})
            </button>
            <button
              type="button"
              onClick={() => baselineFileRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 text-xs font-semibold border border-cyan-500/35 cursor-pointer"
            >
              <FileJson className="w-3.5 h-3.5" />
              baseline.json Yükle
            </button>
            {(normalizedMatches.length > 0 || baseline.calibrated) && (
              <button
                type="button"
                onClick={() => void handleClearLocal()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-xs border border-rose-500/30 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Temizle
              </button>
            )}
            <input
              ref={matchFileRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleImportMatches(f);
                e.target.value = "";
              }}
            />
            <input
              ref={baselineFileRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleImportBaseline(f);
                e.target.value = "";
              }}
            />
          </div>
        </div>

        {statusMsg && (
          <div className="text-[11px] text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 rounded-lg px-3 py-1.5">
            {statusMsg}
          </div>
        )}
        {errorMsg && (
          <div className="text-[11px] text-rose-300 bg-rose-500/10 border border-rose-500/25 rounded-lg px-3 py-1.5 flex items-center gap-2">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            {errorMsg}
          </div>
        )}
      </section>

      {normalizedMatches.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 p-10 text-center space-y-3">
          <FileJson className="w-8 h-8 text-cyan-400 mx-auto" />
          <h3 className="text-sm font-semibold text-zinc-100">
            Yerel VBLineup JSON Dosyasını Seçin
          </h3>
          <p className="text-xs text-zinc-400 max-w-md mx-auto">
            Bilgisayarınızdaki{" "}
            <code className="text-zinc-200">
              %USERPROFILE%\VolleyRateData\vblineup\matches.json
            </code>{" "}
            ve isteğe bağlı{" "}
            <code className="text-zinc-200">vblineup-v2-baseline.json</code>{" "}
            dosyalarını yukarıdan yükleyin.
          </p>
        </div>
      ) : (
        <>
          {/* Sub-view Switcher + Week Filter */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-zinc-900 border border-zinc-800">
              <button
                type="button"
                onClick={() => setSubView("match")}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                  subView === "match"
                    ? "bg-zinc-800 text-emerald-300"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                Maç Analizi
              </button>
              <button
                type="button"
                onClick={() => setSubView("season")}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                  subView === "season"
                    ? "bg-zinc-800 text-cyan-300"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <BarChart3 className="w-3.5 h-3.5" />
                Sezon ({scopedMatches.length})
              </button>
              <button
                type="button"
                onClick={() => setSubView("dream")}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                  subView === "dream"
                    ? "bg-zinc-800 text-amber-300"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <Crown className="w-3.5 h-3.5" />
                Rüya Takım
              </button>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <select
                value={weekFilter}
                onChange={(e) =>
                  setWeekFilter(
                    e.target.value === "ALL" ? "ALL" : Number(e.target.value)
                  )
                }
                aria-label="Hafta filtresi"
                className="px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-zinc-200 cursor-pointer"
              >
                <option value="ALL">Tüm Haftalar ({normalizedMatches.length})</option>
                {availableWeeks.map((w) => (
                  <option key={w} value={w}>
                    {w}. Hafta
                  </option>
                ))}
              </select>
            </div>
          </div>

          {subView === "match" && activeMatch && ratedActiveMatch && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <select
                  value={activeMatch.matchId}
                  onChange={(e) => setSelectedMatchId(e.target.value)}
                  aria-label="Maç seç"
                  className="px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-700 text-xs font-medium text-zinc-100 max-w-lg cursor-pointer"
                >
                  {scopedMatches.map((m) => (
                    <option key={m.matchId} value={m.matchId}>
                      {m.matchDate} · {m.week ? `${m.week}.H · ` : ""}
                      {m.title}
                    </option>
                  ))}
                </select>
                {ratedActiveMatch.mvp && (
                  <span className="inline-flex items-center gap-1.5 text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 px-3 py-1.5 rounded-full">
                    <Trophy className="w-3.5 h-3.5" />
                    Genel MVP: {ratedActiveMatch.mvp.name} (
                    {ratedActiveMatch.mvp.position}) —{" "}
                    {ratedActiveMatch.mvp.exactRating.toFixed(2)}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
                {renderTeamTable(activeMatch.home.name, ratedActiveMatch.home)}
                {renderTeamTable(activeMatch.away.name, ratedActiveMatch.away)}
              </div>
              <p className="text-[11px] text-zinc-500">
                Herhangi bir oyuncu satırına tıklayarak 5 beceri kırılımını (z,
                katkı, kapsam, güven, aralık belirsizliği) görebilirsiniz.
                Pasörler ve sınırlı kapsamlı oyuncular genel MVP dışındadır.
              </p>
            </div>
          )}

          {subView === "season" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {(["ALL", "OH", "OPP", "MB", "S", "L"] as const).map((pf) => (
                    <button
                      key={pf}
                      type="button"
                      onClick={() => setPosFilter(pf)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-semibold border cursor-pointer ${
                        posFilter === pf
                          ? "bg-zinc-800 text-cyan-300 border-cyan-500/40"
                          : "bg-zinc-900 text-zinc-400 border-zinc-800"
                      }`}
                    >
                      {pf === "ALL" ? "Tümü" : pf}
                    </button>
                  ))}
                  <select
                    value={minMatches}
                    onChange={(e) => setMinMatches(Number(e.target.value))}
                    aria-label="Minimum maç sayısı"
                    className="px-2.5 py-1 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-zinc-200 cursor-pointer"
                  >
                    <option value={1}>En az 1 maç</option>
                    <option value={2}>En az 2 maç</option>
                    <option value={3}>En az 3 maç</option>
                    <option value={5}>En az 5 maç</option>
                  </select>
                </div>

                {seasonMvp && (
                  <span className="inline-flex items-center gap-1.5 text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 px-3 py-1 rounded-full">
                    <Trophy className="w-3.5 h-3.5" />
                    Sezon MVP (Tam Kapsam): {seasonMvp.name} (
                    {seasonMvp.avgRating.toFixed(2)})
                  </span>
                )}
              </div>

              <div className="rounded-2xl bg-zinc-900/70 border border-zinc-800 overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-zinc-800 text-[10px] uppercase tracking-wider text-zinc-500">
                      <th className="py-2.5 pl-4 pr-2">#</th>
                      <th className="py-2.5 px-2">Oyuncu</th>
                      <th className="py-2.5 px-2 text-center">Poz.</th>
                      <th className="py-2.5 px-2 text-center">Maç (Set)</th>
                      <th className="py-2.5 px-2 text-right">Sayı / Blk / Ace / Dig</th>
                      <th className="py-2.5 px-2 text-right">Kapsam</th>
                      <th className="py-2.5 pl-2 pr-4 text-right">Ort. Puan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/50">
                    {filteredSeason.map((p, idx) => (
                      <tr key={`${p.team}-${p.playerId}`} className="hover:bg-zinc-800/40">
                        <td className="py-2 pl-4 pr-2 font-mono text-xs text-zinc-500">
                          {idx + 1}
                        </td>
                        <td className="py-2 px-2">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-medium text-zinc-100">
                              {p.name}
                            </span>
                            {p.isLimited && (
                              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/35">
                                Geçici
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-zinc-400">{p.team}</div>
                        </td>
                        <td className="py-2 px-2 text-center">
                          <span
                            className={`inline-flex px-1.5 py-0.5 rounded text-[10px] font-mono font-bold border ${getPositionBadgeClasses(
                              p.position
                            )}`}
                          >
                            {p.position}
                          </span>
                        </td>
                        <td className="py-2 px-2 text-center font-mono text-xs text-zinc-300">
                          {p.matches} ({p.setsTotal})
                        </td>
                        <td className="py-2 px-2 text-right font-mono text-[11px] text-zinc-300">
                          {p.ptsTotal} / {p.blocksTotal} / {p.acesTotal} /{" "}
                          {p.digsTotal}
                        </td>
                        <td className="py-2 px-2 text-right font-mono text-[11px] text-zinc-400">
                          %{Math.round(p.avgCoverage * 100)}
                        </td>
                        <td className="py-2 pl-2 pr-4 text-right">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-lg border font-mono text-xs font-bold ${getRatingBadgeClasses(
                              Math.round(p.avgRating)
                            )}`}
                          >
                            {p.avgRating.toFixed(2)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {subView === "dream" && (
            <section className="rounded-2xl bg-gradient-to-br from-emerald-950/35 via-zinc-900/80 to-cyan-950/30 border border-emerald-500/25 p-5 space-y-4">
              <div className="flex items-center gap-2.5">
                <Crown className="w-5 h-5 text-amber-300" />
                <div>
                  <h3 className="text-sm font-bold text-zinc-100">
                    {weekFilter === "ALL"
                      ? "Sezonun Rüya Takımı (v2)"
                      : `${weekFilter}. Haftanın Rüya Takımı (v2)`}
                  </h3>
                  <p className="text-[11px] text-zinc-400">
                    Sınırlı kapsamlı ve Pasör slotları açıkça{" "}
                    <strong className="text-amber-300">Geçici</strong> olarak
                    etiketlenir.
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-2.5">
                {dreamTeam.map((slot, i) => (
                  <div
                    key={`${slot.position}-${i}`}
                    className="rounded-xl bg-zinc-950/70 border border-zinc-800 p-3 flex flex-col justify-between gap-2 min-h-[112px]"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold border ${getPositionBadgeClasses(
                          slot.position
                        )}`}
                      >
                        {slot.position}
                      </span>
                      {slot.player && (
                        <span
                          className={`px-1.5 py-0.5 rounded-md border font-mono text-[10px] font-bold ${getRatingBadgeClasses(
                            Math.round(slot.player.exactRating)
                          )}`}
                        >
                          {slot.player.exactRating.toFixed(2)}
                        </span>
                      )}
                    </div>
                    {slot.player ? (
                      <div className="space-y-1">
                        <div className="text-[11px] font-semibold text-zinc-100 leading-tight">
                          {slot.player.name}
                        </div>
                        {slot.provisional && (
                          <span className="inline-block text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/35">
                            Geçici
                          </span>
                        )}
                      </div>
                    ) : (
                      <div className="text-[10px] text-zinc-600">—</div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
