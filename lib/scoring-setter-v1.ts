import {
  rateVBLineupPlayer,
  VBLineupBaseline,
} from "./scoring-vblineup-v2";
import { VBLineupNormalizedPlayer } from "./vblineup-adapter";

export const SETTER_V1_ENGINE_VERSION = "setter-v1.0.0-ctx-L0.50-frozen";
/**
 * NOTE: lambda = 0.50 was selected after inspecting the 37-match chronological
 * holdout split; it is frozen here for local pilot use and is NOT independently
 * validated. Reserve future matches as fresh evaluation data.
 */
export const SETTER_V1_FROZEN_LAMBDA = 0.5;

export interface SetterProfileMatchRow {
  player_id: string;
  match_id: string;
  source_url: string;
  profile_url: string;
  fetched_at: string;
  sets_played: number | null;
  assists: number | null;
  assist_pct: number | null;
  setting_errors: number | null;
  setting_attempts: null;
  digs: number | null;
  dig_success_pct: number | null;
}

export interface SetterSkillStat {
  median: number;
  scale: number;
  floorApplied: boolean;
}

export interface SetterV1Baseline {
  baselineVersion: string;
  engineVersion: typeof SETTER_V1_ENGINE_VERSION;
  calibrated: boolean;
  calibrationMatches: number;
  calibrationRows: number;
  assistPct: SetterSkillStat;
  settingErrPerSet: SetterSkillStat;
  priorAssistPct: number;
  shrinkKAttempts: number;
  compositeScale: number;
  compositeShift: number;
}

export const SETTER_V1_FALLBACK_BASELINE: SetterV1Baseline = {
  baselineVersion: "setter-v1-uncalibrated-prior",
  engineVersion: SETTER_V1_ENGINE_VERSION,
  calibrated: false,
  calibrationMatches: 0,
  calibrationRows: 0,
  assistPct: { median: 43.0, scale: 9.0, floorApplied: true },
  settingErrPerSet: { median: 0.2, scale: 0.35, floorApplied: true },
  priorAssistPct: 43.0,
  shrinkKAttempts: 25,
  compositeScale: 1.0,
  compositeShift: 0.0,
};

export interface SetterV1RatedResult {
  engineVersion: typeof SETTER_V1_ENGINE_VERSION;
  baselineVersion: string;
  playerId: string;
  name: string;
  matchId: string;
  setsPlayed: number;
  isActive: boolean;
  coverage: number;
  confidence: number;
  provisional: boolean;
  provisionalReasons: string[];
  missingSkills: string[];
  lowExposure: boolean;
  sufficientCoverage: boolean;
  mvpEligible: boolean; // true only when setting stats observed & coverage >= 0.80 (still pilot-gated in UI if desired)
  rawSetting: {
    assists: number | null;
    assistPct: number | null;
    settingErrors: number | null;
    estAttemptWindow: [number, number] | null;
    shrunkAssistPct: number | null;
  };
  breakdown: {
    assistEffZ: number;
    assistEffContrib: number;
    settingErrZ: number;
    settingErrContrib: number;
    attackZ: number;
    attackContrib: number;
    serveZ: number;
    serveContrib: number;
    blockZ: number;
    blockContrib: number;
    digZ: number;
    digContrib: number;
  };
  rawZ: number;
  calibratedZ: number;
  exactRating: number;
  displayRating: number;
}

// Initial hypothesis weights: 65% setting (45% assist efficiency + 20% inverse setting errors)
// + 35% existing individual non-setting metrics (attack/serve/block/dig).
export const SETTER_V1_WEIGHTS = {
  assistEff: 0.45,
  settingErr: 0.20,
  attack: 0.05,
  serve: 0.12,
  block: 0.10,
  dig: 0.08,
} as const;

