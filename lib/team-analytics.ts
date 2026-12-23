import {
  ratePlayerUnified,
  SetterEnrichmentFile,
  SetterFrozenBaselineBundle,
  UnifiedRatedPlayer,
} from "./rating-router";
import { PreMatchTeamContext } from "./scoring-setter-v1-context";
import { VBLineupBaseline } from "./scoring-vblineup-v2";
import { Position } from "./types";
import { VBLineupNormalizedMatch } from "./vblineup-adapter";

export interface TeamMatchLog {
  matchId: string;
  matchDate: string;
  week: number | null;
  opponent: string;
  isHome: boolean;
  setsWon: number;
  setsLost: number;
  won: boolean;
  totalSets: number;
  avgRating: number;
  pts: number;
  attackEffPct: number | null;
  recPosPct: number | null;
  aces: number;
  blocks: number;
  digs: number;
}

export interface TeamSplitMetrics {
  matches: number;
  wins: number;
  losses: number;
  setsTotal: number;
  avgRating: number;
  ptsPerSet: number;
  acesPerSet: number;
  blocksPerSet: number;
  digsPerSet: number;
  attackEffPct: number | null;
  recPosPct: number | null;
}

export interface TeamKeyPlayer {
  playerId: string;
  name: string;
  position: Position;
  matches: number;
  avgRating: number;
  ptsTotal: number;
  isLimited: boolean;
}

export interface TeamAnalyticsSummary {
  name: string;
  matches: number;
  wins: number;
  losses: number;
  winPct: number;
  setsWon: number;
  setsLost: number;
  setsTotal: number;
  ptsTotal: number;
  ptsPerSet: number;
  acesTotal: number;
  acesPerSet: number;
  blocksTotal: number;
  blocksPerSet: number;
  digsTotal: number;
  digsPerSet: number;
  attackAttempts: number;
  attackEffPct: number | null;
  recAttempts: number;
  recPosPct: number | null;
  recPerfPct: number | null;
  avgPlayerRating: number;
  last5AvgRating: number;
  home: TeamSplitMetrics;
  away: TeamSplitMetrics;
  logs: TeamMatchLog[];
  keyPlayers: TeamKeyPlayer[];
}

export interface LeagueTeamAverages {
  avgPlayerRating: number;
  ptsPerSet: number;
  acesPerSet: number;
  blocksPerSet: number;
  digsPerSet: number;
  attackEffPct: number | null;
  recPosPct: number | null;
  recPerfPct: number | null;
}

export const TEAM_METRIC_PROVENANCE = {
  available: [
    "Maç ve set skorları (G/M, Ev/Deplasman)",
    "Set başına sayı, blok, ace ve dig",
    "Deneme ağırlıklı hücum verimliliği (Eff%)",
    "Deneme ağırlıklı manşet pozitif% ve mükemmel%",
    "Aktif oyuncu v2 ortalama puanı ve son 5 maç formu",
  ],
  unavailable: [
    "Side-out% ve Break-Point% (rally bazlı veri gerekir)",
    "Rotasyon bazlı sayı/kayıp verimliliği",
    "Pasör dağılımı ve pas kalitesi / asist",
    "Servis yönü, hızı ve bireysel servis hata dağılımı",
    "Savunma sonrası geçiş (transition) hücum verimliliği",
  ],
};

function weightedPct(
  pairs: Array<{ pct: number; weight: number }>
): number | null {
  let num = 0;
  let den = 0;
  for (const { pct, weight } of pairs) {
    if (weight > 0) {
      num += pct * weight;
      den += weight;
    }
  }
  return den > 0 ? num / den : null;
}

function emptySplit(): TeamSplitMetrics {
  return {
    matches: 0,
    wins: 0,
    losses: 0,
    setsTotal: 0,
    avgRating: 0,
    ptsPerSet: 0,
    acesPerSet: 0,
    blocksPerSet: 0,
    digsPerSet: 0,
    attackEffPct: null,
    recPosPct: null,
  };
}

