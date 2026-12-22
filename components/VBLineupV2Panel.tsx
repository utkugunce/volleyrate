"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowUpDown,
  BarChart3,
  CalendarDays,
  ChevronRight,
  Crown,
  Database,
  FileJson,
  LayoutDashboard,
  Search,
  Settings,
  Sparkles,
  Trash2,
  Trophy,
  Upload,
  Users,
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
  VBLineupNormalizedPlayer,
} from "@/lib/vblineup-adapter";
import { RatingDetailDrawer } from "./RatingDetailDrawer";
import {
  PlayerMatchLog,
  PlayerProfileSummary,
  PlayerProfileView,
} from "./PlayerProfileView";

type NavTab = "dashboard" | "matches" | "players" | "season" | "settings";
type SeasonViewMode = "table" | "dream";
type MatchSortKey = "rating" | "points";

interface PlayerSeasonAgg {
  key: string;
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
  avgRating: number;
  avgCoverage: number;
  isLimited: boolean;
  isProvisional: boolean;
}

interface RatedMatchPlayerRef {
  player: VBLineupRatedPlayer;
  raw: VBLineupNormalizedPlayer;
  team: string;
  matchId: string;
  matchDate: string;
  pts: number;
  blocks: number;
  aces: number;
  digs: number;
}

interface DrawerSelection {
  player: VBLineupRatedPlayer;
  rawPlayer: VBLineupNormalizedPlayer | null;
  teamName: string;
  matchTitle: string;
  matchDate: string;
}

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "matches", label: "Maçlar", icon: CalendarDays },
  { id: "players", label: "Oyuncular", icon: Users },
  { id: "season", label: "Sezon", icon: BarChart3 },
  { id: "settings", label: "Ayarlar", icon: Settings },
];

