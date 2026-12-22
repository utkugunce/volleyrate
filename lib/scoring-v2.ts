import {
  CompetitionBaseline,
  PILOT_PRIOR_BASELINE_V2,
  SkillKey,
} from "./baselines-v2";
import { detectTeamPositions, isPlayerActive } from "./positions";
import { PlayerRawStats, Position } from "./types";

export const ENGINE_VERSION_V2 = "v2.0.0-pilot" as const;

/**
 * Initial provisional position weights (NOT trained / NOT validated).
 * Order: Attack / Reception / Serve / Block / Setting / Dig (each row sums to 1.00).
 */
export const POSITION_WEIGHTS_V2: Record<Position, Record<SkillKey, number>> = {
  OH: { attack: 0.45, reception: 0.30, serve: 0.15, block: 0.10, setting: 0.00, dig: 0.00 },
  OPP: { attack: 0.65, reception: 0.00, serve: 0.20, block: 0.15, setting: 0.00, dig: 0.00 },
  MB: { attack: 0.45, reception: 0.00, serve: 0.15, block: 0.40, setting: 0.00, dig: 0.00 },
  S: { attack: 0.05, reception: 0.00, serve: 0.15, block: 0.10, setting: 0.65, dig: 0.05 },
  L: { attack: 0.00, reception: 0.65, serve: 0.00, block: 0.00, setting: 0.00, dig: 0.35 },
};

/**
 * Initial illustrative coefficients (NOT empirically validated):
 * - blockTouch weight is strictly 0 until source semantics are confirmed.
 * - Reception posPct INCLUDES perfPct per VolleyStation documentation:
 *   posOnly = max(0, posTotal - perf).
 */
export const V2_COEFFICIENTS = {
  receptionPerfect: 0.8,
  receptionPosOnly: 0.4,
  receptionError: -1.0,
  blockKill: 1.0,
  blockTouch: 0.0,
  substituteSetWeight: 0.35,
  fullConfidenceSets: 3.0,
  provisionalCoverageThreshold: 0.8,
} as const;

export type ExposureType =
  | "libero_participating_sets"
  | "estimated_rotation_sub"
  | "inactive";

export interface SkillBreakdownV2 {
  key: SkillKey;
  label: string;
  weight: number;
  effectiveWeight: number;
  observed: boolean;
  hasAttempts: boolean;
  neutralized: boolean;
  rawNet: number | null;
  perEffSet: number | null;
  z: number;
  contribution: number;
  baselineMedian: number;
  baselineScale: number;
  baselineSource: "historical" | "pooled" | "prior";
  notes?: string;
}

export interface RatedPlayerV2 {
  rawStats: PlayerRawStats;
  id: string;
  no: number;
  name: string;
  isLibero: boolean;
  autoPosition: Position;
  position: Position;
  isManualPosition: boolean;
  isActive: boolean;
  engineVersion: typeof ENGINE_VERSION_V2;
  baselineVersion: string;
  uncalibrated: boolean;
  exposureType: ExposureType;
  startedSets: number;
  subSets: number;
  participatingSets: number;
  effSets: number;
  /** Fraction of position's configured weight that has non-missing inputs (0..1). */
  coverage: number;
  missingSkills: SkillKey[];
  /** Exposure-only confidence factor (0..1). Independent of error counts to preserve monotonicity. */
  confidence: number;
  /** True when coverage < 0.80 (e.g., Format A Setter/Libero missing assist/dig) or baseline is uncalibrated/fallback. */
  provisional: boolean;
  /** True specifically when data coverage itself is below the full-coverage threshold. */
  limitedCoverage: boolean;
  provisionalReasons: string[];
  rawZ: number;
  calibratedZ: number;
  /** Unrounded rating for ranking & calibration diagnostics. */
  exactRating: number;
  /** Rounded integer rating (1..10) for compact badge display only. */
  displayRating: number;
  diagnostics: {
    attackEffPct: number | null;
    killsPerSet: number;
    receptionMethod: "exact_counts" | "pct_rounded_estimate" | "none";
  };
  skills: Record<SkillKey, SkillBreakdownV2>;
}

const SKILL_LABELS: Record<SkillKey, string> = {
  attack: "Attack",
  reception: "Reception",
  serve: "Serve",
  block: "Block",
  setting: "Setting",
  dig: "Dig",
};

const ALL_SKILLS: SkillKey[] = [
  "attack",
  "reception",
  "serve",
  "block",
  "setting",
  "dig",
];

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

/**
 * Smooth bounded rating mapping:
 * R = clamp(6 + (z >= 0 ? 4 : 5) * tanh(z / 2), 1, 10)
 */
