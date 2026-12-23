import {
  ratePlayerUnified,
  SetterEnrichmentFile,
  SetterFrozenBaselineBundle,
  UnifiedRatedPlayer,
} from "./rating-router";
import { PreMatchTeamContext } from "./scoring-setter-v1-context";
import {
  buildDreamTeamVBLineup,
  selectOverallMvpVBLineup,
  VBLineupBaseline,
  VBLineupRatedPlayer,
} from "./scoring-vblineup-v2";
import { ScoutingPlayerRecord } from "./player-scouting";
import { TeamMatchRatingV1 } from "./scoring-team-v1";
import { Position } from "./types";
import { VBLineupNormalizedMatch } from "./vblineup-adapter";

export interface WeeklyPlayerPerformance {
  playerKey: string;
  playerId: string;
  name: string;
  team: string;
  opponent: string;
  position: Position;
  matchId: string;
  matchDate: string;
  setsPlayed: number;
  exactRating: number;
  displayRating: number;
  coverage: number;
  limitedCoverage: boolean;
  pts: number;
  blocks: number;
  aces: number;
  digs: number;
  seasonAvg: number;
  vsSeasonDelta: number;
  posLeagueAvg: number;
  vsPosDelta: number;
}

export interface WeeklyTeamStandout {
  team: string;
  opponent: string;
  matchId: string;
  scoreLabel: string;
  won: boolean;
  setsWon: number;
  setsLost: number;
  setDiff: number;
  /** Verified point differential per set; null when match point totals are unavailable. */
  pointDiffPerSet: number | null;
  /** Set-exposure-weighted average player rating (excludes zero-exposure players). */
  avgRating: number;
  /** Total player-set weights used to calculate avgRating. */
  exposureSets: number;
  attackEffPct: number | null;
  blocksPerSet: number;
  acesPerSet: number;
  /** Shared frozen Team Rating v1 pilot result (independent of player average). */
  teamRatingV1?: TeamMatchRatingV1 | null;
}

export interface WeeklyReportData {
  week: number | null;
  matchesCount: number;
  mvp: WeeklyPlayerPerformance | null;
  dreamTeam: ReturnType<typeof buildDreamTeamVBLineup>;
  topPerformers: WeeklyPlayerPerformance[];
  biggestRisers: WeeklyPlayerPerformance[];
  biggestDrops: WeeklyPlayerPerformance[];
  standoutTeams: WeeklyTeamStandout[];
  allTeamPerformances: WeeklyTeamStandout[];
  strongLosses: WeeklyTeamStandout[];
  allPerformances: WeeklyPlayerPerformance[];
}

/**
 * Transparent lexicographic team performance comparator:
 * 1. Wins first
 * 2. Set differential (setsWon - setsLost)
 * 3. Verified total point differential per set (ONLY when both entries have verified data)
 * 4. Set-exposure-weighted player rating (sets played used as exposure proxy)
 * 5. Deterministic alphabetical tie-breaker
 */
export function compareWeeklyTeamStandouts(
  a: WeeklyTeamStandout,
  b: WeeklyTeamStandout
): number {
  if (a.won !== b.won) return a.won ? -1 : 1;
  if (a.setDiff !== b.setDiff) return b.setDiff - a.setDiff;
  if (a.pointDiffPerSet !== null && b.pointDiffPerSet !== null) {
    if (Math.abs(a.pointDiffPerSet - b.pointDiffPerSet) > 1e-9) {
      return b.pointDiffPerSet - a.pointDiffPerSet;
    }
  }
  if (Math.abs(a.avgRating - b.avgRating) > 1e-9) {
    return b.avgRating - a.avgRating;
  }
  return a.team.localeCompare(b.team, "tr");
}

