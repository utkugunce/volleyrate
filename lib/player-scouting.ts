import {
  ratePlayerUnified,
  SetterEnrichmentFile,
  SetterFrozenBaselineBundle,
  UnifiedRatedPlayer,
} from "./rating-router";
import { PreMatchTeamContext } from "./scoring-setter-v1-context";
import {
  VBLINEUP_ALL_SKILLS,
  VBLineupBaseline,
  VBLineupSkillKey,
} from "./scoring-vblineup-v2";
import { Position } from "./types";
import { VBLineupNormalizedMatch } from "./vblineup-adapter";

export type ScoutingTrend = "up" | "flat" | "down";

export interface ScoutingMatchLog {
  matchId: string;
  matchDate: string;
  week: number | null;
  opponent: string;
  scoreLabel: string;
  setsPlayed: number;
  exactRating: number;
  displayRating: number;
  coverage: number;
  limitedCoverage: boolean;
  pts: number;
  blocks: number;
  aces: number;
  digs: number;
}

export interface ScoutingPlayerRecord {
  key: string;
  playerId: string;
  name: string;
  team: string;
  position: Position;
  matches: number;
  setsTotal: number;
  avgRating: number;
  last5Avg: number;
  trend: ScoutingTrend;
  trendDelta: number;
  avgCoverage: number;
  isLimited: boolean;
  isProvisional: boolean;
  limitedMatchesCount: number;
  provisionalMatchesCount: number;
  sampleMeaningful: boolean;
  posRank: number;
  posCount: number;
  posPercentile: number;
  ptsTotal: number;
  ptsPerMatch: number;
  ptsPerSet: number;
  blocksTotal: number;
  blocksPerMatch: number;
  blocksPerSet: number;
  acesTotal: number;
  acesPerMatch: number;
  acesPerSet: number;
  digsTotal: number;
  digsPerMatch: number;
  digsPerSet: number;
  attackEffPct: number | null;
  recPosPct: number | null;
  recPerfPct: number | null;
  avgSkillContributions: Record<VBLineupSkillKey, number>;
  logs: ScoutingMatchLog[];
}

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

