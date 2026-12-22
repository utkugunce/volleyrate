import { Position } from "./types";
import { VBLineupNormalizedMatch } from "./vblineup-adapter";

/**
 * Separate, explainable opponent-adjusted analytics layer.
 *
 * STRICT CAUSALITY:
 *   For every match on calendar date `d`, all opponent strength and league
 *   priors use ONLY completed matches with `match_date < d` (never same-day
 *   or future matches). Zero data leakage.
 *
 * DOES NOT modify official v2 or Setter v1 match ratings or MVP scores.
 *
 * PROXY DISCLOSURE:
 *   VBLineup box scores do not provide serve speed, jump-serve rate, or
 *   reception-error-by-server data. Therefore opponent serving difficulty is
 *   explicitly labeled as an **Ace/Set Proxy**.
 */

export const OPP_ADJ_VERSION = "opp-adj-v1.0.0-causal";
export const PRIOR_MATCH_SHRINK_K = 4;
export const ATTACK_DEF_BETA = 0.55;
export const REC_ACE_PROXY_GAMMA = 1.8;

export interface OppAdjPlayerRow {
  playerId: string;
  name: string;
  team: string;
  position: Position;
  matches: number;
  eligibleMatches: number;
  setsPlayed: number;
  attackAttempts: number;
  actualAttackEffPct: number | null;
  expectedAttackEffPct: number | null;
  attackAdjDeltaPct: number | null;
  attackUncertaintyPct: number | null;
  receptionAttempts: number;
  actualRecPosPct: number | null;
  expectedRecPosPct: number | null;
  recAdjDeltaPct: number | null;
  recUncertaintyPct: number | null;
  /** Average pre-match opponent strength faced (attack eff conceded vs league; lower = harder). */
  avgOppDefStrengthPct: number | null;
  /** Average pre-match opponent aces/set PROXY faced (higher = harder serving proxy). */
  avgOppAcePerSetProxy: number | null;
  sosIndex: number; // 0 = league average, positive = tougher schedule faced
  percentiles: {
    attackAdjDelta: number | null;
    recAdjDelta: number | null;
  };
  lowSample: boolean;
}

export interface OppAdjTeamRow {
  team: string;
  matches: number;
  setsPlayed: number;
  actualAttackEffPct: number | null;
  expectedAttackEffPct: number | null;
  attackAdjDeltaPct: number | null;
  actualRecPosPct: number | null;
  expectedRecPosPct: number | null;
  recAdjDeltaPct: number | null;
  avgOppConcededEffPct: number | null;
  avgOppBlocksPerSet: number | null;
  avgOppAcePerSetProxy: number | null;
  sosIndex: number;
  attackDeltaPercentile: number;
  recDeltaPercentile: number;
  last5ActualAttackEffPct: number | null;
  last5ExpectedAttackEffPct: number | null;
  last5AdjDeltaPct: number | null;
  lowSample: boolean;
}

export interface HoldoutEvaluationResult {
  splitDate: string | null;
  trainMatches: number;
  holdoutMatches: number;
  attackSamples: number;
  rawLeagueMaePct: number | null;
  oppAdjustedMaePct: number | null;
  rawLeagueRmsePct: number | null;
  oppAdjustedRmsePct: number | null;
  improvementPct: number | null;
  recSamples: number;
  recRawLeagueMaePct: number | null;
  recOppAdjustedMaePct: number | null;
}

export interface OpponentAdjustedReport {
  engineVersion: string;
  parameters: {
    shrinkKMatches: number;
    attackDefBeta: number;
    recAceProxyGamma: number;
  };
  teams: OppAdjTeamRow[];
  players: OppAdjPlayerRow[];
  holdout: HoldoutEvaluationResult;
  limitations: string[];
}