export function buildWeeklyReport(
  allMatches: VBLineupNormalizedMatch[],
  week: number | null,
  baseline: VBLineupBaseline,
  scoutingProfiles: ScoutingPlayerRecord[],
  minSets = 2,
  setterOpts?: {
    preCtx?: Map<string, PreMatchTeamContext>;
    setterEnrichment?: SetterEnrichmentFile | null;
    setterBaseline?: SetterFrozenBaselineBundle | null;
    teamRatings?: TeamMatchRatingV1[];
    ratingCache?: Map<string, UnifiedRatedPlayer>;
  }
): WeeklyReportData {
  const teamRatingMap = new Map<string, TeamMatchRatingV1>();
  if (setterOpts?.teamRatings) {
    for (const tr of setterOpts.teamRatings) {
      teamRatingMap.set(`${tr.matchId}::${tr.team}`, tr);
    }
  }
  const weekMatches =
    week === null
      ? allMatches.slice(0, 7)
      : allMatches.filter((m) => m.week === week);

  const profileMap = new Map<string, ScoutingPlayerRecord>();
  const posTotals = new Map<Position, { sum: number; count: number }>();
  for (const p of scoutingProfiles) {
    profileMap.set(p.key, p);
    const cur = posTotals.get(p.position) ?? { sum: 0, count: 0 };
    cur.sum += p.avgRating;
    cur.count += 1;
    posTotals.set(p.position, cur);
  }
  const posAvgMap = new Map<Position, number>();
  for (const [pos, { sum, count }] of posTotals.entries()) {
    posAvgMap.set(pos, count > 0 ? sum / count : 6);
  }

  const allPerformances: WeeklyPlayerPerformance[] = [];
  const standoutTeams: WeeklyTeamStandout[] = [];

  for (const m of weekMatches) {
    const totalSets = Math.max(1, m.homeSets + m.awaySets);
    const sides = [
      {
        side: m.home,
        opponent: m.away.name,
        won: m.homeSets > m.awaySets,
        setsWon: m.homeSets,
        setsLost: m.awaySets,
        scoreLabel: `${m.homeSets}–${m.awaySets}`,
      },
      {
        side: m.away,
        opponent: m.home.name,
        won: m.awaySets > m.homeSets,
        setsWon: m.awaySets,
        setsLost: m.homeSets,
        scoreLabel: `${m.awaySets}–${m.homeSets}`,
      },
    ];

    for (const s of sides) {
      let weightedRatingSum = 0;
      let exposureSetsSum = 0;
      let blocksSum = 0;
      let acesSum = 0;
      let atkNum = 0;
      let atkDen = 0;

      for (const p of s.side.players) {
        if (!p.isActive || !p.position) continue;
        const rated = ratePlayerUnified({
          player: p,
          matchId: m.matchId,
          teamName: s.side.name,
          v2Baseline: baseline,
          preCtx: setterOpts?.preCtx,
          setterEnrichment: setterOpts?.setterEnrichment,
          setterBaseline: setterOpts?.setterBaseline,
          ratingCache: setterOpts?.ratingCache,
        });
        const setsPlayed = p.setsPlayed ?? 0;
        const key = `${s.side.name}::${p.playerId}`;
        const seasonProf = profileMap.get(key);
        const seasonAvg = seasonProf ? seasonProf.avgRating : rated.exactRating;
        const posLeagueAvg = posAvgMap.get(p.position) ?? 6;

        // Exclude zero-exposure players; weight by actual sets played (exposure proxy)
        if (setsPlayed > 0) {
          weightedRatingSum += rated.exactRating * setsPlayed;
          exposureSetsSum += setsPlayed;
        }
        blocksSum += p.blockPoints ?? 0;
        acesSum += p.aces ?? 0;
        if (
          p.attackAttempts !== null &&
          p.attackAttempts > 0 &&
          p.attackEffPct !== null
        ) {
          atkNum += p.attackEffPct * p.attackAttempts;
          atkDen += p.attackAttempts;
        }

        if (setsPlayed >= minSets) {
          allPerformances.push({
            playerKey: key,
            playerId: p.playerId,
            name: p.name,
            team: s.side.name,
            opponent: s.opponent,
            position: p.position,
            matchId: m.matchId,
            matchDate: m.matchDate,
            setsPlayed,
            exactRating: rated.exactRating,
            displayRating: rated.displayRating,
            coverage: rated.coverage,
            limitedCoverage: rated.limitedCoverage,
            pts: p.points ?? 0,
            blocks: p.blockPoints ?? 0,
            aces: p.aces ?? 0,
            digs: p.digs ?? 0,
            seasonAvg,
            vsSeasonDelta: rated.exactRating - seasonAvg,
            posLeagueAvg,
            vsPosDelta: rated.exactRating - posLeagueAvg,
          });
        }
      }

      standoutTeams.push({
        team: s.side.name,
        opponent: s.opponent,
        matchId: m.matchId,
        scoreLabel: s.scoreLabel,
        won: s.won,
        setsWon: s.setsWon,
        setsLost: s.setsLost,
        setDiff: s.setsWon - s.setsLost,
        // VBLineup box-score schema does not provide verified rally point totals; never fabricate.
        pointDiffPerSet: null,
        avgRating: exposureSetsSum > 0 ? weightedRatingSum / exposureSetsSum : 0,
        exposureSets: exposureSetsSum,
        attackEffPct: atkDen > 0 ? atkNum / atkDen : null,
        blocksPerSet: blocksSum / totalSets,
        acesPerSet: acesSum / totalSets,
        teamRatingV1: teamRatingMap.get(`${m.matchId}::${s.side.name}`) ?? null,
      });
    }
  }

  const pseudoRated: VBLineupRatedPlayer[] = allPerformances.map((p) => ({
    playerId: p.playerId,
    name: `${p.name} (${p.team})`,
    jerseyNumber: 0,
    position: p.position,
    sourcePosition: p.position,
    setsPlayed: p.setsPlayed,
    isActive: true,
    engineVersion: "vblineup-v2.0.0-pilot",
    baselineVersion: baseline.baselineVersion,
    coverage: p.coverage,
    confidence: 1,
    limitedCoverage: p.limitedCoverage,
    provisional: p.limitedCoverage,
    provisionalReasons: p.limitedCoverage ? ["Limited coverage"] : [],
    rawZ: 0,
    calibratedZ: 0,
    exactRating: p.exactRating,
    displayRating: p.displayRating,
    skills: {} as VBLineupRatedPlayer["skills"],
  }));

  const mvpPseudo = selectOverallMvpVBLineup(pseudoRated);
  const mvp = mvpPseudo
    ? allPerformances.find(
        (p) =>
          p.playerId === mvpPseudo.playerId &&
          p.exactRating === mvpPseudo.exactRating
      ) ?? null
    : null;

  const dreamTeam = pseudoRated.length > 0 ? buildDreamTeamVBLineup(pseudoRated) : [];
  const topPerformers = [...allPerformances]
    .sort((a, b) => b.exactRating - a.exactRating)
    .slice(0, 8);
  const biggestRisers = [...allPerformances]
    .filter((p) => p.vsSeasonDelta > 0.05)
    .sort((a, b) => b.vsSeasonDelta - a.vsSeasonDelta)
    .slice(0, 5);
  const biggestDrops = [...allPerformances]
    .filter((p) => p.vsSeasonDelta < -0.05)
    .sort((a, b) => a.vsSeasonDelta - b.vsSeasonDelta)
    .slice(0, 5);

  const allTeamPerformances = [...standoutTeams].sort((a, b) => {
    if (a.teamRatingV1 && b.teamRatingV1) {
      if (Math.abs(a.teamRatingV1.exactRating - b.teamRatingV1.exactRating) > 1e-9) {
        return b.teamRatingV1.exactRating - a.teamRatingV1.exactRating;
      }
      return a.team.localeCompare(b.team, "tr");
    }
    return compareWeeklyTeamStandouts(a, b);
  });
  const strongLosses = [...allTeamPerformances]
    .filter((t) => !t.won)
    .sort((a, b) =>
      a.teamRatingV1 && b.teamRatingV1
        ? b.teamRatingV1.exactRating - a.teamRatingV1.exactRating
        : b.avgRating - a.avgRating
    )
    .slice(0, 4);

  return {
    week,
    matchesCount: weekMatches.length,
    mvp,
    dreamTeam,
    topPerformers,
    biggestRisers,
    biggestDrops,
    standoutTeams: allTeamPerformances.slice(0, 6),
    allTeamPerformances,
    strongLosses,
    allPerformances,
  };
}

