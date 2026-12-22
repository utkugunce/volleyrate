import {
  buildRobustBaseline,
  computeMedian,
  SkillBaseline,
} from "./baselines-v2";
import { deriveNetAttackFromRoundedEff, mapZToRatingV2 } from "./scoring-v2";
import { Position } from "./types";
import {
  VBLineupNormalizedMatch,
  VBLineupNormalizedPlayer,
} from "./vblineup-adapter";

export const VBLINEUP_ENGINE_VERSION = "vblineup-v2.0.0-pilot" as const;

export type VBLineupSkillKey = "attack" | "reception" | "serve" | "block" | "dig";

export const VBLINEUP_ALL_SKILLS: VBLineupSkillKey[] = [
  "attack",
  "reception",
  "serve",
  "block",
  "dig",
];

/**
 * Role-specific weights using ONLY verified available VBLineup metrics.
 * - No fabricated setting/assist data, no fabricated individual error counts.
 * - Setter (`S`) coverage is explicitly incomplete (`provisional: true`,
 *   `limitedCoverage: true`) and excluded from overall MVP.
 */
export const VBLINEUP_POSITION_WEIGHTS: Record<
  Position,
  Record<VBLineupSkillKey, number>
> = {
  OH: { attack: 0.45, reception: 0.25, serve: 0.10, block: 0.08, dig: 0.12 },
  OPP: { attack: 0.60, reception: 0.00, serve: 0.15, block: 0.13, dig: 0.12 },
  MB: { attack: 0.45, reception: 0.00, serve: 0.12, block: 0.38, dig: 0.05 },
  S: { attack: 0.15, reception: 0.00, serve: 0.20, block: 0.15, dig: 0.50 },
  L: { attack: 0.00, reception: 0.60, serve: 0.00, block: 0.00, dig: 0.40 },
};

/**
 * Minimum dispersion floors for sparse count skills (aces/set, kill blocks/set)
 * so one rare event can NEVER dominate a player's z-score.
 */
export const SPARSE_SCALE_FLOORS: Record<VBLineupSkillKey, number> = {
  attack: 0.40,
  reception: 0.50,
  serve: 0.25,
  block: 0.35,
  dig: 0.40,
};

/** Hard clip per standardized skill z-score to prevent extreme rare-event domination. */
export const SKILL_Z_CLIP = 3.0;

/**
 * Effective weight multiplier for Setter (`S`) coverage accounting for missing setting/assist data.
 * Setting represents ~65% of a Setter's role in full VolleyRate v2, so VBLineup Setter coverage is 0.35.
 */
export const SETTER_OBSERVED_ROLE_COVERAGE = 0.35;

export interface VBLineupSkillBreakdown {
  key: VBLineupSkillKey;
  weight: number;
  effectiveWeight: number;
  observed: boolean;
  hasAttempts: boolean;
  neutralized: boolean;
  rawValue: number | null;
  perSet: number | null;
  zRaw: number;
  zClipped: number;
  contribution: number;
  derivation?: "exact_unique" | "interval_estimate" | "pct_estimate" | "direct" | "missing";
  uncertaintyRange?: [number, number] | null;
}

export interface VBLineupRatedPlayer {
  playerId: string;
  name: string;
  jerseyNumber: number;
  position: Position | null;
  sourcePosition: string | null;
  setsPlayed: number;
  isActive: boolean;
  engineVersion: typeof VBLINEUP_ENGINE_VERSION;
  baselineVersion: string;
  /** Fraction of role's true skill profile observable in VBLineup (0..1). */
  coverage: number;
  /** Exposure-only confidence based strictly on reported sets_played (0..1). */
  confidence: number;
  /** True for Setters (setting/assist absent) or players missing >20% of role coverage. */
  limitedCoverage: boolean;
  /** True when rating cannot compete equally in overall MVP rankings. */
  provisional: boolean;
  provisionalReasons: string[];
  rawZ: number;
  calibratedZ: number;
  exactRating: number;
  displayRating: number;
  skills: Record<VBLineupSkillKey, VBLineupSkillBreakdown>;
}

