import { Position } from "./types";
import {
  VBLineupNormalizedMatch,
  VBLineupNormalizedPlayer,
} from "./vblineup-adapter";

export const RALLY_UNAVAILABLE_METRICS = [
  {
    key: "side_out_pct",
    label: "Side-Out %",
    reason:
      "Tam ralli bazlı (serve/receive geçiş) veri gerektirir; box-score toplamlarından türetilemez.",
  },
  {
    key: "break_point_pct",
    label: "Break-Point %",
    reason:
      "Kendi servisimizde kazanılan sayıların paydası (servis ralli sayısı) VBLineup box-score'unda yok.",
  },
  {
    key: "front_back_row_attack",
    label: "Ön / Arka Hat Hücumu",
    reason:
      "Hücum bölgesi (zone/pipe) verisi mevcut değildir; seçili aksiyonlardan oran üretilmez.",
  },
  {
    key: "rotation_splits",
    label: "Rotasyon Bazlı (R1–R6) Dağılım",
    reason:
      "Başlangıç rotasyonu ve sayı anı diziliş verisi mevcut box-score'larda yer almaz.",
  },
] as const;

export interface PositionAttackShare {
  position: Position;
  attempts: number;
  kills: number;
  attemptSharePct: number;
  killSharePct: number;
  attackEffPct: number | null;
  attackKillPct: number | null;
  blocksPerSet: number;
  acesPerSet: number;
  digsPerSet: number;
}

export interface TacticalFormPoint {
  matchId: string;
  matchDate: string;
  week: number | null;
  opponent: string;
  result: "W" | "L";
  score: string;
  attackEffPct: number | null;
  receptionPosPct: number | null;
  blocksPerSet: number;
  acesPerSet: number;
  digsPerSet: number;
}

export interface TacticalTeamProfile {
  team: string;
  matches: number;
  setsPlayed: number;
  attackAttempts: number;
  attackKills: number;
  attackAttemptsPerSet: number;
  attackEffPct: number | null;
  attackKillPct: number | null;
  receptionAttempts: number;
  receptionAttemptsPerSet: number;
  receptionPosPct: number | null;
  receptionPerfPct: number | null;
  blocksPerSet: number;
  acesPerSet: number;
  digsPerSet: number;
  positionDistribution: Record<Position, PositionAttackShare>;
  percentiles: {
    attackEffPct: number;
    receptionPosPct: number;
    blocksPerSet: number;
    acesPerSet: number;
    digsPerSet: number;
  };
  strengths: string[];
  weaknesses: string[];
  formTrend: TacticalFormPoint[];
}

export interface TacticalLeagueBenchmarks {
  teamCount: number;
  matchCount: number;
  attackEffPct: number;
  attackKillPct: number;
  attackAttemptsPerSet: number;
  receptionPosPct: number;
  receptionPerfPct: number;
  blocksPerSet: number;
  acesPerSet: number;
  digsPerSet: number;
  positionSharePct: Record<Position, number>;
  positionAttackEffPct: Record<Position, number | null>;
}

export interface TacticalAnalyticsReport {
  teams: TacticalTeamProfile[];
  league: TacticalLeagueBenchmarks;
  unavailableMetrics: typeof RALLY_UNAVAILABLE_METRICS;
}

const POSITIONS: Position[] = ["OH", "OPP", "MB", "S", "L"];