export interface DerivedNetAttackResult {
  status: "exact_unique" | "interval_estimate" | "no_attempts";
  /** Unique integer net count if exact_unique; midpoint estimate otherwise; 0 if no_attempts. */
  net: number;
  min: number;
  max: number;
  candidates: number[];
}

/**
 * Derives net attack contribution (kills - errors - blocked) from attempts and
 * a rounded integer efficiency percentage ONLY when a single integer net count
 * maps to that rounded percentage. Otherwise returns an interval/estimate.
 */
export function deriveNetAttackFromRoundedEff(
  attempts: number | null | undefined,
  effPct: number | null | undefined
): DerivedNetAttackResult {
  if (
    typeof attempts !== "number" ||
    !Number.isFinite(attempts) ||
    attempts <= 0 ||
    typeof effPct !== "number" ||
    !Number.isFinite(effPct)
  ) {
    return { status: "no_attempts", net: 0, min: 0, max: 0, candidates: [] };
  }

  const targetRounded = Math.round(effPct);
  const candidates: number[] = [];
  for (let k = -Math.floor(attempts); k <= Math.floor(attempts); k++) {
    if (Math.round((k / attempts) * 100) === targetRounded) {
      candidates.push(k);
    }
  }

  if (candidates.length === 1) {
    return {
      status: "exact_unique",
      net: candidates[0],
      min: candidates[0],
      max: candidates[0],
      candidates,
    };
  }

  if (candidates.length > 1) {
    const min = candidates[0];
    const max = candidates[candidates.length - 1];
    return {
      status: "interval_estimate",
      net: (min + max) / 2,
      min,
      max,
      candidates,
    };
  }

  // Fallback estimate if source percentage rounding differs from Math.round
  const approx = (effPct / 100) * attempts;
  return {
    status: "interval_estimate",
    net: approx,
    min: Math.floor(approx),
    max: Math.ceil(approx),
    candidates: [],
  };
}

export function mapZToRatingV2(z: number): number {
  const amp = z >= 0 ? 4 : 5;
  return clamp(6 + amp * Math.tanh(z / 2), 1, 10);
}

/**
 * Computes exposure sets cleanly:
 * - For Liberos, "*" markers represent full participating sets (NOT brief subs):
 *   every marked set counts as 1.0 participating set (never multiplied by 0.35).
 * - For non-libero players, starting sets ("1"-"6") count as 1.0 and sub sets ("*")
 *   count as estimated 0.35 exposure sets.
 */
export function computeExposureV2(
  player: PlayerRawStats,
  position: Position
): {
  startedSets: number;
  subSets: number;
  participatingSets: number;
  effSets: number;
  exposureType: ExposureType;
} {
  let startedSets = 0;
  let subSets = 0;
  for (const marker of player.sets) {
    const m = marker.trim();
    if (/^[1-6]$/.test(m)) startedSets++;
    else if (m === "*") subSets++;
  }
  const participatingSets = startedSets + subSets;
  if (participatingSets === 0 && !isPlayerActive(player)) {
    return {
      startedSets: 0,
      subSets: 0,
      participatingSets: 0,
      effSets: 0.5,
      exposureType: "inactive",
    };
  }
  if (position === "L" || player.isLibero) {
    return {
      startedSets,
      subSets,
      participatingSets,
      effSets: Math.max(0.5, participatingSets),
      exposureType: "libero_participating_sets",
    };
  }
  return {
    startedSets,
    subSets,
    participatingSets,
    effSets: Math.max(0.5, startedSets + subSets * V2_COEFFICIENTS.substituteSetWeight),
    exposureType: "estimated_rotation_sub",
  };
}