export interface VBLineupBaseline {
  baselineVersion: string;
  source: "vblineup-empirical" | "vblineup-prior";
  calibrated: boolean;
  calibrationMatches: number;
  createdAt: string;
  skills: Record<Position, Record<VBLineupSkillKey, SkillBaseline>>;
  /** Role-level composite z offset from calibration split so role median centers at 6.0 */
  roleZShift: Record<Position, number>;
  /** Role-level composite z scale from calibration split */
  roleZScale: Record<Position, number>;
}

export const VBLINEUP_FALLBACK_BASELINE: VBLineupBaseline = {
  baselineVersion: "vblineup-v2-prior-0.1.0",
  source: "vblineup-prior",
  calibrated: false,
  calibrationMatches: 0,
  createdAt: "2026-12-22",
  skills: {
    OH: {
      attack: { median: 1.33, scale: 1.37, sampleCount: 0, source: "prior" },
      reception: { median: 1.5, scale: 1.2, sampleCount: 0, source: "prior" },
      serve: { median: 0, scale: 0.25, sampleCount: 0, source: "prior" },
      block: { median: 0, scale: 0.35, sampleCount: 0, source: "prior" },
      dig: { median: 1.71, scale: 1.05, sampleCount: 0, source: "prior" },
    },
    OPP: {
      attack: { median: 1.0, scale: 1.48, sampleCount: 0, source: "prior" },
      reception: { median: 0, scale: 0.5, sampleCount: 0, source: "prior" },
      serve: { median: 0, scale: 0.25, sampleCount: 0, source: "prior" },
      block: { median: 0, scale: 0.35, sampleCount: 0, source: "prior" },
      dig: { median: 1.4, scale: 1.09, sampleCount: 0, source: "prior" },
    },
    MB: {
      attack: { median: 0.67, scale: 0.86, sampleCount: 0, source: "prior" },
      reception: { median: 0, scale: 0.5, sampleCount: 0, source: "prior" },
      serve: { median: 0, scale: 0.25, sampleCount: 0, source: "prior" },
      block: { median: 0.37, scale: 0.54, sampleCount: 0, source: "prior" },
      dig: { median: 0.5, scale: 0.4, sampleCount: 0, source: "prior" },
    },
    S: {
      attack: { median: 0.2, scale: 0.4, sampleCount: 0, source: "prior" },
      reception: { median: 0, scale: 0.5, sampleCount: 0, source: "prior" },
      serve: { median: 0, scale: 0.25, sampleCount: 0, source: "prior" },
      block: { median: 0, scale: 0.35, sampleCount: 0, source: "prior" },
      dig: { median: 1.67, scale: 1.24, sampleCount: 0, source: "prior" },
    },
    L: {
      attack: { median: 0, scale: 0.5, sampleCount: 0, source: "prior" },
      reception: { median: 2.2, scale: 1.4, sampleCount: 0, source: "prior" },
      serve: { median: 0, scale: 0.25, sampleCount: 0, source: "prior" },
      block: { median: 0, scale: 0.35, sampleCount: 0, source: "prior" },
      dig: { median: 2.5, scale: 1.33, sampleCount: 0, source: "prior" },
    },
  },
  roleZShift: { OH: 0, OPP: 0, MB: 0, S: 0, L: 0 },
  roleZScale: { OH: 1, OPP: 1, MB: 1, S: 1, L: 1 },
};

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/**
 * Extracts raw per-set skill metrics strictly from verified VBLineup fields.
 * Never fabricates missing errors or assists.
 */