const Z_CLIP = 3.0;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function robustStat(values: number[], minScale: number): SetterSkillStat {
  if (values.length === 0) {
    return { median: 0, scale: minScale, floorApplied: true };
  }
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 0
      ? (sorted[mid - 1] + sorted[mid]) / 2
      : sorted[mid];
  const absDevs = sorted
    .map((v) => Math.abs(v - median))
    .sort((a, b) => a - b);
  const mad =
    absDevs.length % 2 === 0
      ? (absDevs[mid - 1] + absDevs[mid]) / 2
      : absDevs[mid];
  const scaled = 1.4826 * mad;
  const floorApplied = scaled < minScale;
  return {
    median,
    scale: floorApplied ? minScale : scaled,
    floorApplied,
  };
}

/**
 * Computes a valid plausible attempt interval consistent with integer `assists`
 * and 1-decimal-place rounded `assist_pct`, strictly for sample shrinkage.
 * NEVER fabricates a single "exact" attempt count when ambiguous.
 */
export function estimateAssistAttemptInterval(
  assists: number | null,
  assistPct: number | null
): [number, number] | null {
  if (
    assists === null ||
    assistPct === null ||
    assists <= 0 ||
    assistPct <= 0 ||
    assistPct > 100
  ) {
    return null;
  }
  const loPct = Math.max(0.05, (assistPct - 0.05) / 100);
  const hiPct = Math.min(1.0, (assistPct + 0.05) / 100);
  const minAtt = Math.max(assists, Math.ceil(assists / hiPct));
  const maxAtt = Math.max(minAtt, Math.floor(assists / loPct));
  return [minAtt, maxAtt];
}

