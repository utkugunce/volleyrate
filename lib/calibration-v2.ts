import { CompetitionBaseline, PILOT_PRIOR_BASELINE_V2 } from "./baselines-v2";
import { rateTeamV2, selectOverallMvpV2 } from "./scoring-v2";
import { isCompleteMatch } from "./season";
import { MatchData, Position } from "./types";

export interface RoleDistribution {
  count: number;
  mean: number;
  min: number;
  max: number;
  ninePlusCount: number;
  ninePlusPct: number;
  limitedCoverageCount: number;
}

export interface CalibrationReportV2 {
  baselineVersion: string;
  calibrated: boolean;
  completeMatches: number;
  excludedIncompleteMatches: number;
  totalActivePlayers: number;
  limitedCoveragePlayers: number;
  ninePlusOverallPct: number;
  byPosition: Record<Position, RoleDistribution>;
  mvpShareByPosition: Record<Position, number>;
}

const POSITIONS: Position[] = ["OH", "OPP", "MB", "S", "L"];

export function runCalibrationDiagnosticsV2(
  matches: MatchData[],
  baseline: CompetitionBaseline = PILOT_PRIOR_BASELINE_V2
): CalibrationReportV2 {
  const complete = matches.filter(isCompleteMatch);
  const excludedIncompleteMatches = matches.length - complete.length;

  const scoresByPos: Record<Position, number[]> = {
    OH: [],
    OPP: [],
    MB: [],
    S: [],
    L: [],
  };
  const limitedByPos: Record<Position, number> = {
    OH: 0,
    OPP: 0,
    MB: 0,
    S: 0,
    L: 0,
  };
  const mvpCounts: Record<Position, number> = {
    OH: 0,
    OPP: 0,
    MB: 0,
    S: 0,
    L: 0,
  };

  let totalActivePlayers = 0;
  let limitedCoveragePlayers = 0;
  let totalNinePlus = 0;

  for (const match of complete) {
    const rHome = rateTeamV2(match.home.players, {}, baseline);
    const rAway = rateTeamV2(match.away.players, {}, baseline);
    const allActive = [...rHome, ...rAway].filter((p) => p.isActive);

    for (const p of allActive) {
      totalActivePlayers++;
      scoresByPos[p.position].push(p.exactRating);
      if (p.exactRating >= 9) totalNinePlus++;
      if (p.limitedCoverage) {
        limitedCoveragePlayers++;
        limitedByPos[p.position]++;
      }
    }

    const mvp = selectOverallMvpV2(allActive, false);
    if (mvp) {
      mvpCounts[mvp.position]++;
    }
  }

  const byPosition = {} as Record<Position, RoleDistribution>;
  const mvpShareByPosition = {} as Record<Position, number>;

  for (const pos of POSITIONS) {
    const arr = scoresByPos[pos];
    const count = arr.length;
    const mean =
      count > 0 ? arr.reduce((a, b) => a + b, 0) / count : 0;
    const min = count > 0 ? Math.min(...arr) : 0;
    const max = count > 0 ? Math.max(...arr) : 0;
    const ninePlusCount = arr.filter((v) => v >= 9).length;

    byPosition[pos] = {
      count,
      mean: Number(mean.toFixed(2)),
      min: Number(min.toFixed(2)),
      max: Number(max.toFixed(2)),
      ninePlusCount,
      ninePlusPct: count > 0 ? Number(((ninePlusCount / count) * 100).toFixed(1)) : 0,
      limitedCoverageCount: limitedByPos[pos],
    };

    mvpShareByPosition[pos] =
      complete.length > 0
        ? Number(((mvpCounts[pos] / complete.length) * 100).toFixed(1))
        : 0;
  }

  return {
    baselineVersion: baseline.baselineVersion,
    calibrated: baseline.calibrated,
    completeMatches: complete.length,
    excludedIncompleteMatches,
    totalActivePlayers,
    limitedCoveragePlayers,
    ninePlusOverallPct:
      totalActivePlayers > 0
        ? Number(((totalNinePlus / totalActivePlayers) * 100).toFixed(1))
        : 0,
    byPosition,
    mvpShareByPosition,
  };
}