export function extractVBLineupSkillValues(p: VBLineupNormalizedPlayer): {
  sets: number;
  attack: {
    observed: boolean;
    hasAttempts: boolean;
    net: number | null;
    perSet: number | null;
    derivation: "exact_unique" | "interval_estimate" | "missing";
    range: [number, number] | null;
  };
  reception: {
    observed: boolean;
    hasAttempts: boolean;
    net: number | null;
    perSet: number | null;
  };
  serve: { observed: boolean; net: number | null; perSet: number | null };
  block: { observed: boolean; net: number | null; perSet: number | null };
  dig: { observed: boolean; net: number | null; perSet: number | null };
} {
  const sets = p.setsPlayed !== null && p.setsPlayed > 0 ? p.setsPlayed : 0;

  // Attack: derive net count strictly from attack_attempts + rounded attack_eff_pct
  const atkDerived = deriveNetAttackFromRoundedEff(
    p.attackAttempts,
    p.attackEffPct
  );
  const attackObserved =
    p.attackAttempts !== null &&
    (p.attackAttempts === 0 || p.attackEffPct !== null);
  const attackHasAttempts =
    p.attackAttempts !== null &&
    p.attackAttempts > 0 &&
    atkDerived.status !== "no_attempts";

  // Reception: positive/perfect weighted ONLY (+0.8 perf, +0.4 posOnly). No fabricated reception errors!
  const recObserved =
    p.receptionAttempts !== null &&
    (p.receptionAttempts === 0 ||
      (p.receptionPositivePct !== null && p.receptionPerfectPct !== null));
  const recHasAttempts =
    recObserved && p.receptionAttempts !== null && p.receptionAttempts > 0;
  let recNet: number | null = null;
  if (recHasAttempts) {
    const perf = Math.round(
      (p.receptionAttempts! * p.receptionPerfectPct!) / 100
    );
    const posTotal = Math.round(
      (p.receptionAttempts! * p.receptionPositivePct!) / 100
    );
    const posOnly = Math.max(0, posTotal - perf);
    recNet = 0.8 * perf + 0.4 * posOnly;
  } else if (recObserved) {
    recNet = 0;
  }

  return {
    sets,
    attack: {
      observed: attackObserved,
      hasAttempts: attackHasAttempts,
      net: attackHasAttempts ? atkDerived.net : attackObserved ? 0 : null,
      perSet:
        sets > 0 && attackHasAttempts
          ? atkDerived.net / sets
          : attackObserved
            ? 0
            : null,
      derivation: !attackObserved
        ? "missing"
        : attackHasAttempts
          ? atkDerived.status === "exact_unique"
            ? "exact_unique"
            : "interval_estimate"
          : "exact_unique",
      range: attackHasAttempts ? [atkDerived.min, atkDerived.max] : null,
    },
    reception: {
      observed: recObserved,
      hasAttempts: recHasAttempts,
      net: recNet,
      perSet: sets > 0 && recNet !== null ? recNet / sets : null,
    },
    serve: {
      observed: p.aces !== null,
      net: p.aces,
      perSet: sets > 0 && p.aces !== null ? p.aces / sets : null,
    },
    block: {
      observed: p.blockPoints !== null,
      net: p.blockPoints,
      perSet: sets > 0 && p.blockPoints !== null ? p.blockPoints / sets : null,
    },
    dig: {
      observed: p.digs !== null,
      net: p.digs,
      perSet: sets > 0 && p.digs !== null ? p.digs / sets : null,
    },
  };
}

/**
 * Rates a single VBLineup match player using a calibrated (or prior) VBLineupBaseline.
 */