export function rateTeamV2(
  players: PlayerRawStats[],
  manualPositions: Record<string, Position> = {},
  baseline: CompetitionBaseline = PILOT_PRIOR_BASELINE_V2
): RatedPlayerV2[] {
  const autoPositions = detectTeamPositions(players);

  return players.map((p) => {
    const autoPosition = autoPositions[p.id] ?? "OH";
    const position = manualPositions[p.id] ?? autoPosition;
    const isManualPosition =
      manualPositions[p.id] !== undefined &&
      manualPositions[p.id] !== autoPosition;
    const active = isPlayerActive(p);

    const exposure = computeExposureV2(p, position);
    const { effSets } = exposure;
    const weights = POSITION_WEIGHTS_V2[position];
    const baseRole = baseline.skills[position];

    // Attack: Format A confirmed that Err excludes Block -> subtract each once.
    const attackHasAttempts = p.spikeSum > 0;
    const attackNet = attackHasAttempts
      ? p.spikePts - p.spikeErr - p.spikeBlock
      : 0;
    const attackPerSet = attackHasAttempts ? attackNet / effSets : 0;

    // Serve: aces - errors (no disruptive serve credit without separate source count).
    const serveHasAttempts = p.serveSum > 0;
    const serveNet = serveHasAttempts ? p.ace - p.serveErr : 0;
    const servePerSet = serveHasAttempts ? serveNet / effSets : 0;

    // Reception: posPct INCLUDES perfPct per VolleyStation docs -> posOnly = max(0, posTotal - perf).
    const recHasAttempts = p.recSum > 0;
    let recNet = 0;
    let recPerSet = 0;
    let receptionMethod: "exact_counts" | "pct_rounded_estimate" | "none" = "none";
    if (recHasAttempts) {
      const perfCount = Math.round((p.recSum * p.perfPct) / 100);
      const posTotal = Math.round((p.recSum * p.posPct) / 100);
      const posOnly = Math.max(0, posTotal - perfCount);
      recNet =
        V2_COEFFICIENTS.receptionPerfect * perfCount +
        V2_COEFFICIENTS.receptionPosOnly * posOnly +
        V2_COEFFICIENTS.receptionError * p.recErr;
      recPerSet = recNet / effSets;
      receptionMethod = "pct_rounded_estimate";
    }

    // Block: kill blocks +1; blockTouch strictly 0 until semantics are confirmed.
    // An observed 0 block count with meaningful playing time IS valid observed data.
    const blockObserved = true;
    const blockNet =
      V2_COEFFICIENTS.blockKill * p.blockPts +
      V2_COEFFICIENTS.blockTouch * p.blockTouch;
    const blockPerSet = active ? blockNet / effSets : 0;

    // Setting: Format A assist === undefined is MISSING (no team-attack proxy!).
    // Format B assist === 0 with meaningful playing time IS observed zero.
    const settingObserved = isFiniteNumber(p.assist);
    const settingNet: number | null = settingObserved ? (p.assist as number) : null;
    const settingPerSet: number | null =
      settingObserved && active ? (p.assist as number) / effSets : null;

    // Dig: Format A dig === undefined is MISSING (never award free points).
    // Format B dig === 0 with meaningful playing time IS observed zero.
    const digObserved = isFiniteNumber(p.dig);
    const digNet: number | null = digObserved ? (p.dig as number) : null;
    const digPerSet: number | null =
      digObserved && active ? (p.dig as number) / effSets : null;

    const skillSpecs: Record<
      SkillKey,
      {
        observed: boolean;
        hasAttempts: boolean;
        neutralizeZ: boolean;
        rawNet: number | null;
        perEffSet: number | null;
        notes?: string;
      }
    > = {
      attack: {
        observed: true,
        hasAttempts: attackHasAttempts,
        neutralizeZ: !active || !attackHasAttempts,
        rawNet: attackNet,
        perEffSet: attackPerSet,
        notes: !attackHasAttempts
          ? "Zero attack attempts: z neutralized to 0."
          : "net = spikePts - spikeErr - spikeBlock (Err excludes Block in VS Format A).",
      },
      reception: {
        observed: true,
        hasAttempts: recHasAttempts,
        neutralizeZ: !active || !recHasAttempts,
        rawNet: recNet,
        perEffSet: recPerSet,
        notes: !recHasAttempts
          ? "Zero reception attempts: z neutralized to 0."
          : "Percentage-based estimate (Pos% includes Perf%; posOnly = max(0, pos - perf)).",
      },
      serve: {
        observed: true,
        hasAttempts: serveHasAttempts,
        neutralizeZ: !active || !serveHasAttempts,
        rawNet: serveNet,
        perEffSet: servePerSet,
        notes: !serveHasAttempts
          ? "Zero serve attempts: z neutralized to 0."
          : "net = ace - serveErr.",
      },
      block: {
        observed: blockObserved,
        hasAttempts: active,
        neutralizeZ: !active,
        rawNet: blockNet,
        perEffSet: blockPerSet,
        notes: "blockTouch coefficient = 0 until semantics are confirmed.",
      },
      setting: {
        observed: settingObserved,
        hasAttempts: settingObserved && active,
        neutralizeZ: !active || !settingObserved,
        rawNet: settingNet,
        perEffSet: settingPerSet,
        notes: !settingObserved
          ? "Missing in Format A (no team-attack proxy applied)."
          : "assists per effective set (observed 0 distinct from missing).",
      },
      dig: {
        observed: digObserved,
        hasAttempts: digObserved && active,
        neutralizeZ: !active || !digObserved,
        rawNet: digNet,
        perEffSet: digPerSet,
        notes: !digObserved
          ? "Missing in Format A (no free points awarded)."
          : "digs per effective set (observed 0 distinct from missing).",
      },
    };

    // Compute coverage separately from confidence
    let observedWeightSum = 0;
    const missingSkills: SkillKey[] = [];
    for (const key of ALL_SKILLS) {
      const w = weights[key];
      if (w <= 0) continue;
      if (skillSpecs[key].observed) {
        observedWeightSum += w;
      } else {
        missingSkills.push(key);
      }
    }
    const coverage = clamp(observedWeightSum, 0, 1);
    const limitedCoverage = coverage < V2_COEFFICIENTS.provisionalCoverageThreshold;

    const skills = {} as Record<SkillKey, SkillBreakdownV2>;
    let rawZ = 0;

    for (const key of ALL_SKILLS) {
      const w = weights[key];
      const spec = skillSpecs[key];
      const b = baseRole[key];

      const effectiveWeight =
        w > 0 && spec.observed && observedWeightSum > 0
          ? w / observedWeightSum
          : 0;

      let z = 0;
      if (spec.observed && !spec.neutralizeZ && spec.perEffSet !== null && b.scale > 0) {
        z = (spec.perEffSet - b.median) / b.scale;
      }

      const contribution = effectiveWeight * z;
      rawZ += contribution;

      skills[key] = {
        key,
        label: SKILL_LABELS[key],
        weight: w,
        effectiveWeight,
        observed: spec.observed,
        hasAttempts: spec.hasAttempts,
        neutralized: spec.neutralizeZ,
        rawNet: spec.rawNet,
        perEffSet: spec.perEffSet,
        z,
        contribution,
        baselineMedian: b.median,
        baselineScale: b.scale,
        baselineSource: b.source,
        notes: spec.notes,
      };
    }

    // Exposure-only confidence (independent of errors so adding an error can NEVER raise a rating)
    const confidence = active
      ? clamp(effSets / V2_COEFFICIENTS.fullConfidenceSets, 0, 1)
      : 0;

    const calibratedZ = confidence * rawZ;
    const exactRating = active ? mapZToRatingV2(calibratedZ) : 6.0;
    const displayRating = clamp(Math.round(exactRating), 1, 10);

    const provisionalReasons: string[] = [];
    if (limitedCoverage) {
      provisionalReasons.push(
        `Limited data coverage (${Math.round(coverage * 100)}%; missing: ${missingSkills.join(", ")})`
      );
    }
    if (!baseline.calibrated) {
      provisionalReasons.push("Uncalibrated pilot prior baseline");
    }

    const provisional = limitedCoverage || !baseline.calibrated;

    return {
      rawStats: p,
      id: p.id,
      no: p.no,
      name: p.name,
      isLibero: p.isLibero,
      autoPosition,
      position,
      isManualPosition,
      isActive: active,
      engineVersion: ENGINE_VERSION_V2,
      baselineVersion: baseline.baselineVersion,
      uncalibrated: !baseline.calibrated,
      exposureType: exposure.exposureType,
      startedSets: exposure.startedSets,
      subSets: exposure.subSets,
      participatingSets: exposure.participatingSets,
      effSets,
      coverage,
      missingSkills,
      confidence,
      provisional,
      limitedCoverage,
      provisionalReasons,
      rawZ,
      calibratedZ,
      exactRating,
      displayRating,
      diagnostics: {
        attackEffPct:
          p.spikeSum > 0
            ? ((p.spikePts - p.spikeErr - p.spikeBlock) / p.spikeSum) * 100
            : null,
        killsPerSet: active ? p.spikePts / effSets : 0,
        receptionMethod,
      },
      skills,
    };
  });
}

/**
 * Picks overall MVP strictly among non-provisional (or full-coverage when using
 * pilot baseline) active players so limited-coverage ratings never silently
 * compete equally in overall MVP rankings.
 */
export function selectOverallMvpV2(
  ratedPlayers: RatedPlayerV2[],
  requireCalibrated = false
): RatedPlayerV2 | null {
  const eligible = ratedPlayers.filter((p) => {
    if (!p.isActive || p.limitedCoverage) return false;
    if (requireCalibrated && p.uncalibrated) return false;
    return true;
  });
  if (eligible.length === 0) return null;
  return [...eligible].sort((a, b) => b.exactRating - a.exactRating)[0];
}