export function buildScoutingProfiles(
  matches: VBLineupNormalizedMatch[],
  baseline: VBLineupBaseline,
  setterOpts?: {
    preCtx?: Map<string, PreMatchTeamContext>;
    setterEnrichment?: SetterEnrichmentFile | null;
    setterBaseline?: SetterFrozenBaselineBundle | null;
    ratingCache?: Map<string, UnifiedRatedPlayer>;
  }
): ScoutingPlayerRecord[] {
  type Acc = {
    key: string;
    playerId: string;
    name: string;
    team: string;
    position: Position;
    setsTotal: number;
    ratingSum: number;
    covSum: number;
    limitedCount: number;
    provisionalCount: number;
    ptsTotal: number;
    blocksTotal: number;
    acesTotal: number;
    digsTotal: number;
    atkPairs: Array<{ pct: number; weight: number }>;
    recPosPairs: Array<{ pct: number; weight: number }>;
    recPerfPairs: Array<{ pct: number; weight: number }>;
    skillSums: Record<VBLineupSkillKey, number>;
    skillCounts: Record<VBLineupSkillKey, number>;
    logs: ScoutingMatchLog[];
  };

  const map = new Map<string, Acc>();

  for (const m of matches) {
    if (!m.boxscoreComplete) continue;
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
        const r = ratePlayerUnified({
          player: p,
          matchId: m.matchId,
          teamName: side.name,
          v2Baseline: baseline,
          preCtx: setterOpts?.preCtx,
          setterEnrichment: setterOpts?.setterEnrichment,
          setterBaseline: setterOpts?.setterBaseline,
          ratingCache: setterOpts?.ratingCache,
        });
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
            provisionalCount: 0,
            ptsTotal: 0,
            blocksTotal: 0,
            acesTotal: 0,
            digsTotal: 0,
            atkPairs: [],
            recPosPairs: [],
            recPerfPairs: [],
            skillSums: { attack: 0, reception: 0, serve: 0, block: 0, dig: 0 },
            skillCounts: { attack: 0, reception: 0, serve: 0, block: 0, dig: 0 },
            logs: [],
          };
          map.set(key, acc);
        }

        acc.setsTotal += p.setsPlayed ?? 0;
        acc.ratingSum += r.exactRating;
        acc.covSum += r.coverage;
        if (r.limitedCoverage) acc.limitedCount += 1;
        if (r.provisional) acc.provisionalCount += 1;

        const pts = p.points ?? 0;
        const blocks = p.blockPoints ?? 0;
        const aces = p.aces ?? 0;
        const digs = p.digs ?? 0;

        acc.ptsTotal += pts;
        acc.blocksTotal += blocks;
        acc.acesTotal += aces;
        acc.digsTotal += digs;

        if (
          p.attackAttempts !== null &&
          p.attackAttempts > 0 &&
          p.attackEffPct !== null
        ) {
          acc.atkPairs.push({ pct: p.attackEffPct, weight: p.attackAttempts });
        }
        if (p.receptionAttempts !== null && p.receptionAttempts > 0) {
          if (p.receptionPositivePct !== null) {
            acc.recPosPairs.push({
              pct: p.receptionPositivePct,
              weight: p.receptionAttempts,
            });
          }
          if (p.receptionPerfectPct !== null) {
            acc.recPerfPairs.push({
              pct: p.receptionPerfectPct,
              weight: p.receptionAttempts,
            });
          }
        }

        for (const k of VBLINEUP_ALL_SKILLS) {
          const sk = r.skills[k];
          if (sk && sk.observed && !sk.neutralized) {
            acc.skillSums[k] += sk.contribution;
            acc.skillCounts[k] += 1;
          }
        }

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

  const interim: ScoutingPlayerRecord[] = Array.from(map.values()).map((a) => {
    const sortedLogs = [...a.logs].sort((x, y) =>
      y.matchDate.localeCompare(x.matchDate)
    );
    const count = sortedLogs.length;
    const setsDen = Math.max(1, a.setsTotal);
    const avgRating = count > 0 ? a.ratingSum / count : 0;
    const last5 = sortedLogs.slice(0, 5);
    const last5Avg =
      last5.length > 0
        ? last5.reduce((s, l) => s + l.exactRating, 0) / last5.length
        : avgRating;
    const trendDelta = last5Avg - avgRating;
    const trend: ScoutingTrend =
      trendDelta >= 0.2 ? "up" : trendDelta <= -0.2 ? "down" : "flat";

    const avgSkillContributions: Record<VBLineupSkillKey, number> = {
      attack: a.skillCounts.attack > 0 ? a.skillSums.attack / a.skillCounts.attack : 0,
      reception:
        a.skillCounts.reception > 0
          ? a.skillSums.reception / a.skillCounts.reception
          : 0,
      serve: a.skillCounts.serve > 0 ? a.skillSums.serve / a.skillCounts.serve : 0,
      block: a.skillCounts.block > 0 ? a.skillSums.block / a.skillCounts.block : 0,
      dig: a.skillCounts.dig > 0 ? a.skillSums.dig / a.skillCounts.dig : 0,
    };

    return {
      key: a.key,
      playerId: a.playerId,
      name: a.name,
      team: a.team,
      position: a.position,
      matches: count,
      setsTotal: a.setsTotal,
      avgRating,
      last5Avg,
      trend,
      trendDelta,
      avgCoverage: count > 0 ? a.covSum / count : 0,
      isLimited: a.limitedCount > 0,
      isProvisional: a.provisionalCount > 0,
      limitedMatchesCount: a.limitedCount,
      provisionalMatchesCount: a.provisionalCount,
      sampleMeaningful: count >= 5,
      posRank: 1,
      posCount: 1,
      posPercentile: 50,
      ptsTotal: a.ptsTotal,
      ptsPerMatch: count > 0 ? a.ptsTotal / count : 0,
      ptsPerSet: a.ptsTotal / setsDen,
      blocksTotal: a.blocksTotal,
      blocksPerMatch: count > 0 ? a.blocksTotal / count : 0,
      blocksPerSet: a.blocksTotal / setsDen,
      acesTotal: a.acesTotal,
      acesPerMatch: count > 0 ? a.acesTotal / count : 0,
      acesPerSet: a.acesTotal / setsDen,
      digsTotal: a.digsTotal,
      digsPerMatch: count > 0 ? a.digsTotal / count : 0,
      digsPerSet: a.digsTotal / setsDen,
      attackEffPct: weightedPct(a.atkPairs),
      recPosPct: weightedPct(a.recPosPairs),
      recPerfPct: weightedPct(a.recPerfPairs),
      avgSkillContributions,
      logs: sortedLogs,
    };
  });

  // Compute position-specific rankings & percentiles
  const byPos = new Map<Position, ScoutingPlayerRecord[]>();
  for (const rec of interim) {
    const list = byPos.get(rec.position) ?? [];
    list.push(rec);
    byPos.set(rec.position, list);
  }
  for (const list of byPos.values()) {
    list.sort((a, b) => b.avgRating - a.avgRating);
    const n = list.length;
    list.forEach((rec, idx) => {
      rec.posRank = idx + 1;
      rec.posCount = n;
      rec.posPercentile =
        n <= 1 ? 100 : Math.round(((n - 1 - idx) / (n - 1)) * 100);
    });
  }

  return interim.sort((a, b) => b.avgRating - a.avgRating);
}