export function rateVBLineupPlayer(
  p: VBLineupNormalizedPlayer,
  baseline: VBLineupBaseline = VBLINEUP_FALLBACK_BASELINE
): VBLineupRatedPlayer {
  const pos = p.position;
  const sets = p.setsPlayed ?? 0;
  const isActive = p.isActive && sets > 0 && pos !== null;

  const emptySkill = (key: VBLineupSkillKey): VBLineupSkillBreakdown => ({
    key,
    weight: 0,
    effectiveWeight: 0,
    observed: false,
    hasAttempts: false,
    neutralized: true,
    rawValue: null,
    perSet: null,
    zRaw: 0,
    zClipped: 0,
    contribution: 0,
    derivation: "missing",
    uncertaintyRange: null,
  });

  if (!isActive || !pos) {
    return {
      playerId: p.playerId,
      name: p.name,
      jerseyNumber: p.jerseyNumber,
      position: pos,
      sourcePosition: p.sourcePosition,
      setsPlayed: sets,
      isActive: false,
      engineVersion: VBLINEUP_ENGINE_VERSION,
      baselineVersion: baseline.baselineVersion,
      coverage: 0,
      confidence: 0,
      limitedCoverage: true,
      provisional: true,
      provisionalReasons: [!pos ? "Unknown position" : "Inactive (0 sets played)"],
      rawZ: 0,
      calibratedZ: 0,
      exactRating: 6.0,
      displayRating: 6,
      skills: {
        attack: emptySkill("attack"),
        reception: emptySkill("reception"),
        serve: emptySkill("serve"),
        block: emptySkill("block"),
        dig: emptySkill("dig"),
      },
    };
  }

  const weights = VBLINEUP_POSITION_WEIGHTS[pos];
  const baseRole = baseline.skills[pos];
  const extracted = extractVBLineupSkillValues(p);

  const skillMeta: Record<
    VBLineupSkillKey,
    {
      observed: boolean;
      hasAttempts: boolean;
      rawValue: number | null;
      perSet: number | null;
      derivation: VBLineupSkillBreakdown["derivation"];
      range: [number, number] | null;
    }
  > = {
    attack: {
      observed: extracted.attack.observed,
      hasAttempts: extracted.attack.hasAttempts,
      rawValue: extracted.attack.net,
      perSet: extracted.attack.perSet,
      derivation: extracted.attack.derivation,
      range: extracted.attack.range,
    },
    reception: {
      observed: extracted.reception.observed,
      hasAttempts: extracted.reception.hasAttempts,
      rawValue: extracted.reception.net,
      perSet: extracted.reception.perSet,
      derivation: extracted.reception.observed
        ? extracted.reception.hasAttempts
          ? "pct_estimate"
          : "direct"
        : "missing",
      range: null,
    },
    serve: {
      observed: extracted.serve.observed,
      hasAttempts: extracted.serve.observed,
      rawValue: extracted.serve.net,
      perSet: extracted.serve.perSet,
      derivation: extracted.serve.observed ? "direct" : "missing",
      range: null,
    },
    block: {
      observed: extracted.block.observed,
      hasAttempts: extracted.block.observed,
      rawValue: extracted.block.net,
      perSet: extracted.block.perSet,
      derivation: extracted.block.observed ? "direct" : "missing",
      range: null,
    },
    dig: {
      observed: extracted.dig.observed,
      hasAttempts: extracted.dig.observed,
      rawValue: extracted.dig.net,
      perSet: extracted.dig.perSet,
      derivation: extracted.dig.observed ? "direct" : "missing",
      range: null,
    },
  };

  let obsWeightSum = 0;
  const missingSkills: VBLineupSkillKey[] = [];
  for (const k of VBLINEUP_ALL_SKILLS) {
    if (weights[k] <= 0) continue;
    if (skillMeta[k].observed) obsWeightSum += weights[k];
    else missingSkills.push(k);
  }

  // Coverage accounts for Setter missing setting/assist data explicitly
  const coverage =
    pos === "S"
      ? clamp(obsWeightSum * SETTER_OBSERVED_ROLE_COVERAGE, 0, 1)
      : clamp(obsWeightSum, 0, 1);

  const provisionalReasons: string[] = [];
  if (pos === "S") {
    provisionalReasons.push("Setter setting/assist data unavailable in VBLineup");
  }
  if (missingSkills.length > 0) {
    provisionalReasons.push(`Missing weighted skill(s): ${missingSkills.join(", ")}`);
  }
  if (!baseline.calibrated) {
    provisionalReasons.push("Uncalibrated prior baseline");
  }

  const limitedCoverage = pos === "S" || coverage < 0.8;
  const provisional = limitedCoverage || !baseline.calibrated;

  const skills = {} as Record<VBLineupSkillKey, VBLineupSkillBreakdown>;
  let zComposite = 0;

  for (const k of VBLINEUP_ALL_SKILLS) {
    const w = weights[k];
    const m = skillMeta[k];
    const b = baseRole[k];
    const effectiveWeight =
      w > 0 && m.observed && obsWeightSum > 0 ? w / obsWeightSum : 0;

    // Neutralize zero-attempt skills (attack/reception) so centering never gives free points/penalties
    const shouldNeutralize =
      !m.observed ||
      ((k === "attack" || k === "reception") && !m.hasAttempts);

    const safeScale = Math.max(b.scale, SPARSE_SCALE_FLOORS[k]);
    const zRaw =
      !shouldNeutralize && m.perSet !== null ? (m.perSet - b.median) / safeScale : 0;
    const zClipped = clamp(zRaw, -SKILL_Z_CLIP, SKILL_Z_CLIP);
    const contribution = effectiveWeight * zClipped;
    zComposite += contribution;

    skills[k] = {
      key: k,
      weight: w,
      effectiveWeight,
      observed: m.observed,
      hasAttempts: m.hasAttempts,
      neutralized: shouldNeutralize,
      rawValue: m.rawValue,
      perSet: m.perSet,
      zRaw,
      zClipped,
      contribution,
      derivation: m.derivation,
      uncertaintyRange: m.range,
    };
  }

  // Apply role-level composite calibration (median-centering + dispersion scaling)
  const shift = baseline.roleZShift[pos] ?? 0;
  const roleScale = Math.max(0.25, baseline.roleZScale[pos] ?? 1);
  const centeredZ = (zComposite - shift) / roleScale;

  // Exposure-only confidence based strictly on actual sets_played (monotonicity safe!)
  const confidence = clamp(sets / 3, 0, 1);
  const calibratedZ = confidence * centeredZ;
  const exactRating = mapZToRatingV2(calibratedZ);
  const displayRating = clamp(Math.round(exactRating), 1, 10);

  return {
    playerId: p.playerId,
    name: p.name,
    jerseyNumber: p.jerseyNumber,
    position: pos,
    sourcePosition: p.sourcePosition,
    setsPlayed: sets,
    isActive: true,
    engineVersion: VBLINEUP_ENGINE_VERSION,
    baselineVersion: baseline.baselineVersion,
    coverage,
    confidence,
    limitedCoverage,
    provisional,
    provisionalReasons,
    rawZ: zComposite,
    calibratedZ,
    exactRating,
    displayRating,
    skills,
  };
}