export function rateSetterV1(
  player: VBLineupNormalizedPlayer,
  matchId: string,
  enrichment: SetterProfileMatchRow | null,
  setterBaseline: SetterV1Baseline,
  v2Baseline: VBLineupBaseline
): SetterV1RatedResult {
  const setsPlayed = player.setsPlayed ?? 0;
  const isActive = player.isActive && setsPlayed > 0;
  const baseResult: SetterV1RatedResult = {
    engineVersion: SETTER_V1_ENGINE_VERSION,
    baselineVersion: setterBaseline.baselineVersion,
    playerId: player.playerId,
    name: player.name,
    matchId,
    setsPlayed,
    isActive,
    coverage: 0,
    confidence: 0,
    provisional: true,
    provisionalReasons: [],
    missingSkills: [],
    lowExposure: setsPlayed < 3,
    sufficientCoverage: false,
    mvpEligible: false,
    rawSetting: {
      assists: enrichment?.assists ?? null,
      assistPct: enrichment?.assist_pct ?? null,
      settingErrors: enrichment?.setting_errors ?? null,
      estAttemptWindow: null,
      shrunkAssistPct: null,
    },
    breakdown: {
      assistEffZ: 0,
      assistEffContrib: 0,
      settingErrZ: 0,
      settingErrContrib: 0,
      attackZ: 0,
      attackContrib: 0,
      serveZ: 0,
      serveContrib: 0,
      blockZ: 0,
      blockContrib: 0,
      digZ: 0,
      digContrib: 0,
    },
    rawZ: 0,
    calibratedZ: 0,
    exactRating: 6.0,
    displayRating: 6,
  };

  if (!isActive) {
    baseResult.provisionalReasons = ["inactive_zero_sets"];
    return baseResult;
  }

  const reasons: string[] = [];
  let observedWeight = 0;

  // 1. Existing individual non-setting metrics from frozen v2 engine
  const v2 = rateVBLineupPlayer(player, v2Baseline);
  const atkZ = v2.skills.attack.observed ? v2.skills.attack.zClipped : 0;
  const srvZ = v2.skills.serve.observed ? v2.skills.serve.zClipped : 0;
  const blkZ = v2.skills.block.observed ? v2.skills.block.zClipped : 0;
  const digZ = v2.skills.dig.observed ? v2.skills.dig.zClipped : 0;

  const missingSkills: string[] = [];
  if (!v2.skills.attack.observed) missingSkills.push("attack");
  if (!v2.skills.serve.observed) missingSkills.push("serve");
  if (!v2.skills.block.observed) missingSkills.push("block");
  if (!v2.skills.dig.observed) missingSkills.push("dig");

  if (v2.skills.attack.observed) observedWeight += SETTER_V1_WEIGHTS.attack;
  if (v2.skills.serve.observed) observedWeight += SETTER_V1_WEIGHTS.serve;
  if (v2.skills.block.observed) observedWeight += SETTER_V1_WEIGHTS.block;
  if (v2.skills.dig.observed) observedWeight += SETTER_V1_WEIGHTS.dig;

  // 2. Setting metrics from profile enrichment (strictly distinguish missing vs 0)
  let assistEffZ = 0;
  let settingErrZ = 0;
  let attemptWindow: [number, number] | null = null;
  let shrunkAssistPct: number | null = null;
  let hasAssistPct = false;
  let hasSettingErrors = false;

  if (!enrichment) {
    reasons.push("missing_setting_profile_row");
    missingSkills.push("assist_pct", "setting_errors");
  } else {
    // 2a. Assist efficiency (avoids double-counting raw assists + assist%)
    if (enrichment.assist_pct === null) {
      reasons.push("missing_assist_pct");
      missingSkills.push("assist_pct");
    } else {
      hasAssistPct = true;
      observedWeight += SETTER_V1_WEIGHTS.assistEff;
      attemptWindow = estimateAssistAttemptInterval(
        enrichment.assists,
        enrichment.assist_pct
      );
      // Conservative lower bound of plausible attempts for sample shrinkage
      const shrinkCount = attemptWindow
        ? attemptWindow[0]
        : Math.max(0, setsPlayed * 8);
      const k = setterBaseline.shrinkKAttempts;
      shrunkAssistPct =
        (enrichment.assist_pct * shrinkCount +
          setterBaseline.priorAssistPct * k) /
        (shrinkCount + k);
      assistEffZ = clamp(
        (shrunkAssistPct - setterBaseline.assistPct.median) /
          setterBaseline.assistPct.scale,
        -Z_CLIP,
        Z_CLIP
      );
    }

    // 2b. Inverse setting error rate (observed 0 is strictly distinct from null)
    if (enrichment.setting_errors === null) {
      reasons.push("missing_setting_errors");
      missingSkills.push("setting_errors");
    } else {
      hasSettingErrors = true;
      observedWeight += SETTER_V1_WEIGHTS.settingErr;
      const errPerSet = enrichment.setting_errors / Math.max(1, setsPlayed);
      settingErrZ = clamp(
        -(errPerSet - setterBaseline.settingErrPerSet.median) /
          setterBaseline.settingErrPerSet.scale,
        -Z_CLIP,
        Z_CLIP
      );
    }
  }

  const coverage = clamp(observedWeight, 0, 1);
  // Consistent coverage policy: both actual setting fields observed AND weighted coverage >= 80%
  const sufficientCoverage =
    hasAssistPct && hasSettingErrors && coverage >= 0.8;
  const lowExposure = setsPlayed < 3;
  // Limited minutes/sets still shrink smoothly toward 6.0
  const confidence = clamp(setsPlayed / 3, 0, 1);
  const provisional = !sufficientCoverage;
  const mvpEligible = sufficientCoverage;

  const assistEffContrib = assistEffZ * SETTER_V1_WEIGHTS.assistEff;
  const settingErrContrib = settingErrZ * SETTER_V1_WEIGHTS.settingErr;
  const attackContrib = atkZ * SETTER_V1_WEIGHTS.attack;
  const serveContrib = srvZ * SETTER_V1_WEIGHTS.serve;
  const blockContrib = blkZ * SETTER_V1_WEIGHTS.block;
  const digContrib = digZ * SETTER_V1_WEIGHTS.dig;

  const rawZ =
    assistEffContrib +
    settingErrContrib +
    attackContrib +
    serveContrib +
    blockContrib +
    digContrib;

  const calibratedZ =
    ((rawZ - setterBaseline.compositeShift) / setterBaseline.compositeScale) *
    confidence;

  const exactRating = clamp(
    6.0 + (calibratedZ >= 0 ? 4.0 : 5.0) * Math.tanh(calibratedZ / 2.0),
    1.0,
    10.0
  );

  return {
    engineVersion: SETTER_V1_ENGINE_VERSION,
    baselineVersion: setterBaseline.baselineVersion,
    playerId: player.playerId,
    name: player.name,
    matchId,
    setsPlayed,
    isActive: true,
    coverage,
    confidence,
    provisional,
    provisionalReasons: reasons,
    missingSkills,
    lowExposure,
    sufficientCoverage,
    mvpEligible,
    rawSetting: {
      assists: enrichment?.assists ?? null,
      assistPct: enrichment?.assist_pct ?? null,
      settingErrors: enrichment?.setting_errors ?? null,
      estAttemptWindow: attemptWindow,
      shrunkAssistPct,
    },
    breakdown: {
      assistEffZ,
      assistEffContrib,
      settingErrZ,
      settingErrContrib,
      attackZ: atkZ,
      attackContrib,
      serveZ: srvZ,
      serveContrib,
      blockZ: blkZ,
      blockContrib,
      digZ: digZ,
      digContrib,
    },
    rawZ,
    calibratedZ,
    exactRating,
    displayRating: Math.round(exactRating),
  };
}

