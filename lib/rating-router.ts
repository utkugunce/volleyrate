import {
  rateSetterV1,
  SetterProfileMatchRow,
  SetterV1Baseline,
  SetterV1RatedResult,
} from "./scoring-setter-v1";
import {
  applyContextAdjustedAssistPct,
  PreMatchTeamContext,
  SetterContextParams,
} from "./scoring-setter-v1-context";
import {
  rateVBLineupPlayer,
  VBLineupBaseline,
  VBLineupRatedPlayer,
} from "./scoring-vblineup-v2";
import { VBLineupNormalizedPlayer } from "./vblineup-adapter";

export interface SetterSeasonSummaryInsight {
  assists: number | null;
  assist_pct: number | null;
  setting_errors: number | null;
  difficult_ball_assists: number | null;
  difficult_ball_pct: number | null;
  setting_eff: number | null;
}

export interface SetterEnrichmentFile {
  schema_version?: string;
  setters_count?: number;
  expected_setter_match_rows?: number;
  matched_setter_match_rows?: number;
  coverage_pct?: number;
  profiles?: Record<
    string,
    {
      name: string;
      team: string;
      profile_url?: string;
      season_summary?: SetterSeasonSummaryInsight | null;
      lag_missing_match_ids?: string[];
    }
  >;
  rows: Record<string, SetterProfileMatchRow>;
}

export interface SetterFrozenBaselineBundle extends SetterV1Baseline {
  contextParams?: SetterContextParams;
  validationNote?: string;
}

export interface UnifiedRatedPlayer
  extends Omit<VBLineupRatedPlayer, "engineVersion"> {
  engineVersion: string;
  setterV1?: SetterV1RatedResult;
  missingSkills?: string[];
  lowExposure?: boolean;
}

/**
 * Unified rating router:
 * - Non-setters (OH, OPP, MB, L): ALWAYS delegates to frozen rateVBLineupPlayer untouched.
 * - Setters (S): when setter enrichment & baseline are loaded, applies frozen λ=0.50
 *   context-adjusted Setter Rating v1 with >=80% sufficient-coverage policy.
 *   Otherwise preserves original v2 provisional setter rating.
 */
export function ratePlayerUnified(params: {
  player: VBLineupNormalizedPlayer;
  matchId: string;
  teamName: string;
  v2Baseline: VBLineupBaseline;
  preCtx?: Map<string, PreMatchTeamContext>;
  setterEnrichment?: SetterEnrichmentFile | null;
  setterBaseline?: SetterFrozenBaselineBundle | null;
  ratingCache?: Map<string, UnifiedRatedPlayer>;
}): UnifiedRatedPlayer {
  const cacheKey = params.ratingCache
    ? `${params.matchId}::${params.teamName}::${params.player.playerId}`
    : null;
  if (cacheKey && params.ratingCache?.has(cacheKey)) {
    return params.ratingCache.get(cacheKey)!;
  }

  const baseV2 = rateVBLineupPlayer(params.player, params.v2Baseline);

  if (
    params.player.position !== "S" ||
    !params.setterEnrichment ||
    !params.setterBaseline
  ) {
    if (cacheKey && params.ratingCache) params.ratingCache.set(cacheKey, baseV2);
    return baseV2;
  }

  const rawRow =
    params.setterEnrichment.rows[`${params.player.playerId}::${params.matchId}`] ??
    null;

  const adjustedRow = params.setterBaseline.contextParams
    ? applyContextAdjustedAssistPct(
        rawRow,
        params.preCtx?.get(`${params.teamName}::${params.matchId}`),
        params.setterBaseline.contextParams
      )
    : rawRow;

  const sr = rateSetterV1(
    params.player,
    params.matchId,
    adjustedRow,
    params.setterBaseline,
    params.v2Baseline
  );

  const out: UnifiedRatedPlayer = {
    ...baseV2,
    engineVersion: sr.engineVersion,
    baselineVersion: sr.baselineVersion,
    coverage: sr.coverage,
    confidence: sr.confidence,
    limitedCoverage: !sr.sufficientCoverage,
    provisional: sr.provisional,
    provisionalReasons: sr.provisionalReasons,
    missingSkills: sr.missingSkills,
    lowExposure: sr.lowExposure,
    rawZ: sr.rawZ,
    calibratedZ: sr.calibratedZ,
    exactRating: sr.exactRating,
    displayRating: sr.displayRating,
    setterV1: sr,
  };
  if (cacheKey && params.ratingCache) params.ratingCache.set(cacheKey, out);
  return out;
}