function weightedPct(num: number, den: number): number | null {
  return den > 0 ? Math.round((num / den) * 1000) / 10 : null;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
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

interface TeamAcc {
  team: string;
  matches: number;
  setsPlayed: number;
  attSum: number;
  killSum: number;
  effWeightedNum: number;
  effWeightedDen: number;
  recSum: number;
  recPosNum: number;
  recPosDen: number;
  recPerfNum: number;
  recPerfDen: number;
  blkSum: number;
  aceSum: number;
  digSum: number;
  pos: Record<
    Position,
    {
      att: number;
      kills: number;
      effNum: number;
      effDen: number;
      blk: number;
      ace: number;
      dig: number;
    }
  >;
  form: TacticalFormPoint[];
}

function emptyPosAcc() {
  return { att: 0, kills: 0, effNum: 0, effDen: 0, blk: 0, ace: 0, dig: 0 };
}

function getOrCreateAcc(map: Map<string, TeamAcc>, team: string): TeamAcc {
  let acc = map.get(team);
  if (!acc) {
    acc = {
      team,
      matches: 0,
      setsPlayed: 0,
      attSum: 0,
      killSum: 0,
      effWeightedNum: 0,
      effWeightedDen: 0,
      recSum: 0,
      recPosNum: 0,
      recPosDen: 0,
      recPerfNum: 0,
      recPerfDen: 0,
      blkSum: 0,
      aceSum: 0,
      digSum: 0,
      pos: {
        OH: emptyPosAcc(),
        OPP: emptyPosAcc(),
        MB: emptyPosAcc(),
        S: emptyPosAcc(),
        L: emptyPosAcc(),
      },
      form: [],
    };
    map.set(team, acc);
  }
  return acc;
}

function accumulatePlayer(
  acc: TeamAcc,
  pl: VBLineupNormalizedPlayer
): {
  att: number;
  effNum: number;
  effDen: number;
  rec: number;
  recPosNum: number;
  recPosDen: number;
  blk: number;
  ace: number;
  dig: number;
} {
  const att = pl.attackAttempts ?? 0;
  const kills = pl.attackKills ?? 0;
  const effNum =
    att > 0 && pl.attackEffPct !== null ? pl.attackEffPct * att : 0;
  const effDen = att > 0 && pl.attackEffPct !== null ? att : 0;
  const rec = pl.receptionAttempts ?? 0;
  const recPosNum =
    rec > 0 && pl.receptionPositivePct !== null
      ? pl.receptionPositivePct * rec
      : 0;
  const recPosDen = rec > 0 && pl.receptionPositivePct !== null ? rec : 0;
  const recPerfNum =
    rec > 0 && pl.receptionPerfectPct !== null
      ? pl.receptionPerfectPct * rec
      : 0;
  const recPerfDen = rec > 0 && pl.receptionPerfectPct !== null ? rec : 0;
  const blk = pl.blockPoints ?? 0;
  const ace = pl.aces ?? 0;
  const dig = pl.digs ?? 0;

  acc.attSum += att;
  acc.killSum += kills;
  acc.effWeightedNum += effNum;
  acc.effWeightedDen += effDen;
  acc.recSum += rec;
  acc.recPosNum += recPosNum;
  acc.recPosDen += recPosDen;
  acc.recPerfNum += recPerfNum;
  acc.recPerfDen += recPerfDen;
  acc.blkSum += blk;
  acc.aceSum += ace;
  acc.digSum += dig;

  if (pl.position && POSITIONS.includes(pl.position)) {
    const p = acc.pos[pl.position];
    p.att += att;
    p.kills += kills;
    p.effNum += effNum;
    p.effDen += effDen;
    p.blk += blk;
    p.ace += ace;
    p.dig += dig;
  }

  return { att, effNum, effDen, rec, recPosNum, recPosDen, blk, ace, dig };
}

/**
 * Pure tactical analytics builder from verified VBLineup box-score fields.
 * Never fabricates rally-level metrics (side-out, break-point, rotations).
 */
export function buildTacticalAnalytics(
  matches: VBLineupNormalizedMatch[]
): TacticalAnalyticsReport {
  const complete = matches
    .filter((m) => m.boxscoreComplete && Boolean(m.home && m.away))
    .sort((a, b) => a.matchDate.localeCompare(b.matchDate) || a.matchId.localeCompare(b.matchId));

  const teamMap = new Map<string, TeamAcc>();
  let totalSetsLeague = 0;
  let totalAttLeague = 0;
  let totalKillLeague = 0;
  let totalEffNumLeague = 0;
  let totalEffDenLeague = 0;
  let totalRecPosNumLeague = 0;
  let totalRecPosDenLeague = 0;
  let totalRecPerfNumLeague = 0;
  let totalRecPerfDenLeague = 0;
  let totalBlkLeague = 0;
  let totalAceLeague = 0;
  let totalDigLeague = 0;

  const leaguePos: Record<Position, { att: number; effNum: number; effDen: number }> = {
    OH: { att: 0, effNum: 0, effDen: 0 },
    OPP: { att: 0, effNum: 0, effDen: 0 },
    MB: { att: 0, effNum: 0, effDen: 0 },
    S: { att: 0, effNum: 0, effDen: 0 },
    L: { att: 0, effNum: 0, effDen: 0 },
  };

  for (const m of complete) {
    const setsInMatch = Math.max(1, m.homeSets + m.awaySets);
    const sides: Array<{
      teamObj: VBLineupNormalizedMatch["home"];
      oppName: string;
      won: boolean;
      score: string;
    }> = [
      {
        teamObj: m.home,
        oppName: m.away.name,
        won: m.homeSets > m.awaySets,
        score: `${m.homeSets}-${m.awaySets}`,
      },
      {
        teamObj: m.away,
        oppName: m.home.name,
        won: m.awaySets > m.homeSets,
        score: `${m.awaySets}-${m.homeSets}`,
      },
    ];

    for (const s of sides) {
      const acc = getOrCreateAcc(teamMap, s.teamObj.name);
      acc.matches += 1;
      acc.setsPlayed += setsInMatch;
      totalSetsLeague += setsInMatch;

      let mEffNum = 0;
      let mEffDen = 0;
      let mRecPosNum = 0;
      let mRecPosDen = 0;
      let mBlk = 0;
      let mAce = 0;
      let mDig = 0;

      for (const pl of s.teamObj.players) {
        const res = accumulatePlayer(acc, pl);
        mEffNum += res.effNum;
        mEffDen += res.effDen;
        mRecPosNum += res.recPosNum;
        mRecPosDen += res.recPosDen;
        mBlk += res.blk;
        mAce += res.ace;
        mDig += res.dig;

        totalAttLeague += res.att;
        totalKillLeague += pl.attackKills ?? 0;
        totalEffNumLeague += res.effNum;
        totalEffDenLeague += res.effDen;
        totalRecPosNumLeague += res.recPosNum;
        totalRecPosDenLeague += res.recPosDen;
        totalRecPerfNumLeague +=
          (pl.receptionAttempts ?? 0) > 0 && pl.receptionPerfectPct !== null
            ? pl.receptionPerfectPct * (pl.receptionAttempts ?? 0)
            : 0;
        totalRecPerfDenLeague +=
          (pl.receptionAttempts ?? 0) > 0 && pl.receptionPerfectPct !== null
            ? (pl.receptionAttempts ?? 0)
            : 0;
        totalBlkLeague += res.blk;
        totalAceLeague += res.ace;
        totalDigLeague += res.dig;

        if (pl.position && POSITIONS.includes(pl.position)) {
          leaguePos[pl.position].att += res.att;
          leaguePos[pl.position].effNum += res.effNum;
          leaguePos[pl.position].effDen += res.effDen;
        }
      }

      acc.form.push({
        matchId: m.matchId,
        matchDate: m.matchDate,
        week: m.week,
        opponent: s.oppName,
        result: s.won ? "W" : "L",
        score: s.score,
        attackEffPct: mEffDen > 0 ? Math.round((mEffNum / mEffDen) * 10) / 10 : null,
        receptionPosPct:
          mRecPosDen > 0 ? Math.round((mRecPosNum / mRecPosDen) * 10) / 10 : null,
        blocksPerSet: round2(mBlk / setsInMatch),
        acesPerSet: round2(mAce / setsInMatch),
        digsPerSet: round2(mDig / setsInMatch),
      });
    }
  }

  const positionSharePct: Record<Position, number> = {
    OH: totalAttLeague > 0 ? round2((leaguePos.OH.att / totalAttLeague) * 100) : 0,
    OPP: totalAttLeague > 0 ? round2((leaguePos.OPP.att / totalAttLeague) * 100) : 0,
    MB: totalAttLeague > 0 ? round2((leaguePos.MB.att / totalAttLeague) * 100) : 0,
    S: totalAttLeague > 0 ? round2((leaguePos.S.att / totalAttLeague) * 100) : 0,
    L: totalAttLeague > 0 ? round2((leaguePos.L.att / totalAttLeague) * 100) : 0,
  };

  const positionAttackEffPct: Record<Position, number | null> = {
    OH: leaguePos.OH.effDen > 0 ? Math.round((leaguePos.OH.effNum / leaguePos.OH.effDen) * 10) / 10 : null,
    OPP: leaguePos.OPP.effDen > 0 ? Math.round((leaguePos.OPP.effNum / leaguePos.OPP.effDen) * 10) / 10 : null,
    MB: leaguePos.MB.effDen > 0 ? Math.round((leaguePos.MB.effNum / leaguePos.MB.effDen) * 10) / 10 : null,
    S: leaguePos.S.effDen > 0 ? Math.round((leaguePos.S.effNum / leaguePos.S.effDen) * 10) / 10 : null,
    L: leaguePos.L.effDen > 0 ? Math.round((leaguePos.L.effNum / leaguePos.L.effDen) * 10) / 10 : null,
  };

  const league: TacticalLeagueBenchmarks = {
    teamCount: teamMap.size,
    matchCount: complete.length,
    attackEffPct:
      totalEffDenLeague > 0
        ? Math.round((totalEffNumLeague / totalEffDenLeague) * 10) / 10
        : 0,
    attackKillPct: weightedPct(totalKillLeague, totalAttLeague) ?? 0,
    attackAttemptsPerSet:
      totalSetsLeague > 0 ? round2(totalAttLeague / totalSetsLeague) : 0,
    receptionPosPct:
      totalRecPosDenLeague > 0
        ? Math.round((totalRecPosNumLeague / totalRecPosDenLeague) * 10) / 10
        : 0,
    receptionPerfPct:
      totalRecPerfDenLeague > 0
        ? Math.round((totalRecPerfNumLeague / totalRecPerfDenLeague) * 10) / 10
        : 0,
    blocksPerSet: totalSetsLeague > 0 ? round2(totalBlkLeague / totalSetsLeague) : 0,
    acesPerSet: totalSetsLeague > 0 ? round2(totalAceLeague / totalSetsLeague) : 0,
    digsPerSet: totalSetsLeague > 0 ? round2(totalDigLeague / totalSetsLeague) : 0,
    positionSharePct,
    positionAttackEffPct,
  };

  const rawTeams = Array.from(teamMap.values()).map((acc) => {
    const sets = Math.max(1, acc.setsPlayed);
    const attackEffPct =
      acc.effWeightedDen > 0
        ? Math.round((acc.effWeightedNum / acc.effWeightedDen) * 10) / 10
        : null;
    const receptionPosPct =
      acc.recPosDen > 0
        ? Math.round((acc.recPosNum / acc.recPosDen) * 10) / 10
        : null;
    const receptionPerfPct =
      acc.recPerfDen > 0
        ? Math.round((acc.recPerfNum / acc.recPerfDen) * 10) / 10
        : null;
    const blocksPerSet = round2(acc.blkSum / sets);
    const acesPerSet = round2(acc.aceSum / sets);
    const digsPerSet = round2(acc.digSum / sets);

    const posDist = {} as Record<Position, PositionAttackShare>;
    for (const pos of POSITIONS) {
      const p = acc.pos[pos];
      posDist[pos] = {
        position: pos,
        attempts: p.att,
        kills: p.kills,
        attemptSharePct: acc.attSum > 0 ? round2((p.att / acc.attSum) * 100) : 0,
        killSharePct: acc.killSum > 0 ? round2((p.kills / acc.killSum) * 100) : 0,
        attackEffPct: p.effDen > 0 ? Math.round((p.effNum / p.effDen) * 10) / 10 : null,
        attackKillPct: weightedPct(p.kills, p.att),
        blocksPerSet: round2(p.blk / sets),
        acesPerSet: round2(p.ace / sets),
        digsPerSet: round2(p.dig / sets),
      };
    }

    return {
      acc,
      attackEffPct,
      attackKillPct: weightedPct(acc.killSum, acc.attSum),
      receptionPosPct,
      receptionPerfPct,
      blocksPerSet,
      acesPerSet,
      digsPerSet,
      posDist,
    };
  });

  const attEffVals = rawTeams.map((t) => t.attackEffPct ?? league.attackEffPct);
  const recPosVals = rawTeams.map((t) => t.receptionPosPct ?? league.receptionPosPct);
  const blkVals = rawTeams.map((t) => t.blocksPerSet);
  const aceVals = rawTeams.map((t) => t.acesPerSet);
  const digVals = rawTeams.map((t) => t.digsPerSet);

  const teams: TacticalTeamProfile[] = rawTeams
    .map((t) => {
      const pct = {
        attackEffPct: percentileRank(attEffVals, t.attackEffPct ?? league.attackEffPct),
        receptionPosPct: percentileRank(
          recPosVals,
          t.receptionPosPct ?? league.receptionPosPct
        ),
        blocksPerSet: percentileRank(blkVals, t.blocksPerSet),
        acesPerSet: percentileRank(aceVals, t.acesPerSet),
        digsPerSet: percentileRank(digVals, t.digsPerSet),
      };

      const labeled: Array<{ label: string; p: number }> = [
        { label: "Hücum Verimliliği", p: pct.attackEffPct },
        { label: "Manşet Pozitif%", p: pct.receptionPosPct },
        { label: "Blok / Set", p: pct.blocksPerSet },
        { label: "Ace / Set", p: pct.acesPerSet },
        { label: "Savunma (Dig) / Set", p: pct.digsPerSet },
      ].sort((a, b) => b.p - a.p);

      return {
        team: t.acc.team,
        matches: t.acc.matches,
        setsPlayed: t.acc.setsPlayed,
        attackAttempts: t.acc.attSum,
        attackKills: t.acc.killSum,
        attackAttemptsPerSet: round2(t.acc.attSum / Math.max(1, t.acc.setsPlayed)),
        attackEffPct: t.attackEffPct,
        attackKillPct: t.attackKillPct,
        receptionAttempts: t.acc.recSum,
        receptionAttemptsPerSet: round2(t.acc.recSum / Math.max(1, t.acc.setsPlayed)),
        receptionPosPct: t.receptionPosPct,
        receptionPerfPct: t.receptionPerfPct,
        blocksPerSet: t.blocksPerSet,
        acesPerSet: t.acesPerSet,
        digsPerSet: t.digsPerSet,
        positionDistribution: t.posDist,
        percentiles: pct,
        strengths: labeled.filter((x) => x.p >= 60).slice(0, 2).map((x) => x.label),
        weaknesses: labeled
          .slice()
          .reverse()
          .filter((x) => x.p <= 40)
          .slice(0, 2)
          .map((x) => x.label),
        formTrend: t.acc.form,
      };
    })
    .sort((a, b) => (b.attackEffPct ?? -999) - (a.attackEffPct ?? -999));

  return {
    teams,
    league,
    unavailableMetrics: RALLY_UNAVAILABLE_METRICS,
  };
}
