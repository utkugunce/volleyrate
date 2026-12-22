/**
 * OFFLINE EXPERIMENTAL PILOT — VolleyRate Next-Generation Rating Engine
 * Covers: L, OH, OPP, MB (with frozen Setter v1 referenced externally for comparison).
 *
 * STRICT GUARDRAILS:
 * - Does NOT alter production v2 or Setter v1 ratings, frozen baselines, or MVP rules.
 * - Uses ONLY verified match-level VBLineup box-score & libero profile fields.
 * - Never fabricates missing serve attempts/errors, attack error splits, or block touches.
 * - Zero attempts are neutralized (z = 0), never rewarded or penalized.
 * - Distinguishes `null`/missing from observed `0`.
 * - Separates low exposure from missing coverage.
 */

import { Position } from "./types";
import { VBLineupNormalizedPlayer } from "./vblineup-adapter";

export const NEXTGEN_ENGINE_VERSION = "nextgen-pilot-v0.1.0-offline";

export interface LiberoProfileEnrichmentRow {
  player_id: string;
  match_id: string;
  reception_attempts: number | null;
  reception_positive_pct: number | null;
  reception_perfect_pct: number | null;
  /** Per-match clean reception % (= 100 - error %) from VBLineup libero profile */
  reception_clean_pct: number | null;
  digs: number | null;
  dig_success_pct: number | null;
}

export interface RobustStat {
  median: number;
  scale: number;
  floorApplied: boolean;
}

export type NextGenSkillKey =
  | "attack"
  | "reception_quality"
  | "reception_workload"
  | "serve"
  | "block"
  | "dig_quality"
  | "dig_workload";

export interface NextGenRoleWeights {
  attack?: number;
  reception_quality?: number;
  reception_workload?: number;
  serve?: number;
  block?: number;
  dig_quality?: number;
  dig_workload?: number;
}

export const NEXTGEN_DEFAULT_WEIGHTS: Record<
  Exclude<Position, "S">,
  NextGenRoleWeights
> = {
  // Quality-first Libero: 50% rec quality, 10% rec workload, 30% dig quality, 10% dig workload
  L: {
    reception_quality: 0.5,
    reception_workload: 0.1,
    dig_quality: 0.3,
    dig_workload: 0.1,
  },
  // OH: control was 45/25/10/8/12 -> test splitting dig quality (8%) + dig workload (4%)
  OH: {
    attack: 0.45,
    reception_quality: 0.22,
    reception_workload: 0.03,
    serve: 0.1,
    block: 0.08,
    dig_quality: 0.08,
    dig_workload: 0.04,
  },
  // OPP: control was 60/0/15/13/12 -> test splitting dig quality (8%) + dig workload (4%)
  OPP: {
    attack: 0.6,
    serve: 0.15,
    block: 0.13,
    dig_quality: 0.08,
    dig_workload: 0.04,
  },
  // MB: control was 45/0/12/38/5 -> test splitting dig quality (3%) + dig workload (2%)
  MB: {
    attack: 0.45,
    serve: 0.12,
    block: 0.38,
    dig_quality: 0.03,
    dig_workload: 0.02,
  },
};

export interface NextGenBaseline {
  baselineVersion: string;
  trainDates: string[];
  trainMatches: number;
  stats: Record<
    Exclude<Position, "S">,
    Partial<Record<NextGenSkillKey, RobustStat>>
  >;
  priors: {
    recQuality: number;
    digSuccessPct: number;
    attackEffPct: Record<Exclude<Position, "S" | "L">, number>;
  };
  roleZShift: Record<Exclude<Position, "S">, number>;
  compositeScale: Record<Exclude<Position, "S">, number>;
}

export interface NextGenRatedResult {
  playerId: string;
  name: string;
  position: Exclude<Position, "S">;
  setsPlayed: number;
  isActive: boolean;
  engineVersion: string;
  coverage: number;
  confidence: number;
  lowExposure: boolean;
  limitedCoverage: boolean;
  provisional: boolean;
  provisionalReasons: string[];
  rawZ: number;
  calibratedZ: number;
  exactRating: number;
  displayRating: number;
  skills: Partial<
    Record<
      NextGenSkillKey,
      {
        raw: number | null;
        z: number;
        weight: number;
        contribution: number;
        observed: boolean;
        neutralized: boolean;
      }
    >
  >;
  diagnostics: {
    recErrorPctUsed: number | null;
    recSource: "libero_clean_pct" | "pos_perf_only" | "none";
    digQualitySource: "dig_success_pct" | "none";
  };
}

