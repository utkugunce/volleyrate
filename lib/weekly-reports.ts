import {
  ratePlayerUnified,
  SetterEnrichmentFile,
  SetterFrozenBaselineBundle,
} from "./rating-router";
import { PreMatchTeamContext } from "./scoring-setter-v1-context";
import {
  buildDreamTeamVBLineup,
  selectOverallMvpVBLineup,
  VBLineupBaseline,
  VBLineupRatedPlayer,
} from "./scoring-vblineup-v2";
import { ScoutingPlayerRecord } from "./player-scouting";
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
  avgRating: number;
  attackEffPct: number | null;
  blocksPerSet: number;
  acesPerSet: number;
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
  allPerformances: WeeklyPlayerPerformance[];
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
  }
): WeeklyReportData {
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
        scoreLabel: `${m.homeSets}–${m.awaySets}`,
      },
      {
        side: m.away,
        opponent: m.home.name,
        won: m.awaySets > m.homeSets,
        scoreLabel: `${m.awaySets}–${m.homeSets}`,
      },
    ];

    for (const s of sides) {
      let rSum = 0;
      let rCnt = 0;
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
        });
        const setsPlayed = p.setsPlayed ?? 0;
        const key = `${s.side.name}::${p.playerId}`;
        const seasonProf = profileMap.get(key);
        const seasonAvg = seasonProf ? seasonProf.avgRating : rated.exactRating;
        const posLeagueAvg = posAvgMap.get(p.position) ?? 6;

        rSum += rated.exactRating;
        rCnt += 1;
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
        avgRating: rCnt > 0 ? rSum / rCnt : 0,
        attackEffPct: atkDen > 0 ? atkNum / atkDen : null,
        blocksPerSet: blocksSum / totalSets,
        acesPerSet: acesSum / totalSets,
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

  standoutTeams.sort((a, b) => b.avgRating - a.avgRating);

  return {
    week,
    matchesCount: weekMatches.length,
    mvp,
    dreamTeam,
    topPerformers,
    biggestRisers,
    biggestDrops,
    standoutTeams: standoutTeams.slice(0, 6),
    allPerformances,
  };
}

export function buildWeeklyReportCsv(report: WeeklyReportData): string {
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
  const esc = (v: string | number) => `"${String(v).replaceAll('"', '""')}"`;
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
    [header, ...rows].map((row) => row.map(esc).join(";")).join("\r\n")
  );
}
