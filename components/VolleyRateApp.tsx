"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  ArrowUpDown,
  BarChart3,
  Bookmark,
  Eye,
  EyeOff,
  History,
  SlidersHorizontal,
  Sparkles,
  Trophy,
} from "lucide-react";
import { DEMO_MATCH } from "@/lib/demo-data";
import {
  buildHistoryEntry,
  getMatchHistoryId,
  loadHistory,
  persistHistory,
  SavedMatchEntry,
  upsertHistoryEntry,
} from "@/lib/history";
import { parseBoxScore } from "@/lib/parser";
import { getNextPosition } from "@/lib/positions";
import {
  DEFAULT_CONFIG,
  rateTeam,
  WEIGHT_PROFILES,
} from "@/lib/scoring";
import {
  MatchData,
  Position,
  ScoringConfig,
  WeightProfileId,
} from "@/lib/types";
import { BookmarkletModal } from "./BookmarkletModal";
import { HistoryDrawer } from "./HistoryDrawer";
import { SeasonView } from "./SeasonView";
import { SettingsDrawer } from "./SettingsDrawer";
import { TeamCard } from "./TeamCard";

const STORAGE_KEY = "volleyrate_scoring_config_v1";

export function VolleyRateApp() {
  const [match, setMatch] = useState<MatchData | null>(null);
  const [sourceLabel, setSourceLabel] = useState<string>("");
  const [config, setConfig] = useState<ScoringConfig>(DEFAULT_CONFIG);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [bookmarkletOpen, setBookmarkletOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [history, setHistory] = useState<SavedMatchEntry[]>([]);
  const [viewMode, setViewMode] = useState<"match" | "season">("match");
  const [importError, setImportError] = useState<string | null>(null);

  const [sortByRating, setSortByRating] = useState(false);
  const [showInactive, setShowInactive] = useState(false);

  // Manual position overrides keyed by `${team}-${playerId}`
  const [homeOverrides, setHomeOverrides] = useState<Record<string, Position>>({});
  const [awayOverrides, setAwayOverrides] = useState<Record<string, Position>>({});

  const rosterSig = (players: Array<{ no: number; name: string }>) =>
    players
      .slice(0, 4)
      .map((p) => `${p.no}:${p.name.toLocaleLowerCase("tr-TR")}`)
      .join("|");

  // Load persisted config, match history, and listen to #import= BOTH on mount and on hashchange
  useEffect(() => {
    let loadedConfig = DEFAULT_CONFIG;
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as ScoringConfig;
        if (parsed?.weights && typeof parsed.slope === "number") {
          loadedConfig = parsed;
          setConfig(parsed);
        }
      }
    } catch {
      // Ignore storage errors
    }

    setHistory(loadHistory());

    const processImportHash = () => {
      const hash = window.location.hash;
      if (!hash || !hash.includes("#import=")) return;
      const encoded = hash.split("#import=")[1];
      if (!encoded) return;

      try {
        const decodedStr = decodeURIComponent(escape(atob(encoded)));
        const payload = JSON.parse(decodedStr) as {
          homeName?: string;
          awayName?: string;
          homeText?: string;
          awayText?: string;
          activeSlot?: "home" | "away" | "";
          title?: string;
          sourceUrl?: string;
        };

        const homeParsed = parseBoxScore(payload.homeText ?? "");
        const awayParsed = parseBoxScore(payload.awayText ?? "");

        if (homeParsed.players.length === 0 && awayParsed.players.length === 0) {
          setImportError(
            "Yer imi üzerinden gelen veride geçerli oyuncu satırı bulunamadı."
          );
          return;
        }

        const latestHistory = loadHistory();
        const candidate: MatchData = {
          home: {
            name: payload.homeName?.trim() || "Ev Sahibi",
            players: homeParsed.players,
            format: homeParsed.format,
          },
          away: {
            name: payload.awayName?.trim() || "Deplasman",
            players: awayParsed.players,
            format: awayParsed.format,
          },
          matchTitle:
            payload.title?.trim() ||
            `${payload.homeName || "Ev Sahibi"} vs ${payload.awayName || "Deplasman"}`,
          sourceUrl: payload.sourceUrl,
          fetchedAt: new Date().toISOString(),
        };

        const cid = getMatchHistoryId(candidate);
        const prevEntry = latestHistory.find((e) => e.id === cid);
        let importedMatch: MatchData = candidate;

        // Smart merge when only 1 team is included in this payload
        const hasHome = candidate.home.players.length > 0;
        const hasAway = candidate.away.players.length > 0;

        if (prevEntry && (hasHome !== hasAway)) {
          const incomingTeam = hasHome ? candidate.home : candidate.away;
          const incomingSig = rosterSig(incomingTeam.players);
          const oldHomeSig = rosterSig(prevEntry.match.home.players);
          const oldAwaySig = rosterSig(prevEntry.match.away.players);

          if (incomingSig === oldHomeSig) {
            importedMatch = {
              ...prevEntry.match,
              home: {
                name: prevEntry.match.home.name || candidate.home.name,
                players: incomingTeam.players,
                format: incomingTeam.format,
              },
              fetchedAt: new Date().toISOString(),
            };
          } else if (incomingSig === oldAwaySig) {
            importedMatch = {
              ...prevEntry.match,
              away: {
                name: prevEntry.match.away.name || candidate.away.name,
                players: incomingTeam.players,
                format: incomingTeam.format,
              },
              fetchedAt: new Date().toISOString(),
            };
          } else if (payload.activeSlot === "away") {
            importedMatch = {
              ...prevEntry.match,
              away: {
                name: candidate.away.name || prevEntry.match.away.name,
                players: incomingTeam.players,
                format: incomingTeam.format,
              },
              fetchedAt: new Date().toISOString(),
            };
          } else if (payload.activeSlot === "home") {
            importedMatch = {
              ...prevEntry.match,
              home: {
                name: candidate.home.name || prevEntry.match.home.name,
                players: incomingTeam.players,
                format: incomingTeam.format,
              },
              fetchedAt: new Date().toISOString(),
            };
          } else if (
            prevEntry.match.home.players.length > 0 &&
            prevEntry.match.away.players.length === 0
          ) {
            // 1st click filled Home, 2nd click has a DIFFERENT roster -> put into Away!
            importedMatch = {
              ...prevEntry.match,
              away: {
                name: candidate.away.name || prevEntry.match.away.name,
                players: incomingTeam.players,
                format: incomingTeam.format,
              },
              fetchedAt: new Date().toISOString(),
            };
          } else if (
            prevEntry.match.away.players.length > 0 &&
            prevEntry.match.home.players.length === 0
          ) {
            importedMatch = {
              ...prevEntry.match,
              home: {
                name: candidate.home.name || prevEntry.match.home.name,
                players: incomingTeam.players,
                format: incomingTeam.format,
              },
              fetchedAt: new Date().toISOString(),
            };
          }
        }

        // Read freshest config from localStorage if available
        let activeConfig = loadedConfig;
        try {
          const savedCfg = window.localStorage.getItem(STORAGE_KEY);
          if (savedCfg) {
            const pCfg = JSON.parse(savedCfg) as ScoringConfig;
            if (pCfg?.weights && typeof pCfg.slope === "number") {
              activeConfig = pCfg;
            }
          }
        } catch {
          // ignore
        }

        setMatch(importedMatch);
        setSourceLabel("Tek Tık Yer İmi (Bookmarklet)");
        setHomeOverrides(prevEntry?.homeOverrides ?? {});
        setAwayOverrides(prevEntry?.awayOverrides ?? {});
        setViewMode("match");
        setImportError(null);

        const rHome = rateTeam(
          importedMatch.home.players,
          activeConfig,
          prevEntry?.homeOverrides ?? {}
        );
        const rAway = rateTeam(
          importedMatch.away.players,
          activeConfig,
          prevEntry?.awayOverrides ?? {}
        );
        const entry = buildHistoryEntry(
          importedMatch,
          "Tek Tık Yer İmi (Bookmarklet)",
          rHome,
          rAway,
          prevEntry?.homeOverrides ?? {},
          prevEntry?.awayOverrides ?? {}
        );
        const nextHistory = upsertHistoryEntry(latestHistory, entry);
        setHistory(nextHistory);
        persistHistory(nextHistory);
      } catch {
        setImportError(
          "Yer imi verisi çözümlenemedi. Lütfen yer imini güncelleyip tekrar deneyin."
        );
      } finally {
        window.history.replaceState(null, "", window.location.pathname);
      }
    };

    processImportHash();
    window.addEventListener("hashchange", processImportHash);
    return () => window.removeEventListener("hashchange", processImportHash);
  }, []);

  // Persist config changes
  const updateConfig = (next: ScoringConfig) => {
    setConfig(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  };

  const handleProfileChange = (profileId: WeightProfileId) => {
    if (profileId === "custom") {
      setSettingsOpen(true);
      return;
    }
    const preset = WEIGHT_PROFILES[profileId];
    updateConfig({
      profile: profileId,
      slope: preset.slope,
      weights: preset.weights,
    });
  };

  const handleResetConfig = () => {
    updateConfig(DEFAULT_CONFIG);
  };

  const saveCurrentToHistory = (
    targetMatch: MatchData,
    label: string,
    hOverrides: Record<string, Position>,
    aOverrides: Record<string, Position>,
    activeConfig: ScoringConfig = config
  ) => {
    const rHome = rateTeam(targetMatch.home.players, activeConfig, hOverrides);
    const rAway = rateTeam(targetMatch.away.players, activeConfig, aOverrides);
    const entry = buildHistoryEntry(
      targetMatch,
      label,
      rHome,
      rAway,
      hOverrides,
      aOverrides
    );
    setHistory((prev) => {
      const next = upsertHistoryEntry(prev, entry);
      persistHistory(next);
      return next;
    });
  };

  const handleMatchLoaded = (nextMatch: MatchData, label: string) => {
    setMatch(nextMatch);
    setSourceLabel(label);
    setHomeOverrides({});
    setAwayOverrides({});
    setViewMode("match");
    saveCurrentToHistory(nextMatch, label, {}, {}, config);
  };

  const handleSelectHistory = (entry: SavedMatchEntry) => {
    setMatch(entry.match);
    setSourceLabel(entry.sourceLabel);
    setHomeOverrides(entry.homeOverrides ?? {});
    setAwayOverrides(entry.awayOverrides ?? {});
    setViewMode("match");
  };

  const handleDeleteHistory = (id: string) => {
    setHistory((prev) => {
      const next = prev.filter((e) => e.id !== id);
      persistHistory(next);
      return next;
    });
  };

  const handleClearHistory = () => {
    setHistory([]);
    persistHistory([]);
  };

  const handleUpdateWeek = (id: string, week: number | undefined) => {
    setHistory((prev) => {
      const next = prev.map((e) => (e.id === id ? { ...e, week } : e));
      persistHistory(next);
      return next;
    });
  };

  const handleLoadDemo = () => {
    handleMatchLoaded(DEMO_MATCH, "Demo Veri (5 Setlik Sultanlar Ligi)");
  };

  const ratedHome = useMemo(
    () => (match ? rateTeam(match.home.players, config, homeOverrides) : []),
    [match, config, homeOverrides]
  );

  const ratedAway = useMemo(
    () => (match ? rateTeam(match.away.players, config, awayOverrides) : []),
    [match, config, awayOverrides]
  );

  const handleCycleHomePos = (playerId: string) => {
    const player = ratedHome.find((p) => p.id === playerId);
    if (!player || !match) return;
    const nextOverrides = {
      ...homeOverrides,
      [playerId]: getNextPosition(player.position),
    };
    setHomeOverrides(nextOverrides);
    saveCurrentToHistory(match, sourceLabel, nextOverrides, awayOverrides);
  };

  const handleCycleAwayPos = (playerId: string) => {
    const player = ratedAway.find((p) => p.id === playerId);
    if (!player || !match) return;
    const nextOverrides = {
      ...awayOverrides,
      [playerId]: getNextPosition(player.position),
    };
    setAwayOverrides(nextOverrides);
    saveCurrentToHistory(match, sourceLabel, homeOverrides, nextOverrides);
  };

  const activeMatchId = useMemo(
    () => (match ? getMatchHistoryId(match) : null),
    [match]
  );

  const activeMatchWeek = useMemo(() => {
    if (!activeMatchId) return undefined;
    return history.find((e) => e.id === activeMatchId)?.week;
  }, [activeMatchId, history]);

  const mvp = useMemo(() => {
    const all = [...ratedHome, ...ratedAway].filter((p) => p.isActive);
    if (all.length === 0) return null;
    all.sort((a, b) => b.exactRating - a.exactRating);
    return all[0];
  }, [ratedHome, ratedAway]);

  return (
    <div className="min-h-screen flex flex-col bg-zinc-950 text-zinc-100">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-zinc-800/80 bg-zinc-950/85 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          {/* Brand */}
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-500 to-cyan-500 flex items-center justify-center shadow-lg shadow-emerald-500/20">
              <Activity className="w-5 h-5 text-zinc-950 stroke-[2.5]" />
            </div>
            <div className="leading-none">
              <h1 className="text-base font-bold tracking-tight text-white">
                Volley<span className="text-emerald-400">Rate</span>
              </h1>
              <p className="text-[10px] text-zinc-400 mt-0.5 hidden sm:block">
                Bayesian Voleybol Performans Puanlama
              </p>
            </div>
          </div>

          {/* Controls */}
          <div className="flex items-center gap-2 overflow-x-auto">
            {/* Weight Profile Selector */}
            <div className="flex items-center gap-1.5 bg-zinc-900 border border-zinc-800 rounded-xl px-2.5 py-1.5">
              <span className="text-[11px] text-zinc-400 hidden md:inline">
                Profil:
              </span>
              <select
                value={config.profile}
                onChange={(e) =>
                  handleProfileChange(e.target.value as WeightProfileId)
                }
                className="bg-transparent text-xs font-medium text-zinc-100 focus:outline-none cursor-pointer pr-1"
                aria-label="Ağırlık Profili"
              >
                <option value="balanced" className="bg-zinc-900 text-zinc-100">
                  Dengeli (Varsayılan)
                </option>
                <option value="moneyball" className="bg-zinc-900 text-zinc-100">
                  Verimlilik Odaklı (Moneyball)
                </option>
                <option value="scoring" className="bg-zinc-900 text-zinc-100">
                  Skor & BP Odaklı
                </option>
                {config.profile === "custom" && (
                  <option value="custom" className="bg-zinc-900 text-emerald-300">
                    Özel Ayarlar
                  </option>
                )}
              </select>
            </div>

            {/* History Button */}
            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border border-zinc-800 transition-colors shrink-0 cursor-pointer"
            >
              <History className="w-3.5 h-3.5 text-cyan-400" />
              <span className="hidden md:inline">Geçmiş</span>
              {history.length > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-cyan-500/20 text-cyan-300 font-mono text-[10px] font-bold">
                  {history.length}
                </span>
              )}
            </button>

            {/* Bookmarklet Button */}
            <button
              type="button"
              onClick={() => setBookmarkletOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 transition-colors shrink-0 cursor-pointer"
            >
              <Bookmark className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Tek Tık Yer İmi</span>
            </button>

            {/* Settings Button */}
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border border-zinc-800 transition-colors shrink-0 cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-400" />
              <span className="hidden sm:inline">Katsayı Ayarları</span>
            </button>

            {/* Demo Data Button */}
            <button
              type="button"
              onClick={handleLoadDemo}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 transition-colors shrink-0 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Demo Veri</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Import Error Banner (if #import= failed) */}
        {importError && (
          <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 flex items-center justify-between gap-3 text-xs text-rose-200">
            <span>{importError}</span>
            <button
              type="button"
              onClick={() => setImportError(null)}
              className="text-rose-300 hover:text-white underline shrink-0 cursor-pointer"
            >
              Kapat
            </button>
          </div>
        )}

        {/* Mode Switcher: Single Match vs Cumulative Season */}
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-zinc-900/90 border border-zinc-800">
            <button
              type="button"
              onClick={() => setViewMode("match")}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                viewMode === "match"
                  ? "bg-zinc-800 text-emerald-300 shadow-sm"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <Activity className="w-3.5 h-3.5" />
              Maç Analizi
            </button>
            <button
              type="button"
              onClick={() => setViewMode("season")}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                viewMode === "season"
                  ? "bg-zinc-800 text-cyan-300 shadow-sm"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              Sezon İstatistikleri
              {history.length > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-cyan-500/20 text-cyan-300 font-mono text-[10px] font-bold">
                  {history.length} maç
                </span>
              )}
            </button>
          </div>
          {history.length > 0 && viewMode === "match" && (
            <button
              type="button"
              onClick={() => setViewMode("season")}
              className="text-xs text-cyan-400 hover:text-cyan-300 hover:underline cursor-pointer"
            >
              Tüm {history.length} maçın toplam puan & istatistiklerini gör →
            </button>
          )}
        </div>

        {/* Results Section */}
        {viewMode === "season" ? (
          <SeasonView
            entries={history}
            config={config}
            onLoadDemo={handleLoadDemo}
            onOpenHistory={() => setHistoryOpen(true)}
            onClearHistory={handleClearHistory}
          />
        ) : match ? (
          <div className="space-y-4">
            {/* Match Meta & Filter Toolbar */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 px-1">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-semibold text-zinc-100">
                    {match.matchTitle ||
                      `${match.home.name} - ${match.away.name}`}
                  </span>
                  {sourceLabel && (
                    <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-300 border border-zinc-700">
                      {sourceLabel}
                    </span>
                  )}
                  {activeMatchId && (
                    <select
                      value={activeMatchWeek ?? ""}
                      onChange={(e) =>
                        handleUpdateWeek(
                          activeMatchId,
                          e.target.value ? parseInt(e.target.value, 10) : undefined
                        )
                      }
                      aria-label="Maç haftası"
                      className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/35 focus:outline-none cursor-pointer"
                    >
                      <option value="" className="bg-zinc-900 text-zinc-400">
                        Hafta seç...
                      </option>
                      {Array.from({ length: 30 }, (_, i) => i + 1).map((w) => (
                        <option
                          key={w}
                          value={w}
                          className="bg-zinc-900 text-zinc-100"
                        >
                          {w}. Hafta
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <div className="flex items-center gap-2 flex-wrap text-xs text-zinc-400">
                  {match.setScores && match.setScores.length > 0 && (
                    <div className="flex items-center gap-1.5">
                      {match.setScores.map((sc, i) => (
                        <span
                          key={i}
                          className="font-mono text-[11px] px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-300"
                        >
                          {sc}
                        </span>
                      ))}
                    </div>
                  )}
                  {mvp && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 px-2 py-0.5 rounded-full">
                      <Trophy className="w-3 h-3" />
                      MVP: {mvp.name} ({mvp.finalRating})
                    </span>
                  )}
                </div>
              </div>

              {/* Toggles */}
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => setSortByRating((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                    sortByRating
                      ? "bg-cyan-500/15 text-cyan-300 border-cyan-500/35"
                      : "bg-zinc-900 text-zinc-300 border-zinc-800 hover:bg-zinc-800"
                  }`}
                >
                  <ArrowUpDown className="w-3.5 h-3.5" />
                  {sortByRating
                    ? "Puana göre sıralı"
                    : "Puana göre sırala"}
                </button>

                <button
                  type="button"
                  onClick={() => setShowInactive((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                    showInactive
                      ? "bg-amber-500/15 text-amber-300 border-amber-500/35"
                      : "bg-zinc-900 text-zinc-300 border-zinc-800 hover:bg-zinc-800"
                  }`}
                >
                  {showInactive ? (
                    <Eye className="w-3.5 h-3.5" />
                  ) : (
                    <EyeOff className="w-3.5 h-3.5" />
                  )}
                  Süre almayanları göster
                </button>
              </div>
            </div>

            {/* Missing team helper banner (1-of-2 teams loaded) */}
            {(match.home.players.length === 0) !==
              (match.away.players.length === 0) && (
              <div className="rounded-xl bg-cyan-500/10 border border-cyan-500/30 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-cyan-200">
                <span>
                  ✅{" "}
                  <strong>
                    {match.home.players.length > 0
                      ? match.home.name
                      : match.away.name}
                  </strong>{" "}
                  yüklendi! Şimdi maç sayfasında{" "}
                  <strong className="text-white">
                    {match.home.players.length === 0
                      ? match.home.name
                      : match.away.name}
                  </strong>{" "}
                  sekmesine geçip <strong>VolleyRate&apos;e Gönder</strong> yer
                  imine bir kez daha basın — aynı maça otomatik eklenecek.
                </span>
                <span className="text-[11px] text-cyan-300/80 shrink-0 font-mono">
                  (veya sağdaki karta yapıştırın)
                </span>
              </div>
            )}

            {/* Side-by-side Team Cards */}
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
              <TeamCard
                teamName={match.home.name}
                setsWon={match.home.setsWon}
                players={ratedHome}
                sortByRating={sortByRating}
                showInactive={showInactive}
                onCyclePosition={handleCycleHomePos}
                onQuickPaste={(raw) => {
                  const parsed = parseBoxScore(raw);
                  if (parsed.players.length === 0) return false;
                  const updated: MatchData = {
                    ...match,
                    home: { ...match.home, players: parsed.players, format: parsed.format },
                  };
                  setMatch(updated);
                  saveCurrentToHistory(updated, sourceLabel, homeOverrides, awayOverrides);
                  return true;
                }}
              />
              <TeamCard
                teamName={match.away.name}
                setsWon={match.away.setsWon}
                players={ratedAway}
                sortByRating={sortByRating}
                showInactive={showInactive}
                onCyclePosition={handleCycleAwayPos}
                onQuickPaste={(raw) => {
                  const parsed = parseBoxScore(raw);
                  if (parsed.players.length === 0) return false;
                  const updated: MatchData = {
                    ...match,
                    away: { ...match.away, players: parsed.players, format: parsed.format },
                  };
                  setMatch(updated);
                  saveCurrentToHistory(updated, sourceLabel, homeOverrides, awayOverrides);
                  return true;
                }}
              />
            </div>

            {/* Legend */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 px-1 text-[11px] text-zinc-500">
              <div className="flex items-center gap-3 flex-wrap">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500/40 border border-emerald-500/60" />
                  9–10 Elit
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-cyan-500/40 border border-cyan-500/60" />
                  7–8 İyi / Çok İyi
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-amber-500/40 border border-amber-500/60" />
                  6 Ortalama
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-rose-500/35 border border-rose-500/50" />
                  1–5 Gelişim / Düşük
                </span>
              </div>
              <div>
                Pozisyon rozetine tıklayarak{" "}
                <span className="font-mono text-zinc-400">
                  OH → OPP → MB → S → L
                </span>{" "}
                döngüsüyle manuel değiştirebilirsiniz.
              </div>
            </div>
          </div>
        ) : (
          /* Empty State */
          <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 p-10 sm:p-14 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center justify-center mx-auto text-emerald-400">
              <Activity className="w-6 h-6" />
            </div>
            <div className="space-y-1.5 max-w-md mx-auto">
              <h2 className="text-base font-semibold text-zinc-100">
                Analize Başlamak İçin Veri Yükleyin
              </h2>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Üstteki <strong>Tek Tık Yer İmi</strong> düğmesini yer imleri
                çubuğuna sürükleyip maç sayfasında tıklayarak iki takımı anında
                aktarabilir veya 5 setlik demo derbi verisini yükleyebilirsiniz.
              </p>
            </div>
            <button
              type="button"
              onClick={handleLoadDemo}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-sm font-semibold transition-colors cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              Demo Veri Yükle
            </button>
          </div>
        )}
      </main>

      {/* History Drawer */}
      <HistoryDrawer
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        entries={history}
        activeMatchId={activeMatchId}
        onSelect={handleSelectHistory}
        onDelete={handleDeleteHistory}
        onClearAll={handleClearHistory}
        onUpdateWeek={handleUpdateWeek}
      />

      {/* Bookmarklet Modal */}
      <BookmarkletModal
        open={bookmarkletOpen}
        onClose={() => setBookmarkletOpen(false)}
      />

      {/* Settings Drawer */}
      <SettingsDrawer
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        config={config}
        onChange={updateConfig}
        onReset={handleResetConfig}
      />
    </div>
  );
}