const MIN_MAD_FLOOR: Record<NextGenSkillKey, number> = {
  attack: 0.25,
  reception_quality: 0.12,
  reception_workload: 1.0,
  serve: 0.2,
  block: 0.22,
  dig_quality: 8.0,
  dig_workload: 0.5,
};

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function robustStat(values: number[], skill: NextGenSkillKey): RobustStat {
  const floor = MIN_MAD_FLOOR[skill];
  if (values.length === 0) {
    return { median: 0, scale: floor, floorApplied: true };
  }
  const med = median(values);
  const absDev = values.map((v) => Math.abs(v - med));
  const scaledMad = median(absDev) * 1.4826;
  if (scaledMad >= floor) {
    return { median: med, scale: scaledMad, floorApplied: false };
  }
  // Pooled RMS fallback if MAD collapses on sparse metrics
  const rms = Math.sqrt(
    values.reduce((acc, v) => acc + (v - med) * (v - med), 0) / values.length
  );
  const scale = Math.max(rms, floor);
  return { median: med, scale, floorApplied: scale === floor };
}

function shrinkRate(
  observed: number,
  attempts: number,
  prior: number,
  k: number
): number {
  return (observed * attempts + prior * k) / (attempts + k);
}

/**
 * Compute raw skill metrics strictly from verified match-level data.
 * Uses mutually exclusive reception outcomes when `reception_clean_pct` is available:
 *   perf = Perf%
 *   posOnly = max(0, Pos% - Perf%)
 *   err = max(0, 100 - Clean%)
 *   quality = +0.8 * perf/100 + 0.4 * posOnly/100 - 1.0 * err/100
 *
 * For non-liberos without `Temiz %`, uses documented Pos/Perf quality proxy:
 *   quality = +0.8 * perf/100 + 0.4 * posOnly/100
 */
