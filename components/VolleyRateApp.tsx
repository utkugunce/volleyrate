"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  ArrowUpDown,
  BarChart3,
  Bookmark,
  Eye,
  EyeOff,
  History,
  Trophy,
} from "lucide-react";
import {
  dbClearMatches,
  dbDeleteMatch,
  dbLoadHistoryWithMigration,
  dbLoadPlayerOverrides,
  dbPutMatch,
  dbPutMatches,
  dbSavePlayerOverrides,
} from "@/lib/db";
import {
  buildHistoryEntry,
  createBackupPayload,
  deduplicateHistory,
  getMatchHistoryId,
  getPlayerOverrideKey,
  parseBackupPayload,
  persistHistory,
  SavedMatchEntry,
  upsertHistoryEntry,
} from "@/lib/history";
import { parseBoxScore } from "@/lib/parser";
import { getNextPosition } from "@/lib/positions";
import { DEFAULT_CONFIG, rateTeam } from "@/lib/scoring";
import { MatchData, Position, ScoringConfig } from "@/lib/types";
import { BookmarkletModal } from "./BookmarkletModal";
import { HistoryDrawer } from "./HistoryDrawer";
import { SeasonView } from "./SeasonView";
import { TeamCard } from "./TeamCard";
import { VBLineupV2Panel } from "./VBLineupV2Panel";

const ACTIVE_CONFIG: ScoringConfig = DEFAULT_CONFIG;

function rosterSig(players: Array<{ no: number; name: string }>): string {
  return players
    .slice(0, 4)
    .map((p) => `${p.no}:${p.name.toLocaleLowerCase("tr-TR")}`)
    .join("|");
}

function mergePlayerOverrides(
  players: MatchData["home"]["players"],
  teamName: string,
  matchOverrides: Record<string, Position>,
  globalOverrides: Record<string, Position>
): Record<string, Position> {
  const merged: Record<string, Position> = {};
  for (const p of players) {
    const gKey = getPlayerOverrideKey(teamName, p.name);
    if (matchOverrides[p.id]) {
      merged[p.id] = matchOverrides[p.id];
    } else if (globalOverrides[gKey]) {
      merged[p.id] = globalOverrides[gKey];
    }
  }
  return merged;
}

