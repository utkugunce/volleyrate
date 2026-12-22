import { VBLineupNormalizedMatch, VBLineupNormalizedPlayer } from "./vblineup-adapter";

export const TEAM_RATING_ENGINE_VERSION = "team-v1.0.0-pilot";
export const TEAM_RATING_EXPERIMENTAL = true;

export const TEAM_RATING_WEIGHTS = {
  result: 0.6,
  technical: 0.3,
  context: 0.1,
} as const;

export const TEAM_TECH_WEIGHTS = {
  attackEff: 0.45,
  receptionPos: 0.2,
  blocksPerSet: 0.2,
  acesPerSet: 0.15,
} as const;

/** Safe minimum dispersion floors for robust prior-match standardization. */
const TECH_SCALE_FLOORS = {
  attackEff: 8.0, // percentage points
  receptionPos: 8.0, // percentage points
  blocksPerSet: 0.8,
  acesPerSet: 0.6,
} as const;

const ELO_START = 1500;
const ELO_K = 24;

export interface TeamTechSnapshot {
  attackEffPct: number | null;
  attackAttempts: number;
  receptionPosPct: number | null;
  receptionAttempts: number;
  blocksPerSet: number | null;
  acesPerSet: number | null;
}

export interface TeamTechComponentBreakdown {
  key: keyof typeof TEAM_TECH_WEIGHTS;
  label: string;
  weight: number;
  effectiveWeight: number;
  ownValue: number | null;
  oppValue: number | null;
  diff: number | null;
  scale: number;
  bounded: number | null; // [-1, 1]
}

export interface TeamMatchRatingV1 {
  engineVersion: typeof TEAM_RATING_ENGINE_VERSION;
  experimental: true;
  matchId: string;
  matchDate: string;
  week: number | null;
  team: string;
  opponent: string;
  isHome: boolean;
  won: boolean;
  setsWon: number;
  setsLost: number;
  setDiff: number;
  scoreLabel: string;
  /** Component R in [-1, 1] (60% weight) */
  resultComponent: number;
  /** Component T in [-1, 1] (30% weight) */
  technicalComponent: number;
  /** Component C in [-1, 1] (10% weight) */
  contextComponent: number;
  /** Combined score S = 0.60*R + 0.30*T + 0.10*C */
  compositeS: number;
  /** Unrounded 1–10 rating (6.0 neutral) */
  exactRating: number;
  /** Rounded display rating 1–10 */
  displayRating: number;
  /** Pre-match chronological Elo (no same-day/future leakage) */
  preMatchElo: number;
  opponentPreMatchElo: number;
  expectedWinProb: number;
  /** Fraction of technical weight with verified non-null observations on both teams */
  coverage: number;
  /** Early-season confidence factor in [0, 1] based on prior matches played */
  confidence: number;
  missingMetrics: string[];
  techBreakdown: TeamTechComponentBreakdown[];
}

