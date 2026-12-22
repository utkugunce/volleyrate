import {
  BreakdownItem,
  PlayerRawStats,
  Position,
  PositionWeights,
  RatedPlayer,
  ScoreBreakdown,
  ScoringConfig,
  WeightProfileId,
} from "./types";
import { detectTeamPositions, isPlayerActive } from "./positions";

export const DEFAULT_WEIGHTS: PositionWeights = {
  OH: {
    attackImpact: 0.55,
    scoringVolume: 0.45,
    receptionImpact: 0.45,
    blockScore: 0.35,
    serveScore: 0.45,
    bpBalScore: 0.35,
  },
  OPP: {
    attackImpact: 0.70,
    scoringVolume: 0.55,
    blockScore: 0.40,
    serveScore: 0.45,
    bpBalScore: 0.40,
  },
  MB: {
    attackImpact: 0.50,
    scoringVolume: 0.35,
    blockScore: 0.90,
    serveScore: 0.40,
    bpBalScore: 0.35,
  },
  S: {
    teamEff: 0.09,
    teamMbEff: 0.03,
    blockScore: 0.65,
    serveScore: 0.65,
    pts: 0.45,
    assist: 0.12,
    dig: 0.15,
  },
  L: {
    receptionOnly: 1.15,
    receptionWithDig: 0.85,
    dig: 0.45,
  },
};

export const WEIGHT_PROFILES: Record<
  Exclude<WeightProfileId, "custom">,
  { label: string; description: string; slope: number; weights: PositionWeights }
> = {
  balanced: {
    label: "Dengeli (Varsayılan)",
    description: "Standart verimlilik, hacim ve etki dengesi.",
    slope: 0.45,
    weights: DEFAULT_WEIGHTS,
  },
  moneyball: {
    label: "Verimlilik Odaklı (Moneyball)",
    description: "Hücum Eff%, manşet kalitesi ve blok katkısına daha yüksek ağırlık verir.",
    slope: 0.48,
    weights: {
      OH: {
        attackImpact: 0.80,
        scoringVolume: 0.25,
        receptionImpact: 0.60,
        blockScore: 0.40,
        serveScore: 0.45,
        bpBalScore: 0.25,
      },
      OPP: {
        attackImpact: 0.95,
        scoringVolume: 0.30,
        blockScore: 0.45,
        serveScore: 0.50,
        bpBalScore: 0.25,
      },
      MB: {
        attackImpact: 0.70,
        scoringVolume: 0.20,
        blockScore: 1.05,
        serveScore: 0.40,
        bpBalScore: 0.25,
      },
      S: {
        teamEff: 0.12,
        teamMbEff: 0.05,
        blockScore: 0.65,
        serveScore: 0.65,
        pts: 0.30,
        assist: 0.14,
        dig: 0.18,
      },
      L: {
        receptionOnly: 1.25,
        receptionWithDig: 0.95,
        dig: 0.40,
      },
    },
  },
  scoring: {
    label: "Skor & BP Odaklı",
    description: "Sayı hacmi, Break Point ve servis baskısını öne çıkarır.",
    slope: 0.43,
    weights: {
      OH: {
        attackImpact: 0.40,
        scoringVolume: 0.75,
        receptionImpact: 0.30,
        blockScore: 0.30,
        serveScore: 0.60,
        bpBalScore: 0.60,
      },
      OPP: {
        attackImpact: 0.50,
        scoringVolume: 0.90,
        blockScore: 0.35,
        serveScore: 0.60,
        bpBalScore: 0.65,
      },
      MB: {
        attackImpact: 0.35,
        scoringVolume: 0.60,
        blockScore: 0.85,
        serveScore: 0.50,
        bpBalScore: 0.55,
      },
      S: {
        teamEff: 0.07,
        teamMbEff: 0.02,
        blockScore: 0.75,
        serveScore: 0.80,
        pts: 0.70,
        assist: 0.10,
        dig: 0.12,
      },
      L: {
        receptionOnly: 1.05,
        receptionWithDig: 0.75,
        dig: 0.55,
      },
    },
  },
};

export const DEFAULT_CONFIG: ScoringConfig = {
  profile: "balanced",
  slope: 0.45,
  weights: DEFAULT_WEIGHTS,
};

function shrink(rate: number, count: number, prior: number, k: number): number {
  return (rate * count + prior * k) / (count + k);
}

function normalizeBar(value: number): number {
  // Maps contribution around [-1.5, +2.5] nicely into [8, 100] for visual bar width
  const pct = 50 + value * 28;
  return Math.max(6, Math.min(100, Math.round(pct)));
}