/**
 * Calibrates a VBLineupBaseline strictly from a development set of complete matches.
 * Uses robust pooled non-zero scales with minimum dispersion floors for sparse ace/block counts,
 * and calibrates BOTH individual skill distributions AND the final composite role scale.
 */
export function calibrateVBLineupBaseline(
  devMatches: VBLineupNormalizedMatch[],
  versionTag = `vblineup-v2-dev-${new Date().toISOString().slice(0, 10)}`
): VBLineupBaseline {
  const complete = devMatches.filter((m) => m.boxscoreComplete);
  const POSITIONS: Position[] = ["OH", "OPP", "MB", "S", "L"];

  const pools = {} as Record<Position, Record<VBLineupSkillKey, number[]>>;
  const pooledAll: Record<VBLineupSkillKey, number[]> = {
    attack: [],
    reception: [],
    serve: [],
    block: [],
    dig: [],
  };
  for (const pos of POSITIONS) {
    pools[pos] = { attack: [], reception: [], serve: [], block: [], dig: [] };
  }

  for (const m of complete) {
    for (const side of [m.home, m.away]) {
      for (const p of side.players) {
        if (!p.isActive || !p.position) continue;
        const ex = extractVBLineupSkillValues(p);
        if (ex.attack.hasAttempts && ex.attack.perSet !== null) {
          pools[p.position].attack.push(ex.attack.perSet);
          pooledAll.attack.push(ex.attack.perSet);
        }
        if (ex.reception.hasAttempts && ex.reception.perSet !== null) {
          pools[p.position].reception.push(ex.reception.perSet);
          pooledAll.reception.push(ex.reception.perSet);
        }
        if (ex.serve.observed && ex.serve.perSet !== null) {
          pools[p.position].serve.push(ex.serve.perSet);
          pooledAll.serve.push(ex.serve.perSet);
        }
        if (ex.block.observed && ex.block.perSet !== null) {
          pools[p.position].block.push(ex.block.perSet);
          pooledAll.block.push(ex.block.perSet);
        }
        if (ex.dig.observed && ex.dig.perSet !== null) {
          pools[p.position].dig.push(ex.dig.perSet);
          pooledAll.dig.push(ex.dig.perSet);
        }
      }
    }
  }

  const skills = {} as VBLineupBaseline["skills"];
  for (const pos of POSITIONS) {
    skills[pos] = {} as Record<VBLineupSkillKey, SkillBaseline>;
    for (const k of VBLINEUP_ALL_SKILLS) {
      const b = buildRobustBaseline(
        pools[pos][k],
        VBLINEUP_FALLBACK_BASELINE.skills[pos][k],
        20,
        pooledAll[k]
      );
      skills[pos][k] = {
        ...b,
        scale: Math.max(b.scale, SPARSE_SCALE_FLOORS[k]),
      };
    }
  }

  // Pass 1 baseline (unshifted composite) to measure role-level composite median & dispersion
  const pass1: VBLineupBaseline = {
    baselineVersion: versionTag,
    source: "vblineup-empirical",
    calibrated: complete.length >= 30,
    calibrationMatches: complete.length,
    createdAt: new Date().toISOString(),
    skills,
    roleZShift: { OH: 0, OPP: 0, MB: 0, S: 0, L: 0 },
    roleZScale: { OH: 1, OPP: 1, MB: 1, S: 1, L: 1 },
  };

  const compositeByPos: Record<Position, number[]> = {
    OH: [],
    OPP: [],
    MB: [],
    S: [],
    L: [],
  };
  for (const m of complete) {
    for (const side of [m.home, m.away]) {
      for (const p of side.players) {
        if (!p.isActive || !p.position || (p.setsPlayed ?? 0) < 2) continue;
        compositeByPos[p.position].push(rateVBLineupPlayer(p, pass1).rawZ);
      }
    }
  }

  const roleZShift = { OH: 0, OPP: 0, MB: 0, S: 0, L: 0 };
  const roleZScale = { OH: 1, OPP: 1, MB: 1, S: 1, L: 1 };
  for (const pos of POSITIONS) {
    const arr = compositeByPos[pos];
    if (arr.length >= 10) {
      const med = computeMedian(arr);
      const mad = computeMedian(arr.map((v) => Math.abs(v - med))) * 1.4826;
      roleZShift[pos] = med;
      // Target composite SD ~ 0.90 so 9+ sits cleanly in the exceptional upper tail (~2-6%)
      roleZScale[pos] = mad >= 0.25 ? mad / 0.9 : 1;
    }
  }

  return {
    ...pass1,
    roleZShift,
    roleZScale,
  };
}