export function VolleyRateApp() {
  const [match, setMatch] = useState<MatchData | null>(null);
  const [sourceLabel, setSourceLabel] = useState<string>("");
  const [bookmarkletOpen, setBookmarkletOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [history, setHistory] = useState<SavedMatchEntry[]>([]);
  const [playerOverrides, setPlayerOverrides] = useState<Record<string, Position>>({});
  const [engineMode, setEngineMode] = useState<"v1" | "v2">("v1");
  const [viewMode, setViewMode] = useState<"match" | "season">("match");
  const [importError, setImportError] = useState<string | null>(null);

  const [sortByRating, setSortByRating] = useState(false);
  const [showInactive, setShowInactive] = useState(false);

  const [homeOverrides, setHomeOverrides] = useState<Record<string, Position>>({});
  const [awayOverrides, setAwayOverrides] = useState<Record<string, Position>>({});

  const historyRef = useRef<SavedMatchEntry[]>([]);
  const playerOverridesRef = useRef<Record<string, Position>>({});

  useEffect(() => {
    historyRef.current = history;
  }, [history]);

  useEffect(() => {
    playerOverridesRef.current = playerOverrides;
  }, [playerOverrides]);

  // Migrate localStorage -> IndexedDB once on mount and listen to #import= hash changes
  useEffect(() => {
    let cancelled = false;

    const processImportHash = async (
      latestHistory: SavedMatchEntry[],
      latestGlobalOverrides: Record<string, Position>
    ) => {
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
          if (!cancelled) {
            setImportError(
              "Yer imi üzerinden gelen veride geçerli oyuncu satırı bulunamadı."
            );
          }
          return;
        }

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

        const hasHome = candidate.home.players.length > 0;
        const hasAway = candidate.away.players.length > 0;

        if (prevEntry && hasHome !== hasAway) {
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

        const mergedHomeOv = mergePlayerOverrides(
          importedMatch.home.players,
          importedMatch.home.name,
          prevEntry?.homeOverrides ?? {},
          latestGlobalOverrides
        );
        const mergedAwayOv = mergePlayerOverrides(
          importedMatch.away.players,
          importedMatch.away.name,
          prevEntry?.awayOverrides ?? {},
          latestGlobalOverrides
        );

        const rHome = rateTeam(
          importedMatch.home.players,
          ACTIVE_CONFIG,
          mergedHomeOv
        );
        const rAway = rateTeam(
          importedMatch.away.players,
          ACTIVE_CONFIG,
          mergedAwayOv
        );
        const entry = buildHistoryEntry(
          importedMatch,
          "Tek Tık Yer İmi (Bookmarklet)",
          rHome,
          rAway,
          mergedHomeOv,
          mergedAwayOv
        );
        const nextHistory = upsertHistoryEntry(latestHistory, entry);
        await dbPutMatch(entry);
        persistHistory(nextHistory);

        if (!cancelled) {
          setMatch(importedMatch);
          setSourceLabel("Tek Tık Yer İmi (Bookmarklet)");
          setHomeOverrides(mergedHomeOv);
          setAwayOverrides(mergedAwayOv);
          setViewMode("match");
          setImportError(null);
          setHistory(nextHistory);
        }
      } catch {
        if (!cancelled) {
          setImportError(
            "Yer imi verisi çözümlenemedi. Lütfen yer imini güncelleyip tekrar deneyin."
          );
        }
      } finally {
        window.history.replaceState(null, "", window.location.pathname);
      }
    };

    const bootstrap = async () => {
      const [loadedHistory, loadedOverrides] = await Promise.all([
        dbLoadHistoryWithMigration(deduplicateHistory),
        dbLoadPlayerOverrides(),
      ]);
      if (cancelled) return;
      setHistory(loadedHistory);
      setPlayerOverrides(loadedOverrides);
      historyRef.current = loadedHistory;
      playerOverridesRef.current = loadedOverrides;
      await processImportHash(loadedHistory, loadedOverrides);
    };

    void bootstrap();

    const onHashChange = () => {
      void processImportHash(historyRef.current, playerOverridesRef.current);
    };

    window.addEventListener("hashchange", onHashChange);
    return () => {
      cancelled = true;
      window.removeEventListener("hashchange", onHashChange);
    };
  }, []);

  const saveCurrentToHistory = (
    targetMatch: MatchData,
    label: string,
    hOverrides: Record<string, Position>,
    aOverrides: Record<string, Position>
  ) => {
    const rHome = rateTeam(targetMatch.home.players, ACTIVE_CONFIG, hOverrides);
    const rAway = rateTeam(targetMatch.away.players, ACTIVE_CONFIG, aOverrides);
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
      const savedEntry = next.find((e) => e.id === entry.id) ?? entry;
      void dbPutMatch(savedEntry);
      persistHistory(next);
      return next;
    });
  };

  const handleSelectHistory = (entry: SavedMatchEntry) => {
    setMatch(entry.match);
    setSourceLabel(entry.sourceLabel);
    setHomeOverrides(
      mergePlayerOverrides(
        entry.match.home.players,
        entry.match.home.name,
        entry.homeOverrides ?? {},
        playerOverrides
      )
    );
    setAwayOverrides(
      mergePlayerOverrides(
        entry.match.away.players,
        entry.match.away.name,
        entry.awayOverrides ?? {},
        playerOverrides
      )
    );
    setViewMode("match");
  };

  const handleDeleteHistory = (id: string) => {
    setHistory((prev) => {
      const next = prev.filter((e) => e.id !== id);
      void dbDeleteMatch(id);
      persistHistory(next);
      return next;
    });
  };

  const handleClearHistory = () => {
    setHistory([]);
    void dbClearMatches();
    persistHistory([]);
  };

  const handleUpdateWeek = (id: string, week: number | undefined) => {
    setHistory((prev) => {
      const next = prev.map((e) => {
        if (e.id !== id) return e;
        const updated = { ...e, week };
        void dbPutMatch(updated);
        return updated;
      });
      persistHistory(next);
      return next;
    });
  };

  const handleExportBackup = () => {
    const payload = createBackupPayload(history, playerOverrides);
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const stamp = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `volleyrate-yedek-${stamp}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportBackup = async (rawJson: string) => {
    const payload = parseBackupPayload(rawJson);
    const mergedHistory = deduplicateHistory([
      ...payload.matches,
      ...historyRef.current,
    ]);
    const mergedOverrides: Record<string, Position> = {
      ...playerOverridesRef.current,
      ...payload.playerOverrides,
    };

    await Promise.all([
      dbPutMatches(mergedHistory),
      dbSavePlayerOverrides(mergedOverrides),
    ]);
    persistHistory(mergedHistory);
    setHistory(mergedHistory);
    setPlayerOverrides(mergedOverrides);
  };

  const effectiveHomeOverrides = useMemo(() => {
    if (!match) return {};
    return mergePlayerOverrides(
      match.home.players,
      match.home.name,
      homeOverrides,
      playerOverrides
    );
  }, [match, homeOverrides, playerOverrides]);

  const effectiveAwayOverrides = useMemo(() => {
    if (!match) return {};
    return mergePlayerOverrides(
      match.away.players,
      match.away.name,
      awayOverrides,
      playerOverrides
    );
  }, [match, awayOverrides, playerOverrides]);

  const ratedHome = useMemo(
    () =>
      match
        ? rateTeam(match.home.players, ACTIVE_CONFIG, effectiveHomeOverrides)
        : [],
    [match, effectiveHomeOverrides]
  );

  const ratedAway = useMemo(
    () =>
      match
        ? rateTeam(match.away.players, ACTIVE_CONFIG, effectiveAwayOverrides)
        : [],
    [match, effectiveAwayOverrides]
  );

  const handleCycleHomePos = (playerId: string) => {
    const player = ratedHome.find((p) => p.id === playerId);
    if (!player || !match) return;
    const nextPos = getNextPosition(player.position);
    const nextOverrides = { ...effectiveHomeOverrides, [playerId]: nextPos };
    const gKey = getPlayerOverrideKey(match.home.name, player.name);
    const nextGlobal = { ...playerOverrides, [gKey]: nextPos };
    setHomeOverrides(nextOverrides);
    setPlayerOverrides(nextGlobal);
    void dbSavePlayerOverrides(nextGlobal);
    saveCurrentToHistory(match, sourceLabel, nextOverrides, effectiveAwayOverrides);
  };

  const handleCycleAwayPos = (playerId: string) => {
    const player = ratedAway.find((p) => p.id === playerId);
    if (!player || !match) return;
    const nextPos = getNextPosition(player.position);
    const nextOverrides = { ...effectiveAwayOverrides, [playerId]: nextPos };
    const gKey = getPlayerOverrideKey(match.away.name, player.name);
    const nextGlobal = { ...playerOverrides, [gKey]: nextPos };
    setAwayOverrides(nextOverrides);
    setPlayerOverrides(nextGlobal);
    void dbSavePlayerOverrides(nextGlobal);
    saveCurrentToHistory(match, sourceLabel, effectiveHomeOverrides, nextOverrides);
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
            {/* Local Pilot Engine Selector (v1 remains default) */}
            <div
              className="inline-flex items-center p-0.5 rounded-xl bg-zinc-900 border border-zinc-800 shrink-0"
              role="group"
              aria-label="Puanlama motoru seçimi"
            >
              <button
                type="button"
                onClick={() => setEngineMode("v1")}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-mono font-bold transition-colors cursor-pointer ${
                  engineMode === "v1"
                    ? "bg-emerald-500/20 text-emerald-300"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                v1
              </button>
              <button
                type="button"
                onClick={() => setEngineMode("v2")}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-mono font-bold transition-colors cursor-pointer ${
                  engineMode === "v2"
                    ? "bg-cyan-500/20 text-cyan-300"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                v2 Pilot
              </button>
            </div>

            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border border-zinc-800 transition-colors shrink-0 cursor-pointer"
            >
              <History className="w-3.5 h-3.5 text-cyan-400" />
              <span className="hidden sm:inline">Geçmiş</span>
              {history.length > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-cyan-500/20 text-cyan-300 font-mono text-[10px] font-bold">
                  {history.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setBookmarkletOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 transition-colors shrink-0 cursor-pointer"
            >
              <Bookmark className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Tek Tık Yer İmi</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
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

        {engineMode === "v2" ? (
          <VBLineupV2Panel />
        ) : (
          <>
            {/* Mode Switcher */}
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
              Tüm {history.length} maçın toplam puan &amp; istatistiklerini gör →
            </button>
          )}
        </div>

        {/* Results Section */}
        {viewMode === "season" ? (
          <SeasonView
            entries={history}
            config={ACTIVE_CONFIG}
            playerOverrides={playerOverrides}
            onOpenHistory={() => setHistoryOpen(true)}
            onClearHistory={handleClearHistory}
          />
        ) : match ? (
          <div className="space-y-4">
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
                          e.target.value
                            ? parseInt(e.target.value, 10)
                            : undefined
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
                  {sortByRating ? "Puana göre sıralı" : "Puana göre sırala"}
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
                    home: {
                      ...match.home,
                      players: parsed.players,
                      format: parsed.format,
                    },
                  };
                  setMatch(updated);
                  saveCurrentToHistory(
                    updated,
                    sourceLabel,
                    effectiveHomeOverrides,
                    effectiveAwayOverrides
                  );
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
                    away: {
                      ...match.away,
                      players: parsed.players,
                      format: parsed.format,
                    },
                  };
                  setMatch(updated);
                  saveCurrentToHistory(
                    updated,
                    sourceLabel,
                    effectiveHomeOverrides,
                    effectiveAwayOverrides
                  );
                  return true;
                }}
              />
            </div>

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
                döngüsüyle manuel değiştirebilirsiniz (tüm maçlara kaydedilir).
              </div>
            </div>
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 p-10 sm:p-14 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center justify-center mx-auto text-emerald-400">
              <Activity className="w-6 h-6" />
            </div>
            <div className="space-y-1.5 max-w-md mx-auto">
              <h2 className="text-base font-semibold text-zinc-100">
                Analize Başlamak İçin Maç Aktarın
              </h2>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Üstteki <strong>Tek Tık Yer İmi</strong> düğmesini yer imleri
                çubuğuna sürükleyip maç sayfasında tıklayarak iki takımı anında
                puanlayabilirsiniz.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setBookmarkletOpen(true)}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-sm font-semibold transition-colors cursor-pointer"
            >
              <Bookmark className="w-4 h-4" />
              Tek Tık Yer İmi Kur
            </button>
          </div>
        )}
          </>
        )}
      </main>

      <HistoryDrawer
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        entries={history}
        activeMatchId={activeMatchId}
        onSelect={handleSelectHistory}
        onDelete={handleDeleteHistory}
        onClearAll={handleClearHistory}
        onUpdateWeek={handleUpdateWeek}
        onExportBackup={handleExportBackup}
        onImportBackup={handleImportBackup}
      />

      <BookmarkletModal
        open={bookmarkletOpen}
        onClose={() => setBookmarkletOpen(false)}
      />
    </div>
  );
}