export function extractNextGenRawSkills(
  pl: VBLineupNormalizedPlayer,
  libRow?: LiberoProfileEnrichmentRow | null,
  priors?: NextGenBaseline["priors"]
): {
  values: Partial<Record<NextGenSkillKey, number | null>>;
  attempts: Partial<Record<NextGenSkillKey, number>>;
  recSource: "libero_clean_pct" | "pos_perf_only" | "none";
  recErrorPctUsed: number | null;
  digQualitySource: "dig_success_pct" | "none";
} {
  const sets = Math.max(1, pl.setsPlayed ?? 0);
  const pos = pl.position;
  const attPrior =
    pos === "OH" || pos === "OPP" || pos === "MB"
      ? (priors?.attackEffPct[pos] ?? 25)
      : 25;
  const recPrior = priors?.recQuality ?? 0.28;
  const digPrior = priors?.digSuccessPct ?? 65;

  // 1. Attack (net contribution proxy per set derived from rounded eff% * attempts)
  const attN = pl.attackAttempts ?? 0;
  let attackRaw: number | null = null;
  if (attN > 0 && pl.attackEffPct !== null) {
    const shrunkEff = shrinkRate(pl.attackEffPct, attN, attPrior, 8);
    // Separate finishing efficiency (0.65) + mild volume scaling without double counting points/kills
    const effPerSet = (shrunkEff / 100) * (attN / sets);
    attackRaw = effPerSet;
  }

  // 2. Reception quality + workload
  const recN = libRow?.reception_attempts ?? pl.receptionAttempts ?? 0;
  const posPct = libRow?.reception_positive_pct ?? pl.receptionPositivePct;
  const perfPct = libRow?.reception_perfect_pct ?? pl.receptionPerfectPct;
  const cleanPct = libRow?.reception_clean_pct ?? null;

  let recQual: number | null = null;
  let recSource: "libero_clean_pct" | "pos_perf_only" | "none" = "none";
  let recErrorPctUsed: number | null = null;
  if (recN > 0 && posPct !== null && perfPct !== null) {
    const perf = clamp(perfPct, 0, 100) / 100;
    const posOnly = clamp(posPct - perfPct, 0, 100) / 100;
    let obsQual: number;
    if (cleanPct !== null) {
      const err = clamp(100 - cleanPct, 0, 100) / 100;
      recErrorPctUsed = Math.round(err * 1000) / 10;
      obsQual = 0.8 * perf + 0.4 * posOnly - 1.0 * err;
      recSource = "libero_clean_pct";
    } else {
      obsQual = 0.8 * perf + 0.4 * posOnly;
      recSource = "pos_perf_only";
    }
    recQual = shrinkRate(obsQual, recN, recPrior, 10);
  }
  const recWorkload = recN > 0 ? recN / sets : null;

  // 3. Serve (ace-based observable contribution only; serve attempts/errors unavailable)
  const serveRaw = pl.aces !== null ? pl.aces / sets : null;

  // 4. Block (kill blocks per set only; block touches unavailable)
  const blockRaw = pl.blockPoints !== null ? pl.blockPoints / sets : null;

  // 5. Dig quality (dig_success_pct shrunk) + dig workload (digs/set)
  const digCnt = libRow?.digs ?? pl.digs;
  const digPct = libRow?.dig_success_pct ?? pl.digSuccessPct;
  let digQual: number | null = null;
  let digQualitySource: "dig_success_pct" | "none" = "none";
  if (digPct !== null && (digCnt === null || digCnt > 0)) {
    // Use digs as approximate sample count when observed
    const effN = Math.max(1, digCnt ?? 1);
    digQual = shrinkRate(clamp(digPct, 0, 100), effN, digPrior, 6);
    digQualitySource = "dig_success_pct";
  } else if (digCnt === 0 && digPct === null) {
    digQual = null; // zero digs -> neutralize quality (no artificial bonus or penalty)
  }
  const digWorkload = digCnt !== null ? digCnt / sets : null;

  return {
    values: {
      attack: attackRaw,
      reception_quality: recQual,
      reception_workload: recWorkload,
      serve: serveRaw,
      block: blockRaw,
      dig_quality: digQual,
      dig_workload: digWorkload,
    },
    attempts: {
      attack: attN,
      reception_quality: recN,
      reception_workload: recN,
      dig_quality: digCnt ?? 0,
      dig_workload: digCnt ?? 0,
    },
    recSource,
    recErrorPctUsed,
    digQualitySource,
  };
}