/**
 * Overall MVP strictly excludes limited-coverage / Setter provisional ratings.
 */
export function selectOverallMvpVBLineup(
  players: VBLineupRatedPlayer[]
): VBLineupRatedPlayer | null {
  const eligible = players.filter((p) => p.isActive && !p.limitedCoverage);
  if (eligible.length === 0) return null;
  return [...eligible].sort((a, b) => b.exactRating - a.exactRating)[0];
}

/**
 * Builds Dream Team (1 S, 1 OPP, 2 OH, 2 MB, 1 L), flagging provisional slots clearly.
 */
export function buildDreamTeamVBLineup(players: VBLineupRatedPlayer[]): Array<{
  position: Position;
  player: VBLineupRatedPlayer | null;
  provisional: boolean;
}> {
  const pick = (pos: Position, count: number) =>
    players
      .filter((p) => p.isActive && p.position === pos)
      .sort((a, b) => b.exactRating - a.exactRating)
      .slice(0, count);

  const s = pick("S", 1)[0] ?? null;
  const opp = pick("OPP", 1)[0] ?? null;
  const ohs = pick("OH", 2);
  const mbs = pick("MB", 2);
  const l = pick("L", 1)[0] ?? null;

  return [
    { position: "S", player: s, provisional: true }, // Always provisional in VBLineup (no setting/assist data)
    { position: "OPP", player: opp, provisional: Boolean(opp?.limitedCoverage) },
    { position: "OH", player: ohs[0] ?? null, provisional: Boolean(ohs[0]?.limitedCoverage) },
    { position: "OH", player: ohs[1] ?? null, provisional: Boolean(ohs[1]?.limitedCoverage) },
    { position: "MB", player: mbs[0] ?? null, provisional: Boolean(mbs[0]?.limitedCoverage) },
    { position: "MB", player: mbs[1] ?? null, provisional: Boolean(mbs[1]?.limitedCoverage) },
    { position: "L", player: l, provisional: Boolean(l?.limitedCoverage) },
  ];
}