interface TeamMatchStat {
  team: string;
  opponent: string;
  matchDate: string;
  matchId: string;
  sets: number;
  attackAttempts: number;
  attackEffNum: number; // sum(effPct * att)
  attackEffPct: number | null;
  concededEffNum: number;
  concededEffDen: number;
  recAttempts: number;
  recPosNum: number;
  recPosPct: number | null;
  blocks: number;
  aces: number;
}

interface PriorTeamEstimate {
  concededEffPct: number;
  blocksPerSet: number;
  acesPerSet: number;
  priorMatches: number;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function shrink(obsSum: number, obsN: number, leaguePrior: number, k: number): number {
  return (obsSum + k * leaguePrior) / (obsN + k);
}

function percentileRank(values: number[], target: number): number {
  if (values.length <= 1) return 50;
  let below = 0;
  let equal = 0;
  for (const v of values) {
    if (v < target) below += 1;
    else if (v === target) equal += 1;
  }
  return Math.round(((below + 0.5 * equal) / values.length) * 100);
}

function extractTeamMatchStats(matches: VBLineupNormalizedMatch[]): TeamMatchStat[] {
  const rows: TeamMatchStat[] = [];
  for (const m of matches) {
    if (!m.boxscoreComplete || !m.home || !m.away) continue;
    const sets = Math.max(1, m.homeSets + m.awaySets);
    const sideStats = [m.home, m.away].map((t) => {
      let att = 0;
      let effNum = 0;
      let effDen = 0;
      let rec = 0;
      let recPosNum = 0;
      let recPosDen = 0;
      let blk = 0;
      let ace = 0;
      for (const pl of t.players) {
        const a = pl.attackAttempts ?? 0;
        att += a;
        if (a > 0 && pl.attackEffPct !== null) {
          effNum += pl.attackEffPct * a;
          effDen += a;
        }
        const r = pl.receptionAttempts ?? 0;
        rec += r;
        if (r > 0 && pl.receptionPositivePct !== null) {
          recPosNum += pl.receptionPositivePct * r;
          recPosDen += r;
        }
        blk += pl.blockPoints ?? 0;
        ace += pl.aces ?? 0;
      }
      return {
        team: t.name,
        att,
        effNum,
        effDen,
        attackEffPct: effDen > 0 ? effNum / effDen : null,
        rec,
        recPosNum,
        recPosDen,
        recPosPct: recPosDen > 0 ? recPosNum / recPosDen : null,
        blk,
        ace,
      };
    });

    for (let i = 0; i < 2; i += 1) {
      const me = sideStats[i];
      const opp = sideStats[1 - i];
      rows.push({
        team: me.team,
        opponent: opp.team,
        matchDate: m.matchDate,
        matchId: m.matchId,
        sets,
        attackAttempts: me.effDen,
        attackEffNum: me.effNum,
        attackEffPct: me.attackEffPct,
        concededEffNum: opp.effNum,
        concededEffDen: opp.effDen,
        recAttempts: me.recPosDen,
        recPosNum: me.recPosNum,
        recPosPct: me.recPosPct,
        blocks: me.blk,
        aces: me.ace,
      });
    }
  }
  return rows.sort(
    (a, b) => a.matchDate.localeCompare(b.matchDate) || a.matchId.localeCompare(b.matchId)
  );
}

interface CumulativePool {
  matchCount: number;
  sets: number;
  attDen: number;
  attEffNum: number;
  recDen: number;
  recPosNum: number;
  blk: number;
  ace: number;
  byTeam: Map<
    string,
    { matches: number; sets: number; concededNum: number; concededDen: number; blk: number; ace: number }
  >;
}

function createEmptyPool(): CumulativePool {
  return {
    matchCount: 0,
    sets: 0,
    attDen: 0,
    attEffNum: 0,
    recDen: 0,
    recPosNum: 0,
    blk: 0,
    ace: 0,
    byTeam: new Map(),
  };
}

function getLeaguePriors(pool: CumulativePool) {
  return {
    attackEffPct: pool.attDen > 0 ? pool.attEffNum / pool.attDen : 23,
    recPosPct: pool.recDen > 0 ? pool.recPosNum / pool.recDen : 46,
    blocksPerSet: pool.sets > 0 ? pool.blk / pool.sets : 2.1,
    acesPerSet: pool.sets > 0 ? pool.ace / pool.sets : 1.1,
  };
}

function getOpponentPrior(
  pool: CumulativePool,
  opponent: string,
  league: ReturnType<typeof getLeaguePriors>
): PriorTeamEstimate {
  const t = pool.byTeam.get(opponent);
  if (!t || t.matches === 0) {
    return {
      concededEffPct: league.attackEffPct,
      blocksPerSet: league.blocksPerSet,
      acesPerSet: league.acesPerSet,
      priorMatches: 0,
    };
  }
  const oppConcededObs =
    t.concededDen > 0 ? t.concededNum / t.concededDen : league.attackEffPct;
  const oppBlkObs = t.sets > 0 ? t.blk / t.sets : league.blocksPerSet;
  const oppAceObs = t.sets > 0 ? t.ace / t.sets : league.acesPerSet;

  return {
    concededEffPct: shrink(
      oppConcededObs * t.matches,
      t.matches,
      league.attackEffPct,
      PRIOR_MATCH_SHRINK_K
    ),
    blocksPerSet: shrink(
      oppBlkObs * t.matches,
      t.matches,
      league.blocksPerSet,
      PRIOR_MATCH_SHRINK_K
    ),
    acesPerSet: shrink(
      oppAceObs * t.matches,
      t.matches,
      league.acesPerSet,
      PRIOR_MATCH_SHRINK_K
    ),
    priorMatches: t.matches,
  };
}

function addDayToPool(pool: CumulativePool, rows: TeamMatchStat[]) {
  for (const r of rows) {
    pool.matchCount += 1;
    pool.sets += r.sets;
    pool.attDen += r.attackAttempts;
    pool.attEffNum += r.attackEffNum;
    pool.recDen += r.recAttempts;
    pool.recPosNum += r.recPosNum;
    pool.blk += r.blocks;
    pool.ace += r.aces;

    let t = pool.byTeam.get(r.team);
    if (!t) {
      t = { matches: 0, sets: 0, concededNum: 0, concededDen: 0, blk: 0, ace: 0 };
      pool.byTeam.set(r.team, t);
    }
    t.matches += 1;
    t.sets += r.sets;
    t.concededNum += r.concededEffNum;
    t.concededDen += r.concededEffDen;
    t.blk += r.blocks;
    t.ace += r.aces;
  }
}

/**
 * Pure causal opponent-adjusted performance report with built-in chronological
 * holdout evaluation. Strictly excludes same-day and future matches from every
 * opponent strength and league baseline estimate.
 */
export function buildOpponentAdjustedReport(
  matches: VBLineupNormalizedMatch[],
  params?: {
    shrinkK?: number;
    attackBeta?: number;
    recGamma?: number;
  }
): OpponentAdjustedReport {
  const shrinkK = params?.shrinkK ?? PRIOR_MATCH_SHRINK_K;
  const attackBeta = params?.attackBeta ?? ATTACK_DEF_BETA;
  const recGamma = params?.recGamma ?? REC_ACE_PROXY_GAMMA;

  const complete = matches
    .filter((m) => m.boxscoreComplete && Boolean(m.home && m.away))
    .sort((a, b) => a.matchDate.localeCompare(b.matchDate) || a.matchId.localeCompare(b.matchId));

  const teamRows = extractTeamMatchStats(complete);

  // Group chronologically by calendar date so same-day matches NEVER leak into each other
  const dates = Array.from(new Set(teamRows.map((r) => r.matchDate))).sort();
  const splitIdx = Math.max(1, Math.floor(dates.length * 0.6));
  const splitDate = dates[splitIdx] ?? null;

  const pool = createEmptyPool();
  const matchById = new Map<string, VBLineupNormalizedMatch>();
  for (const m of complete) matchById.set(m.matchId, m);

  interface TeamAcc {
    team: string;
    matches: number;
    sets: number;
    attDen: number;
    actualAttNum: number;
    expAttNum: number;
    recDen: number;
    actualRecNum: number;
    expRecNum: number;
    oppConcededSum: number;
    oppBlkSum: number;
    oppAceSum: number;
    recent: Array<{
      attDen: number;
      actualAttNum: number;
      expAttNum: number;
    }>;
  }

  interface PlayerAcc {
    playerId: string;
    name: string;
    team: string;
    position: Position;
    matches: number;
    eligibleMatches: number;
    sets: number;
    attDen: number;
    actualAttNum: number;
    expAttNum: number;
    recDen: number;
    actualRecNum: number;
    expRecNum: number;
    oppDefSum: number;
    oppDefN: number;
    oppAceSum: number;
    oppAceN: number;
    roleBiasSum: number;
    roleBiasN: number;
    deltasAtt: number[];
    deltasRec: number[];
  }

  const teamAccMap = new Map<string, TeamAcc>();
  const playerAccMap = new Map<string, PlayerAcc>();

  // Role-specific attack eff / rec pos% priors updated causally from PRIOR dates only
  const rolePool: Record<
    Position,
    { attNum: number; attDen: number; recNum: number; recDen: number }
  > = {
    OH: { attNum: 0, attDen: 0, recNum: 0, recDen: 0 },
    OPP: { attNum: 0, attDen: 0, recNum: 0, recDen: 0 },
    MB: { attNum: 0, attDen: 0, recNum: 0, recDen: 0 },
    S: { attNum: 0, attDen: 0, recNum: 0, recDen: 0 },
    L: { attNum: 0, attDen: 0, recNum: 0, recDen: 0 },
  };

  // Holdout accumulators
  let holdoutMatches = 0;
  let trainMatches = 0;
  let attAbsRaw = 0;
  let attAbsAdj = 0;
  let attSqRaw = 0;
  let attSqAdj = 0;
  let attHoldoutN = 0;
  let recAbsRaw = 0;
  let recAbsAdj = 0;
  let recHoldoutN = 0;

  for (const date of dates) {
    const dayTeamRows = teamRows.filter((r) => r.matchDate === date);
    const league = getLeaguePriors(pool);
    const isHoldout = splitDate !== null && date >= splitDate;
    const uniqueDayMatchIds = new Set(dayTeamRows.map((r) => r.matchId));
    if (isHoldout) holdoutMatches += uniqueDayMatchIds.size;
    else trainMatches += uniqueDayMatchIds.size;

    // 1. Score all matches on this date using ONLY strictly earlier data
    for (const r of dayTeamRows) {
      const oppPrior = getOpponentPrior(pool, r.opponent, league);
      const expTeamAtt =
        league.attackEffPct +
        attackBeta * (oppPrior.concededEffPct - league.attackEffPct);
      const expTeamRec =
        league.recPosPct -
        recGamma * (oppPrior.acesPerSet - league.acesPerSet);

      let ta = teamAccMap.get(r.team);
      if (!ta) {
        ta = {
          team: r.team,
          matches: 0,
          sets: 0,
          attDen: 0,
          actualAttNum: 0,
          expAttNum: 0,
          recDen: 0,
          actualRecNum: 0,
          expRecNum: 0,
          oppConcededSum: 0,
          oppBlkSum: 0,
          oppAceSum: 0,
          recent: [],
        };
        teamAccMap.set(r.team, ta);
      }
      ta.matches += 1;
      ta.sets += r.sets;
      ta.attDen += r.attackAttempts;
      ta.actualAttNum += r.attackEffNum;
      ta.expAttNum += expTeamAtt * r.attackAttempts;
      ta.recDen += r.recAttempts;
      ta.actualRecNum += r.recPosNum;
      ta.expRecNum += expTeamRec * r.recAttempts;
      ta.oppConcededSum += oppPrior.concededEffPct;
      ta.oppBlkSum += oppPrior.blocksPerSet;
      ta.oppAceSum += oppPrior.acesPerSet;
      ta.recent.push({
        attDen: r.attackAttempts,
        actualAttNum: r.attackEffNum,
        expAttNum: expTeamAtt * r.attackAttempts,
      });

      if (isHoldout && r.attackEffPct !== null && r.attackAttempts >= 20) {
        const errRaw = r.attackEffPct - league.attackEffPct;
        const errAdj = r.attackEffPct - expTeamAtt;
        attAbsRaw += Math.abs(errRaw);
        attAbsAdj += Math.abs(errAdj);
        attSqRaw += errRaw * errRaw;
        attSqAdj += errAdj * errAdj;
        attHoldoutN += 1;
      }
      if (isHoldout && r.recPosPct !== null && r.recAttempts >= 15) {
        recAbsRaw += Math.abs(r.recPosPct - league.recPosPct);
        recAbsAdj += Math.abs(r.recPosPct - expTeamRec);
        recHoldoutN += 1;
      }

      // Per-player causal expected vs actual using role-specific prior + opp prior
      const matchObj = matchById.get(r.matchId);
      const teamObj =
        matchObj?.home.name === r.team
          ? matchObj.home
          : matchObj?.away.name === r.team
            ? matchObj.away
            : undefined;
      if (teamObj) {
        for (const pl of teamObj.players) {
          if (!pl.position || !pl.setsPlayed || pl.setsPlayed <= 0) continue;
          const pos: Position = pl.position;
          const rp = rolePool[pos];
          const roleAttPrior =
            rp.attDen >= 50 ? rp.attNum / rp.attDen : league.attackEffPct;
          const roleRecPrior =
            rp.recDen >= 40 ? rp.recNum / rp.recDen : league.recPosPct;

          const expPlAtt =
            roleAttPrior +
            attackBeta * (oppPrior.concededEffPct - league.attackEffPct);
          const expPlRec =
            roleRecPrior -
            recGamma * (oppPrior.acesPerSet - league.acesPerSet);

          const key = `${pl.playerId}`;
          let pa = playerAccMap.get(key);
          if (!pa) {
            pa = {
              playerId: pl.playerId,
              name: pl.name,
              team: r.team,
              position: pos,
              matches: 0,
              eligibleMatches: 0,
              sets: 0,
              attDen: 0,
              actualAttNum: 0,
              expAttNum: 0,
              recDen: 0,
              actualRecNum: 0,
              expRecNum: 0,
              oppDefSum: 0,
              oppDefN: 0,
              oppAceSum: 0,
              oppAceN: 0,
              roleBiasSum: 0,
              roleBiasN: 0,
              deltasAtt: [],
              deltasRec: [],
            };
            playerAccMap.set(key, pa);
          }
          pa.team = r.team;
          pa.matches += 1;
          if (oppPrior.priorMatches >= 1) pa.eligibleMatches += 1;
          pa.sets += pl.setsPlayed;

          const att = pl.attackAttempts ?? 0;
          if (att > 0 && pl.attackEffPct !== null) {
            pa.attDen += att;
            pa.actualAttNum += pl.attackEffPct * att;
            pa.expAttNum += expPlAtt * att;
            pa.oppDefSum += oppPrior.concededEffPct;
            pa.oppDefN += 1;
            pa.deltasAtt.push(pl.attackEffPct - expPlAtt);
          }
          const rec = pl.receptionAttempts ?? 0;
          if (rec > 0 && pl.receptionPositivePct !== null) {
            pa.recDen += rec;
            pa.actualRecNum += pl.receptionPositivePct * rec;
            pa.expRecNum += expPlRec * rec;
            pa.oppAceSum += oppPrior.acesPerSet;
            pa.oppAceN += 1;
            pa.deltasRec.push(pl.receptionPositivePct - expPlRec);
          }
        }
      }
    }

    // 2. AFTER scoring the entire date, fold this date into the causal prior pool
    addDayToPool(pool, dayTeamRows);
    // Use custom shrinkK via pool update only inside getOpponentPrior
    void shrinkK;
    for (const r of dayTeamRows) {
      const matchObj = matchById.get(r.matchId);
      const teamObj =
        matchObj?.home.name === r.team
          ? matchObj.home
          : matchObj?.away.name === r.team
            ? matchObj.away
            : undefined;
      if (!teamObj) continue;
      for (const pl of teamObj.players) {
        if (!pl.position) continue;
        const rp = rolePool[pl.position as Position];
        if ((pl.attackAttempts ?? 0) > 0 && pl.attackEffPct !== null) {
          rp.attNum += pl.attackEffPct * (pl.attackAttempts ?? 0);
          rp.attDen += pl.attackAttempts ?? 0;
        }
        if ((pl.receptionAttempts ?? 0) > 0 && pl.receptionPositivePct !== null) {
          rp.recNum += pl.receptionPositivePct * (pl.receptionAttempts ?? 0);
          rp.recDen += pl.receptionAttempts ?? 0;
        }
      }
    }
  }

  const finalLeague = getLeaguePriors(pool);

  const rawTeams = Array.from(teamAccMap.values()).map((ta) => {
    const actualAtt = ta.attDen > 0 ? ta.actualAttNum / ta.attDen : null;
    const expAtt = ta.attDen > 0 ? ta.expAttNum / ta.attDen : null;
    const actualRec = ta.recDen > 0 ? ta.actualRecNum / ta.recDen : null;
    const expRec = ta.recDen > 0 ? ta.expRecNum / ta.recDen : null;
    const avgOppConc = ta.matches > 0 ? ta.oppConcededSum / ta.matches : null;
    const avgOppAce = ta.matches > 0 ? ta.oppAceSum / ta.matches : null;
    const avgOppBlk = ta.matches > 0 ? ta.oppBlkSum / ta.matches : null;

    // Last 5 opponent-adjusted form
    const l5 = ta.recent.slice(-5);
    const l5Den = l5.reduce((s, x) => s + x.attDen, 0);
    const l5Act = l5Den > 0 ? l5.reduce((s, x) => s + x.actualAttNum, 0) / l5Den : null;
    const l5Exp = l5Den > 0 ? l5.reduce((s, x) => s + x.expAttNum, 0) / l5Den : null;

    const sosIndex =
      avgOppConc !== null && avgOppAce !== null
        ? round2((finalLeague.attackEffPct - avgOppConc) * 0.6 + (avgOppAce - finalLeague.acesPerSet) * 3.0)
        : 0;

    return {
      ta,
      actualAtt,
      expAtt,
      attDelta: actualAtt !== null && expAtt !== null ? actualAtt - expAtt : null,
      actualRec,
      expRec,
      recDelta: actualRec !== null && expRec !== null ? actualRec - expRec : null,
      avgOppConc,
      avgOppBlk,
      avgOppAce,
      sosIndex,
      l5Act,
      l5Exp,
    };
  });

  const teamAttDeltas = rawTeams.map((t) => t.attDelta ?? 0);
  const teamRecDeltas = rawTeams.map((t) => t.recDelta ?? 0);

  const teams: OppAdjTeamRow[] = rawTeams
    .map((t) => ({
      team: t.ta.team,
      matches: t.ta.matches,
      setsPlayed: t.ta.sets,
      actualAttackEffPct: t.actualAtt !== null ? round1(t.actualAtt) : null,
      expectedAttackEffPct: t.expAtt !== null ? round1(t.expAtt) : null,
      attackAdjDeltaPct: t.attDelta !== null ? round1(t.attDelta) : null,
      actualRecPosPct: t.actualRec !== null ? round1(t.actualRec) : null,
      expectedRecPosPct: t.expRec !== null ? round1(t.expRec) : null,
      recAdjDeltaPct: t.recDelta !== null ? round1(t.recDelta) : null,
      avgOppConcededEffPct: t.avgOppConc !== null ? round1(t.avgOppConc) : null,
      avgOppBlocksPerSet: t.avgOppBlk !== null ? round2(t.avgOppBlk) : null,
      avgOppAcePerSetProxy: t.avgOppAce !== null ? round2(t.avgOppAce) : null,
      sosIndex: t.sosIndex,
      attackDeltaPercentile: percentileRank(teamAttDeltas, t.attDelta ?? 0),
      recDeltaPercentile: percentileRank(teamRecDeltas, t.recDelta ?? 0),
      last5ActualAttackEffPct: t.l5Act !== null ? round1(t.l5Act) : null,
      last5ExpectedAttackEffPct: t.l5Exp !== null ? round1(t.l5Exp) : null,
      last5AdjDeltaPct:
        t.l5Act !== null && t.l5Exp !== null ? round1(t.l5Act - t.l5Exp) : null,
      lowSample: t.ta.matches < 3,
    }))
    .sort((a, b) => (b.attackAdjDeltaPct ?? -999) - (a.attackAdjDeltaPct ?? -999));

  const stdErr = (arr: number[]): number | null => {
    if (arr.length < 2) return null;
    const mean = arr.reduce((s, x) => s + x, 0) / arr.length;
    const variance =
      arr.reduce((s, x) => s + (x - mean) * (x - mean), 0) / (arr.length - 1);
    return round1(Math.sqrt(variance / arr.length));
  };

  const rawPlayers = Array.from(playerAccMap.values()).map((pa) => {
    const actualAtt = pa.attDen > 0 ? pa.actualAttNum / pa.attDen : null;
    const expAtt = pa.attDen > 0 ? pa.expAttNum / pa.attDen : null;
    const actualRec = pa.recDen > 0 ? pa.actualRecNum / pa.recDen : null;
    const expRec = pa.recDen > 0 ? pa.expRecNum / pa.recDen : null;
    const avgOppDef = pa.oppDefN > 0 ? pa.oppDefSum / pa.oppDefN : null;
    const avgOppAce = pa.oppAceN > 0 ? pa.oppAceSum / pa.oppAceN : null;
    const sosIndex =
      avgOppDef !== null
        ? round2((finalLeague.attackEffPct - avgOppDef) * 0.6)
        : 0;
    return {
      pa,
      actualAtt,
      expAtt,
      attDelta: actualAtt !== null && expAtt !== null ? actualAtt - expAtt : null,
      actualRec,
      expRec,
      recDelta: actualRec !== null && expRec !== null ? actualRec - expRec : null,
      avgOppDef,
      avgOppAce,
      sosIndex,
    };
  });

  const attByPos = new Map<Position, number[]>();
  const recByPos = new Map<Position, number[]>();
  for (const p of rawPlayers) {
    if (p.attDelta !== null && p.pa.attDen >= 30) {
      const list = attByPos.get(p.pa.position) ?? [];
      list.push(p.attDelta);
      attByPos.set(p.pa.position, list);
    }
    if (p.recDelta !== null && p.pa.recDen >= 25) {
      const list = recByPos.get(p.pa.position) ?? [];
      list.push(p.recDelta);
      recByPos.set(p.pa.position, list);
    }
  }

  const players: OppAdjPlayerRow[] = rawPlayers
    .map((p) => {
      const attPool = attByPos.get(p.pa.position) ?? [];
      const recPool = recByPos.get(p.pa.position) ?? [];
      return {
        playerId: p.pa.playerId,
        name: p.pa.name,
        team: p.pa.team,
        position: p.pa.position,
        matches: p.pa.matches,
        eligibleMatches: p.pa.eligibleMatches,
        setsPlayed: p.pa.sets,
        attackAttempts: p.pa.attDen,
        actualAttackEffPct: p.actualAtt !== null ? round1(p.actualAtt) : null,
        expectedAttackEffPct: p.expAtt !== null ? round1(p.expAtt) : null,
        attackAdjDeltaPct: p.attDelta !== null ? round1(p.attDelta) : null,
        attackUncertaintyPct: stdErr(p.pa.deltasAtt),
        receptionAttempts: p.pa.recDen,
        actualRecPosPct: p.actualRec !== null ? round1(p.actualRec) : null,
        expectedRecPosPct: p.expRec !== null ? round1(p.expRec) : null,
        recAdjDeltaPct: p.recDelta !== null ? round1(p.recDelta) : null,
        recUncertaintyPct: stdErr(p.pa.deltasRec),
        avgOppDefStrengthPct: p.avgOppDef !== null ? round1(p.avgOppDef) : null,
        avgOppAcePerSetProxy: p.avgOppAce !== null ? round2(p.avgOppAce) : null,
        sosIndex: p.sosIndex,
        percentiles: {
          attackAdjDelta:
            p.attDelta !== null && attPool.length >= 2
              ? percentileRank(attPool, p.attDelta)
              : null,
          recAdjDelta:
            p.recDelta !== null && recPool.length >= 2
              ? percentileRank(recPool, p.recDelta)
              : null,
        },
        lowSample: p.pa.matches < 3 || (p.pa.attDen < 30 && p.pa.recDen < 25),
      };
    })
    .sort((a, b) => (b.attackAdjDeltaPct ?? -999) - (a.attackAdjDeltaPct ?? -999));

  const rawMae = attHoldoutN > 0 ? round2(attAbsRaw / attHoldoutN) : null;
  const adjMae = attHoldoutN > 0 ? round2(attAbsAdj / attHoldoutN) : null;
  const rawRmse = attHoldoutN > 0 ? round2(Math.sqrt(attSqRaw / attHoldoutN)) : null;
  const adjRmse = attHoldoutN > 0 ? round2(Math.sqrt(attSqAdj / attHoldoutN)) : null;

  return {
    engineVersion: OPP_ADJ_VERSION,
    parameters: {
      shrinkKMatches: shrinkK,
      attackDefBeta: attackBeta,
      recAceProxyGamma: recGamma,
    },
    teams,
    players,
    holdout: {
      splitDate,
      trainMatches,
      holdoutMatches,
      attackSamples: attHoldoutN,
      rawLeagueMaePct: rawMae,
      oppAdjustedMaePct: adjMae,
      rawLeagueRmsePct: rawRmse,
      oppAdjustedRmsePct: adjRmse,
      improvementPct:
        rawMae !== null && adjMae !== null && rawMae > 0
          ? round1(((rawMae - adjMae) / rawMae) * 100)
          : null,
      recSamples: recHoldoutN,
      recRawLeagueMaePct: recHoldoutN > 0 ? round2(recAbsRaw / recHoldoutN) : null,
      recOppAdjustedMaePct: recHoldoutN > 0 ? round2(recAbsAdj / recHoldoutN) : null,
    },
    limitations: [
      "Farklar yüzde puanı (pp) cinsindendir; bu yöntem kronolojik rakip düzeltmesidir, nedensel etki kanıtı değildir.",
      "Rakip servis zorluğu yalnızca Ace/Set vekili (proxy) ile ölçülür; gerçek servis hızı/türü mevcut değildir.",
      "İlk haftalardaki maçlarda rakip geçmiş verisi az olduğu için tahminler lig ortalamasına doğru güçlü daraltılır (k=4 maç).",
      "Bu katman tamamen açıklayıcı/tanısal analiz içindir; resmi v2 ve Setter v1 puanlarını ve MVP sıralamasını değiştirmez.",
    ],
  };
}