export function buildTeamAnalytics(
  matches: VBLineupNormalizedMatch[],
  baseline: VBLineupBaseline,
  setterOpts?: {
    preCtx?: Map<string, PreMatchTeamContext>;
    setterEnrichment?: SetterEnrichmentFile | null;
    setterBaseline?: SetterFrozenBaselineBundle | null;
    ratingCache?: Map<string, UnifiedRatedPlayer>;
  }
): {
  teams: TeamAnalyticsSummary[];
  leagueAvg: LeagueTeamAverages;
} {
  type TeamAcc = {
    name: string;
    matches: number;
    wins: number;
    losses: number;
    setsWon: number;
    setsLost: number;
    setsTotal: number;
    ptsTotal: number;
    acesTotal: number;
    blocksTotal: number;
    digsTotal: number;
    ratingSum: number;
    ratingCount: number;
    attackAttempts: number;
    atkPairs: Array<{ pct: number; weight: number }>;
    recAttempts: number;
    recPosPairs: Array<{ pct: number; weight: number }>;
    recPerfPairs: Array<{ pct: number; weight: number }>;
    homeAcc: {
      matches: number;
      wins: number;
      losses: number;
      setsTotal: number;
      pts: number;
      aces: number;
      blocks: number;
      digs: number;
      rSum: number;
      rCnt: number;
      atkPairs: Array<{ pct: number; weight: number }>;
      recPosPairs: Array<{ pct: number; weight: number }>;
    };
    awayAcc: {
      matches: number;
      wins: number;
      losses: number;
      setsTotal: number;
      pts: number;
      aces: number;
      blocks: number;
      digs: number;
      rSum: number;
      rCnt: number;
      atkPairs: Array<{ pct: number; weight: number }>;
      recPosPairs: Array<{ pct: number; weight: number }>;
    };
    logs: TeamMatchLog[];
    players: Map<
      string,
      {
        playerId: string;
        name: string;
        position: Position;
        matches: number;
        ratingSum: number;
        ptsTotal: number;
        limitedCount: number;
      }
    >;
  };

  const makeSplitAcc = () => ({
    matches: 0,
    wins: 0,
    losses: 0,
    setsTotal: 0,
    pts: 0,
    aces: 0,
    blocks: 0,
    digs: 0,
    rSum: 0,
    rCnt: 0,
    atkPairs: [] as Array<{ pct: number; weight: number }>,
    recPosPairs: [] as Array<{ pct: number; weight: number }>,
  });

  const map = new Map<string, TeamAcc>();

  for (const m of matches) {
    if (!m.boxscoreComplete) continue;
    const totalSets = Math.max(1, m.homeSets + m.awaySets);

    const sides = [
      {
        side: m.home,
        opponent: m.away.name,
        isHome: true,
        setsWon: m.homeSets,
        setsLost: m.awaySets,
      },
      {
        side: m.away,
        opponent: m.home.name,
        isHome: false,
        setsWon: m.awaySets,
        setsLost: m.homeSets,
      },
    ];

    for (const s of sides) {
      let acc = map.get(s.side.name);
      if (!acc) {
        acc = {
          name: s.side.name,
          matches: 0,
          wins: 0,
          losses: 0,
          setsWon: 0,
          setsLost: 0,
          setsTotal: 0,
          ptsTotal: 0,
          acesTotal: 0,
          blocksTotal: 0,
          digsTotal: 0,
          ratingSum: 0,
          ratingCount: 0,
          attackAttempts: 0,
          atkPairs: [],
          recAttempts: 0,
          recPosPairs: [],
          recPerfPairs: [],
          homeAcc: makeSplitAcc(),
          awayAcc: makeSplitAcc(),
          logs: [],
          players: new Map(),
        };
        map.set(s.side.name, acc);
      }

      const won = s.setsWon > s.setsLost;
      acc.matches += 1;
      if (won) acc.wins += 1;
      else acc.losses += 1;
      acc.setsWon += s.setsWon;
      acc.setsLost += s.setsLost;
      acc.setsTotal += totalSets;

      const split = s.isHome ? acc.homeAcc : acc.awayAcc;
      split.matches += 1;
      if (won) split.wins += 1;
      else split.losses += 1;
      split.setsTotal += totalSets;

      let mPts = 0;
      let mAces = 0;
      let mBlocks = 0;
      let mDigs = 0;
      let mRSum = 0;
      let mRCnt = 0;
      const mAtkPairs: Array<{ pct: number; weight: number }> = [];
      const mRecPosPairs: Array<{ pct: number; weight: number }> = [];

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
        const pts = p.points ?? 0;
        const aces = p.aces ?? 0;
        const blocks = p.blockPoints ?? 0;
        const digs = p.digs ?? 0;

        mPts += pts;
        mAces += aces;
        mBlocks += blocks;
        mDigs += digs;
        mRSum += rated.exactRating;
        mRCnt += 1;

        if (
          p.attackAttempts !== null &&
          p.attackAttempts > 0 &&
          p.attackEffPct !== null
        ) {
          acc.attackAttempts += p.attackAttempts;
          const pair = { pct: p.attackEffPct, weight: p.attackAttempts };
          acc.atkPairs.push(pair);
          split.atkPairs.push(pair);
          mAtkPairs.push(pair);
        }

        if (p.receptionAttempts !== null && p.receptionAttempts > 0) {
          acc.recAttempts += p.receptionAttempts;
          if (p.receptionPositivePct !== null) {
            const pair = {
              pct: p.receptionPositivePct,
              weight: p.receptionAttempts,
            };
            acc.recPosPairs.push(pair);
            split.recPosPairs.push(pair);
            mRecPosPairs.push(pair);
          }
          if (p.receptionPerfectPct !== null) {
            acc.recPerfPairs.push({
              pct: p.receptionPerfectPct,
              weight: p.receptionAttempts,
            });
          }
        }

        let pAcc = acc.players.get(p.playerId);
        if (!pAcc) {
          pAcc = {
            playerId: p.playerId,
            name: p.name,
            position: p.position,
            matches: 0,
            ratingSum: 0,
            ptsTotal: 0,
            limitedCount: 0,
          };
          acc.players.set(p.playerId, pAcc);
        }
        pAcc.matches += 1;
        pAcc.ratingSum += rated.exactRating;
        pAcc.ptsTotal += pts;
        if (rated.limitedCoverage) pAcc.limitedCount += 1;
      }

      acc.ptsTotal += mPts;
      acc.acesTotal += mAces;
      acc.blocksTotal += mBlocks;
      acc.digsTotal += mDigs;
      acc.ratingSum += mRSum;
      acc.ratingCount += mRCnt;

      split.pts += mPts;
      split.aces += mAces;
      split.blocks += mBlocks;
      split.digs += mDigs;
      split.rSum += mRSum;
      split.rCnt += mRCnt;

      acc.logs.push({
        matchId: m.matchId,
        matchDate: m.matchDate,
        week: m.week,
        opponent: s.opponent,
        isHome: s.isHome,
        setsWon: s.setsWon,
        setsLost: s.setsLost,
        won,
        totalSets,
        avgRating: mRCnt > 0 ? mRSum / mRCnt : 0,
        pts: mPts,
        attackEffPct: weightedPct(mAtkPairs),
        recPosPct: weightedPct(mRecPosPairs),
        aces: mAces,
        blocks: mBlocks,
        digs: mDigs,
      });
    }
  }

  const finalizeSplit = (
    sp: ReturnType<typeof makeSplitAcc>
  ): TeamSplitMetrics => {
    if (sp.matches === 0) return emptySplit();
    const sets = Math.max(1, sp.setsTotal);
    return {
      matches: sp.matches,
      wins: sp.wins,
      losses: sp.losses,
      setsTotal: sp.setsTotal,
      avgRating: sp.rCnt > 0 ? sp.rSum / sp.rCnt : 0,
      ptsPerSet: sp.pts / sets,
      acesPerSet: sp.aces / sets,
      blocksPerSet: sp.blocks / sets,
      digsPerSet: sp.digs / sets,
      attackEffPct: weightedPct(sp.atkPairs),
      recPosPct: weightedPct(sp.recPosPairs),
    };
  };

  const teams: TeamAnalyticsSummary[] = Array.from(map.values())
    .map((acc) => {
      const sets = Math.max(1, acc.setsTotal);
      const sortedLogs = [...acc.logs].sort((a, b) =>
        b.matchDate.localeCompare(a.matchDate)
      );
      const last5 = sortedLogs.slice(0, 5);
      const last5AvgRating =
        last5.length > 0
          ? last5.reduce((sum, l) => sum + l.avgRating, 0) / last5.length
          : 0;
      const keyPlayers: TeamKeyPlayer[] = Array.from(acc.players.values())
        .map((p) => ({
          playerId: p.playerId,
          name: p.name,
          position: p.position,
          matches: p.matches,
          avgRating: p.matches > 0 ? p.ratingSum / p.matches : 0,
          ptsTotal: p.ptsTotal,
          isLimited: p.limitedCount > 0,
        }))
        .sort((a, b) => b.avgRating - a.avgRating)
        .slice(0, 6);

      return {
        name: acc.name,
        matches: acc.matches,
        wins: acc.wins,
        losses: acc.losses,
        winPct: acc.matches > 0 ? (acc.wins / acc.matches) * 100 : 0,
        setsWon: acc.setsWon,
        setsLost: acc.setsLost,
        setsTotal: acc.setsTotal,
        ptsTotal: acc.ptsTotal,
        ptsPerSet: acc.ptsTotal / sets,
        acesTotal: acc.acesTotal,
        acesPerSet: acc.acesTotal / sets,
        blocksTotal: acc.blocksTotal,
        blocksPerSet: acc.blocksTotal / sets,
        digsTotal: acc.digsTotal,
        digsPerSet: acc.digsTotal / sets,
        attackAttempts: acc.attackAttempts,
        attackEffPct: weightedPct(acc.atkPairs),
        recAttempts: acc.recAttempts,
        recPosPct: weightedPct(acc.recPosPairs),
        recPerfPct: weightedPct(acc.recPerfPairs),
        avgPlayerRating: acc.ratingCount > 0 ? acc.ratingSum / acc.ratingCount : 0,
        last5AvgRating,
        home: finalizeSplit(acc.homeAcc),
        away: finalizeSplit(acc.awayAcc),
        logs: sortedLogs,
        keyPlayers,
      };
    })
    .sort((a, b) => {
      if (b.avgPlayerRating !== a.avgPlayerRating) {
        return b.avgPlayerRating - a.avgPlayerRating;
      }
      return b.wins - a.wins;
    });

  // League averages computed across all team records
  const avgNum = (fn: (t: TeamAnalyticsSummary) => number | null): number | null => {
    const vals = teams.map(fn).filter((v): v is number => v !== null);
    if (vals.length === 0) return null;
    return vals.reduce((a, b) => a + b, 0) / vals.length;
  };

  const leagueAvg: LeagueTeamAverages = {
    avgPlayerRating: avgNum((t) => t.avgPlayerRating) ?? 0,
    ptsPerSet: avgNum((t) => t.ptsPerSet) ?? 0,
    acesPerSet: avgNum((t) => t.acesPerSet) ?? 0,
    blocksPerSet: avgNum((t) => t.blocksPerSet) ?? 0,
    digsPerSet: avgNum((t) => t.digsPerSet) ?? 0,
    attackEffPct: avgNum((t) => t.attackEffPct),
    recPosPct: avgNum((t) => t.recPosPct),
    recPerfPct: avgNum((t) => t.recPerfPct),
  };

  return { teams, leagueAvg };
}

