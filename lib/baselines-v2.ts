import { Position } from "./types";

export type SkillKey =
  | "attack"
  | "reception"
  | "serve"
  | "block"
  | "setting"
  | "dig";

export type ScaleMethod =
  | "scaled_mad"
  | "pooled_nonzero_rms"
  | "pooled_nonzero_iqr"
  | "prior_fallback";

export interface SkillBaseline {
  median: number;
  /** Scaled MAD (1.4826 * MAD) or documented robust pooled/prior scale */
  scale: number;
  sampleCount: number;
  source: "historical" | "pooled" | "prior";
  scaleMethod?: ScaleMethod;
  notes?: string;
}

export interface CompetitionBaseline {
  baselineVersion: string;
  competition: string;
  calibrated: boolean;
  sourceDescription: string;
  createdAt: string;
  minSampleForEmpirical: number;
  skills: Record<Position, Record<SkillKey, SkillBaseline>>;
}

/**
 * Initial UNCALIBRATED provisional prior baseline for VolleyRate v2 pilot.
 *
 * Units: net skill contribution per participating/effective set (effSets).
 * - Attack: (spikePts - spikeErr - spikeBlock) / effSets
 * - Reception: (0.8 * perf + 0.4 * posOnly - 1.0 * recErr) / effSets
 * - Serve: (ace - serveErr) / effSets
 * - Block: blockPts / effSets (blockTouch weight = 0 until semantics confirmed)
 * - Setting: assist / effSets (missing in Format A)
 * - Dig: dig / effSets (missing in Format A)
 *
 * IMPORTANT: These priors are NOT trained or empirically validated on a
 * representative 30-50+ match pilot dataset. All ratings produced from this
 * baseline must be marked `uncalibrated: true`.
 */
function prior(median: number, scale: number): SkillBaseline {
  return {
    median,
    scale,
    sampleCount: 0,
    source: "prior",
  };
}

export const PILOT_PRIOR_BASELINE_V2: CompetitionBaseline = {
  baselineVersion: "v2-pilot-prior-0.1.0",
  competition: "Sultanlar Ligi / Comparable Women's Volleyball (Prior)",
  calibrated: false,
  sourceDescription:
    "Provisional uncalibrated prior baseline (0 historical pilot matches ingested). Replace with chronological 30-50 match pilot median/scaled-MAD snapshot before deployment.",
  createdAt: "2026-12-22",
  minSampleForEmpirical: 20,
  skills: {
    OH: {
      attack: prior(1.1, 1.3),
      reception: prior(1.4, 1.2),
      serve: prior(-0.15, 0.45),
      block: prior(0.3, 0.35),
      setting: prior(0.0, 0.5),
      dig: prior(1.8, 1.0),
    },
    OPP: {
      attack: prior(1.8, 1.6),
      reception: prior(0.0, 0.5),
      serve: prior(-0.15, 0.5),
      block: prior(0.4, 0.4),
      setting: prior(0.0, 0.5),
      dig: prior(1.5, 0.9),
    },
    MB: {
      attack: prior(1.0, 0.9),
      reception: prior(0.0, 0.5),
      serve: prior(-0.1, 0.35),
      block: prior(0.7, 0.55),
      setting: prior(0.0, 0.5),
      dig: prior(0.6, 0.5),
    },
    S: {
      attack: prior(0.2, 0.35),
      reception: prior(0.0, 0.5),
      serve: prior(-0.05, 0.4),
      block: prior(0.25, 0.3),
      setting: prior(7.5, 2.5),
      dig: prior(1.6, 0.9),
    },
    L: {
      attack: prior(0.0, 0.5),
      reception: prior(2.2, 1.4),
      serve: prior(0.0, 0.5),
      block: prior(0.0, 0.5),
      setting: prior(0.0, 0.5),
      dig: prior(2.6, 1.3),
    },
  },
};

export function computeMedian(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

export function computeScaledMAD(values: number[]): number {
  if (values.length === 0) return 0;
  const med = computeMedian(values);
  const deviations = values.map((v) => Math.abs(v - med));
  return 1.4826 * computeMedian(deviations);
}

function computeIQR(values: number[]): number {
  if (values.length < 4) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const q1 = sorted[Math.floor((sorted.length - 1) * 0.25)];
  const q3 = sorted[Math.floor((sorted.length - 1) * 0.75)];
  return q3 - q1;
}

/**
 * Computes a robust empirical SkillBaseline (median + scaled MAD) from an
 * external reference dataset. Never pass the match currently being rated.
 *
 * Zero-MAD fallback policy for sparse skills (e.g. ace/set, kill blocks/set
 * where >50% of active player-matches are 0):
 * 1. If `scaledMad >= 1e-6`: use `scaled_mad` directly.
 * 2. Otherwise try `pooledValues` (or `values`) non-zero observations:
 *    - If >= 10 non-zero values and IQR > 0: use `pooled_nonzero_iqr` (`IQR / 1.349`).
 *    - Else if >= 5 non-zero values: use `pooled_nonzero_rms` (`sqrt(mean(x^2))` over non-zero pool).
 * 3. Otherwise fall back to documented `fallback.scale` (`prior_fallback`).
 */
export function buildRobustBaseline(
  values: number[],
  fallback: SkillBaseline,
  minSample = 20,
  pooledValues?: number[]
): SkillBaseline {
  const finite = values.filter((v) => Number.isFinite(v));
  if (finite.length < minSample) {
    return {
      ...fallback,
      sampleCount: finite.length,
      source: finite.length > 0 ? "pooled" : "prior",
      scaleMethod: "prior_fallback",
      notes: `Insufficient sample count (${finite.length} < ${minSample}); retained prior fallback.`,
    };
  }
  const med = computeMedian(finite);
  const scaledMad = computeScaledMAD(finite);
  if (scaledMad >= 1e-6) {
    return {
      median: med,
      scale: scaledMad,
      sampleCount: finite.length,
      source: "historical",
      scaleMethod: "scaled_mad",
    };
  }

  // Zero-MAD fallback using pooled non-zero dispersion (never divides by 0)
  const sourcePool = (pooledValues ?? finite).filter((v) => Number.isFinite(v));
  const nonZero = sourcePool.filter((v) => Math.abs(v) > 1e-9);
  if (nonZero.length >= 10) {
    const iqrScale = computeIQR(nonZero) / 1.349;
    if (iqrScale >= 1e-6) {
      return {
        median: med,
        scale: iqrScale,
        sampleCount: finite.length,
        source: "pooled",
        scaleMethod: "pooled_nonzero_iqr",
        notes: `Zero-MAD on sparse skill; used pooled non-zero IQR/1.349 (n_nz=${nonZero.length}).`,
      };
    }
  }
  if (nonZero.length >= 5) {
    const rms = Math.sqrt(
      nonZero.reduce((acc, v) => acc + v * v, 0) / nonZero.length
    );
    if (rms >= 1e-6) {
      return {
        median: med,
        scale: rms,
        sampleCount: finite.length,
        source: "pooled",
        scaleMethod: "pooled_nonzero_rms",
        notes: `Zero-MAD on sparse skill; used pooled non-zero RMS (n_nz=${nonZero.length}).`,
      };
    }
  }

  return {
    median: med,
    scale: fallback.scale,
    sampleCount: finite.length,
    source: "pooled",
    scaleMethod: "prior_fallback",
    notes: "Zero-MAD with insufficient non-zero pooled observations; retained prior scale.",
  };
}