export function rateTeam(
  players: PlayerRawStats[],
  config: ScoringConfig,
  manualPositions: Record<string, Position> = {}
): RatedPlayer[] {
  const autoPositions = detectTeamPositions(players);

  // Resolve effective positions first so team stats (teamMbAvgEff) are accurate
  const resolvedPos: Record<string, Position> = {};
  for (const p of players) {
    resolvedPos[p.id] = manualPositions[p.id] ?? autoPositions[p.id] ?? "OH";
  }

  // Team aggregates
  const teamRecSum = players.reduce((acc, p) => acc + p.recSum, 0);
  const totalSpikeSum = players.reduce((acc, p) => acc + p.spikeSum, 0);
  const totalSpikePts = players.reduce((acc, p) => acc + p.spikePts, 0);
  const totalSpikeErr = players.reduce((acc, p) => acc + p.spikeErr, 0);
  const totalSpikeBlock = players.reduce((acc, p) => acc + p.spikeBlock, 0);

  const teamSpikeEff =
    totalSpikeSum > 0
      ? ((totalSpikePts - totalSpikeErr - totalSpikeBlock) / totalSpikeSum) * 100
      : 23;

  const mbPlayers = players.filter(
    (p) => resolvedPos[p.id] === "MB" && p.spikeSum > 0
  );
  const teamMbAvgEff =
    mbPlayers.length > 0
      ? mbPlayers.reduce((acc, p) => acc + p.spikeEffPct, 0) / mbPlayers.length
      : 30;

  const w = config.weights;

  return players.map((p) => {
    const autoPosition = autoPositions[p.id] ?? "OH";
    const position = resolvedPos[p.id];
    const isManualPosition =
      manualPositions[p.id] !== undefined &&
      manualPositions[p.id] !== autoPosition;
    const active = isPlayerActive(p);

    // Effective sets and volume confidence
    let startedSets = 0;
    let subSets = 0;
    for (const marker of p.sets) {
      const m = marker.trim();
      if (/^[1-6]$/.test(m)) startedSets++;
      else if (m === "*") subSets++;
    }
    const effSets = Math.max(0.5, startedSets + subSets * 0.35);

    const totalActions =
      p.serveSum +
      p.recSum +
      p.spikeSum +
      p.blockPts +
      p.blockTouch +
      (p.dig ?? 0);
    const volumeConfidence = Math.min(1, totalActions / 12);

    // Sub-scores
    const serveScore =
      (p.ace * 1.15 - p.serveErr * 0.45) / effSets +
      (p.serveEffPct / 100) * Math.min(1, p.serveSum / 10) * 0.8;

    const blockScore = (p.blockPts * 0.85 + p.blockTouch * 0.22) / effSets;

    const bpBalScore = (p.bp / effSets) * 0.45 + (p.bal / effSets) * 0.18;

    // Attack impact & scoring volume
    const priorEff = position === "MB" ? 0.33 : 0.24;
    const priorKill = position === "MB" ? 0.48 : 0.40;
    const baselinePtsPerSet =
      position === "OPP" ? 3.5 : position === "MB" ? 1.6 : 2.8;

    const adjEff = shrink(p.spikeEffPct / 100, p.spikeSum, priorEff, 8);
    const adjKill = shrink(p.spikeKillPct / 100, p.spikeSum, priorKill, 8);
    const attackImpact =
      ((adjEff - priorEff) * 6.5 + (adjKill - priorKill) * 2.5) *
      Math.sqrt(p.spikeSum / (effSets * 5));
    const scoringVolume = (p.spikePts / effSets - baselinePtsPerSet) * 0.38;

    // Reception impact: strictly 0 when player has zero reception attempts
    let receptionImpact = 0;
    if (p.recSum > 0) {
      const adjPos = shrink(p.posPct / 100, p.recSum, 0.46, 10);
      const adjPerf = shrink(p.perfPct / 100, p.recSum, 0.20, 10);
      const errRate = p.recErr / p.recSum;
      const recVolumeShare = teamRecSum > 0 ? p.recSum / teamRecSum : 0;
      receptionImpact =
        (adjPos - 0.46) * 5.0 +
        (adjPerf - 0.20) * 3.0 -
        (errRate - 0.06) * 14.0 +
        (recVolumeShare > 0.30 ? (recVolumeShare - 0.30) * 2.0 : 0);
    }

    // Distinguish missing stats (undefined) from actual zeros (0)
    const hasAssist =
      typeof p.assist === "number" && Number.isFinite(p.assist);
    const hasDig = typeof p.dig === "number" && Number.isFinite(p.dig);

    // Position-specific raw score + breakdown contributions
    let rawScore = 0;
    let bAttack = 0;
    let bReception = 0;
    let bBlock = 0;
    let bServe = 0;
    let bImpact = 0;

    if (position === "OH") {
      bAttack =
        attackImpact * w.OH.attackImpact + scoringVolume * w.OH.scoringVolume;
      bReception = receptionImpact * w.OH.receptionImpact;
      bBlock = blockScore * w.OH.blockScore;
      bServe = serveScore * w.OH.serveScore;
      bImpact = bpBalScore * w.OH.bpBalScore;
      rawScore = bAttack + bReception + bBlock + bServe + bImpact;
    } else if (position === "OPP") {
      bAttack =
        attackImpact * w.OPP.attackImpact + scoringVolume * w.OPP.scoringVolume;
      bReception = 0;
      bBlock = blockScore * w.OPP.blockScore;
      bServe = serveScore * w.OPP.serveScore;
      bImpact = bpBalScore * w.OPP.bpBalScore;
      rawScore = bAttack + bBlock + bServe + bImpact;
    } else if (position === "MB") {
      bAttack =
        attackImpact * w.MB.attackImpact + scoringVolume * w.MB.scoringVolume;
      bReception = 0;
      bBlock = blockScore * w.MB.blockScore;
      bServe = serveScore * w.MB.serveScore;
      bImpact = bpBalScore * w.MB.bpBalScore;
      rawScore = bAttack + bBlock + bServe + bImpact;
    } else if (position === "S") {
      const teamAttackPart =
        (teamSpikeEff - 23) * w.S.teamEff +
        (teamMbAvgEff - 30) * w.S.teamMbEff;
      // Non-decreasing bonus so additional assists/digs can never reduce a setter's rating
      const assistPart = hasAssist
        ? Math.max(0, (p.assist! / effSets - 6) * w.S.assist)
        : 0;
      const digPart = hasDig
        ? Math.max(0, (p.dig! / effSets - 1.5) * w.S.dig)
        : 0;
      bAttack = teamAttackPart + (p.pts / effSets) * w.S.pts;
      bReception = digPart;
      bBlock = blockScore * w.S.blockScore;
      bServe = serveScore * w.S.serveScore;
      bImpact = assistPart;
      rawScore =
        teamAttackPart +
        bBlock +
        bServe +
        (p.pts / effSets) * w.S.pts +
        assistPart +
        digPart;
    } else {
      // Libero (L) — distinguish missing dig (undefined) from actual 0
      if (!hasDig) {
        bReception = receptionImpact * w.L.receptionOnly;
        bImpact = 0;
        rawScore = bReception;
      } else {
        bReception = receptionImpact * w.L.receptionWithDig;
        bImpact = (p.dig! / effSets - 2.2) * w.L.dig;
        rawScore = bReception + bImpact;
      }
      bAttack = 0;
      bBlock = 0;
      bServe = 0;
    }

    // Substitute volume damping
    const dampedRaw = rawScore * (0.45 + 0.55 * volumeConfidence);

    // Tanh S-curve mapping to [1, 10]
    const exactRating = Math.min(
      10,
      Math.max(1, 6.0 + 4.3 * Math.tanh(config.slope * dampedRaw))
    );
    const finalRating = Math.min(10, Math.max(1, Math.round(exactRating)));

    const items: BreakdownItem[] = [
      {
        key: "attack",
        label: position === "S" ? "Hücum/Yönetim" : "Hücum",
        value: bAttack,
        normalized: normalizeBar(bAttack),
      },
      {
        key: "reception",
        label: position === "S" ? "Defans" : "Manşet",
        value: bReception,
        normalized: normalizeBar(bReception),
      },
      {
        key: "block",
        label: "Blok",
        value: bBlock,
        normalized: normalizeBar(bBlock),
      },
      {
        key: "serve",
        label: "Servis",
        value: bServe,
        normalized: normalizeBar(bServe),
      },
      {
        key: "impact",
        label: position === "S" ? "Asist" : position === "L" ? "Defans" : "Etki",
        value: bImpact,
        normalized: normalizeBar(bImpact),
      },
    ];

    const breakdown: ScoreBreakdown = {
      attack: bAttack,
      reception: bReception,
      block: bBlock,
      serve: bServe,
      impact: bImpact,
      items,
      rawScore,
      dampedRaw,
      effSets,
      startedSets,
      subSets,
      totalActions,
      volumeConfidence,
      subScores: {
        serveScore,
        blockScore,
        bpBalScore,
        attackImpact,
        scoringVolume,
        receptionImpact,
      },
    };

    return {
      ...p,
      autoPosition,
      position,
      isManualPosition,
      isActive: active,
      exactRating,
      finalRating,
      breakdown,
    };
  });
}

export function getRatingBadgeClasses(rating: number): string {
  if (rating >= 9) {
    return "bg-emerald-500/20 text-emerald-300 border-emerald-500/40 ring-1 ring-emerald-500/20";
  }
  if (rating >= 7) {
    return "bg-cyan-500/20 text-cyan-300 border-cyan-500/40 ring-1 ring-cyan-500/20";
  }
  if (rating === 6) {
    return "bg-amber-500/20 text-amber-300 border-amber-500/40 ring-1 ring-amber-500/20";
  }
  return "bg-rose-500/15 text-rose-300 border-rose-500/35";
}

export function getPositionBadgeClasses(position: Position): string {
  switch (position) {
    case "OH":
      return "bg-sky-500/15 text-sky-300 border-sky-500/30 hover:bg-sky-500/25";
    case "OPP":
      return "bg-violet-500/15 text-violet-300 border-violet-500/30 hover:bg-violet-500/25";
    case "MB":
      return "bg-teal-500/15 text-teal-300 border-teal-500/30 hover:bg-teal-500/25";
    case "S":
      return "bg-amber-500/15 text-amber-300 border-amber-500/30 hover:bg-amber-500/25";
    case "L":
      return "bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/30 hover:bg-fuchsia-500/25";
  }
}