export function buildWeeklyReportCsv(report: WeeklyReportData): string {
  const esc = (v: string | number) => `"${String(v).replaceAll('"', '""')}"`;

  const teamHeader = [
    "Sıra",
    "Takım",
    "Rakip",
    "Sonuç",
    "Skor",
    "Set Farkı",
    "Sayı Farkı/Set",
    "Takım Puanı (v1 Deneysel)",
    "Oyuncu Puan Ortalaması (Set Ağırlıklı)",
    "Hücum %",
    "Blok/Set",
    "Ace/Set",
  ];
  const teamRows = report.allTeamPerformances.map((t, idx) => [
    idx + 1,
    t.team,
    t.opponent,
    t.won ? "Galibiyet" : "Mağlubiyet",
    t.scoreLabel,
    t.setDiff > 0 ? `+${t.setDiff}` : String(t.setDiff),
    t.pointDiffPerSet !== null ? t.pointDiffPerSet.toFixed(2) : "",
    t.teamRatingV1 ? t.teamRatingV1.exactRating.toFixed(2) : "",
    t.avgRating.toFixed(2),
    t.attackEffPct !== null ? t.attackEffPct.toFixed(1) : "",
    t.blocksPerSet.toFixed(2),
    t.acesPerSet.toFixed(2),
  ]);

  const header = [
    "Hafta",
    "Tarih",
    "Oyuncu",
    "Takım",
    "Rakip",
    "Pozisyon",
    "Set",
    "Puan",
    "Sezon Ort.",
    "Fark (vs Sezon)",
    "Poz. Lig Ort.",
    "Fark (vs Poz.)",
    "Sayı",
    "Blok",
    "Ace",
    "Dig",
    "Kapsam %",
    "Durum",
  ];
  const rows = [...report.allPerformances]
    .sort((a, b) => b.exactRating - a.exactRating)
    .map((p) => [
      report.week ?? "Son",
      p.matchDate,
      p.name,
      p.team,
      p.opponent,
      p.position,
      p.setsPlayed,
      p.exactRating.toFixed(2),
      p.seasonAvg.toFixed(2),
      p.vsSeasonDelta.toFixed(2),
      p.posLeagueAvg.toFixed(2),
      p.vsPosDelta.toFixed(2),
      p.pts,
      p.blocks,
      p.aces,
      p.digs,
      Math.round(p.coverage * 100),
      p.limitedCoverage ? "Geçici" : "Tam Kapsam",
    ]);

  return (
    "\uFEFF" +
    [
      ["TAKIM PERFORMANSLARI"],
      teamHeader,
      ...teamRows,
      [],
      ["OYUNCU PERFORMANSLARI"],
      header,
      ...rows,
    ]
      .map((row) => row.map(esc).join(";"))
      .join("\r\n")
  );
}