export function fitNextGenBaseline(
  trainItems: Array<{
    player: VBLineupNormalizedPlayer;
    libRow?: LiberoProfileEnrichmentRow | null;
  }>,
  trainDates: string[],
  trainMatches: number,
  weightsOverride?: Partial<Record<Exclude<Position, "S">, NextGenRoleWeights>>,
  versionLabel = "nextgen-pilot-train-only"
): NextGenBaseline {
  const weightsMap = { ...NEXTGEN_DEFAULT_WEIGHTS, ...(weightsOverride ?? {}) };
  const roles: Array<Exclude<Position, "S">> = ["L", "OH", "OPP", "MB"];

  // Compute global priors from training rows only
  const recQAll: number[] = [];
  const digPctAll: number[] = [];
  const attEffByRole: Record<Exclude<Position, "S" | "L">, number[]> = {
    OH: [],
    OPP: [],
    MB: [],
  };

  for (const item of trainItems) {
    const p = item.player;
    if (!p.isActive || !p.position || p.position === "S") continue;
    const recN = item.libRow?.reception_attempts ?? p.receptionAttempts ?? 0;
    const posPct = item.libRow?.reception_positive_pct ?? p.receptionPositivePct;
    const perfPct = item.libRow?.reception_perfect_pct ?? p.receptionPerfectPct;
    const cleanPct = item.libRow?.reception_clean_pct ?? null;
    if (recN >= 5 && posPct !== null && perfPct !== null) {
      const perf = clamp(perfPct, 0, 100) / 100;
      const posOnly = clamp(posPct - perfPct, 0, 100) / 100;
      const err = cleanPct !== null ? clamp(100 - cleanPct, 0, 100) / 100 : 0;
      recQAll.push(0.8 * perf + 0.4 * posOnly - (cleanPct !== null ? err : 0));
    }
    const digPct = item.libRow?.dig_success_pct ?? p.digSuccessPct;
    const digCnt = item.libRow?.digs ?? p.digs ?? 0;
    if (digPct !== null && digCnt >= 2) digPctAll.push(digPct);
    if (
      (p.position === "OH" || p.position === "OPP" || p.position === "MB") &&
      (p.attackAttempts ?? 0) >= 8 &&
      p.attackEffPct !== null
    ) {
      attEffByRole[p.position].push(p.attackEffPct);
    }
  }

  const priors: NextGenBaseline["priors"] = {
    recQuality: recQAll.length > 0 ? median(recQAll) : 0.28,
    digSuccessPct: digPctAll.length > 0 ? median(digPctAll) : 65,
    attackEffPct: {
      OH: attEffByRole.OH.length > 0 ? median(attEffByRole.OH) : 24,
      OPP: attEffByRole.OPP.length > 0 ? median(attEffByRole.OPP) : 29,
      MB: attEffByRole.MB.length > 0 ? median(attEffByRole.MB) : 36,
    },
  };

  const stats: NextGenBaseline["stats"] = { L: {}, OH: {}, OPP: {}, MB: {} };
  const byRoleVals: Record<
    Exclude<Position, "S">,
    Partial<Record<NextGenSkillKey, number[]>>
  > = { L: {}, OH: {}, OPP: {}, MB: {} };

  for (const item of trainItems) {
    const p = item.player;
    if (!p.isActive || !p.position || p.position === "S") continue;
    const extracted = extractNextGenRawSkills(p, item.libRow, priors);
    const w = weightsMap[p.position];
    for (const key of Object.keys(w) as NextGenSkillKey[]) {
      const val = extracted.values[key];
      if (val !== null && val !== undefined && Number.isFinite(val)) {
        const list = byRoleVals[p.position][key] ?? [];
        list.push(val);
        byRoleVals[p.position][key] = list;
      }
    }
  }

  for (const role of roles) {
    const w = weightsMap[role];
    for (const key of Object.keys(w) as NextGenSkillKey[]) {
      stats[role][key] = robustStat(byRoleVals[role][key] ?? [], key);
    }
  }

  // First pass to calibrate role median shift (0 -> 6.0) and composite scale (~1.0 SD)
  const tempBase: NextGenBaseline = {
    baselineVersion: versionLabel,
    trainDates,
    trainMatches,
    stats,
    priors,
    roleZShift: { L: 0, OH: 0, OPP: 0, MB: 0 },
    compositeScale: { L: 1, OH: 1, OPP: 1, MB: 1 },
  };

  const roleRawZs: Record<Exclude<Position, "S">, number[]> = {
    L: [],
    OH: [],
    OPP: [],
    MB: [],
  };
  for (const item of trainItems) {
    const p = item.player;
    if (!p.isActive || !p.position || p.position === "S") continue;
    const r = rateNextGenPlayer(p, tempBase, item.libRow, weightsMap[p.position]);
    if (!r.lowExposure) {
      roleRawZs[p.position].push(r.rawZ);
    }
  }

  for (const role of roles) {
    const zs = roleRawZs[role];
    if (zs.length >= 5) {
      const med = median(zs);
      const mad = median(zs.map((x) => Math.abs(x - med))) * 1.4826;
      tempBase.roleZShift[role] = med;
      tempBase.compositeScale[role] = Math.max(0.45, mad);
    }
  }

  return tempBase;
}

