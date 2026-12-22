"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlignJustify,
  ArrowUpDown,
  BarChart3,
  CalendarDays,
  ChevronRight,
  Database,
  FileText,
  LayoutDashboard,
  Moon,
  Scale,
  Search,
  Settings,
  Shield,
  Sparkles,
  Sun,
  TrendingDown,
  TrendingUp,
  Trophy,
  Upload,
  Users,
  X,
} from "lucide-react";
import {
  DataCenterMeta,
  dbClearCloudSnapshotAtomic,
  dbLoadCloudSnapshot,
  dbLoadDataCenterMeta,
  dbLoadLiberoBaseline,
  dbLoadLiberoEnrichment,
  dbLoadPlayerOverrides,
  dbLoadSetterBaseline,
  dbSaveCloudSnapshotAtomic,
  dbLoadSetterEnrichment,
  dbLoadVBLineupBaseline,
  dbLoadVBLineupDataset,
  dbLoadWatchlist,
  dbSaveDataCenterMeta,
  dbSaveLiberoBaseline,
  dbSaveLiberoEnrichment,
  dbSavePlayerOverrides,
  dbSaveSetterBaseline,
  dbSaveSetterEnrichment,
  dbSaveVBLineupBaseline,
  dbSaveVBLineupDataset,
  dbSaveWatchlist,
  WatchlistItem,
} from "@/lib/db";
import {
  classifyAndPlanImportFiles,
  VolleyRatePreferences,
} from "@/lib/data-center";
import {
  isLoopbackOrigin,
  LocalBundleStatusResponse,
  LocalSyncUiState,
  STORAGE_LAST_BUNDLE_HASH,
} from "@/lib/local-sync";
import {
  ratePlayerUnified,
  SetterEnrichmentFile,
  SetterFrozenBaselineBundle,
  UnifiedRatedPlayer,
} from "@/lib/rating-router";
import { buildCausalPreMatchContext } from "@/lib/scoring-setter-v1-context";
import { buildScoutingProfiles } from "@/lib/player-scouting";
import {
  buildDreamTeamVBLineup,
  selectOverallMvpVBLineup,
  VBLINEUP_ENGINE_VERSION,
  VBLINEUP_FALLBACK_BASELINE,
  VBLineupBaseline,
  VBLineupRatedPlayer,
} from "@/lib/scoring-vblineup-v2";
import { buildTeamAnalytics } from "@/lib/team-analytics";
import { buildTacticalAnalytics } from "@/lib/tactical-analytics";
import { buildOpponentAdjustedReport } from "@/lib/opponent-adjusted";
import { Position } from "@/lib/types";
import {
  getClubBadgeClasses,
  getClubMonogram,
  getFmPosClasses,
  getFmRatingBadgeClasses,
  MatchTableSortKey,
  SortDirection,
  sortMatchEntries,
} from "@/lib/ui-helpers";
import {
  normalizeVBLineupMatch,
  VBLineupMatchRaw,
  VBLineupNormalizedMatch,
  VBLineupNormalizedPlayer,
} from "@/lib/vblineup-adapter";
import { DataCenterView } from "./DataCenterView";
import { PlayersExplorer } from "./PlayersExplorer";
import { RatingDetailDrawer } from "./RatingDetailDrawer";
import { TeamsView } from "./TeamsView";
import { CourtSlot, VolleyballCourt } from "./VolleyballCourt";
import { WeeklyReportView } from "./WeeklyReportView";
import { TacticalAnalyticsView } from "./TacticalAnalyticsView";
import { OpponentAdjustedView } from "./OpponentAdjustedView";
import {
  fetchCloudManifest,
  fetchVerifiedCloudBundle,
  loadStoredCloudSession,
  refreshCloudSession,
  STORAGE_CLOUD_LAST_SHA_KEY,
  STORAGE_CLOUD_ORIGIN_KEY,
} from "@/lib/cloud-sync";
import {
  deriveCombinedDatasets,
  isCloudEpochActive,
  isCloudSnapshotUpToDate,
  LocalDatasetsBundle,
} from "@/lib/cloud-snapshot";
import { CloudSnapshotRecord } from "@/lib/db";
import { LiberoPilotView } from "./LiberoPilotView";
import { LiberoEnrichmentFile } from "@/lib/libero-comparison";
import { NextGenBaseline } from "@/lib/scoring-nextgen-pilot";
import {
  computeAllTeamRatingsV1,
  TEAM_RATING_ENGINE_VERSION,
  TeamMatchRatingV1,
} from "@/lib/scoring-team-v1";

type NavTab =
  | "dashboard"
  | "matches"
  | "teams"
  | "players"
  | "tactical"
  | "oppadj"
  | "liberopilot"
  | "season"
  | "reports"
  | "settings";
type SeasonViewMode = "table" | "dream";
type ThemeMode = "dark" | "light";
type DensityMode = "compact" | "comfortable";

interface RatedMatchPlayerRef {
  player: UnifiedRatedPlayer | VBLineupRatedPlayer;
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
  player: UnifiedRatedPlayer | VBLineupRatedPlayer;
  rawPlayer: VBLineupNormalizedPlayer | null;
  teamName: string;
  matchTitle: string;
  matchDate: string;
}

const SIDEBAR_NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "matches", label: "Maçlar", icon: CalendarDays },
  { id: "teams", label: "Takımlar", icon: Shield },
  { id: "players", label: "Oyuncular", icon: Users },
  { id: "tactical", label: "Taktik", icon: Activity },
  { id: "oppadj", label: "Rakip-Düz.", icon: Scale },
  { id: "liberopilot", label: "Libero v1", icon: Sparkles },
  { id: "season", label: "Sezon", icon: BarChart3 },
  { id: "reports", label: "Haftalık Rapor", icon: FileText },
  { id: "settings", label: "Veri Merkezi", icon: Database },
];

const MOBILE_NAV_ITEMS = SIDEBAR_NAV_ITEMS.slice(0, 5);

const STORAGE_THEME = "vr_theme_v1";
const STORAGE_DENSITY = "vr_density_v1";
const STORAGE_POS = "vr_pos_filter_v1";
const STORAGE_MIN_MATCHES = "vr_min_matches_v1";