export function getTeamStrengthsAndWeaknesses(
  team: TeamAnalyticsSummary,
  leagueAvg: LeagueTeamAverages
): { strengths: string[]; weaknesses: string[] } {
  const checks: Array<{
    label: string;
    val: number | null;
    avg: number | null;
    threshold: number;
  }> = [
    {
      label: "Hücum Eff%",
      val: team.attackEffPct,
      avg: leagueAvg.attackEffPct,
      threshold: 2.0,
    },
    {
      label: "Manşet Pos%",
      val: team.recPosPct,
      avg: leagueAvg.recPosPct,
      threshold: 2.0,
    },
    {
      label: "Blok / Set",
      val: team.blocksPerSet,
      avg: leagueAvg.blocksPerSet,
      threshold: 0.25,
    },
    {
      label: "Ace / Set",
      val: team.acesPerSet,
      avg: leagueAvg.acesPerSet,
      threshold: 0.15,
    },
    {
      label: "Dig / Set",
      val: team.digsPerSet,
      avg: leagueAvg.digsPerSet,
      threshold: 0.6,
    },
    {
      label: "Ort. Puan",
      val: team.avgPlayerRating,
      avg: leagueAvg.avgPlayerRating,
      threshold: 0.15,
    },
  ];

  const strengths: string[] = [];
  const weaknesses: string[] = [];

  for (const c of checks) {
    if (c.val === null || c.avg === null) continue;
    const diff = c.val - c.avg;
    if (diff >= c.threshold) {
      strengths.push(`${c.label} (+${diff.toFixed(2)})`);
    } else if (diff <= -c.threshold) {
      weaknesses.push(`${c.label} (${diff.toFixed(2)})`);
    }
  }

  return { strengths, weaknesses };
}