export function rateNextGenPlayer(
  pl: VBLineupNormalizedPlayer,
  baseline: NextGenBaseline,
  libRow?: LiberoProfileEnrichmentRow | null,
  weightsOverride?: NextGenRoleWeights
): NextGenRatedResult {
  const pos = pl.position && pl.position !== "S" ? pl.position : "OH";
  const weights = weightsOverride ?? NEXTGEN_DEFAULT_WEIGHTS[pos];
  const sets = pl.setsPlayed ?? 0;

  if (!pl.isActive || sets <= 0) {
    return {
      playerId: pl.playerId,
      name: pl.name,
      position: pos,
      setsPlayed: 0,
      isActive: false,
      engineVersion: NEXTGEN_ENGINE_VERSION,
      coverage: 0,
      confidence: 0,
      lowExposure: true,
      limitedCoverage: true,
      provisional: true,
      provisionalReasons: ["Inactive"],
      rawZ: 0,
      calibratedZ: 0,
      exactRating: 6.0,
      displayRating: 6,
      skills: {},
      diagnostics: {
        recErrorPctUsed: null,
        recSource: "none",
        digQualitySource: "none",
      },
    };
  }

  const extracted = extractNextGenRawSkills(pl, libRow, baseline.priors);
  let totalWeight = 0;
  let observedWeight = 0;
  let weightedZSum = 0;
  const skills: NextGenRatedResult["skills"] = {};

  for (const [k, wRaw] of Object.entries(weights) as Array<[NextGenSkillKey, number]>) {
    const w = wRaw ?? 0;
    if (w <= 0) continue;
    totalWeight += w;
    const raw = extracted.values[k] ?? null;
    const st = baseline.stats[pos][k];

    if (raw === null || raw === undefined) {
      // Zero attempts for attack/reception/dig_quality neutralize cleanly (z = 0)
      const isZeroAction =
        (k === "attack" && (pl.attackAttempts ?? 0) === 0) ||
        ((k === "reception_quality" || k === "reception_workload") &&
          (libRow?.reception_attempts ?? pl.receptionAttempts ?? 0) === 0) ||
        (k === "dig_quality" && (libRow?.digs ?? pl.digs ?? 0) === 0);

      if (isZeroAction) {
        observedWeight += w;
      }
      skills[k] = {
        raw: null,
        z: 0,
        weight: w,
        contribution: 0,
        observed: false,
        neutralized: isZeroAction,
      };
      continue;
    }

    observedWeight += w;
    const z =
      st && st.scale > 0 ? clamp((raw - st.median) / st.scale, -3.5, 3.5) : 0;
    const contribution = z * w;
    weightedZSum += contribution;
    skills[k] = {
      raw,
      z,
      weight: w,
      contribution,
      observed: true,
      neutralized: false,
    };
  }

  const coverage = totalWeight > 0 ? observedWeight / totalWeight : 0;
  // Exposure confidence saturates smoothly at 3 sets played
  const confidence = clamp(sets / 3, 0.35, 1.0);
  const lowExposure = sets < 2;
  const provisionalReasons: string[] = [];
  if (coverage < 0.8) provisionalReasons.push("Limited skill coverage");
  if (lowExposure) provisionalReasons.push("Low exposure (<2 sets)");

  const rawZ = observedWeight > 0 ? weightedZSum / observedWeight : 0;
  const shifted = rawZ - (baseline.roleZShift[pos] ?? 0);
  const scaledZ = shifted / Math.max(0.45, baseline.compositeScale[pos] ?? 1);
  const dampedZ = scaledZ * confidence;

  const exactRating = clamp(
    6 + (dampedZ >= 0 ? 4 : 5) * Math.tanh(dampedZ / 2),
    1,
    10
  );

  return {
    playerId: pl.playerId,
    name: pl.name,
    position: pos,
    setsPlayed: sets,
    isActive: true,
    engineVersion: NEXTGEN_ENGINE_VERSION,
    coverage,
    confidence,
    lowExposure,
    limitedCoverage: coverage < 0.8,
    provisional: coverage < 0.8 || lowExposure,
    provisionalReasons,
    rawZ,
    calibratedZ: dampedZ,
    exactRating,
    displayRating: Math.round(exactRating),
    skills,
    diagnostics: {
      recErrorPctUsed: extracted.recErrorPctUsed,
      recSource: extracted.recSource,
      digQualitySource: extracted.digQualitySource,
    },
  };
}
