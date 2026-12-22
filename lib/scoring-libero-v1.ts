/**
 * FROZEN PILOT: Libero v1 (`LA_RoleAware`) — offline comparison only.
 *
 * Does NOT alter official v2 or Setter v1 ratings, baselines, or MVP eligibility.
 *
 * ROLE CLASSIFICATION (strictly pre-match `match_date < d` opportunity history):
 *   - Requires priorMatches >= 3 AND (priorRecAtt + priorDigs) >= 25.
 *   - Uncertain / insufficient history -> `neutral` (50 / 10 / 30 / 10).
 *   - `recShare > 0.62` -> `rec` specialist (58 / 12 / 22 / 8).
 *   - `recShare < 0.42` -> `def` specialist (42 / 8 / 38 / 12).
 *   - Otherwise -> `neutral` (50 / 10 / 30 / 10).
 *
 * REGULARIZATION:
 *   - Dispersion floors widened: `dig_quality >= 12.0`, `reception_quality >= 0.16`.
 *   - Exposure confidence: `clamp(setsPlayed / 3, 0.35, 1.0)`.
 *
 * VALIDATION LIMITATION:
 *   `LA_RoleAware` and its dispersion floors were selected after inspecting the
 *   2026-11-22 chronological holdout split (63 train / 31 holdout matches).
 *   Therefore it is NOT independently validated; reserve all future matches
 *   for genuine fresh out-of-sample validation.
 */

import {
  LiberoProfileEnrichmentRow,
  NextGenBaseline,
  NextGenRatedResult,
  NextGenRoleWeights,
  rateNextGenPlayer,
} from "./scoring-nextgen-pilot";
import { VBLineupNormalizedPlayer } from "./vblineup-adapter";

export const LIBERO_V1_ENGINE_VERSION = "libero-v1.0.0-role-aware-frozen";

export const LIBERO_V1_THRESHOLDS = {
  minPriorMatches: 3,
  minPriorOpportunities: 25,
  recSpecialistMinShare: 0.62,
  defSpecialistMaxShare: 0.42,
} as const;

export const LIBERO_V1_WEIGHTS: Record<"neutral" | "rec" | "def", NextGenRoleWeights> = {
  neutral: { reception_quality: 0.5, reception_workload: 0.1, dig_quality: 0.3, dig_workload: 0.1 },
  rec: { reception_quality: 0.58, reception_workload: 0.12, dig_quality: 0.22, dig_workload: 0.08 },
  def: { reception_quality: 0.42, reception_workload: 0.08, dig_quality: 0.38, dig_workload: 0.12 },
};

export const LIBERO_V1_VALIDATION_NOTE =
  "LA_RoleAware selected after 2026-11-22 holdout inspection; NOT independently validated. Reserve future matches for fresh validation.";

export interface LiberoPriorHistory {
  matches: number;
  recAtt: number;
  digs: number;
}

export function classifyLiberoRoleCausal(
  prior?: LiberoPriorHistory | null
): "neutral" | "rec" | "def" {
  if (
    !prior ||
    prior.matches < LIBERO_V1_THRESHOLDS.minPriorMatches ||
    prior.recAtt + prior.digs < LIBERO_V1_THRESHOLDS.minPriorOpportunities
  ) {
    return "neutral";
  }
  const recShare = prior.recAtt / (prior.recAtt + prior.digs);
  if (recShare > LIBERO_V1_THRESHOLDS.recSpecialistMinShare) return "rec";
  if (recShare < LIBERO_V1_THRESHOLDS.defSpecialistMaxShare) return "def";
  return "neutral";
}

export function rateLiberoV1Frozen(
  player: VBLineupNormalizedPlayer,
  baseline: NextGenBaseline,
  libRow?: LiberoProfileEnrichmentRow | null,
  prior?: LiberoPriorHistory | null
): NextGenRatedResult & { roleTag: "neutral" | "rec" | "def"; validationNote: string } {
  const roleTag = classifyLiberoRoleCausal(prior);
  const rated = rateNextGenPlayer(player, baseline, libRow, LIBERO_V1_WEIGHTS[roleTag]);
  return {
    ...rated,
    engineVersion: LIBERO_V1_ENGINE_VERSION,
    roleTag,
    validationNote: LIBERO_V1_VALIDATION_NOTE,
  };
}
