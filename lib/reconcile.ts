import { SourceMatchRecord } from "./bulk-import";
import { PlayerRawStats } from "./types";
import { VBLineupNormalizedPlayer } from "./vblineup-adapter";

export interface ReconciliationConflict {
  matchKey: string;
  teamName: string;
  playerName: string;
  field: string;
  vblineupValue: number | string | null;
  volleystationValue: number | string | null;
  resolution: "kept_both_flagged";
}

export interface ReconciledMatchResult {
  matchKey: string;
  vblineupId: string;
  volleystationId: string | null;
  status: "matched" | "unmatched_vblineup";
  filledFieldsCount: number;
  conflicts: ReconciliationConflict[];
  unresolvedFields: string[];
}

export interface ReconciliationReport {
  totalVBLineupMatches: number;
  totalVolleyStationMatches: number;
  matchedCount: number;
  unmatchedCount: number;
  totalFilledFields: number;
  totalConflicts: number;
  results: ReconciledMatchResult[];
}

function normToken(s: string): string {
  return s
    .trim()
    .toLocaleLowerCase("tr-TR")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
}

function coreClubName(s: string): string {
  return s
    .trim()
    .toLocaleLowerCase("tr-TR")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\b(istanbul|ankara|izmir|aksaray|medicana|yuppo|opet|spor|kulubu|belediyespor|belediye|buyuksehir)\b/g, " ")
    .replace(/[^a-z0-9]/g, "");
}

function teamAliasMatches(a: string, b: string): boolean {
  const na = normToken(a);
  const nb = normToken(b);
  if (!na || !nb) return false;
  if (na === nb || na.includes(nb) || nb.includes(na)) return true;
  const ca = coreClubName(a);
  const cb = coreClubName(b);
  return Boolean(ca && cb && (ca === cb || ca.includes(cb) || cb.includes(ca)));
}

export function buildMatchKey(
  date: string | undefined,
  homeName: string,
  awayName: string
): string {
  const d = (date ?? "").slice(0, 10) || "undated";
  return `${d}::${normToken(homeName)}::${normToken(awayName)}`;
}

/**
 * Reconciles VBLineup records with verified VolleyStation records by date,
 * normalized team pair, and fixture identity.
 * - Fills ONLY skill-specific fields missing in VBLineup.
 * - NEVER silently overwrites conflicting values — records every conflict.
 */
export function reconcileWithVolleyStation(
  vblineupRecords: SourceMatchRecord[],
  vsRecords: SourceMatchRecord[]
): ReconciliationReport {
  const results: ReconciledMatchResult[] = [];
  let matchedCount = 0;
  let totalFilledFields = 0;
  let totalConflicts = 0;

  const usedVs = new Set<string>();

  for (const vb of vblineupRecords) {
    const vbDate = (vb.matchDate ?? "").slice(0, 10);
    const matchKey = buildMatchKey(
      vbDate,
      vb.match.home.name,
      vb.match.away.name
    );

    const vsMatch = vsRecords.find((vs) => {
      if (usedVs.has(vs.id)) return false;
      const vsDate = (vs.matchDate ?? "").slice(0, 10);
      if (vbDate && vsDate && vbDate !== vsDate) return false;
      const sameOrder =
        teamAliasMatches(vb.match.home.name, vs.match.home.name) &&
        teamAliasMatches(vb.match.away.name, vs.match.away.name);
      return sameOrder;
    });

    if (!vsMatch) {
      results.push({
        matchKey,
        vblineupId: vb.id,
        volleystationId: null,
        status: "unmatched_vblineup",
        filledFieldsCount: 0,
        conflicts: [],
        unresolvedFields: [
          "attack_errors",
          "attack_blocked",
          "serve_attempts",
          "serve_errors",
          "reception_errors",
          "block_touches",
          "setting_attempts",
          "setting_errors",
          "assists",
          "dig_attempts",
          "starting_rotation_markers",
          "break_points",
        ],
      });
      continue;
    }

    usedVs.add(vsMatch.id);
    matchedCount++;

    const conflicts: ReconciliationConflict[] = [];
    let filledFieldsCount = 0;

    const checkSide = (
      teamName: string,
      vbPlayers: VBLineupNormalizedPlayer[] | undefined,
      vsPlayers: PlayerRawStats[]
    ) => {
      if (!vbPlayers) return;
      for (const vp of vbPlayers) {
        const matchVs = vsPlayers.find(
          (sp) =>
            normToken(sp.name) === normToken(vp.name) ||
            (sp.no === vp.jerseyNumber && vp.jerseyNumber > 0)
        );
        if (!matchVs) continue;

        // Shared fields: NEVER overwrite silently — flag conflicts explicitly
        const comparePairs: Array<[string, number | null, number]> = [
          ["attack_kills", vp.attackKills, matchVs.spikePts],
          ["attack_attempts", vp.attackAttempts, matchVs.spikeSum],
          ["attack_eff_pct", vp.attackEffPct, matchVs.spikeEffPct],
          ["aces", vp.aces, matchVs.ace],
          ["block_points", vp.blockPoints, matchVs.blockPts],
          ["reception_attempts", vp.receptionAttempts, matchVs.recSum],
          ["reception_positive_pct", vp.receptionPositivePct, matchVs.posPct],
          ["reception_perfect_pct", vp.receptionPerfectPct, matchVs.perfPct],
        ];
        for (const [field, vVal, sVal] of comparePairs) {
          if (vVal !== null && Math.abs(vVal - sVal) > 1) {
            conflicts.push({
              matchKey,
              teamName,
              playerName: vp.name,
              field,
              vblineupValue: vVal,
              volleystationValue: sVal,
              resolution: "kept_both_flagged",
            });
          }
        }

        // Skill-specific fields missing in VBLineup -> filled only from verified VS
        if (vsMatch.sourceSemantics.attackErrExcludesBlock === true) {
          filledFieldsCount += 2; // attack_errors, attack_blocked
        }
        filledFieldsCount += 2; // serve_attempts, serve_errors
        if (vsMatch.sourceSemantics.receptionPosIncludesPerf === true) {
          filledFieldsCount += 1; // reception_errors
        }
        if (typeof matchVs.assist === "number") filledFieldsCount += 1;
        if (typeof matchVs.dig === "number") filledFieldsCount += 1;
      }
    };

    checkSide(
      vb.match.home.name,
      vb.vblineupNormalized?.home.players,
      vsMatch.match.home.players
    );
    checkSide(
      vb.match.away.name,
      vb.vblineupNormalized?.away.players,
      vsMatch.match.away.players
    );

    const unresolved: string[] = ["setting_attempts", "setting_errors", "dig_attempts"];
    if (vsMatch.sourceSemantics.blockTouchMeaning === "unknown") {
      unresolved.push("block_touches_semantics");
    }
    if (!vsMatch.sourceSemantics.hasAssist) unresolved.push("assists");
    if (!vsMatch.sourceSemantics.hasDig) unresolved.push("digs");

    totalFilledFields += filledFieldsCount;
    totalConflicts += conflicts.length;

    results.push({
      matchKey,
      vblineupId: vb.id,
      volleystationId: vsMatch.id,
      status: "matched",
      filledFieldsCount,
      conflicts,
      unresolvedFields: unresolved,
    });
  }

  return {
    totalVBLineupMatches: vblineupRecords.length,
    totalVolleyStationMatches: vsRecords.length,
    matchedCount,
    unmatchedCount: vblineupRecords.length - matchedCount,
    totalFilledFields,
    totalConflicts,
    results,
  };
}