export interface TeamRatingSeasonSummary {
  team: string;
  matches: number;
  wins: number;
  losses: number;
  avgRating: number;
  homeAvgRating: number | null;
  awayAvgRating: number | null;
  last5AvgRating: number | null;
  currentElo: number;
  avgCoverage: number;
  history: TeamMatchRatingV1[];
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function robustScale(values: number[], floor: number): number {
  if (values.length < 4) return floor;
  const med = median(values);
  const absDevs = values.map((v) => Math.abs(v - med));
  const mad = median(absDevs) * 1.4826;
  return Math.max(floor, mad);
}

function expectedProb(ownElo: number, oppElo: number): number {
  return 1 / (1 + Math.pow(10, (oppElo - ownElo) / 400));
}

/** Retained for comparison only (prior asymmetric pilot mapping). */
export function mapCompositeToTeamRatingAsymmetric(S: number): number {
  const raw = S >= 0 ? 6 + 4 * S : 6 + 5 * S;
  return clamp(raw, 1, 10);
}

/**
 * Approved symmetric presentation-scale mapping:
 * rating = clamp(6 + 3.5 * S, 1, 10)
 * Because S is bounded to [-1, 1], the theoretical attainable range is [2.5, 9.5],
 * centered symmetrically at 6.0 so winner gain equals loser drop (home + away === 12.0).
 */
export function mapCompositeToTeamRating(S: number): number {
  return clamp(6 + 3.5 * S, 1, 10);
}

export function extractTeamTechSnapshot(
  players: VBLineupNormalizedPlayer[],
  totalSets: number
): TeamTechSnapshot {
  const safeSets = Math.max(1, totalSets);
  let atkNum = 0;
  let atkDen = 0;
  let recNum = 0;
  let recDen = 0;
  let blocks = 0;
  let hasBlocks = false;
  let aces = 0;
  let hasAces = false;

  for (const p of players) {
    if (!p.isActive) continue;
    if (p.attackAttempts !== null && p.attackAttempts > 0 && p.attackEffPct !== null) {
      atkNum += p.attackEffPct * p.attackAttempts;
      atkDen += p.attackAttempts;
    }
    if (
      p.receptionAttempts !== null &&
      p.receptionAttempts > 0 &&
      p.receptionPositivePct !== null
    ) {
      recNum += p.receptionPositivePct * p.receptionAttempts;
      recDen += p.receptionAttempts;
    }
    if (p.blockPoints !== null) {
      blocks += p.blockPoints;
      hasBlocks = true;
    }
    if (p.aces !== null) {
      aces += p.aces;
      hasAces = true;
    }
  }

  return {
    attackEffPct: atkDen > 0 ? atkNum / atkDen : null,
    attackAttempts: atkDen,
    receptionPosPct: recDen > 0 ? recNum / recDen : null,
    receptionAttempts: recDen,
    blocksPerSet: hasBlocks ? blocks / safeSets : null,
    acesPerSet: hasAces ? aces / safeSets : null,
  };
}

/**
 * Pure, deterministic, strictly chronological Team Rating v1 calculator.
 * - Groups matches by calendar date so same-day matches share the exact same pre-day Elo & scales.
 * - Zero future leakage.
 * - Independent of individual player ratings (no circularity).
 */
export function computeAllTeamRatingsV1(
  matches: VBLineupNormalizedMatch[]
): TeamMatchRatingV1[] {
  const sorted = [...matches]
    .filter((m) => m.boxscoreComplete && m.homeSets !== m.awaySets)
    .sort((a, b) => {
      if (a.matchDate !== b.matchDate) return a.matchDate.localeCompare(b.matchDate);
      return a.matchId.localeCompare(b.matchId);
    });

  const elo = new Map<string, number>();
  const priorMatchesCount = new Map<string, number>();
  const getElo = (team: string) => elo.get(team) ?? ELO_START;
  const getPriorCount = (team: string) => priorMatchesCount.get(team) ?? 0;

  // Historical absolute diffs for robust prior-match scaling
  const priorDiffs: Record<keyof typeof TEAM_TECH_WEIGHTS, number[]> = {
    attackEff: [],
    receptionPos: [],
    blocksPerSet: [],
    acesPerSet: [],
  };

  const results: TeamMatchRatingV1[] = [];

  // Process by calendar day so same-day matches share identical pre-day context
  let i = 0;
  while (i < sorted.length) {
    const day = sorted[i].matchDate;
    let j = i;
    while (j < sorted.length && sorted[j].matchDate === day) j += 1;
    const dayMatches = sorted.slice(i, j);

    // Pre-day snapshots
    const dayScales = {
      attackEff: robustScale(priorDiffs.attackEff, TECH_SCALE_FLOORS.attackEff),
      receptionPos: robustScale(priorDiffs.receptionPos, TECH_SCALE_FLOORS.receptionPos),
      blocksPerSet: robustScale(priorDiffs.blocksPerSet, TECH_SCALE_FLOORS.blocksPerSet),
      acesPerSet: robustScale(priorDiffs.acesPerSet, TECH_SCALE_FLOORS.acesPerSet),
    };
    const pendingEloUpdates: Array<{ home: string; away: string; deltaHome: number }> = [];
    const pendingDiffs: Array<{ key: keyof typeof TEAM_TECH_WEIGHTS; val: number }> = [];

    for (const m of dayMatches) {
      const totalSets = Math.max(1, m.homeSets + m.awaySets);
      const hElo = getElo(m.home.name);
      const aElo = getElo(m.away.name);
      const hPrior = getPriorCount(m.home.name);
      const aPrior = getPriorCount(m.away.name);
      const hExp = expectedProb(hElo, aElo);
      const aExp = 1 - hExp;

      const hTech = extractTeamTechSnapshot(m.home.players, totalSets);
      const aTech = extractTeamTechSnapshot(m.away.players, totalSets);

      const hWon = m.homeSets > m.awaySets;
      const hSetDiff = m.homeSets - m.awaySets;
      const hR = (hSetDiff >= 0 ? 1 : -1) * (0.65 + (0.35 * Math.abs(hSetDiff)) / totalSets);
      const aR = -hR;

      const techDefs: Array<{
        key: keyof typeof TEAM_TECH_WEIGHTS;
        label: string;
        hVal: number | null;
        aVal: number | null;
        scale: number;
      }> = [
        { key: "attackEff", label: "Hücum Verimliliği", hVal: hTech.attackEffPct, aVal: aTech.attackEffPct, scale: dayScales.attackEff },
        { key: "receptionPos", label: "Pozitif Manşet", hVal: hTech.receptionPosPct, aVal: aTech.receptionPosPct, scale: dayScales.receptionPos },
        { key: "blocksPerSet", label: "Blok / Set", hVal: hTech.blocksPerSet, aVal: aTech.blocksPerSet, scale: dayScales.blocksPerSet },
        { key: "acesPerSet", label: "Ace / Set", hVal: hTech.acesPerSet, aVal: aTech.acesPerSet, scale: dayScales.acesPerSet },
      ];

      let availWeightSum = 0;
      const missingMetrics: string[] = [];
      for (const td of techDefs) {
        if (td.hVal !== null && td.aVal !== null) {
          availWeightSum += TEAM_TECH_WEIGHTS[td.key];
          pendingDiffs.push({ key: td.key, val: td.hVal - td.aVal });
          pendingDiffs.push({ key: td.key, val: td.aVal - td.hVal });
        } else {
          missingMetrics.push(td.label);
        }
      }

      const buildSide = (isHome: boolean): TeamMatchRatingV1 => {
        const team = isHome ? m.home.name : m.away.name;
        const opponent = isHome ? m.away.name : m.home.name;
        const won = isHome ? hWon : !hWon;
        const setsWon = isHome ? m.homeSets : m.awaySets;
        const setsLost = isHome ? m.awaySets : m.homeSets;
        const setDiff = setsWon - setsLost;
        const R = isHome ? hR : aR;
        const preMatchElo = isHome ? hElo : aElo;
        const opponentPreMatchElo = isHome ? aElo : hElo;
        const expectedWinProb = isHome ? hExp : aExp;
        const C = (won ? 1 : 0) - expectedWinProb;

        let T = 0;
        const techBreakdown: TeamTechComponentBreakdown[] = techDefs.map((td) => {
          const ownValue = isHome ? td.hVal : td.aVal;
          const oppValue = isHome ? td.aVal : td.hVal;
          const w = TEAM_TECH_WEIGHTS[td.key];
          if (ownValue !== null && oppValue !== null && availWeightSum > 0) {
            const effW = w / availWeightSum;
            const diff = ownValue - oppValue;
            const bounded = Math.tanh(diff / (td.scale * 1.5));
            T += effW * bounded;
            return {
              key: td.key,
              label: td.label,
              weight: w,
              effectiveWeight: effW,
              ownValue,
              oppValue,
              diff,
              scale: td.scale,
              bounded,
            };
          }
          return {
            key: td.key,
            label: td.label,
            weight: w,
            effectiveWeight: 0,
            ownValue,
            oppValue,
            diff: null,
            scale: td.scale,
            bounded: null,
          };
        });

        const S =
          TEAM_RATING_WEIGHTS.result * R +
          TEAM_RATING_WEIGHTS.technical * T +
          TEAM_RATING_WEIGHTS.context * C;
        const exactRating = mapCompositeToTeamRating(S);
        const confidence = clamp(
          Math.min(isHome ? hPrior : aPrior, 5) / 5,
          0,
          1
        );

        return {
          engineVersion: TEAM_RATING_ENGINE_VERSION,
          experimental: true,
          matchId: m.matchId,
          matchDate: m.matchDate,
          week: m.week,
          team,
          opponent,
          isHome,
          won,
          setsWon,
          setsLost,
          setDiff,
          scoreLabel: `${setsWon}–${setsLost}`,
          resultComponent: R,
          technicalComponent: T,
          contextComponent: C,
          compositeS: S,
          exactRating,
          displayRating: Math.round(exactRating),
          preMatchElo,
          opponentPreMatchElo,
          expectedWinProb,
          coverage: availWeightSum,
          confidence,
          missingMetrics,
          techBreakdown,
        };
      };

      results.push(buildSide(true));
      results.push(buildSide(false));

      const actualHome = hWon ? 1 : 0;
      const setMarginFactor = 1 + (0.25 * Math.abs(hSetDiff)) / totalSets;
      const deltaHome = ELO_K * setMarginFactor * (actualHome - hExp);
      pendingEloUpdates.push({ home: m.home.name, away: m.away.name, deltaHome });
    }

    // Apply updates only AFTER the whole calendar day finishes (prevents same-day leakage)
    for (const u of pendingEloUpdates) {
      elo.set(u.home, getElo(u.home) + u.deltaHome);
      elo.set(u.away, getElo(u.away) - u.deltaHome);
      priorMatchesCount.set(u.home, getPriorCount(u.home) + 1);
      priorMatchesCount.set(u.away, getPriorCount(u.away) + 1);
    }
    for (const d of pendingDiffs) {
      priorDiffs[d.key].push(d.val);
    }

    i = j;
  }

  return results;
}

export function buildTeamRatingSeasonSummaries(
  ratings: TeamMatchRatingV1[]
): TeamRatingSeasonSummary[] {
  const byTeam = new Map<string, TeamMatchRatingV1[]>();
  for (const r of ratings) {
    const arr = byTeam.get(r.team) ?? [];
    arr.push(r);
    byTeam.set(r.team, arr);
  }

  const summaries: TeamRatingSeasonSummary[] = [];
  for (const [team, history] of byTeam.entries()) {
    const ordered = [...history].sort((a, b) =>
      a.matchDate !== b.matchDate
        ? a.matchDate.localeCompare(b.matchDate)
        : a.matchId.localeCompare(b.matchId)
    );
    const n = ordered.length;
    const wins = ordered.filter((r) => r.won).length;
    const avg = (arr: TeamMatchRatingV1[]) =>
      arr.length > 0 ? arr.reduce((s, r) => s + r.exactRating, 0) / arr.length : null;
    const home = ordered.filter((r) => r.isHome);
    const away = ordered.filter((r) => !r.isHome);
    const last5 = ordered.slice(-5);
    const last = ordered[n - 1];

    summaries.push({
      team,
      matches: n,
      wins,
      losses: n - wins,
      avgRating: avg(ordered) ?? 6,
      homeAvgRating: avg(home),
      awayAvgRating: avg(away),
      last5AvgRating: avg(last5),
      currentElo: last ? last.preMatchElo + ELO_K * ((last.won ? 1 : 0) - last.expectedWinProb) : ELO_START,
      avgCoverage: ordered.reduce((s, r) => s + r.coverage, 0) / Math.max(1, n),
      history: ordered,
    });
  }

  return summaries.sort((a, b) => b.avgRating - a.avgRating);
}