/**
 * Calibrates a versioned SetterV1Baseline strictly from chronological training rows.
 * Zero holdout leakage: caller passes only training-split match rows.
 */
export function fitSetterV1Baseline(
  trainItems: Array<{
    player: VBLineupNormalizedPlayer;
    matchId: string;
    enrichment: SetterProfileMatchRow | null;
  }>,
  v2Baseline: VBLineupBaseline,
  baselineVersion = "setter-v1-chrono-2026-12-22"
): SetterV1Baseline {
  const assistPcts: number[] = [];
  const errPerSets: number[] = [];
  const trainMatchIds = new Set<string>();

  for (const item of trainItems) {
    if (!item.player.isActive || (item.player.setsPlayed ?? 0) <= 0) continue;
    if (!item.enrichment) continue;
    trainMatchIds.add(item.matchId);
    if (item.enrichment.assist_pct !== null) {
      assistPcts.push(item.enrichment.assist_pct);
    }
    if (item.enrichment.setting_errors !== null) {
      errPerSets.push(
        item.enrichment.setting_errors / Math.max(1, item.player.setsPlayed ?? 1)
      );
    }
  }

  const assistStat = robustStat(assistPcts, 5.0);
  const errStat = robustStat(errPerSets, 0.25);

  const stage1: SetterV1Baseline = {
    baselineVersion,
    engineVersion: SETTER_V1_ENGINE_VERSION,
    calibrated: true,
    calibrationMatches: trainMatchIds.size,
    calibrationRows: assistPcts.length,
    assistPct: assistStat,
    settingErrPerSet: errStat,
    priorAssistPct: assistStat.median,
    shrinkKAttempts: 25,
    compositeScale: 1.0,
    compositeShift: 0.0,
  };

  // Second pass: calibrate composite shift & scale on full-coverage training rows
  const rawZs: number[] = [];
  for (const item of trainItems) {
    if (!item.player.isActive || !item.enrichment) continue;
    const r = rateSetterV1(
      item.player,
      item.matchId,
      item.enrichment,
      stage1,
      v2Baseline
    );
    if (!r.provisional) rawZs.push(r.rawZ);
  }
  const compStat = robustStat(rawZs, 0.35);

  return {
    ...stage1,
    compositeShift: compStat.median,
    compositeScale: compStat.scale,
  };
}