export function VBLineupV2Panel() {
  const [rawMatches, setRawMatches] = useState<VBLineupMatchRaw[]>([]);
  const [baseline, setBaseline] = useState<VBLineupBaseline>(
    VBLINEUP_FALLBACK_BASELINE
  );
  const [setterEnrichment, setSetterEnrichment] =
    useState<SetterEnrichmentFile | null>(null);
  const [setterBaseline, setSetterBaseline] =
    useState<SetterFrozenBaselineBundle | null>(null);
  const [liberoEnrichment, setLiberoEnrichment] =
    useState<LiberoEnrichmentFile | null>(null);
  const [liberoBaseline, setLiberoBaseline] =
    useState<NextGenBaseline | null>(null);
  const [watchlist, setWatchlist] = useState<Record<string, WatchlistItem>>({});
  const [playerOverrides, setPlayerOverrides] = useState<Record<string, Position>>({});
  const [dcMeta, setDcMeta] = useState<DataCenterMeta | null>(null);
  const [isBootstrapping, setIsBootstrapping] = useState(true);
  const [activeTab, setActiveTab] = useState<NavTab>("dashboard");
  const [leagueFilter, setLeagueFilter] = useState<string>("ALL");
  const [weekFilter, setWeekFilter] = useState<"ALL" | number>("ALL");
  const [selectedMatchId, setSelectedMatchId] = useState<string>("");
  const [matchSortKey, setMatchSortKey] = useState<MatchTableSortKey>("rating");
  const [matchSortDir, setMatchSortDir] = useState<SortDirection>("desc");
  const [drawerSel, setDrawerSel] = useState<DrawerSelection | null>(null);
  const [selectedProfileKey, setSelectedProfileKey] = useState<string | null>(
    null
  );
  const [seasonSubView, setSeasonSubView] = useState<SeasonViewMode>("table");
  const [posFilter, setPosFilter] = useState<"ALL" | Position>("ALL");
  const [minMatches, setMinMatches] = useState<number>(2);
  const [theme, setTheme] = useState<ThemeMode>("dark");
  const [density, setDensity] = useState<DensityMode>("compact");
  const [globalQuery, setGlobalQuery] = useState<string>("");
  const [searchOpen, setSearchOpen] = useState<boolean>(false);
  const [syncBanner, setSyncBanner] = useState<string | null>(null);
  const [localSync, setLocalSync] = useState<LocalSyncUiState>({
    isLocalOrigin: false,
    status: "idle",
    message: null,
    lastSyncedAt: null,
    lastRunAt: null,
    pendingProfileRows: 0,
    baselineHeld: false,
    partialErrorCount: 0,
  });
  const syncInFlightRef = useRef(false);
  const lastCheckAtRef = useRef(0);
  const rawMatchesRef = useRef<VBLineupMatchRaw[]>([]);
  const baselineRef = useRef<VBLineupBaseline>(VBLINEUP_FALLBACK_BASELINE);
  const setterEnrichRef = useRef<SetterEnrichmentFile | null>(null);
  const setterBaseRef = useRef<SetterFrozenBaselineBundle | null>(null);

  useEffect(() => {
    rawMatchesRef.current = rawMatches;
  }, [rawMatches]);
  useEffect(() => {
    baselineRef.current = baseline;
  }, [baseline]);
  useEffect(() => {
    setterEnrichRef.current = setterEnrichment;
  }, [setterEnrichment]);
  useEffect(() => {
    setterBaseRef.current = setterBaseline;
  }, [setterBaseline]);

  const searchInputRef = useRef<HTMLInputElement>(null);

  // Restore UI preferences from localStorage and apply theme attribute
  useEffect(() => {
    try {
      const savedTheme = window.localStorage.getItem(STORAGE_THEME);
      const t: ThemeMode = savedTheme === "light" ? "light" : "dark";
      setTheme(t);
      document.documentElement.setAttribute("data-theme", t);
      document.documentElement.classList.toggle("dark", t === "dark");

      const savedDensity = window.localStorage.getItem(STORAGE_DENSITY);
      if (savedDensity === "compact" || savedDensity === "comfortable") {
        setDensity(savedDensity);
      }
      const savedPos = window.localStorage.getItem(STORAGE_POS);
      if (
        savedPos === "ALL" ||
        savedPos === "OH" ||
        savedPos === "OPP" ||
        savedPos === "MB" ||
        savedPos === "S" ||
        savedPos === "L"
      ) {
        setPosFilter(savedPos);
      }
      const savedMin = Number(window.localStorage.getItem(STORAGE_MIN_MATCHES));
      if ([1, 2, 3, 5].includes(savedMin)) {
        setMinMatches(savedMin);
      }
    } catch {
      document.documentElement.setAttribute("data-theme", "dark");
      document.documentElement.classList.add("dark");
    }
  }, []);

  // Keyboard shortcut: Ctrl+K / '/' opens global search, Escape closes it
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen(true);
        setTimeout(() => searchInputRef.current?.focus(), 0);
      } else if (e.key === "Escape") {
        setSearchOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const toggleTheme = () => {
    setTheme((prev) => {
      const next: ThemeMode = prev === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      document.documentElement.classList.toggle("dark", next === "dark");
      try {
        window.localStorage.setItem(STORAGE_THEME, next);
      } catch {
        // ignore
      }
      return next;
    });
  };

  const toggleDensity = () => {
    setDensity((prev) => {
      const next: DensityMode = prev === "compact" ? "comfortable" : "compact";
      try {
        window.localStorage.setItem(STORAGE_DENSITY, next);
      } catch {
        // ignore
      }
      return next;
    });
  };

  const updatePosFilter = (pf: "ALL" | Position) => {
    setPosFilter(pf);
    try {
      window.localStorage.setItem(STORAGE_POS, pf);
    } catch {
      // ignore
    }
  };

  const updateMinMatches = (val: number) => {
    setMinMatches(val);
    try {
      window.localStorage.setItem(STORAGE_MIN_MATCHES, String(val));
    } catch {
      // ignore
    }
  };

  // Load persisted data from IndexedDB on mount (independent manual/local + atomic cloud snapshot)
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const [
          mList,
          bLoaded,
          wLoaded,
          metaLoaded,
          sEnrich,
          sBase,
          pOverrides,
          lEnrich,
          lBase,
          cloudLoaded,
        ] = await Promise.all([
          dbLoadVBLineupDataset(),
          dbLoadVBLineupBaseline(),
          dbLoadWatchlist(),
          dbLoadDataCenterMeta(),
          dbLoadSetterEnrichment<SetterEnrichmentFile>(),
          dbLoadSetterBaseline<SetterFrozenBaselineBundle>(),
          dbLoadPlayerOverrides(),
          dbLoadLiberoEnrichment<LiberoEnrichmentFile>(),
          dbLoadLiberoBaseline<NextGenBaseline>(),
          dbLoadCloudSnapshot().catch(() => null),
        ]);
        if (cancelled) return;
        const localBundle: LocalDatasetsBundle = {
          matches: mList,
          baseline: bLoaded,
          setterEnrichment: sEnrich,
          setterBaseline: sBase,
          liberoEnrichment: lEnrich,
          liberoBaseline: lBase,
        };
        localDatasetsRef.current = localBundle;
        cloudSnapshotRef.current = cloudLoaded;
        const cloudBundle: LocalDatasetsBundle | null = cloudLoaded
          ? {
              matches: cloudLoaded.matches,
              baseline: cloudLoaded.baseline,
              setterEnrichment:
                (cloudLoaded.setterEnrichment as SetterEnrichmentFile | null) ?? null,
              setterBaseline:
                (cloudLoaded.setterBaseline as SetterFrozenBaselineBundle | null) ?? null,
              liberoEnrichment:
                (cloudLoaded.liberoEnrichment as LiberoEnrichmentFile | null) ?? null,
              liberoBaseline:
                (cloudLoaded.liberoBaseline as NextGenBaseline | null) ?? null,
            }
          : null;
        const combined = deriveCombinedDatasets(localBundle, cloudBundle);
        if (combined.matches.length > 0) {
          setRawMatches(combined.matches);
          setSelectedMatchId(combined.matches[0].match_id);
        }
        if (combined.baseline) setBaseline(combined.baseline);
        if (combined.setterEnrichment) setSetterEnrichment(combined.setterEnrichment);
        if (combined.setterBaseline) setSetterBaseline(combined.setterBaseline);
        if (combined.liberoEnrichment) setLiberoEnrichment(combined.liberoEnrichment);
        if (combined.liberoBaseline) setLiberoBaseline(combined.liberoBaseline);
        if (wLoaded) setWatchlist(wLoaded);
        if (metaLoaded) setDcMeta(metaLoaded);
        if (pOverrides) setPlayerOverrides(pOverrides);
      } finally {
        if (!cancelled) setIsBootstrapping(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  // Same-origin zero-click local bundle sync (active ONLY on 127.0.0.1 / localhost).
  // Never makes cross-origin calls or token bridges from GitHub Pages.
  const runSameOriginSync = async (force = false) => {
    if (!isLoopbackOrigin() || syncInFlightRef.current) return;
    const now = Date.now();
    if (!force && now - lastCheckAtRef.current < 15_000) return;
    lastCheckAtRef.current = now;
    syncInFlightRef.current = true;

    try {
      setLocalSync((prev) => ({
        ...prev,
        isLocalOrigin: true,
        status: "checking",
      }));
      const statusResp = await fetch("/api/local-bundle/status", {
        cache: "no-store",
      });
      if (!statusResp.ok) {
        setLocalSync((prev) => ({
          ...prev,
          isLocalOrigin: true,
          status: "offline",
          message: "Yerel veri sunucusuna ulaşılamadı.",
        }));
        return;
      }
      const statusData = (await statusResp.json()) as LocalBundleStatusResponse;
      if (!statusData.ok || !statusData.summary) {
        setLocalSync((prev) => ({
          ...prev,
          isLocalOrigin: true,
          status: "offline",
          message: "volleyrate-bundle.json henüz hazır değil.",
          lastRunAt: statusData.lastRun?.lastRunAt ?? null,
          partialErrorCount: statusData.lastRun?.partialErrors?.length ?? 0,
        }));
        return;
      }

      const pendingProfileRows = statusData.summary.pendingProfileRows ?? 0;
      const partialErrorCount = statusData.lastRun?.partialErrors?.length ?? 0;
      const prevHash = (() => {
        try {
          return window.localStorage.getItem(STORAGE_LAST_BUNDLE_HASH);
        } catch {
          return null;
        }
      })();
      const needsSync =
        force ||
        !statusData.bundleHash ||
        prevHash !== statusData.bundleHash ||
        (rawMatchesRef.current.length === 0 && statusData.summary.matchCount > 0);

      if (!needsSync) {
        setLocalSync({
          isLocalOrigin: true,
          status: "up-to-date",
          message: `Güncel (${statusData.summary.matchCount} maç)`,
          lastSyncedAt: new Date().toISOString(),
          lastRunAt: statusData.lastRun?.lastRunAt ?? null,
          pendingProfileRows,
          baselineHeld: false,
          partialErrorCount,
        });
        return;
      }

      setLocalSync((prev) => ({
        ...prev,
        isLocalOrigin: true,
        status: "syncing",
        pendingProfileRows,
      }));
      const bundleResp = await fetch("/api/local-bundle", { cache: "no-store" });
      if (!bundleResp.ok) {
        throw new Error(`HTTP ${bundleResp.status}`);
      }
      const rawText = await bundleResp.text();
      const plan = classifyAndPlanImportFiles({
        inputs: [{ fileName: "volleyrate-bundle.json", rawText }],
        currentMatches: rawMatchesRef.current,
        currentBaselineV2: baselineRef.current.calibrated
          ? baselineRef.current
          : null,
        currentSetterEnrichment: setterEnrichRef.current,
        currentSetterBaseline: setterBaseRef.current,
      });

      if (!plan.hasValidData) {
        setLocalSync((prev) => ({
          ...prev,
          isLocalOrigin: true,
          status: "error",
          message: "Yerel pakette geçerli veri bulunamadı.",
        }));
        return;
      }

      const meta: DataCenterMeta = {
        lastUpdatedAt: new Date().toISOString(),
        lastImportSource: "Yerel Otomatik Senkron (127.0.0.1)",
        lastAddedCount: plan.matchesMerge?.addedCount ?? 0,
        lastSkippedDuplicates: plan.matchesMerge?.skippedDuplicates ?? 0,
      };
      if (plan.matchesMerge) {
        await Promise.all([
          dbSaveVBLineupDataset(plan.matchesMerge.merged),
          dbSaveDataCenterMeta(meta),
        ]);
        setRawMatches(plan.matchesMerge.merged);
        setDcMeta(meta);
        if (!selectedMatchId && plan.matchesMerge.merged.length > 0) {
          setSelectedMatchId(plan.matchesMerge.merged[0].match_id);
        }
      }
      if (plan.setterMerge) {
        await dbSaveSetterEnrichment(plan.setterMerge.merged);
        setSetterEnrichment(plan.setterMerge.merged);
      }
      if (plan.liberoEnrichmentToSave) {
        await dbSaveLiberoEnrichment(plan.liberoEnrichmentToSave);
        setLiberoEnrichment(plan.liberoEnrichmentToSave);
      }
      if (plan.liberoBaselineToSave && !liberoBaseline) {
        await dbSaveLiberoBaseline(plan.liberoBaselineToSave);
        setLiberoBaseline(plan.liberoBaselineToSave);
      }
      // Only auto-apply baselines when none exists yet (never silently replace frozen baseline)
      if (
        plan.baselineV2Change &&
        !plan.baselineV2Change.requiresConfirmation &&
        !plan.baselineV2Change.isSameAsCurrent
      ) {
        await dbSaveVBLineupBaseline(plan.baselineV2Change.next);
        setBaseline(plan.baselineV2Change.next);
      }
      if (
        plan.setterBaselineChange &&
        !plan.setterBaselineChange.requiresConfirmation &&
        !plan.setterBaselineChange.isSameAsCurrent
      ) {
        await dbSaveSetterBaseline(plan.setterBaselineChange.next);
        setSetterBaseline(plan.setterBaselineChange.next);
      }

      if (statusData.bundleHash) {
        try {
          window.localStorage.setItem(
            STORAGE_LAST_BUNDLE_HASH,
            statusData.bundleHash
          );
        } catch {
          // ignore
        }
      }

      const added = plan.matchesMerge?.addedCount ?? 0;
      const skipped = plan.matchesMerge?.skippedDuplicates ?? 0;
      const baselineHeld = Boolean(
        plan.baselineV2Change?.requiresConfirmation ||
          plan.setterBaselineChange?.requiresConfirmation
      );
      const summaryMsg =
        added > 0
          ? `+${added} yeni maç eşitlendi (${skipped} mevcut korundu)`
          : `Güncel (${statusData.summary.matchCount} maç)`;

      setLocalSync({
        isLocalOrigin: true,
        status: "synced",
        message: summaryMsg,
        lastSyncedAt: new Date().toISOString(),
        lastRunAt: statusData.lastRun?.lastRunAt ?? null,
        pendingProfileRows,
        baselineHeld,
        partialErrorCount,
      });
      if (added > 0 || baselineHeld) {
        setSyncBanner(
          `Yerel senkronizasyon: ${summaryMsg}${
            baselineHeld
              ? " · Farklı baseline korundu (Veri Merkezi'nden onaylayın)."
              : ""
          }`
        );
      }
    } catch {
      setLocalSync((prev) => ({
        ...prev,
        isLocalOrigin: true,
        status: "offline",
        message: "Çevrimdışı veya yerel senkronizasyon geçici olarak kapalı.",
      }));
    } finally {
      syncInFlightRef.current = false;
    }
  };

  // Root-level refs for independent local/manual vs cloud snapshot sources
  const liberoEnrichRef = useRef<LiberoEnrichmentFile | null>(null);
  liberoEnrichRef.current = liberoEnrichment;
  const liberoBaseRef = useRef<NextGenBaseline | null>(null);
  liberoBaseRef.current = liberoBaseline;
  const localDatasetsRef = useRef<LocalDatasetsBundle>({
    matches: [],
    baseline: null,
    setterEnrichment: null,
    setterBaseline: null,
    liberoEnrichment: null,
    liberoBaseline: null,
  });
  const cloudSnapshotRef = useRef<CloudSnapshotRecord | null>(null);
  const cloudSyncInFlightRef = useRef(false);
  const cloudEpochRef = useRef(0);

  const getCloudEpoch = useCallback(() => cloudEpochRef.current, []);

  const applyCombinedToState = useCallback(
    (local: LocalDatasetsBundle, cloud: CloudSnapshotRecord | null, wasEmpty: boolean) => {
      const cloudBundle: LocalDatasetsBundle | null = cloud
        ? {
            matches: cloud.matches,
            baseline: cloud.baseline,
            setterEnrichment:
              (cloud.setterEnrichment as SetterEnrichmentFile | null) ?? null,
            setterBaseline:
              (cloud.setterBaseline as SetterFrozenBaselineBundle | null) ?? null,
            liberoEnrichment:
              (cloud.liberoEnrichment as LiberoEnrichmentFile | null) ?? null,
            liberoBaseline:
              (cloud.liberoBaseline as NextGenBaseline | null) ?? null,
          }
        : null;
      const combined = deriveCombinedDatasets(local, cloudBundle);
      setRawMatches(combined.matches);
      setSelectedMatchId((prev) =>
        combined.matches.some((m) => m.match_id === prev)
          ? prev
          : combined.matches[0]?.match_id ?? ""
      );
      setBaseline(combined.baseline ?? VBLINEUP_FALLBACK_BASELINE);
      setSetterEnrichment(combined.setterEnrichment);
      setSetterBaseline(combined.setterBaseline);
      setLiberoEnrichment(combined.liberoEnrichment);
      setLiberoBaseline(combined.liberoBaseline);
      if (wasEmpty && combined.matches.length > 0) {
        setActiveTab("dashboard");
      }
    },
    []
  );

  const applyCloudBundleText = useCallback(
    async (
      rawText: string,
      sha256: string,
      expectedEpoch?: number
    ): Promise<{ applied: boolean; reason?: string }> => {
      const startEpoch = expectedEpoch ?? cloudEpochRef.current;
      if (!isCloudEpochActive(startEpoch, cloudEpochRef.current)) {
        return { applied: false, reason: "epoch_aborted" };
      }

      const local = localDatasetsRef.current;
      // Classify cloud bundle standalone (never bake local matches into the cloud snapshot)
      const plan = classifyAndPlanImportFiles({
        inputs: [{ fileName: "volleyrate-bundle.json", rawText }],
        currentMatches: [],
        currentBaselineV2: local.baseline?.calibrated ? local.baseline : null,
        currentSetterEnrichment: null,
        currentSetterBaseline: local.setterBaseline,
      });
      if (!plan.hasValidData) {
        throw new Error("Bulut paketinde geçerli VolleyRate verisi bulunamadı.");
      }

      // Reject conflicting frozen baselines across ALL THREE frozen baselines
      const existingLibBaseVersion = local.liberoBaseline?.baselineVersion;
      const incomingLibBaseVersion = plan.liberoBaselineToSave?.baselineVersion;
      const liberoBaselineConflict = Boolean(
        existingLibBaseVersion &&
          incomingLibBaseVersion &&
          existingLibBaseVersion !== incomingLibBaseVersion
      );
      const baselineConflict = Boolean(
        (plan.baselineV2Change &&
          !plan.baselineV2Change.isSameAsCurrent &&
          plan.baselineV2Change.requiresConfirmation) ||
          (plan.setterBaselineChange &&
            !plan.setterBaselineChange.isSameAsCurrent &&
            plan.setterBaselineChange.requiresConfirmation) ||
          liberoBaselineConflict
      );
      if (baselineConflict) {
        throw new Error(
          "Dondurulmuş baseline çakışması nedeniyle otomatik içe aktarım reddedildi (mevcut baseline korundu)."
        );
      }

      if (!isCloudEpochActive(startEpoch, cloudEpochRef.current)) {
        return { applied: false, reason: "epoch_aborted" };
      }

      const savedAt = new Date().toISOString();
      const snapshot: CloudSnapshotRecord = {
        sha256,
        savedAt,
        matches: plan.matchesMerge?.merged ?? [],
        baseline:
          plan.baselineV2Change && !plan.baselineV2Change.requiresConfirmation
            ? plan.baselineV2Change.next
            : null,
        setterEnrichment: plan.setterMerge?.merged ?? null,
        setterBaseline:
          plan.setterBaselineChange && !plan.setterBaselineChange.requiresConfirmation
            ? plan.setterBaselineChange.next
            : null,
        liberoEnrichment: plan.liberoEnrichmentToSave ?? null,
        liberoBaseline:
          plan.liberoBaselineToSave && !liberoBaselineConflict
            ? plan.liberoBaselineToSave
            : null,
      };

      // Single REAL IndexedDB transaction persisting all 6 cloud datasets + authoritative SHA
      await dbSaveCloudSnapshotAtomic(snapshot);

      // Abort UI update & SHA marker if user signed out during transaction
      if (!isCloudEpochActive(startEpoch, cloudEpochRef.current)) {
        try {
          await dbClearCloudSnapshotAtomic();
        } catch {
          // best effort cleanup after concurrent logout
        }
        return { applied: false, reason: "epoch_aborted" };
      }

      const wasEmpty = rawMatchesRef.current.length === 0;
      cloudSnapshotRef.current = snapshot;
      applyCombinedToState(localDatasetsRef.current, snapshot, wasEmpty);
      setDcMeta({
        lastUpdatedAt: savedAt,
        lastImportSource: "Özel Bulut Senkronizasyonu",
        lastAddedCount: plan.matchesMerge?.addedCount ?? 0,
        lastSkippedDuplicates: plan.matchesMerge?.skippedDuplicates ?? 0,
      });
      try {
        window.localStorage.setItem(STORAGE_CLOUD_LAST_SHA_KEY, sha256);
        window.localStorage.setItem(STORAGE_CLOUD_ORIGIN_KEY, "true");
      } catch {
        // ignore
      }
      return { applied: true };
    },
    [applyCombinedToState]
  );

  const handleClearCloudCache = useCallback(async () => {
    // Invalidate BOTH root and manual/card sync immediately
    cloudEpochRef.current += 1;
    // Do NOT swallow errors — let CloudSyncCard surface failure accurately
    await dbClearCloudSnapshotAtomic();
    cloudSnapshotRef.current = null;
    try {
      window.localStorage.removeItem(STORAGE_CLOUD_LAST_SHA_KEY);
      window.localStorage.removeItem(STORAGE_CLOUD_ORIGIN_KEY);
    } catch {
      // ignore
    }
    // Immediately rebuild ALL SIX displayed datasets from manual/local storage ONLY
    applyCombinedToState(localDatasetsRef.current, null, false);
  }, [applyCombinedToState]);

  // Always-mounted root cloud auto-sync (startup, focus, visibilitychange)
  useEffect(() => {
    if (isBootstrapping || isLoopbackOrigin()) return;
    const runRootCloudSync = async () => {
      const stored = loadStoredCloudSession();
      if (!stored || cloudSyncInFlightRef.current) return;
      // Capture epoch BEFORE auth refresh, manifest fetch, and bundle download
      const startEpoch = cloudEpochRef.current;
      cloudSyncInFlightRef.current = true;
      try {
        const fresh = await refreshCloudSession(stored);
        if (!isCloudEpochActive(startEpoch, cloudEpochRef.current)) return;
        const manifest = await fetchCloudManifest(fresh.accessToken);
        if (!isCloudEpochActive(startEpoch, cloudEpochRef.current)) return;
        // Authoritative SHA check against the atomic IndexedDB snapshot itself
        if (isCloudSnapshotUpToDate(cloudSnapshotRef.current, manifest.sha256, false)) {
          return;
        }
        const rawText = await fetchVerifiedCloudBundle(fresh.accessToken, manifest);
        if (!isCloudEpochActive(startEpoch, cloudEpochRef.current)) return;
        await applyCloudBundleText(rawText, manifest.sha256, startEpoch);
      } catch {
        // Retain last good local/cloud data on offline/auth/validation failure
      } finally {
        cloudSyncInFlightRef.current = false;
      }
    };
    void runRootCloudSync();
    const onFocus = () => void runRootCloudSync();
    const onVisibility = () => {
      if (document.visibilityState === "visible") void runRootCloudSync();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [isBootstrapping, applyCloudBundleText]);

  useEffect(() => {
    if (isBootstrapping || !isLoopbackOrigin()) return;
    void runSameOriginSync(false);
    const onFocus = () => void runSameOriginSync(false);
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void runSameOriginSync(false);
      }
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    // Periodically poll ONLY the lightweight local status endpoint while visible
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void runSameOriginSync(false);
      }
    }, 60_000);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
      window.clearInterval(intervalId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isBootstrapping]);

  const rowPad = density === "compact" ? "py-1.5" : "py-2.5";

  const { normalizedMatches, incompleteCount } = useMemo(() => {
    const complete: VBLineupNormalizedMatch[] = [];
    let incomplete = 0;
    for (const r of rawMatches) {
      try {
        const n = normalizeVBLineupMatch(r);
        if (n.boxscoreComplete) complete.push(n);
        else incomplete += 1;
      } catch {
        incomplete += 1;
      }
    }
    complete.sort((a, b) => b.matchDate.localeCompare(a.matchDate));
    return { normalizedMatches: complete, incompleteCount: incomplete };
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

  // Single shared chronological Team Rating v1 calculation (cached per dataset revision)
  const allTeamRatings = useMemo(
    () => computeAllTeamRatingsV1(leagueMatches),
    [leagueMatches]
  );
  const teamRatingIndex = useMemo(() => {
    const map = new Map<string, TeamMatchRatingV1>();
    for (const r of allTeamRatings) {
      map.set(`${r.matchId}::${r.team}`, r);
    }
    return map;
  }, [allTeamRatings]);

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

  const preMatchCtx = useMemo(
    () => buildCausalPreMatchContext(normalizedMatches),
    [normalizedMatches]
  );

  const setterOpts = useMemo(
    () => ({ preCtx: preMatchCtx, setterEnrichment, setterBaseline }),
    [preMatchCtx, setterEnrichment, setterBaseline]
  );

  const teamAnalytics = useMemo(
    () => buildTeamAnalytics(leagueMatches, baseline, setterOpts),
    [leagueMatches, baseline, setterOpts]
  );

  const tacticalReport = useMemo(
    () => buildTacticalAnalytics(leagueMatches),
    [leagueMatches]
  );

  const oppAdjReport = useMemo(
    () => buildOpponentAdjustedReport(leagueMatches),
    [leagueMatches]
  );

  const scoutingProfiles = useMemo(
    () => buildScoutingProfiles(leagueMatches, baseline, setterOpts),
    [leagueMatches, baseline, setterOpts]
  );

  const seasonProfiles = useMemo(() => {
    if (weekFilter === "ALL") return scoutingProfiles;
    return buildScoutingProfiles(scopedMatches, baseline, setterOpts);
  }, [weekFilter, scoutingProfiles, scopedMatches, baseline, setterOpts]);

  const qualifiedSeasonPlayers = useMemo(() => {
    const effMin = scopedMatches.length < minMatches ? 1 : minMatches;
    return seasonProfiles.filter((p) => p.matches >= effMin);
  }, [seasonProfiles, minMatches, scopedMatches.length]);

  const filteredSeason = useMemo(() => {
    return qualifiedSeasonPlayers.filter((p) =>
      posFilter === "ALL" ? true : p.position === posFilter
    );
  }, [qualifiedSeasonPlayers, posFilter]);

  const seasonMvp = useMemo(() => {
    const eligible = qualifiedSeasonPlayers.filter((p) => !p.isLimited);
    return eligible[0] ?? null;
  }, [qualifiedSeasonPlayers]);

  const seasonDreamTeam = useMemo<CourtSlot[]>(() => {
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
    return buildDreamTeamVBLineup(pseudo).map((s) => {
      const m = s.player?.name.match(/\(([^)]+)\)$/);
      return {
        ...s,
        teamName: m ? m[1] : undefined,
        playerId: s.player?.playerId,
      };
    });
  }, [scopedMatches.length, qualifiedSeasonPlayers, baseline]);

  // Global search results (players + teams)
  const searchResults = useMemo(() => {
    const q = globalQuery.trim().toLocaleLowerCase("tr-TR");
    if (!q) return { players: [], teams: [] };
    const players = scoutingProfiles
      .filter(
        (p) =>
          p.name.toLocaleLowerCase("tr-TR").includes(q) ||
          p.team.toLocaleLowerCase("tr-TR").includes(q)
      )
      .slice(0, 6);
    const teams = teamAnalytics.teams
      .filter((t) => t.name.toLocaleLowerCase("tr-TR").includes(q))
      .slice(0, 4);
    return { players, teams };
  }, [globalQuery, scoutingProfiles, teamAnalytics.teams]);

  // Dashboard scope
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
          const rated = ratePlayerUnified({
            player: p,
            matchId: m.matchId,
            teamName: side.name,
            v2Baseline: baseline,
            ...setterOpts,
          });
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

    const allRated = refs.map((r) => r.player) as VBLineupRatedPlayer[];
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
      ...(r.player as VBLineupRatedPlayer),
      name: `${r.player.name} (${r.team})`,
    }));
    const dreamSlots: CourtSlot[] =
      dreamPseudo.length > 0
        ? buildDreamTeamVBLineup(dreamPseudo).map((s) => {
            const m = s.player?.name.match(/\(([^)]+)\)$/);
            return {
              ...s,
              teamName: m ? m[1] : undefined,
              playerId: s.player?.playerId,
            };
          })
        : [];

    const highlights = [...refs]
      .sort((a, b) => b.player.exactRating - a.player.exactRating)
      .slice(0, 6);

    const formRisers = [...scoutingProfiles]
      .filter((p) => p.sampleMeaningful)
      .sort((a, b) => b.trendDelta - a.trendDelta)
      .slice(0, 3);
    const formDrops = [...scoutingProfiles]
      .filter((p) => p.sampleMeaningful)
      .sort((a, b) => a.trendDelta - b.trendDelta)
      .slice(0, 3);

    return {
      mvpRef,
      dreamSlots,
      highlights,
      formRisers,
      formDrops,
      activePlayers: allRated.length,
      fullCovPct:
        allRated.length > 0
          ? Math.round((fullCovCount / allRated.length) * 100)
          : 0,
      avgRating,
    };
  }, [dashboardMatches, baseline, scoutingProfiles, setterOpts]);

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
      rated: ratePlayerUnified({
        player: raw,
        matchId: activeMatch.matchId,
        teamName: activeMatch.home.name,
        v2Baseline: baseline,
        preCtx: preMatchCtx,
        setterEnrichment,
        setterBaseline,
      }),
    }));
    const away = activeMatch.away.players.map((raw) => ({
      raw,
      rated: ratePlayerUnified({
        player: raw,
        matchId: activeMatch.matchId,
        teamName: activeMatch.away.name,
        v2Baseline: baseline,
        preCtx: preMatchCtx,
        setterEnrichment,
        setterBaseline,
      }),
    }));
    const all = [...home, ...away].map((x) => x.rated) as VBLineupRatedPlayer[];
    const mvp = selectOverallMvpVBLineup(all);
    return { home, away, all, mvp };
  }, [activeMatch, baseline, preMatchCtx, setterEnrichment, setterBaseline]);

  // Persistence handlers
  const handleCommitMatches = async (
    nextMatches: VBLineupMatchRaw[],
    meta: DataCenterMeta
  ) => {
    await Promise.all([
      dbSaveVBLineupDataset(nextMatches),
      dbSaveDataCenterMeta(meta),
    ]);
    setRawMatches(nextMatches);
    setDcMeta(meta);
    if (!selectedMatchId && nextMatches.length > 0) {
      setSelectedMatchId(nextMatches[0].match_id);
    }
  };

  const handleCommitBaseline = async (next: VBLineupBaseline) => {
    await dbSaveVBLineupBaseline(next);
    setBaseline(next);
  };

  const handleCommitSetterEnrichment = async (next: SetterEnrichmentFile) => {
    await dbSaveSetterEnrichment(next);
    setSetterEnrichment(next);
  };

  const handleCommitSetterBaseline = async (
    next: SetterFrozenBaselineBundle
  ) => {
    await dbSaveSetterBaseline(next);
    setSetterBaseline(next);
  };

  const handleRestoreBackup = async (params: {
    matches: VBLineupMatchRaw[];
    baseline: VBLineupBaseline | null;
    setterEnrichment?: SetterEnrichmentFile | null;
    setterBaseline?: SetterFrozenBaselineBundle | null;
    watchlist: Record<string, WatchlistItem>;
    playerOverrides?: Record<string, Position>;
    preferences?: VolleyRatePreferences | null;
    meta: DataCenterMeta;
  }) => {
    const tasks: Promise<void>[] = [
      dbSaveVBLineupDataset(params.matches),
      dbSaveVBLineupBaseline(params.baseline),
      dbSaveWatchlist(params.watchlist),
      dbSaveDataCenterMeta(params.meta),
    ];
    if (params.setterEnrichment !== undefined && params.setterEnrichment !== null) {
      tasks.push(dbSaveSetterEnrichment(params.setterEnrichment));
    }
    if (params.setterBaseline !== undefined && params.setterBaseline !== null) {
      tasks.push(dbSaveSetterBaseline(params.setterBaseline));
    }
    if (params.playerOverrides) {
      tasks.push(dbSavePlayerOverrides(params.playerOverrides));
    }
    await Promise.all(tasks);

    setRawMatches(params.matches);
    setBaseline(params.baseline ?? VBLINEUP_FALLBACK_BASELINE);
    if (params.setterEnrichment !== undefined && params.setterEnrichment !== null) {
      setSetterEnrichment(params.setterEnrichment);
    }
    if (params.setterBaseline !== undefined && params.setterBaseline !== null) {
      setSetterBaseline(params.setterBaseline);
    }
    setWatchlist(params.watchlist);
    if (params.playerOverrides) setPlayerOverrides(params.playerOverrides);
    setDcMeta(params.meta);
    if (!selectedMatchId && params.matches.length > 0) {
      setSelectedMatchId(params.matches[0].match_id);
    }
    if (params.preferences) {
      setTheme(params.preferences.theme);
      setDensity(params.preferences.density);
      if (typeof document !== "undefined") {
        document.documentElement.setAttribute("data-theme", params.preferences.theme);
      }
      try {
        window.localStorage.setItem(STORAGE_THEME, params.preferences.theme);
        window.localStorage.setItem(STORAGE_DENSITY, params.preferences.density);
        if (params.preferences.posFilter) {
          const validPos = ["ALL", "OH", "OPP", "MB", "S", "L"];
          if (validPos.includes(params.preferences.posFilter)) {
            setPosFilter(params.preferences.posFilter as "ALL" | Position);
            window.localStorage.setItem(STORAGE_POS, params.preferences.posFilter);
          }
        }
        if (
          typeof params.preferences.minMatches === "number" &&
          Number.isFinite(params.preferences.minMatches)
        ) {
          setMinMatches(params.preferences.minMatches);
          window.localStorage.setItem(
            STORAGE_MIN_MATCHES,
            String(params.preferences.minMatches)
          );
        }
      } catch {
        // ignore storage errors
      }
    }
  };

  const handleClearAll = async () => {
    await Promise.all([
      dbSaveVBLineupDataset([]),
      dbSaveVBLineupBaseline(null),
      dbSaveSetterEnrichment(null),
      dbSaveSetterBaseline(null),
      dbSaveDataCenterMeta(null),
    ]);
    setRawMatches([]);
    setBaseline(VBLINEUP_FALLBACK_BASELINE);
    setSetterEnrichment(null);
    setSetterBaseline(null);
    setDcMeta(null);
    setSelectedMatchId("");
    setSelectedProfileKey(null);
    setDrawerSel(null);
    setLeagueFilter("ALL");
    setWeekFilter("ALL");
  };

  const handleToggleWatchlist = (playerKey: string) => {
    setWatchlist((prev) => {
      const next = { ...prev };
      if (next[playerKey]) delete next[playerKey];
      else {
        next[playerKey] = {
          playerKey,
          note: "",
          updatedAt: new Date().toISOString(),
        };
      }
      void dbSaveWatchlist(next);
      return next;
    });
  };

  const handleUpdateWatchlistNote = (playerKey: string, note: string) => {
    setWatchlist((prev) => {
      const next = {
        ...prev,
        [playerKey]: {
          playerKey,
          note,
          updatedAt: new Date().toISOString(),
        },
      };
      void dbSaveWatchlist(next);
      return next;
    });
  };

  const openMatch = (matchId: string) => {
    setSelectedMatchId(matchId);
    setDrawerSel(null);
    setActiveTab("matches");
  };

  const openProfile = (teamName: string, playerId: string) => {
    setSelectedProfileKey(`${teamName}::${playerId}`);
    setSearchOpen(false);
    setGlobalQuery("");
    setActiveTab("players");
  };

  const handleCourtSelect = (slot: CourtSlot) => {
    if (slot.teamName && slot.playerId) {
      openProfile(slot.teamName, slot.playerId);
    }
  };

  const renderEmptyState = () => (
    <div className="flex flex-col items-center justify-center py-20 px-4 text-center">
      <div className="w-12 h-12 rounded-xl vr-panel-muted flex items-center justify-center text-blue-500 mb-4">
        <Database className="w-6 h-6" />
      </div>
      <h2 className="text-base font-bold">Yerel maç verisi bulunamadı</h2>
      <p className="text-xs vr-text-muted max-w-sm mt-1.5 leading-relaxed">
        Analize başlamak için yerel maç ve kalibrasyon dosyalarınızı Veri
        Merkezi&apos;nden içe aktarın.
      </p>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
        <button
          type="button"
          onClick={() => setActiveTab("settings")}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition-colors cursor-pointer"
        >
          <Upload className="w-4 h-4" />
          İçe Aktar
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("settings")}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/40 text-xs font-bold transition-colors cursor-pointer"
        >
          <Database className="w-4 h-4" />
          Buluttan Giriş Yap
        </button>
      </div>
    </div>
  );

  const toggleMatchSort = (key: MatchTableSortKey) => {
    if (matchSortKey === key) {
      setMatchSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setMatchSortKey(key);
      setMatchSortDir(key === "jersey" ? "asc" : "desc");
    }
  };

  const renderCompactTeamTable = (
    title: string,
    setsWon: number,
    entries: Array<{ raw: VBLineupNormalizedPlayer; rated: UnifiedRatedPlayer | VBLineupRatedPlayer }>,
    matchTitle: string,
    matchDate: string
  ) => {
    const active = sortMatchEntries(
      entries
        .filter((e) => e.rated.isActive)
        .map((e) => ({
          ...e,
          jerseyNumber: e.raw.jerseyNumber,
          points: e.raw.points,
          exactRating: e.rated.exactRating,
        })),
      matchSortKey,
      matchSortDir
    );

    const sortArrow = (key: MatchTableSortKey) =>
      matchSortKey === key ? (matchSortDir === "asc" ? " ↑" : " ↓") : "";

    return (
      <section className="vr-panel rounded-xl overflow-hidden min-w-0">
        <div className="px-3 py-2 border-b vr-divider vr-panel-muted border-x-0 border-t-0 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`w-6 h-6 rounded-md border text-[9px] font-mono font-bold flex items-center justify-center shrink-0 ${getClubBadgeClasses(
                title
              )}`}
            >
              {getClubMonogram(title)}
            </span>
            <h3 className="text-xs font-bold truncate">{title}</h3>
            <span className="font-mono text-xs font-bold px-1.5 py-0.5 rounded bg-blue-600/15 text-blue-500 dark:text-blue-300 border border-blue-500/30 shrink-0 tabular-nums">
              {setsWon}
            </span>
          </div>
          <span className="text-[10px] vr-text-subtle font-mono shrink-0">
            {active.length} aktif
          </span>
        </div>

        <div className="overflow-x-auto max-h-[540px]">
          <table className="w-full text-left border-collapse">
            <thead className="vr-sticky-th">
              <tr className="text-[9px] uppercase tracking-wider vr-text-subtle">
                <th className="py-1.5 pl-2.5 pr-1 w-9 text-center">
                  <button
                    type="button"
                    onClick={() => toggleMatchSort("jersey")}
                    aria-label="Forma numarasına göre sırala"
                    className={`cursor-pointer hover:text-blue-500 font-bold uppercase ${
                      matchSortKey === "jersey" ? "text-blue-500" : ""
                    }`}
                  >
                    #{sortArrow("jersey")}
                  </button>
                </th>
                <th className="py-1.5 px-1.5">Oyuncu</th>
                <th className="py-1.5 px-1 text-center">Poz.</th>
                <th className="py-1.5 px-1 text-right">
                  <button
                    type="button"
                    onClick={() => toggleMatchSort("points")}
                    aria-label="Sayıya göre sırala"
                    className={`cursor-pointer hover:text-blue-500 font-bold uppercase ${
                      matchSortKey === "points" ? "text-blue-500" : ""
                    }`}
                  >
                    Sayı{sortArrow("points")}
                  </button>
                </th>
                <th className="py-1.5 px-1 text-right hidden sm:table-cell">
                  B/A/D
                </th>
                <th className="py-1.5 pl-1 pr-3 text-right">
                  <button
                    type="button"
                    onClick={() => toggleMatchSort("rating")}
                    aria-label="Puana göre sırala"
                    className={`cursor-pointer hover:text-blue-500 font-bold uppercase ${
                      matchSortKey === "rating" ? "text-blue-500" : ""
                    }`}
                  >
                    Puan{sortArrow("rating")}
                  </button>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y vr-divider">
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
                  className="cursor-pointer vr-row-hover transition-colors"
                >
                  <td
                    className={`${rowPad} pl-2.5 pr-1 text-center font-mono text-[10px] vr-text-muted tabular-nums`}
                  >
                    {typeof raw.jerseyNumber === "number" && raw.jerseyNumber > 0
                      ? raw.jerseyNumber
                      : "—"}
                  </td>
                  <td className={`${rowPad} px-1.5`}>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[11px] font-semibold leading-tight">
                        {rated.name}
                      </span>
                      {rated.limitedCoverage && (
                        <span className="text-[8px] font-bold px-1 rounded bg-amber-500/20 text-amber-600 dark:text-amber-300 border border-amber-500/35">
                          Geçici
                        </span>
                      )}
                    </div>
                    <div className="text-[9px] font-mono vr-text-subtle tabular-nums">
                      {rated.setsPlayed ?? 0}s · %{Math.round(rated.coverage * 100)}
                    </div>
                  </td>
                  <td className={`${rowPad} px-1 text-center`}>
                    {rated.position && (
                      <span
                        className={`inline-flex px-1 py-0.2 rounded text-[9px] font-mono font-bold border ${getFmPosClasses(
                          rated.position
                        )}`}
                      >
                        {rated.position}
                      </span>
                    )}
                  </td>
                  <td
                    className={`${rowPad} px-1 text-right font-mono text-[11px] font-semibold tabular-nums`}
                  >
                    {raw.points ?? "—"}
                  </td>
                  <td
                    className={`${rowPad} px-1 text-right font-mono text-[10px] vr-text-muted hidden sm:table-cell tabular-nums`}
                  >
                    {raw.blockPoints ?? 0}/{raw.aces ?? 0}/{raw.digs ?? 0}
                  </td>
                  <td className={`${rowPad} pl-1 pr-3 text-right`}>
                    <span
                      className={`inline-flex px-1.5 py-0.5 rounded font-mono text-[11px] font-bold border tabular-nums ${getFmRatingBadgeClasses(
                        rated.exactRating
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

  const renderDashboard = () => {
    const scopeLabel =
      weekFilter === "ALL" && dashboardWeek !== null
        ? `Son Hafta · ${dashboardWeek}. Hafta`
        : dashboardWeek !== null
          ? `${dashboardWeek}. Hafta`
          : "Genel Bakış";

    const topAttackTeam = [...teamAnalytics.teams]
      .filter((t) => t.attackEffPct !== null)
      .sort((a, b) => (b.attackEffPct ?? 0) - (a.attackEffPct ?? 0))[0];
    const topBlockTeam = [...teamAnalytics.teams].sort(
      (a, b) => b.blocksPerSet - a.blocksPerSet
    )[0];
    const topRatedTeam = teamAnalytics.teams[0];
    const weekTeamV1Top =
      dashboardWeek !== null
        ? [...allTeamRatings]
            .filter((r) => r.week === dashboardWeek)
            .sort((a, b) => b.exactRating - a.exactRating)[0] ?? null
        : null;

    return (
      <div className="space-y-3.5 min-w-0">
        {/* Scope Row */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="text-sm font-bold tracking-tight truncate">
              {scopeLabel}
            </h2>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded-md vr-panel-muted vr-text-muted shrink-0 tabular-nums">
              {dashboardMatches.length} maç
            </span>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab("reports")}
            className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-blue-500 hover:text-blue-400 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" />
            Haftalık Raporu Aç →
          </button>
        </div>

        {/* Weekly Best Team (Shared Team Rating v1 Pilot) */}
        {weekTeamV1Top && (
          <button
            type="button"
            onClick={() => openMatch(weekTeamV1Top.matchId)}
            className="w-full rounded-xl vr-panel border border-cyan-500/25 px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:border-cyan-400/45 transition-colors cursor-pointer"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                  Haftanın En İyi Takımı · v1 Deneysel
                </span>
                <span className="text-[10px] font-mono text-zinc-500">
                  {weekTeamV1Top.scoreLabel} vs {weekTeamV1Top.opponent}
                </span>
              </div>
              <div className="text-xs font-bold text-zinc-100 mt-0.5 truncate">
                {weekTeamV1Top.team}
                <span className="text-[10px] font-mono font-normal text-zinc-400 ml-2">
                  R:{weekTeamV1Top.resultComponent >= 0 ? "+" : ""}{weekTeamV1Top.resultComponent.toFixed(2)} · T:{weekTeamV1Top.technicalComponent >= 0 ? "+" : ""}{weekTeamV1Top.technicalComponent.toFixed(2)} · C:{weekTeamV1Top.contextComponent >= 0 ? "+" : ""}{weekTeamV1Top.contextComponent.toFixed(2)}
                </span>
              </div>
            </div>
            <span
              className={`px-2.5 py-1 rounded-lg border font-mono text-sm font-bold shrink-0 ${getFmRatingBadgeClasses(
                weekTeamV1Top.displayRating
              )}`}
            >
              {weekTeamV1Top.exactRating.toFixed(2)}
            </span>
          </button>
        )}

        {/* Top Row: Weekly MVP Card + Compact KPIs */}
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-3">
          <section className="xl:col-span-2 vr-panel rounded-xl border-l-4 border-l-blue-500 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-2 min-w-0">
              <div className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-blue-500 dark:text-blue-400">
                <Trophy className="w-3.5 h-3.5" />
                {weekFilter === "ALL" ? "Son Haftanın MVP'si" : "Haftanın MVP'si"}
              </div>
              {dashboardSummary.mvpRef ? (
                <>
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span
                      className={`w-9 h-9 rounded-lg border text-xs font-mono font-bold flex items-center justify-center shrink-0 ${getClubBadgeClasses(
                        dashboardSummary.mvpRef.team
                      )}`}
                    >
                      {getClubMonogram(dashboardSummary.mvpRef.team)}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          type="button"
                          onClick={() =>
                            openProfile(
                              dashboardSummary.mvpRef!.team,
                              dashboardSummary.mvpRef!.player.playerId
                            )
                          }
                          className="text-base sm:text-lg font-bold hover:text-blue-500 transition-colors cursor-pointer text-left leading-tight"
                        >
                          {dashboardSummary.mvpRef.player.name}
                        </button>
                        {dashboardSummary.mvpRef.player.jerseyNumber > 0 && (
                          <span className="text-[11px] font-mono vr-text-subtle">
                            #{dashboardSummary.mvpRef.player.jerseyNumber}
                          </span>
                        )}
                        {dashboardSummary.mvpRef.player.position && (
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold border ${getFmPosClasses(
                              dashboardSummary.mvpRef.player.position
                            )}`}
                          >
                            {dashboardSummary.mvpRef.player.position}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] vr-text-muted">
                        {dashboardSummary.mvpRef.team} ·{" "}
                        {dashboardSummary.mvpRef.matchDate}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap font-mono text-[10px] tabular-nums">
                    <span className="px-2 py-0.5 rounded vr-panel-muted font-semibold">
                      {dashboardSummary.mvpRef.pts} sayı
                    </span>
                    <span className="px-2 py-0.5 rounded vr-panel-muted vr-text-muted">
                      {dashboardSummary.mvpRef.blocks} blk
                    </span>
                    <span className="px-2 py-0.5 rounded vr-panel-muted vr-text-muted">
                      {dashboardSummary.mvpRef.aces} ace
                    </span>
                    <span className="px-2 py-0.5 rounded vr-panel-muted vr-text-muted">
                      {dashboardSummary.mvpRef.digs} dig
                    </span>
                  </div>
                </>
              ) : (
                <p className="text-xs vr-text-muted">
                  Yeterli kapsamlı MVP adayı bulunamadı.
                </p>
              )}
            </div>

            {dashboardSummary.mvpRef && (
              <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
                <div
                  className={`px-3.5 py-2 rounded-lg border font-mono text-2xl font-bold leading-none tabular-nums ${getFmRatingBadgeClasses(
                    dashboardSummary.mvpRef.player.exactRating
                  )}`}
                >
                  {dashboardSummary.mvpRef.player.exactRating.toFixed(2)}
                </div>
                <button
                  type="button"
                  onClick={() => openMatch(dashboardSummary.mvpRef!.matchId)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-500 hover:text-blue-400 cursor-pointer"
                >
                  Maçı aç <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </section>

          <section className="grid grid-cols-2 gap-2.5">
            {[
              { label: "Toplam Maç", val: leagueMatches.length, sub: null },
              { label: "Haftalık Oyuncu", val: dashboardSummary.activePlayers, sub: null },
              { label: "Yeterli Kapsam", val: `%${dashboardSummary.fullCovPct}`, sub: "≥%80 veri kapsamı" },
              { label: "Ort. Puan", val: dashboardSummary.avgRating.toFixed(2), sub: null },
            ].map((k) => (
              <div
                key={k.label}
                className="vr-panel rounded-xl px-3.5 py-3 flex flex-col justify-between"
              >
                <span className="text-[10px] uppercase tracking-wider vr-text-subtle">
                  {k.label}
                </span>
                <span className="text-xl font-bold font-mono mt-1 tabular-nums">
                  {k.val}
                </span>
                {k.sub && (
                  <span className="text-[9px] text-zinc-500 mt-0.5">{k.sub}</span>
                )}
              </div>
            ))}
          </section>
        </div>

        {/* Center Row: Interactive Volleyball Court + Insights Column */}
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-3">
          <div className="xl:col-span-2 min-w-0">
            <VolleyballCourt
              slots={dashboardSummary.dreamSlots}
              onSelectPlayer={handleCourtSelect}
              title={
                dashboardWeek
                  ? `${dashboardWeek}. Haftanın Rüya Takımı — Saha Dizilimi`
                  : "Rüya Takım — Saha Dizilimi"
              }
            />
          </div>

          <div className="space-y-3 min-w-0">
            {/* Team Insights */}
            <section className="vr-panel rounded-xl overflow-hidden">
              <div className="px-3.5 py-2 border-b vr-divider flex items-center justify-between">
                <h3 className="text-xs font-bold flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5 text-blue-500" />
                  Takım İçgörüleri
                </h3>
                <button
                  type="button"
                  onClick={() => setActiveTab("teams")}
                  className="text-[10px] vr-text-subtle hover:text-blue-500 cursor-pointer"
                >
                  Tümü →
                </button>
              </div>
              <div className="divide-y vr-divider text-[11px]">
                {topRatedTeam && (
                  <div className="px-3.5 py-2 flex items-center justify-between gap-2">
                    <span className="vr-text-muted">En Yüksek Ort. Puan</span>
                    <span className="font-mono font-bold truncate">
                      {topRatedTeam.name} ({topRatedTeam.avgPlayerRating.toFixed(2)})
                    </span>
                  </div>
                )}
                {topAttackTeam && (
                  <div className="px-3.5 py-2 flex items-center justify-between gap-2">
                    <span className="vr-text-muted">En İyi Hücum Eff%</span>
                    <span className="font-mono font-bold truncate">
                      {topAttackTeam.name} (%{topAttackTeam.attackEffPct?.toFixed(1)})
                    </span>
                  </div>
                )}
                {topBlockTeam && (
                  <div className="px-3.5 py-2 flex items-center justify-between gap-2">
                    <span className="vr-text-muted">En İyi Blok / Set</span>
                    <span className="font-mono font-bold truncate">
                      {topBlockTeam.name} ({topBlockTeam.blocksPerSet.toFixed(2)})
                    </span>
                  </div>
                )}
              </div>
            </section>

            {/* Form Trends */}
            <section className="vr-panel rounded-xl overflow-hidden">
              <div className="px-3.5 py-2 border-b vr-divider">
                <h3 className="text-xs font-bold flex items-center gap-1.5">
                  <TrendingUp className="w-3.5 h-3.5 text-emerald-500" />
                  Form Trendleri (Son 5 vs Sezon)
                </h3>
              </div>
              <div className="divide-y vr-divider text-[11px]">
                {dashboardSummary.formRisers.map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => openProfile(p.team, p.playerId)}
                    className="w-full px-3.5 py-1.5 flex items-center justify-between gap-2 vr-row-hover cursor-pointer text-left"
                  >
                    <span className="truncate font-medium">{p.name}</span>
                    <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold text-emerald-500 shrink-0 tabular-nums">
                      <TrendingUp className="w-3 h-3" />+{p.trendDelta.toFixed(2)}
                    </span>
                  </button>
                ))}
                {dashboardSummary.formDrops.map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => openProfile(p.team, p.playerId)}
                    className="w-full px-3.5 py-1.5 flex items-center justify-between gap-2 vr-row-hover cursor-pointer text-left"
                  >
                    <span className="truncate font-medium">{p.name}</span>
                    <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold text-rose-500 shrink-0 tabular-nums">
                      <TrendingDown className="w-3 h-3" />
                      {p.trendDelta.toFixed(2)}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          </div>
        </div>

        {/* Bottom Row: Standout Performers & Week Matches */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <section className="vr-panel rounded-xl overflow-hidden">
            <div className="px-3.5 py-2 border-b vr-divider flex items-center justify-between">
              <h3 className="text-xs font-bold flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-blue-500" />
                Öne Çıkanlar
              </h3>
              <button
                type="button"
                onClick={() => {
                  setSelectedProfileKey(null);
                  setActiveTab("players");
                }}
                className="text-[10px] vr-text-subtle hover:text-blue-500 cursor-pointer"
              >
                Oyuncular →
              </button>
            </div>
            <div className="divide-y vr-divider">
              {dashboardSummary.highlights.map((h) => (
                <button
                  key={`${h.matchId}-${h.player.playerId}`}
                  type="button"
                  onClick={() => openProfile(h.team, h.player.playerId)}
                  className="w-full px-3.5 py-2 flex items-center justify-between gap-2 vr-row-hover text-left cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold truncate">
                        {h.player.name}
                      </span>
                      {h.player.limitedCoverage && (
                        <span className="text-[8px] font-bold px-1 rounded bg-amber-500/20 text-amber-600 dark:text-amber-300 border border-amber-500/35 shrink-0">
                          Geçici
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] vr-text-muted truncate tabular-nums">
                      {h.team} · {h.pts} sayı · {h.blocks} blk · {h.aces} ace
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {h.player.position && (
                      <span
                        className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold border ${getFmPosClasses(
                          h.player.position
                        )}`}
                      >
                        {h.player.position}
                      </span>
                    )}
                    <span
                      className={`px-2 py-0.5 rounded border font-mono text-xs font-bold tabular-nums ${getFmRatingBadgeClasses(
                        h.player.exactRating
                      )}`}
                    >
                      {h.player.exactRating.toFixed(2)}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </section>

          <section className="vr-panel rounded-xl overflow-hidden">
            <div className="px-3.5 py-2 border-b vr-divider flex items-center justify-between">
              <h3 className="text-xs font-bold flex items-center gap-1.5">
                <CalendarDays className="w-3.5 h-3.5 text-emerald-500" />
                {dashboardWeek ? `${dashboardWeek}. Hafta Maçları` : "Son Maçlar"}
              </h3>
              <button
                type="button"
                onClick={() => setActiveTab("matches")}
                className="text-[10px] vr-text-subtle hover:text-blue-500 cursor-pointer"
              >
                Tüm maçlar →
              </button>
            </div>
            <div className="divide-y vr-divider">
              {dashboardMatches.map((m) => (
                <button
                  key={m.matchId}
                  type="button"
                  onClick={() => openMatch(m.matchId)}
                  className="w-full px-3.5 py-2 flex items-center justify-between gap-2 vr-row-hover text-left cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium truncate">
                      {m.home.name} <span className="vr-text-subtle">vs</span>{" "}
                      {m.away.name}
                    </div>
                    <div className="text-[10px] vr-text-subtle font-mono tabular-nums">
                      {m.matchDate}
                      {m.week ? ` · ${m.week}. Hafta` : ""}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono text-xs font-bold px-2 py-0.5 rounded vr-panel-muted tabular-nums">
                      {m.homeSets}–{m.awaySets}
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 vr-text-subtle" />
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
        <div className="vr-panel rounded-xl p-3 flex flex-col gap-2.5 overflow-hidden min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 min-w-0">
            <select
              value={activeMatch.matchId}
              onChange={(e) => {
                setSelectedMatchId(e.target.value);
                setDrawerSel(null);
              }}
              aria-label="Maç seç"
              className="vr-input px-2.5 py-1.5 rounded-lg text-xs font-medium w-full min-w-0 max-w-full sm:max-w-md truncate cursor-pointer"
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
                onClick={() => {
                  const order: MatchTableSortKey[] = ["rating", "points", "jersey"];
                  const next = order[(order.indexOf(matchSortKey) + 1) % order.length];
                  setMatchSortKey(next);
                  setMatchSortDir(next === "jersey" ? "asc" : "desc");
                }}
                className="vr-input inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium cursor-pointer shrink-0"
              >
                <ArrowUpDown className="w-3 h-3 text-blue-500" />
                {matchSortKey === "rating"
                  ? "Sıra: Puan"
                  : matchSortKey === "points"
                    ? "Sıra: Sayı"
                    : "Sıra: Forma No"}
                {matchSortDir === "asc" ? " ↑" : " ↓"}
              </button>
              {ratedActiveMatch.mvp && (
                <span className="inline-flex items-center gap-1.5 text-[11px] text-emerald-600 dark:text-emerald-300 bg-emerald-500/12 border border-emerald-500/30 px-2.5 py-1 rounded-full max-w-full truncate">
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

          <div className="flex items-center justify-center gap-3 text-xs font-bold pt-0.5 min-w-0">
            <span className="truncate max-w-[38%] text-right">
              {activeMatch.home.name}
            </span>
            <span className="font-mono text-sm font-bold px-2.5 py-0.5 rounded-lg bg-blue-600/15 text-blue-500 dark:text-blue-300 border border-blue-500/30 shrink-0 tabular-nums">
              {activeMatch.homeSets} – {activeMatch.awaySets}
            </span>
            <span className="truncate max-w-[38%] text-left">
              {activeMatch.away.name}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start min-w-0">
          {(() => {
            const hTr = teamRatingIndex.get(`${activeMatch.matchId}::${activeMatch.home.name}`);
            const aTr = teamRatingIndex.get(`${activeMatch.matchId}::${activeMatch.away.name}`);
            if (!hTr || !aTr) return null;
            return (
              <div className="lg:col-span-2 rounded-xl vr-panel border border-cyan-500/20 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                    Takım Puanı v1 (Deneysel)
                  </span>
                  <span className="font-mono text-zinc-400">
                    {TEAM_RATING_ENGINE_VERSION} · simetrik 2.5–9.5
                  </span>
                </div>
                <div className="flex items-center gap-3 flex-wrap font-mono">
                  <span className="text-zinc-200">
                    {hTr.team}:{" "}
                    <strong className="text-emerald-300">{hTr.exactRating.toFixed(2)}</strong>{" "}
                    <span className="text-zinc-500 text-[10px]">
                      (R:{hTr.resultComponent >= 0 ? "+" : ""}{hTr.resultComponent.toFixed(2)} T:{hTr.technicalComponent >= 0 ? "+" : ""}{hTr.technicalComponent.toFixed(2)} C:{hTr.contextComponent >= 0 ? "+" : ""}{hTr.contextComponent.toFixed(2)} · bekl. %{Math.round(hTr.expectedWinProb * 100)})
                    </span>
                  </span>
                  <span className="text-zinc-200">
                    {aTr.team}:{" "}
                    <strong className="text-amber-300">{aTr.exactRating.toFixed(2)}</strong>
                  </span>
                </div>
              </div>
            );
          })()}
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
      </div>
    );
  };

  const renderSeason = () => (
    <div className="space-y-3 min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="inline-flex items-center gap-1 p-1 rounded-xl vr-panel-muted self-start">
          <button
            type="button"
            onClick={() => setSeasonSubView("table")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
              seasonSubView === "table"
                ? "vr-panel text-blue-500"
                : "vr-text-muted"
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
                ? "vr-panel text-blue-500"
                : "vr-text-muted"
            }`}
          >
            Rüya Takım (Saha)
          </button>
        </div>

        {seasonMvp && (
          <span className="inline-flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-300 bg-emerald-500/12 border border-emerald-500/30 px-3 py-1.5 rounded-full self-start sm:self-auto">
            <Trophy className="w-3.5 h-3.5" />
            Sezon MVP (Yeterli Kapsam): {seasonMvp.name} (
            {seasonMvp.avgRating.toFixed(2)})
          </span>
        )}
      </div>

      {seasonSubView === "table" ? (
        <div className="space-y-2.5">
          <div className="flex items-center gap-1.5 flex-wrap">
            {(["ALL", "OH", "OPP", "MB", "S", "L"] as const).map((pf) => (
              <button
                key={pf}
                type="button"
                onClick={() => updatePosFilter(pf)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-semibold border cursor-pointer ${
                  posFilter === pf
                    ? "bg-blue-600/15 text-blue-500 dark:text-blue-300 border-blue-500/40"
                    : "vr-panel vr-text-muted"
                }`}
              >
                {pf === "ALL" ? "Tümü" : pf}
              </button>
            ))}
            <select
              value={minMatches}
              onChange={(e) => updateMinMatches(Number(e.target.value))}
              aria-label="Minimum maç sayısı"
              className="vr-input px-2.5 py-1 rounded-lg text-xs cursor-pointer"
            >
              <option value={1}>En az 1 maç</option>
              <option value={2}>En az 2 maç</option>
              <option value={3}>En az 3 maç</option>
              <option value={5}>En az 5 maç</option>
            </select>
          </div>

          <div className="vr-panel rounded-xl overflow-auto max-h-[620px]">
            <table className="w-full text-left border-collapse">
              <thead className="vr-sticky-th">
                <tr className="text-[10px] uppercase tracking-wider vr-text-subtle">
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
              <tbody className="divide-y vr-divider">
                {filteredSeason.map((p, idx) => (
                  <tr
                    key={p.key}
                    onClick={() => openProfile(p.team, p.playerId)}
                    className="vr-row-hover cursor-pointer transition-colors"
                  >
                    <td
                      className={`${rowPad} pl-3.5 pr-2 font-mono text-xs vr-text-subtle tabular-nums`}
                    >
                      {idx + 1}
                    </td>
                    <td className={`${rowPad} px-2`}>
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-semibold">{p.name}</span>
                        {p.isLimited && (
                          <span className="text-[8px] font-bold px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-600 dark:text-amber-300 border border-amber-500/35">
                            Geçici
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] vr-text-muted">{p.team}</div>
                    </td>
                    <td className={`${rowPad} px-2 text-center`}>
                      <span
                        className={`inline-flex px-1.5 py-0.5 rounded text-[10px] font-mono font-bold border ${getFmPosClasses(
                          p.position
                        )}`}
                      >
                        {p.position}
                      </span>
                    </td>
                    <td
                      className={`${rowPad} px-2 text-center font-mono text-xs vr-text-muted tabular-nums`}
                    >
                      {p.matches} ({p.setsTotal})
                    </td>
                    <td
                      className={`${rowPad} px-2 text-right font-mono text-[11px] vr-text-muted hidden sm:table-cell tabular-nums`}
                    >
                      {p.ptsTotal} / {p.blocksTotal} / {p.acesTotal} /{" "}
                      {p.digsTotal}
                    </td>
                    <td
                      className={`${rowPad} px-2 text-right font-mono text-[11px] vr-text-subtle tabular-nums`}
                    >
                      %{Math.round(p.avgCoverage * 100)}
                    </td>
                    <td className={`${rowPad} pl-2 pr-3.5 text-right`}>
                      <span
                        className={`inline-flex px-2 py-0.5 rounded border font-mono text-xs font-bold tabular-nums ${getFmRatingBadgeClasses(
                          p.avgRating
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
        <VolleyballCourt
          slots={seasonDreamTeam}
          onSelectPlayer={handleCourtSelect}
          title={
            weekFilter === "ALL"
              ? "Sezonun Rüya Takımı — Saha Dizilimi"
              : `${weekFilter}. Haftanın Rüya Takımı — Saha Dizilimi`
          }
        />
      )}
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[var(--vr-bg)] text-[var(--vr-text)] overflow-x-hidden">
      {/* Desktop Fixed Left Sidebar (Football Manager style) */}
      <aside
        aria-label="Yan navigasyon"
        className="hidden lg:flex lg:flex-col lg:w-56 lg:fixed lg:inset-y-0 lg:left-0 z-40 border-r vr-divider bg-[var(--vr-surface)]"
      >
        <div className="h-14 px-4 border-b vr-divider flex items-center gap-2.5 shrink-0">
          <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center text-white shrink-0">
            <Activity className="w-4 h-4 stroke-[2.5]" />
          </div>
          <div className="leading-none">
            <div className="text-sm font-bold tracking-tight">
              Volley<span className="text-blue-500">Rate</span>
            </div>
            <div className="text-[9px] font-mono uppercase tracking-widest vr-text-subtle mt-0.5">
              Scouting
            </div>
          </div>
        </div>

        <nav className="flex-1 px-2.5 py-3 space-y-0.5 overflow-y-auto">
          {SIDEBAR_NAV_ITEMS.map(({ id, label, icon: Icon }) => {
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
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? "bg-blue-600/15 text-blue-500 dark:text-blue-300 font-semibold border border-blue-500/25"
                    : "vr-text-muted vr-row-hover border border-transparent"
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{label}</span>
              </button>
            );
          })}
        </nav>

        {/* Sidebar Footer: Theme + Density + Engine */}
        <div className="p-3 border-t vr-divider space-y-2">
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Tema değiştir"
              className="vr-input inline-flex items-center justify-center gap-1 py-1.5 rounded-lg text-[10px] font-semibold cursor-pointer"
            >
              {theme === "dark" ? (
                <>
                  <Sun className="w-3 h-3" /> Açık
                </>
              ) : (
                <>
                  <Moon className="w-3 h-3" /> Koyu
                </>
              )}
            </button>
            <button
              type="button"
              onClick={toggleDensity}
              aria-label="Tablo yoğunluğu değiştir"
              className="vr-input inline-flex items-center justify-center gap-1 py-1.5 rounded-lg text-[10px] font-semibold cursor-pointer"
            >
              <AlignJustify className="w-3 h-3" />
              {density === "compact" ? "Sıkışık" : "Rahat"}
            </button>
          </div>
          <div className="text-[9px] font-mono vr-text-subtle px-1 truncate">
            {VBLINEUP_ENGINE_VERSION}
          </div>
          <div className="text-[9px] font-mono vr-text-subtle px-1 truncate">
            {baseline.baselineVersion}
            {baseline.calibrated ? ` (${baseline.calibrationMatches}m)` : ""}
          </div>
          {setterBaseline && setterEnrichment && (
            <div className="text-[9px] font-mono text-blue-500 dark:text-blue-400 px-1 truncate">
              Setter v1 (λ=0.50 dondurulmuş)
            </div>
          )}
        </div>
      </aside>

      {/* Content Column */}
      <div className="flex-1 flex flex-col min-w-0 lg:pl-56">
        {/* Sticky Top Bar */}
        <header className="sticky top-0 z-30 border-b vr-divider bg-[var(--vr-surface)]/95 backdrop-blur-md">
          <div className="px-2.5 sm:px-5 h-14 flex items-center justify-between gap-2">
            {/* Mobile Brand */}
            <button
              type="button"
              onClick={() => {
                setSelectedProfileKey(null);
                setActiveTab("dashboard");
              }}
              className="flex lg:hidden items-center gap-1.5 shrink-0 cursor-pointer"
            >
              <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center text-white">
                <Activity className="w-4 h-4 stroke-[2.5]" />
              </div>
            </button>

            {/* Global Search */}
            <div className="relative flex-1 max-w-sm min-w-0">
              <Search className="w-3.5 h-3.5 vr-text-subtle absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={globalQuery}
                onFocus={() => setSearchOpen(true)}
                onChange={(e) => {
                  setGlobalQuery(e.target.value);
                  setSearchOpen(true);
                }}
                placeholder="Oyuncu veya takım ara (Ctrl+K)"
                aria-label="Global oyuncu veya takım ara"
                className="vr-input w-full pl-8 pr-7 py-1.5 rounded-lg text-xs"
              />
              {globalQuery && (
                <button
                  type="button"
                  aria-label="Aramayı temizle"
                  onClick={() => {
                    setGlobalQuery("");
                    setSearchOpen(false);
                  }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 vr-text-subtle hover:text-blue-500 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}

              {searchOpen &&
                globalQuery.trim().length > 0 &&
                (searchResults.players.length > 0 ||
                  searchResults.teams.length > 0) && (
                  <div className="absolute left-0 right-0 mt-1.5 vr-panel rounded-xl shadow-xl overflow-hidden z-50 max-h-80 overflow-y-auto">
                    {searchResults.players.length > 0 && (
                      <div>
                        <div className="px-3 py-1 text-[9px] uppercase tracking-wider vr-text-subtle vr-panel-muted border-x-0 border-t-0">
                          Oyuncular
                        </div>
                        {searchResults.players.map((p) => (
                          <button
                            key={p.key}
                            type="button"
                            onClick={() => openProfile(p.team, p.playerId)}
                            className="w-full px-3 py-2 flex items-center justify-between gap-2 vr-row-hover text-left cursor-pointer"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold truncate">
                                {p.name}
                              </div>
                              <div className="text-[10px] vr-text-muted truncate">
                                {p.team}
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span
                                className={`px-1 py-0.2 rounded text-[9px] font-mono font-bold border ${getFmPosClasses(
                                  p.position
                                )}`}
                              >
                                {p.position}
                              </span>
                              <span
                                className={`px-1.5 py-0.2 rounded text-[10px] font-mono font-bold border tabular-nums ${getFmRatingBadgeClasses(
                                  p.avgRating
                                )}`}
                              >
                                {p.avgRating.toFixed(2)}
                              </span>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                    {searchResults.teams.length > 0 && (
                      <div>
                        <div className="px-3 py-1 text-[9px] uppercase tracking-wider vr-text-subtle vr-panel-muted border-x-0">
                          Takımlar
                        </div>
                        {searchResults.teams.map((t) => (
                          <button
                            key={t.name}
                            type="button"
                            onClick={() => {
                              setSearchOpen(false);
                              setGlobalQuery("");
                              setActiveTab("teams");
                            }}
                            className="w-full px-3 py-2 flex items-center justify-between gap-2 vr-row-hover text-left cursor-pointer"
                          >
                            <span className="text-xs font-semibold truncate">
                              {t.name}
                            </span>
                            <span className="text-[10px] font-mono vr-text-muted tabular-nums">
                              {t.wins}G–{t.losses}M
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
            </div>

            {/* League / Week Selectors & Mobile Actions */}
            <div className="flex items-center gap-1.5 shrink-0">
              <select
                value={leagueFilter}
                onChange={(e) => {
                  setLeagueFilter(e.target.value);
                  setWeekFilter("ALL");
                }}
                aria-label="Lig seçici"
                className="vr-input px-2 py-1.5 rounded-lg text-[11px] font-medium max-w-[100px] sm:max-w-[150px] truncate cursor-pointer hidden sm:block"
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
                className="vr-input px-1.5 sm:px-2 py-1.5 rounded-lg text-[11px] font-mono max-w-[82px] sm:max-w-[125px] cursor-pointer disabled:opacity-50"
              >
                <option value="ALL">Tümü</option>
                {availableWeeks.map((w) => (
                  <option key={w} value={w}>
                    {w}. Hafta
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={toggleTheme}
                aria-label="Tema değiştir"
                className="lg:hidden vr-input p-1.5 rounded-lg cursor-pointer"
              >
                {theme === "dark" ? (
                  <Sun className="w-4 h-4" />
                ) : (
                  <Moon className="w-4 h-4" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("reports")}
                aria-label="Haftalık Rapor"
                className={`lg:hidden p-1.5 rounded-lg border cursor-pointer ${
                  activeTab === "reports"
                    ? "bg-blue-600/15 text-blue-500 border-blue-500/40"
                    : "vr-input"
                }`}
              >
                <FileText className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("settings")}
                aria-label="Veri Merkezi"
                className={`lg:hidden p-1.5 rounded-lg border cursor-pointer ${
                  activeTab === "settings"
                    ? "bg-blue-600/15 text-blue-500 border-blue-500/40"
                    : "vr-input"
                }`}
              >
                <Settings className="w-4 h-4" />
              </button>
            </div>
          </div>
        </header>

        {/* Main Workspace */}
        <main className="flex-1 w-full max-w-[1440px] mx-auto px-3 sm:px-5 pt-4 pb-24 lg:pb-8 min-w-0">
          {syncBanner && (
            <div
              role="status"
              className="mb-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-3.5 py-2 text-xs text-emerald-300 flex items-center justify-between gap-2"
            >
              <span>{syncBanner}</span>
              <button
                type="button"
                onClick={() => setSyncBanner(null)}
                className="text-emerald-200 hover:text-white cursor-pointer"
                aria-label="Kapat"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {isBootstrapping ? (
            <div className="py-24 text-center text-xs vr-text-subtle font-mono">
              Yerel veri yükleniyor...
            </div>
          ) : activeTab === "settings" ? (
            <DataCenterView
              rawMatches={rawMatches}
              completeCount={normalizedMatches.length}
              incompleteCount={incompleteCount}
              datasetMeta={datasetMeta}
              baseline={baseline}
              setterEnrichment={setterEnrichment}
              setterBaseline={setterBaseline}
              liberoEnrichment={liberoEnrichment}
              liberoBaseline={liberoBaseline}
              watchlist={watchlist}
              playerOverrides={playerOverrides}
              preferences={{
                theme,
                density,
                posFilter,
                minMatches,
              }}
              localSync={localSync}
              onManualLocalSync={() => void runSameOriginSync(true)}
              dcMeta={dcMeta}
              onCommitMatches={handleCommitMatches}
              onCommitBaseline={handleCommitBaseline}
              onCommitSetterEnrichment={handleCommitSetterEnrichment}
              onCommitSetterBaseline={handleCommitSetterBaseline}
              getCloudEpoch={getCloudEpoch}
              onApplyCloudBundle={applyCloudBundleText}
              onClearCloudCache={handleClearCloudCache}
              onRestoreBackup={handleRestoreBackup}
              onClearAll={handleClearAll}
            />
          ) : normalizedMatches.length === 0 ? (
            renderEmptyState()
          ) : activeTab === "dashboard" ? (
            renderDashboard()
          ) : activeTab === "matches" ? (
            renderMatches()
          ) : activeTab === "teams" ? (
            <TeamsView
              teams={teamAnalytics.teams}
              leagueAvg={teamAnalytics.leagueAvg}
              allMatches={leagueMatches}
              teamRatings={allTeamRatings}
              onOpenMatch={openMatch}
              onOpenPlayer={openProfile}
            />
          ) : activeTab === "players" ? (
            <PlayersExplorer
              players={scoutingProfiles}
              watchlist={watchlist}
              onToggleWatchlist={handleToggleWatchlist}
              onUpdateWatchlistNote={handleUpdateWatchlistNote}
              selectedProfileKey={selectedProfileKey}
              onSelectProfile={setSelectedProfileKey}
              onOpenMatch={openMatch}
            />
          ) : activeTab === "tactical" ? (
            <TacticalAnalyticsView
              report={tacticalReport}
              teamRatings={allTeamRatings}
            />
          ) : activeTab === "oppadj" ? (
            <OpponentAdjustedView report={oppAdjReport} />
          ) : activeTab === "liberopilot" ? (
            <LiberoPilotView
              matches={leagueMatches}
              v2Baseline={baseline}
              liberoEnrichment={liberoEnrichment}
              liberoBaseline={liberoBaseline}
              onSaveEnrichment={async (next) => {
                await dbSaveLiberoEnrichment(next);
                setLiberoEnrichment(next);
              }}
              onSaveBaseline={async (next) => {
                await dbSaveLiberoBaseline(next);
                setLiberoBaseline(next);
              }}
            />
          ) : activeTab === "reports" ? (
            <WeeklyReportView
              allMatches={leagueMatches}
              availableWeeks={availableWeeks}
              selectedWeek={weekFilter === "ALL" ? null : weekFilter}
              onSelectWeek={(w) => setWeekFilter(w)}
              baseline={baseline}
              scoutingProfiles={scoutingProfiles}
              preCtx={preMatchCtx}
              setterEnrichment={setterEnrichment}
              setterBaseline={setterBaseline}
              teamRatings={allTeamRatings}
              onOpenMatch={openMatch}
              onOpenPlayer={openProfile}
            />
          ) : (
            renderSeason()
          )}

          {/* Discreet Data Source Credits Footer */}
          <footer className="mt-8 pt-4 border-t border-zinc-800/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[10px] text-zinc-500">
            <div>
              İstatistik kaynağı:{" "}
              <a
                href="https://vblineup.com/"
                target="_blank"
                rel="noopener noreferrer"
                className="text-zinc-300 hover:text-cyan-300 underline decoration-zinc-700"
              >
                VBLineup
              </a>
              {" · "}Taktik analiz ilhamı:{" "}
              <a
                href="https://x.com/SultanlarStat"
                target="_blank"
                rel="noopener noreferrer"
                className="text-zinc-300 hover:text-cyan-300 underline decoration-zinc-700"
              >
                SultanlarLigi İstatistik
              </a>{" "}
              (
              <a
                href="https://sultanlarstat.github.io/"
                target="_blank"
                rel="noopener noreferrer"
                className="text-zinc-300 hover:text-cyan-300 underline decoration-zinc-700"
              >
                sultanlarstat.github.io
              </a>
              )
            </div>
            <div className="text-zinc-500/80">
              Resmî ortaklık yoktur; yalnızca genel box-score verileri ve bağımsız metodoloji kullanılır.
            </div>
          </footer>
        </main>
      </div>

      {/* Rating Detail Drawer */}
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

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobil navigasyon"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t vr-divider bg-[var(--vr-surface)]/95 backdrop-blur-md"
      >
        <div className="grid grid-cols-5 h-16">
          {MOBILE_NAV_ITEMS.map(({ id, label, icon: Icon }) => {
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
                  active ? "text-blue-500 font-semibold" : "vr-text-subtle"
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