export function VBLineupV2Panel() {
  const [rawMatches, setRawMatches] = useState<VBLineupMatchRaw[]>([]);
  const [baseline, setBaseline] = useState<VBLineupBaseline>(
    VBLINEUP_FALLBACK_BASELINE
  );
  const [isBootstrapping, setIsBootstrapping] = useState(true);
  const [activeTab, setActiveTab] = useState<NavTab>("dashboard");
  const [leagueFilter, setLeagueFilter] = useState<string>("ALL");
  const [weekFilter, setWeekFilter] = useState<"ALL" | number>("ALL");
  const [selectedMatchId, setSelectedMatchId] = useState<string>("");
  const [matchSortKey, setMatchSortKey] = useState<MatchSortKey>("rating");
  const [drawerSel, setDrawerSel] = useState<DrawerSelection | null>(null);
  const [selectedProfileKey, setSelectedProfileKey] = useState<string | null>(
    null
  );
  const [seasonSubView, setSeasonSubView] = useState<SeasonViewMode>("table");
  const [posFilter, setPosFilter] = useState<"ALL" | Position>("ALL");
  const [playerQuery, setPlayerQuery] = useState<string>("");
  const [minMatches, setMinMatches] = useState<number>(2);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const matchFileRef = useRef<HTMLInputElement>(null);
  const baselineFileRef = useRef<HTMLInputElement>(null);

  // Load persisted local dataset & baseline from IndexedDB on mount
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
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
      } finally {
        if (!cancelled) setIsBootstrapping(false);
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

  const availableLeagues = useMemo(() => {
    const set = new Set<string>();
    for (const m of normalizedMatches) {
      if (m.competition) set.add(m.competition);
    }
    return Array.from(set).sort();
  }, [normalizedMatches]);

  const leagueMatches = useMemo(() => {
    if (leagueFilter === "ALL") return normalizedMatches;
    return normalizedMatches.filter((m) => m.competition === leagueFilter);
  }, [normalizedMatches, leagueFilter]);

  const availableWeeks = useMemo(() => {
    const set = new Set<number>();
    for (const m of leagueMatches) {
      if (m.week) set.add(m.week);
    }
    return Array.from(set).sort((a, b) => b - a);
  }, [leagueMatches]);

  const scopedMatches = useMemo(() => {
    if (weekFilter === "ALL") return leagueMatches;
    return leagueMatches.filter((m) => m.week === weekFilter);
  }, [leagueMatches, weekFilter]);

  // Dataset date range for Data Center metadata
  const datasetMeta = useMemo(() => {
    if (normalizedMatches.length === 0) {
      return { dateRange: "—", seasons: "—", weeksCount: 0 };
    }
    const dates = normalizedMatches.map((m) => m.matchDate).filter(Boolean).sort();
    const seasons = Array.from(
      new Set(normalizedMatches.map((m) => m.season).filter(Boolean))
    );
    const weeks = new Set(
      normalizedMatches.map((m) => m.week).filter((w): w is number => Boolean(w))
    );
    return {
      dateRange:
        dates.length > 0 ? `${dates[0]} — ${dates[dates.length - 1]}` : "—",
      seasons: seasons.length > 0 ? seasons.join(", ") : "—",
      weeksCount: weeks.size,
    };
  }, [normalizedMatches]);

  // Full-league player profiles (always includes full match logs for Last 5 Form & comparison)
  const playerProfiles = useMemo<PlayerProfileSummary[]>(() => {
    const map = new Map<
      string,
      {
        key: string;
        playerId: string;
        name: string;
        team: string;
        position: Position;
        setsTotal: number;
        ratingSum: number;
        covSum: number;
        limitedCount: number;
        ptsTotal: number;
        blocksTotal: number;
        acesTotal: number;
        digsTotal: number;
        logs: PlayerMatchLog[];
      }
    >();

    for (const m of leagueMatches) {
      const sides = [
        {
          side: m.home,
          opponent: m.away.name,
          scoreLabel: `${m.homeSets}–${m.awaySets}`,
        },
        {
          side: m.away,
          opponent: m.home.name,
          scoreLabel: `${m.awaySets}–${m.homeSets}`,
        },
      ];
      for (const { side, opponent, scoreLabel } of sides) {
        for (const p of side.players) {
          if (!p.isActive || !p.position) continue;
          const r = rateVBLineupPlayer(p, baseline);
          const key = `${side.name}::${p.playerId}`;
          let acc = map.get(key);
          if (!acc) {
            acc = {
              key,
              playerId: p.playerId,
              name: p.name,
              team: side.name,
              position: p.position,
              setsTotal: 0,
              ratingSum: 0,
              covSum: 0,
              limitedCount: 0,
              ptsTotal: 0,
              blocksTotal: 0,
              acesTotal: 0,
              digsTotal: 0,
              logs: [],
            };
            map.set(key, acc);
          }
          acc.setsTotal += p.setsPlayed ?? 0;
          acc.ratingSum += r.exactRating;
          acc.covSum += r.coverage;
          if (r.limitedCoverage) acc.limitedCount++;
          const pts = p.points ?? 0;
          const blocks = p.blockPoints ?? 0;
          const aces = p.aces ?? 0;
          const digs = p.digs ?? 0;
          acc.ptsTotal += pts;
          acc.blocksTotal += blocks;
          acc.acesTotal += aces;
          acc.digsTotal += digs;
          acc.logs.push({
            matchId: m.matchId,
            matchDate: m.matchDate,
            week: m.week,
            opponent,
            scoreLabel,
            setsPlayed: p.setsPlayed ?? 0,
            exactRating: r.exactRating,
            displayRating: r.displayRating,
            coverage: r.coverage,
            limitedCoverage: r.limitedCoverage,
            pts,
            blocks,
            aces,
            digs,
          });
        }
      }
    }

    return Array.from(map.values())
      .map((a) => {
        const count = a.logs.length;
        return {
          key: a.key,
          playerId: a.playerId,
          name: a.name,
          team: a.team,
          position: a.position,
          matches: count,
          setsTotal: a.setsTotal,
          avgRating: count > 0 ? a.ratingSum / count : 0,
          avgCoverage: count > 0 ? a.covSum / count : 0,
          isLimited: a.limitedCount > 0 || a.position === "S",
          ptsPerMatch: count > 0 ? a.ptsTotal / count : 0,
          blocksPerMatch: count > 0 ? a.blocksTotal / count : 0,
          acesPerMatch: count > 0 ? a.acesTotal / count : 0,
          digsPerMatch: count > 0 ? a.digsTotal / count : 0,
          logs: a.logs,
        };
      })
      .sort((a, b) => b.avgRating - a.avgRating);
  }, [leagueMatches, baseline]);

  const activeProfile = useMemo(() => {
    if (!selectedProfileKey) return null;
    return playerProfiles.find((p) => p.key === selectedProfileKey) ?? null;
  }, [playerProfiles, selectedProfileKey]);

  // Dashboard scope: selected week, or latest available week when ALL is active
  const dashboardWeek = useMemo<number | null>(() => {
    if (weekFilter !== "ALL") return weekFilter;
    return availableWeeks.length > 0 ? availableWeeks[0] : null;
  }, [weekFilter, availableWeeks]);

  const dashboardMatches = useMemo(() => {
    if (dashboardWeek === null) return leagueMatches.slice(0, 6);
    return leagueMatches.filter((m) => m.week === dashboardWeek);
  }, [leagueMatches, dashboardWeek]);

  const dashboardSummary = useMemo(() => {
    const refs: RatedMatchPlayerRef[] = [];
    for (const m of dashboardMatches) {
      for (const side of [m.home, m.away]) {
        for (const p of side.players) {
          if (!p.isActive || !p.position) continue;
          const rated = rateVBLineupPlayer(p, baseline);
          refs.push({
            player: rated,
            raw: p,
            team: side.name,
            matchId: m.matchId,
            matchDate: m.matchDate,
            pts: p.points ?? 0,
            blocks: p.blockPoints ?? 0,
            aces: p.aces ?? 0,
            digs: p.digs ?? 0,
          });
        }
      }
    }

    const allRated = refs.map((r) => r.player);
    const mvpRated = selectOverallMvpVBLineup(allRated);
    const mvpRef = mvpRated
      ? refs.find(
          (r) =>
            r.player.playerId === mvpRated.playerId &&
            r.player.exactRating === mvpRated.exactRating
        ) ?? null
      : null;

    const fullCovCount = allRated.filter((r) => !r.limitedCoverage).length;
    const avgRating =
      allRated.length > 0
        ? allRated.reduce((acc, r) => acc + r.exactRating, 0) / allRated.length
        : 0;

    const dreamPseudo: VBLineupRatedPlayer[] = refs.map((r) => ({
      ...r.player,
      name: `${r.player.name} (${r.team})`,
    }));
    const dreamTeam =
      dreamPseudo.length > 0 ? buildDreamTeamVBLineup(dreamPseudo) : [];

    const highlights = [...refs]
      .sort((a, b) => b.player.exactRating - a.player.exactRating)
      .slice(0, 6);

    return {
      mvpRef,
      dreamTeam,
      highlights,
      activePlayers: allRated.length,
      fullCovPct:
        allRated.length > 0
          ? Math.round((fullCovCount / allRated.length) * 100)
          : 0,
      avgRating,
    };
  }, [dashboardMatches, baseline]);

  const activeMatch = useMemo(() => {
    if (scopedMatches.length === 0) return null;
    return (
      scopedMatches.find((m) => m.matchId === selectedMatchId) ??
      scopedMatches[0]
    );
  }, [scopedMatches, selectedMatchId]);

  const ratedActiveMatch = useMemo(() => {
    if (!activeMatch) return null;
    const home = activeMatch.home.players.map((raw) => ({
      raw,
      rated: rateVBLineupPlayer(raw, baseline),
    }));
    const away = activeMatch.away.players.map((raw) => ({
      raw,
      rated: rateVBLineupPlayer(raw, baseline),
    }));
    const all = [...home, ...away].map((x) => x.rated);
    const mvp = selectOverallMvpVBLineup(all);
    return { home, away, all, mvp };
  }, [activeMatch, baseline]);

  // Season aggregation (strictly excludes incomplete matches)
  const seasonPlayers = useMemo<PlayerSeasonAgg[]>(() => {
    const map = new Map<
      string,
      Omit<
        PlayerSeasonAgg,
        "avgRating" | "avgCoverage" | "isLimited" | "isProvisional"
      >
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
              key,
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

  const filteredDirectoryPlayers = useMemo(() => {
    const q = playerQuery.trim().toLocaleLowerCase("tr-TR");
    return seasonPlayers.filter((p) => {
      if (posFilter !== "ALL" && p.position !== posFilter) return false;
      if (!q) return true;
      return (
        p.name.toLocaleLowerCase("tr-TR").includes(q) ||
        p.team.toLocaleLowerCase("tr-TR").includes(q)
      );
    });
  }, [seasonPlayers, posFilter, playerQuery]);

  const seasonMvp = useMemo(() => {
    const eligible = qualifiedSeasonPlayers.filter((p) => !p.isLimited);
    return eligible[0] ?? null;
  }, [qualifiedSeasonPlayers]);

  const seasonDreamTeam = useMemo(() => {
    if (scopedMatches.length === 0) return [];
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
  }, [scopedMatches.length, qualifiedSeasonPlayers, baseline]);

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
      setStatusMsg(`${valid.length} maç yerel olarak IndexedDB'ye kaydedildi.`);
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
    setSelectedProfileKey(null);
    setDrawerSel(null);
    setLeagueFilter("ALL");
    setWeekFilter("ALL");
    setStatusMsg("Yerel maç verisi ve baseline temizlendi.");
  };

  const openMatch = (matchId: string) => {
    setSelectedMatchId(matchId);
    setDrawerSel(null);
    setActiveTab("matches");
  };

  const openProfile = (teamName: string, playerId: string) => {
    setSelectedProfileKey(`${teamName}::${playerId}`);
    setActiveTab("players");
  };

  const renderCompactTeamTable = (
    title: string,
    setsWon: number,
    entries: Array<{ raw: VBLineupNormalizedPlayer; rated: VBLineupRatedPlayer }>,
    matchTitle: string,
    matchDate: string
  ) => {
    const active = entries
      .filter((e) => e.rated.isActive)
      .sort((a, b) => {
        if (matchSortKey === "points") {
          return (b.raw.points ?? 0) - (a.raw.points ?? 0);
        }
        return b.rated.exactRating - a.rated.exactRating;
      });

    return (
      <section className="rounded-xl bg-zinc-900/75 border border-zinc-800/90 overflow-hidden min-w-0">
        <div className="px-3 py-2 border-b border-zinc-800 flex items-center justify-between gap-2 bg-zinc-950/40">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-mono text-xs font-bold px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-100 shrink-0">
              {setsWon}
            </span>
            <h3 className="text-xs font-bold text-zinc-100 truncate">{title}</h3>
          </div>
          <span className="text-[10px] text-zinc-500 font-mono shrink-0">
            {active.length} aktif
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-zinc-800/80 text-[9px] uppercase tracking-wider text-zinc-500">
                <th className="py-1.5 pl-3 pr-1.5">Oyuncu</th>
                <th className="py-1.5 px-1 text-center">Poz.</th>
                <th className="py-1.5 px-1 text-right">Sayı</th>
                <th className="py-1.5 px-1 text-right hidden sm:table-cell">
                  B/A/D
                </th>
                <th className="py-1.5 pl-1 pr-3 text-right">Puan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/45">
              {active.map(({ raw, rated }) => (
                <tr
                  key={rated.playerId}
                  onClick={() =>
                    setDrawerSel({
                      player: rated,
                      rawPlayer: raw,
                      teamName: title,
                      matchTitle,
                      matchDate,
                    })
                  }
                  className="cursor-pointer hover:bg-zinc-800/50 transition-colors"
                >
                  <td className="py-1.5 pl-3 pr-1.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[11px] font-medium text-zinc-100 leading-tight">
                        {rated.name}
                      </span>
                      {rated.limitedCoverage && (
                        <span className="text-[8px] font-bold px-1 py-0.2 rounded bg-amber-500/20 text-amber-300 border border-amber-500/35">
                          Geçici
                        </span>
                      )}
                    </div>
                    <div className="text-[9px] font-mono text-zinc-500">
                      {rated.setsPlayed ?? 0}s · %{Math.round(rated.coverage * 100)}
                    </div>
                  </td>
                  <td className="py-1.5 px-1 text-center">
                    {rated.position && (
                      <span
                        className={`inline-flex px-1 py-0.2 rounded text-[9px] font-mono font-bold border ${getPositionBadgeClasses(
                          rated.position
                        )}`}
                      >
                        {rated.position}
                      </span>
                    )}
                  </td>
                  <td className="py-1.5 px-1 text-right font-mono text-[11px] text-zinc-200 font-semibold">
                    {raw.points ?? "—"}
                  </td>
                  <td className="py-1.5 px-1 text-right font-mono text-[10px] text-zinc-400 hidden sm:table-cell">
                    {raw.blockPoints ?? 0}/{raw.aces ?? 0}/{raw.digs ?? 0}
                  </td>
                  <td className="py-1.5 pl-1 pr-3 text-right">
                    <span
                      className={`inline-flex px-1.5 py-0.5 rounded-md border font-mono text-[11px] font-bold ${getRatingBadgeClasses(
                        rated.displayRating
                      )}`}
                    >
                      {rated.exactRating.toFixed(2)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    );
  };

  const renderEmptyState = () => (
    <div className="flex flex-col items-center justify-center py-16 sm:py-24 px-4 text-center">
      <div className="w-12 h-12 rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center justify-center text-emerald-400 mb-4">
        <Database className="w-6 h-6" />
      </div>
      <h2 className="text-base font-bold text-zinc-100">
        Yerel maç verisi bulunamadı
      </h2>
      <p className="text-xs text-zinc-400 max-w-sm mt-1.5 leading-relaxed">
        Analize başlamak için yerel maç ve kalibrasyon dosyalarınızı Ayarlar
        içindeki Veri Merkezi&apos;nden içe aktarın.
      </p>
      <button
        type="button"
        onClick={() => setActiveTab("settings")}
        className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-bold transition-colors cursor-pointer shadow-lg shadow-emerald-500/15"
      >
        <Upload className="w-4 h-4" />
        İçe Aktar
      </button>
    </div>
  );

  const renderDataCenter = () => (
    <div className="space-y-4 max-w-3xl mx-auto">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <h2 className="text-sm font-bold text-zinc-100 flex items-center gap-2">
            <Database className="w-4 h-4 text-cyan-400" />
            Veri Merkezi
          </h2>
          <p className="text-[11px] text-zinc-400 mt-0.5">
            Veriler yalnızca tarayıcınızda (IndexedDB) saklanır; depoya veya
            GitHub Pages&apos;e gömülmez.
          </p>
        </div>
        <span className="text-[10px] font-mono px-2.5 py-1 rounded-full bg-zinc-900 text-zinc-300 border border-zinc-800">
          {VBLINEUP_ENGINE_VERSION}
        </span>
      </div>

      {statusMsg && (
        <div className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 rounded-xl px-3.5 py-2.5">
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/25 rounded-xl px-3.5 py-2.5 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <section className="rounded-xl bg-zinc-900/70 border border-zinc-800 p-4 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-zinc-100">
                Maç Veri Seti
              </span>
              <span
                className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                  normalizedMatches.length > 0
                    ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/35"
                    : "bg-zinc-800 text-zinc-400 border-zinc-700"
                }`}
              >
                {normalizedMatches.length} maç
              </span>
            </div>
            <dl className="space-y-1 text-[11px] font-mono">
              <div className="flex justify-between gap-2">
                <dt className="text-zinc-500">Sezon</dt>
                <dd className="text-zinc-200 truncate">{datasetMeta.seasons}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-zinc-500">Tarih aralığı</dt>
                <dd className="text-zinc-200 truncate">
                  {datasetMeta.dateRange}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-zinc-500">Hafta sayısı</dt>
                <dd className="text-zinc-200">{datasetMeta.weeksCount}</dd>
              </div>
            </dl>
          </div>
          <button
            type="button"
            onClick={() => matchFileRef.current?.click()}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 text-xs font-semibold border border-emerald-500/35 transition-colors cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            matches.json Yükle ({normalizedMatches.length})
          </button>
        </section>

        <section className="rounded-xl bg-zinc-900/70 border border-zinc-800 p-4 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-zinc-100">
                Kalibrasyon Baseline
              </span>
              <span
                className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                  baseline.calibrated
                    ? "bg-cyan-500/15 text-cyan-300 border-cyan-500/35"
                    : "bg-amber-500/15 text-amber-300 border-amber-500/35"
                }`}
              >
                {baseline.calibrated ? "Kalibre" : "Prior"}
              </span>
            </div>
            <dl className="space-y-1 text-[11px] font-mono">
              <div className="flex justify-between gap-2">
                <dt className="text-zinc-500">Sürüm</dt>
                <dd className="text-zinc-200 truncate">
                  {baseline.baselineVersion}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-zinc-500">Kalibrasyon</dt>
                <dd className="text-zinc-200">
                  {baseline.calibrated
                    ? `${baseline.calibrationMatches} maç`
                    : "eğitilmemiş prior"}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-zinc-500">Motor</dt>
                <dd className="text-zinc-200 truncate">
                  {VBLINEUP_ENGINE_VERSION}
                </dd>
              </div>
            </dl>
          </div>
          <button
            type="button"
            onClick={() => baselineFileRef.current?.click()}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 text-xs font-semibold border border-cyan-500/35 transition-colors cursor-pointer"
          >
            <FileJson className="w-3.5 h-3.5" />
            baseline.json Yükle
          </button>
        </section>
      </div>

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

      {(normalizedMatches.length > 0 || baseline.calibrated) && (
        <section className="rounded-xl bg-zinc-900/50 border border-rose-500/20 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-xs font-semibold text-zinc-200">
              Yerel Depolamayı Temizle
            </h3>
            <p className="text-[11px] text-zinc-500 mt-0.5">
              Tarayıcıdaki kayıtlı maçları ve baseline dosyasını kaldırır.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleClearLocal()}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-xs font-semibold border border-rose-500/30 transition-colors shrink-0 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Temizle
          </button>
        </section>
      )}
    </div>
  );

  const renderDashboard = () => {
    const scopeLabel =
      weekFilter === "ALL" && dashboardWeek !== null
        ? `Son Hafta · ${dashboardWeek}. Hafta`
        : dashboardWeek !== null
          ? `${dashboardWeek}. Hafta`
          : "Genel Bakış";

    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="text-sm font-bold text-zinc-100 truncate">
              {scopeLabel}
            </h2>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-zinc-900 text-zinc-400 border border-zinc-800 shrink-0">
              {dashboardMatches.length} maç
            </span>
          </div>
          <span
            className={`text-[10px] font-mono px-2 py-0.5 rounded-full border shrink-0 ${
              baseline.calibrated
                ? "bg-emerald-500/10 text-emerald-300 border-emerald-500/25"
                : "bg-amber-500/10 text-amber-300 border-amber-500/25"
            }`}
          >
            {baseline.calibrated
              ? `${baseline.baselineVersion}`
              : "eğitilmemiş prior"}
          </span>
        </div>

        {/* Hero Row */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
          <section className="lg:col-span-2 rounded-xl bg-gradient-to-br from-emerald-950/45 via-zinc-900/90 to-zinc-900 border border-emerald-500/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-2 min-w-0">
              <div className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                <Trophy className="w-3.5 h-3.5" />
                {weekFilter === "ALL" ? "Son Haftanın MVP'si" : "Haftanın MVP'si"}
              </div>
              {dashboardSummary.mvpRef ? (
                <>
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() =>
                        openProfile(
                          dashboardSummary.mvpRef!.team,
                          dashboardSummary.mvpRef!.player.playerId
                        )
                      }
                      className="text-lg font-bold text-white hover:text-emerald-300 leading-tight transition-colors cursor-pointer text-left"
                    >
                      {dashboardSummary.mvpRef.player.name}
                    </button>
                    {dashboardSummary.mvpRef.player.position && (
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold border ${getPositionBadgeClasses(
                          dashboardSummary.mvpRef.player.position
                        )}`}
                      >
                        {dashboardSummary.mvpRef.player.position}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-zinc-400">
                    {dashboardSummary.mvpRef.team} ·{" "}
                    {dashboardSummary.mvpRef.matchDate}
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap pt-0.5 font-mono text-[10px]">
                    <span className="px-2 py-0.5 rounded bg-zinc-950/70 border border-zinc-800 text-zinc-200">
                      {dashboardSummary.mvpRef.pts} sayı
                    </span>
                    <span className="px-2 py-0.5 rounded bg-zinc-950/70 border border-zinc-800 text-zinc-300">
                      {dashboardSummary.mvpRef.blocks} blk
                    </span>
                    <span className="px-2 py-0.5 rounded bg-zinc-950/70 border border-zinc-800 text-zinc-300">
                      {dashboardSummary.mvpRef.aces} ace
                    </span>
                    <span className="px-2 py-0.5 rounded bg-zinc-950/70 border border-zinc-800 text-zinc-300">
                      {dashboardSummary.mvpRef.digs} dig
                    </span>
                  </div>
                </>
              ) : (
                <p className="text-xs text-zinc-400">
                  Tam kapsamlı MVP adayı bulunamadı.
                </p>
              )}
            </div>

            {dashboardSummary.mvpRef && (
              <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
                <div
                  className={`px-3.5 py-2 rounded-xl border font-mono text-2xl font-bold leading-none ${getRatingBadgeClasses(
                    dashboardSummary.mvpRef.player.displayRating
                  )}`}
                >
                  {dashboardSummary.mvpRef.player.exactRating.toFixed(2)}
                </div>
                <button
                  type="button"
                  onClick={() => openMatch(dashboardSummary.mvpRef!.matchId)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-300 hover:text-emerald-200 cursor-pointer"
                >
                  Maçı aç
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </section>

          <section className="grid grid-cols-2 gap-2.5">
            <div className="rounded-xl bg-zinc-900/70 border border-zinc-800 p-3 flex flex-col justify-between">
              <span className="text-[10px] uppercase tracking-wider text-zinc-500">
                Toplam Maç
              </span>
              <span className="text-xl font-bold font-mono text-zinc-100 mt-1">
                {leagueMatches.length}
              </span>
            </div>
            <div className="rounded-xl bg-zinc-900/70 border border-zinc-800 p-3 flex flex-col justify-between">
              <span className="text-[10px] uppercase tracking-wider text-zinc-500">
                Haftalık Oyuncu
              </span>
              <span className="text-xl font-bold font-mono text-zinc-100 mt-1">
                {dashboardSummary.activePlayers}
              </span>
            </div>
            <div className="rounded-xl bg-zinc-900/70 border border-zinc-800 p-3 flex flex-col justify-between">
              <span className="text-[10px] uppercase tracking-wider text-zinc-500">
                Tam Kapsam
              </span>
              <span className="text-xl font-bold font-mono text-cyan-300 mt-1">
                %{dashboardSummary.fullCovPct}
              </span>
            </div>
            <div className="rounded-xl bg-zinc-900/70 border border-zinc-800 p-3 flex flex-col justify-between">
              <span className="text-[10px] uppercase tracking-wider text-zinc-500">
                Ort. Puan
              </span>
              <span className="text-xl font-bold font-mono text-emerald-300 mt-1">
                {dashboardSummary.avgRating.toFixed(2)}
              </span>
            </div>
          </section>
        </div>

        {/* En İyi 7 */}
        <section className="rounded-xl bg-zinc-900/70 border border-zinc-800 p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold text-zinc-100 flex items-center gap-1.5">
              <Crown className="w-4 h-4 text-amber-300" />
              En İyi 7
            </h3>
            <span className="text-[10px] text-zinc-500">
              Sınırlı kapsamlı ve Pasör slotları Geçici etiketli
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
            {dashboardSummary.dreamTeam.map((slot, i) => (
              <div
                key={`${slot.position}-${i}`}
                className="rounded-lg bg-zinc-950/70 border border-zinc-800/90 p-2.5 flex flex-col justify-between gap-1.5 min-h-[88px]"
              >
                <div className="flex items-center justify-between gap-1">
                  <span
                    className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold border ${getPositionBadgeClasses(
                      slot.position
                    )}`}
                  >
                    {slot.position}
                  </span>
                  {slot.player && (
                    <span
                      className={`px-1.5 py-0.5 rounded border font-mono text-[10px] font-bold ${getRatingBadgeClasses(
                        Math.round(slot.player.exactRating)
                      )}`}
                    >
                      {slot.player.exactRating.toFixed(2)}
                    </span>
                  )}
                </div>
                {slot.player ? (
                  <div className="space-y-1">
                    <div className="text-[11px] font-semibold text-zinc-100 leading-tight line-clamp-2">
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

        {/* Highlights & Week Matches */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <section className="rounded-xl bg-zinc-900/70 border border-zinc-800 overflow-hidden">
            <div className="px-3.5 py-2.5 border-b border-zinc-800 flex items-center justify-between">
              <h3 className="text-xs font-bold text-zinc-100 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-cyan-300" />
                Öne Çıkanlar
              </h3>
              <button
                type="button"
                onClick={() => {
                  setSelectedProfileKey(null);
                  setActiveTab("players");
                }}
                className="text-[10px] text-zinc-400 hover:text-zinc-200 cursor-pointer"
              >
                Tüm oyuncular →
              </button>
            </div>
            <div className="divide-y divide-zinc-800/60">
              {dashboardSummary.highlights.map((h) => (
                <button
                  key={`${h.matchId}-${h.player.playerId}`}
                  type="button"
                  onClick={() => openProfile(h.team, h.player.playerId)}
                  className="w-full px-3.5 py-2 flex items-center justify-between gap-2 hover:bg-zinc-800/40 transition-colors text-left cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-zinc-100 truncate">
                        {h.player.name}
                      </span>
                      {h.player.limitedCoverage && (
                        <span className="text-[9px] font-bold px-1 py-0.2 rounded bg-amber-500/20 text-amber-300 border border-amber-500/35 shrink-0">
                          Geçici
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] text-zinc-400 truncate">
                      {h.team} · {h.pts} sayı · {h.blocks} blk · {h.aces} ace
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {h.player.position && (
                      <span
                        className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold border ${getPositionBadgeClasses(
                          h.player.position
                        )}`}
                      >
                        {h.player.position}
                      </span>
                    )}
                    <span
                      className={`px-2 py-0.5 rounded-lg border font-mono text-xs font-bold ${getRatingBadgeClasses(
                        h.player.displayRating
                      )}`}
                    >
                      {h.player.exactRating.toFixed(2)}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </section>

          <section className="rounded-xl bg-zinc-900/70 border border-zinc-800 overflow-hidden">
            <div className="px-3.5 py-2.5 border-b border-zinc-800 flex items-center justify-between">
              <h3 className="text-xs font-bold text-zinc-100 flex items-center gap-1.5">
                <CalendarDays className="w-3.5 h-3.5 text-emerald-300" />
                {dashboardWeek ? `${dashboardWeek}. Hafta Maçları` : "Son Maçlar"}
              </h3>
              <button
                type="button"
                onClick={() => setActiveTab("matches")}
                className="text-[10px] text-zinc-400 hover:text-zinc-200 cursor-pointer"
              >
                Tüm maçlar →
              </button>
            </div>
            <div className="divide-y divide-zinc-800/60">
              {dashboardMatches.map((m) => (
                <button
                  key={m.matchId}
                  type="button"
                  onClick={() => openMatch(m.matchId)}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 hover:bg-zinc-800/40 transition-colors text-left cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-zinc-100 truncate">
                      {m.home.name}{" "}
                      <span className="text-zinc-500">vs</span> {m.away.name}
                    </div>
                    <div className="text-[10px] text-zinc-500 font-mono">
                      {m.matchDate}
                      {m.week ? ` · ${m.week}. Hafta` : ""}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono text-xs font-bold text-zinc-200 px-2 py-0.5 rounded bg-zinc-950 border border-zinc-800">
                      {m.homeSets}–{m.awaySets}
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 text-zinc-600" />
                  </div>
                </button>
              ))}
            </div>
          </section>
        </div>
      </div>
    );
  };

  const renderMatches = () => {
    if (!activeMatch || !ratedActiveMatch) return renderEmptyState();
    return (
      <div className="space-y-3 min-w-0">
        {/* Compact Match Control & Score Header */}
        <div className="rounded-xl bg-zinc-900/75 border border-zinc-800 p-3 flex flex-col gap-2.5 overflow-hidden min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 min-w-0">
            <select
              value={activeMatch.matchId}
              onChange={(e) => {
                setSelectedMatchId(e.target.value);
                setDrawerSel(null);
              }}
              aria-label="Maç seç"
              className="px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-700 text-xs font-medium text-zinc-100 w-full min-w-0 max-w-full sm:max-w-md truncate cursor-pointer"
            >
              {scopedMatches.map((m) => (
                <option key={m.matchId} value={m.matchId}>
                  {m.matchDate} · {m.week ? `${m.week}.H · ` : ""}
                  {m.title}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-2 flex-wrap min-w-0 shrink-0">
              <button
                type="button"
                onClick={() =>
                  setMatchSortKey((k) => (k === "rating" ? "points" : "rating"))
                }
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-[11px] font-medium text-zinc-300 cursor-pointer shrink-0"
              >
                <ArrowUpDown className="w-3 h-3 text-cyan-400" />
                {matchSortKey === "rating" ? "Sıra: Puan" : "Sıra: Sayı"}
              </button>
              {ratedActiveMatch.mvp && (
                <span className="inline-flex items-center gap-1.5 text-[11px] text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 px-2.5 py-1 rounded-full max-w-full truncate">
                  <Trophy className="w-3 h-3 shrink-0" />
                  <span className="truncate">
                    MVP: {ratedActiveMatch.mvp.name} (
                    {ratedActiveMatch.mvp.position}) —{" "}
                    {ratedActiveMatch.mvp.exactRating.toFixed(2)}
                  </span>
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center justify-center gap-3 text-xs font-semibold pt-0.5 min-w-0">
            <span className="text-zinc-100 truncate max-w-[38%] text-right">
              {activeMatch.home.name}
            </span>
            <span className="font-mono text-sm font-bold px-2.5 py-0.5 rounded-lg bg-zinc-950 border border-zinc-800 text-emerald-300 shrink-0">
              {activeMatch.homeSets} – {activeMatch.awaySets}
            </span>
            <span className="text-zinc-100 truncate max-w-[38%] text-left">
              {activeMatch.away.name}
            </span>
          </div>
        </div>

        {/* Compact Side-by-Side Team Tables */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start min-w-0">
          {renderCompactTeamTable(
            activeMatch.home.name,
            activeMatch.homeSets,
            ratedActiveMatch.home,
            activeMatch.title,
            activeMatch.matchDate
          )}
          {renderCompactTeamTable(
            activeMatch.away.name,
            activeMatch.awaySets,
            ratedActiveMatch.away,
            activeMatch.title,
            activeMatch.matchDate
          )}
        </div>

        <p className="text-[11px] text-zinc-500">
          Oyuncuya dokunarak puan detay çekmecesini (5 beceri katkısı, z,
          kapsam, güven) ve oyuncu profilini açabilirsiniz.
        </p>
      </div>
    );
  };

  const renderPlayers = () => {
    if (activeProfile) {
      return (
        <PlayerProfileView
          player={activeProfile}
          allPlayers={playerProfiles}
          onBack={() => setSelectedProfileKey(null)}
          onOpenMatch={openMatch}
        />
      );
    }

    return (
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="relative flex-1 sm:max-w-xs">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={playerQuery}
              onChange={(e) => setPlayerQuery(e.target.value)}
              placeholder="Oyuncu veya takım ara..."
              aria-label="Oyuncu veya takım ara"
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-cyan-500/50"
            />
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            {(["ALL", "OH", "OPP", "MB", "S", "L"] as const).map((pf) => (
              <button
                key={pf}
                type="button"
                onClick={() => setPosFilter(pf)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-semibold border cursor-pointer ${
                  posFilter === pf
                    ? "bg-zinc-800 text-cyan-300 border-cyan-500/40"
                    : "bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-zinc-200"
                }`}
              >
                {pf === "ALL" ? "Tümü" : pf}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-xl bg-zinc-900/70 border border-zinc-800 overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-zinc-800 text-[10px] uppercase tracking-wider text-zinc-500">
                <th className="py-2 pl-3.5 pr-2">Oyuncu</th>
                <th className="py-2 px-2 text-center">Poz.</th>
                <th className="py-2 px-2 text-center">Maç (Set)</th>
                <th className="py-2 px-2 text-right">Kapsam</th>
                <th className="py-2 pl-2 pr-3.5 text-right">Ort. Puan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/50">
              {filteredDirectoryPlayers.map((p) => (
                <tr
                  key={p.key}
                  onClick={() => setSelectedProfileKey(p.key)}
                  className="hover:bg-zinc-800/50 cursor-pointer transition-colors"
                >
                  <td className="py-2 pl-3.5 pr-2">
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
                  <td className="py-2 px-2 text-right font-mono text-[11px] text-zinc-400">
                    %{Math.round(p.avgCoverage * 100)}
                  </td>
                  <td className="py-2 pl-2 pr-3.5 text-right">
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
    );
  };

  const renderSeason = () => (
    <div className="space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-zinc-900 border border-zinc-800 self-start">
          <button
            type="button"
            onClick={() => setSeasonSubView("table")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
              seasonSubView === "table"
                ? "bg-zinc-800 text-cyan-300"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            Sıralama ({scopedMatches.length})
          </button>
          <button
            type="button"
            onClick={() => setSeasonSubView("dream")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
              seasonSubView === "dream"
                ? "bg-zinc-800 text-amber-300"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Crown className="w-3.5 h-3.5" />
            Rüya Takım
          </button>
        </div>

        {seasonMvp && (
          <span className="inline-flex items-center gap-1.5 text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 px-3 py-1.5 rounded-full self-start sm:self-auto">
            <Trophy className="w-3.5 h-3.5" />
            Sezon MVP (Tam Kapsam): {seasonMvp.name} (
            {seasonMvp.avgRating.toFixed(2)})
          </span>
        )}
      </div>

      {seasonSubView === "table" ? (
        <div className="space-y-3">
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

          <div className="rounded-xl bg-zinc-900/70 border border-zinc-800 overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-zinc-800 text-[10px] uppercase tracking-wider text-zinc-500">
                  <th className="py-2 pl-3.5 pr-2">#</th>
                  <th className="py-2 px-2">Oyuncu</th>
                  <th className="py-2 px-2 text-center">Poz.</th>
                  <th className="py-2 px-2 text-center">Maç (Set)</th>
                  <th className="py-2 px-2 text-right hidden sm:table-cell">
                    Sayı / Blk / Ace / Dig
                  </th>
                  <th className="py-2 px-2 text-right">Kapsam</th>
                  <th className="py-2 pl-2 pr-3.5 text-right">Ort. Puan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/50">
                {filteredSeason.map((p, idx) => (
                  <tr
                    key={p.key}
                    onClick={() => openProfile(p.team, p.playerId)}
                    className="hover:bg-zinc-800/50 cursor-pointer transition-colors"
                  >
                    <td className="py-2 pl-3.5 pr-2 font-mono text-xs text-zinc-500">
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
                    <td className="py-2 px-2 text-right font-mono text-[11px] text-zinc-300 hidden sm:table-cell">
                      {p.ptsTotal} / {p.blocksTotal} / {p.acesTotal} /{" "}
                      {p.digsTotal}
                    </td>
                    <td className="py-2 px-2 text-right font-mono text-[11px] text-zinc-400">
                      %{Math.round(p.avgCoverage * 100)}
                    </td>
                    <td className="py-2 pl-2 pr-3.5 text-right">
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
      ) : (
        <section className="rounded-xl bg-gradient-to-br from-emerald-950/35 via-zinc-900/80 to-cyan-950/30 border border-emerald-500/25 p-4 space-y-3">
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
            {seasonDreamTeam.map((slot, i) => (
              <div
                key={`${slot.position}-${i}`}
                className="rounded-xl bg-zinc-950/70 border border-zinc-800 p-3 flex flex-col justify-between gap-2 min-h-[104px]"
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
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col bg-zinc-950 text-zinc-100 overflow-x-hidden">
      {/* Compact Sticky Top Bar */}
      <header className="sticky top-0 z-30 border-b border-zinc-800/80 bg-zinc-950/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-3 sm:px-5 h-14 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              setSelectedProfileKey(null);
              setActiveTab("dashboard");
            }}
            className="flex items-center gap-2 shrink-0 cursor-pointer"
          >
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-emerald-500 to-cyan-500 flex items-center justify-center shadow-md shadow-emerald-500/15">
              <Activity className="w-4 h-4 text-zinc-950 stroke-[2.5]" />
            </div>
            <span className="text-sm font-bold tracking-tight text-white">
              Volley<span className="text-emerald-400">Rate</span>
            </span>
          </button>

          <div className="flex items-center gap-1.5 min-w-0">
            <select
              value={leagueFilter}
              onChange={(e) => {
                setLeagueFilter(e.target.value);
                setWeekFilter("ALL");
              }}
              aria-label="Lig seçici"
              className="px-2 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-[11px] font-medium text-zinc-200 max-w-[130px] sm:max-w-[200px] truncate cursor-pointer"
            >
              <option value="ALL">
                {availableLeagues.length === 1
                  ? availableLeagues[0]
                  : "Sultanlar Ligi"}
              </option>
              {availableLeagues.length > 1 &&
                availableLeagues.map((lg) => (
                  <option key={lg} value={lg}>
                    {lg}
                  </option>
                ))}
            </select>

            <select
              value={weekFilter}
              onChange={(e) =>
                setWeekFilter(
                  e.target.value === "ALL" ? "ALL" : Number(e.target.value)
                )
              }
              aria-label="Hafta seçici"
              disabled={availableWeeks.length === 0}
              className="px-2 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-[11px] font-mono text-zinc-200 max-w-[108px] sm:max-w-[140px] cursor-pointer disabled:opacity-50"
            >
              <option value="ALL">Tüm Haftalar</option>
              {availableWeeks.map((w) => (
                <option key={w} value={w}>
                  {w}. Hafta
                </option>
              ))}
            </select>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full min-w-0 mx-auto px-3 sm:px-5 pt-4 pb-24">
        {isBootstrapping ? (
          <div className="py-24 text-center text-xs text-zinc-500 font-mono">
            Yerel veri yükleniyor...
          </div>
        ) : activeTab === "settings" ? (
          renderDataCenter()
        ) : normalizedMatches.length === 0 ? (
          renderEmptyState()
        ) : activeTab === "dashboard" ? (
          renderDashboard()
        ) : activeTab === "matches" ? (
          renderMatches()
        ) : activeTab === "players" ? (
          renderPlayers()
        ) : (
          renderSeason()
        )}
      </main>

      {/* Phase 2: Rating Detail Drawer */}
      <RatingDetailDrawer
        open={drawerSel !== null}
        onClose={() => setDrawerSel(null)}
        player={drawerSel?.player ?? null}
        rawPlayer={drawerSel?.rawPlayer ?? null}
        teamName={drawerSel?.teamName ?? ""}
        matchTitle={drawerSel?.matchTitle ?? ""}
        matchDate={drawerSel?.matchDate ?? ""}
        onOpenProfile={openProfile}
      />

      {/* Fixed Bottom Navigation Shell */}
      <nav
        aria-label="Ana navigasyon"
        className="fixed bottom-0 inset-x-0 z-30 border-t border-zinc-800/90 bg-zinc-950/95 backdrop-blur-md"
      >
        <div className="max-w-3xl mx-auto grid grid-cols-5 h-16">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  if (id !== "players") setSelectedProfileKey(null);
                  setActiveTab(id);
                }}
                aria-current={active ? "page" : undefined}
                className={`flex flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors cursor-pointer px-1 ${
                  active
                    ? "text-emerald-400"
                    : "text-zinc-500 hover:text-zinc-300"
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate max-w-full leading-none">{label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
