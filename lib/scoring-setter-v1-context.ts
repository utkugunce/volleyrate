import { SetterProfileMatchRow } from "./scoring-setter-v1";
import { VBLineupNormalizedMatch } from "./vblineup-adapter";

export interface SetterContextParams {
  muAssist: number;
  muPreAtk: number;
  muPreRec: number;
  betaAtk: number;
  betaRec: number;
  lambda: number;
  atkShrinkK: number;
  recShrinkK: number;
}

export interface PreMatchTeamContext {
  preAtkEff: number | null;
  preRecPos: number | null;
  atkAttempts: number;
  recAttempts: number;
}

/**
 * Builds strictly causal pre-match teammate finishing and reception context.
 * Matches played on calendar date `d` ONLY observe team stats from dates `< d`.
 * Setter self-attacks are excluded from teammate finishing quality.
 */
export function buildCausalPreMatchContext(
  matches: VBLineupNormalizedMatch[]
): Map<string, PreMatchTeamContext> {
  const result = new Map<string, PreMatchTeamContext>();
  const teamHist = new Map<
    string,
    { atkNum: number; atkDen: number; recNum: number; recDen: number }
  >();

  const dates = Array.from(new Set(matches.map((m) => m.matchDate))).sort();

  for (const d of dates) {
    const dayMatches = matches.filter((m) => m.matchDate === d);

    // 1. Snapshot strictly earlier (< d) history before any date-d results
    for (const m of dayMatches) {
      for (const side of [m.home, m.away]) {
        const h = teamHist.get(side.name) ?? {
          atkNum: 0,
          atkDen: 0,
          recNum: 0,
          recDen: 0,
        };
        result.set(`${side.name}::${m.matchId}`, {
          preAtkEff: h.atkDen > 0 ? h.atkNum / h.atkDen : null,
          preRecPos: h.recDen > 0 ? h.recNum / h.recDen : null,
          atkAttempts: h.atkDen,
          recAttempts: h.recDen,
        });
      }
    }

    // 2. Update cumulative history with completed date-d matches
    for (const m of dayMatches) {
      if (!m.boxscoreComplete) continue;
      for (const side of [m.home, m.away]) {
        const h = teamHist.get(side.name) ?? {
          atkNum: 0,
          atkDen: 0,
          recNum: 0,
          recDen: 0,
        };
        for (const p of side.players) {
          if (!p.isActive || p.position === "S") continue;
          if ((p.attackAttempts ?? 0) > 0 && p.attackEffPct !== null) {
            h.atkNum += p.attackEffPct * p.attackAttempts!;
            h.atkDen += p.attackAttempts!;
          }
          if ((p.receptionAttempts ?? 0) > 0 && p.receptionPositivePct !== null) {
            h.recNum += p.receptionPositivePct * p.receptionAttempts!;
            h.recDen += p.receptionAttempts!;
          }
        }
        teamHist.set(side.name, h);
      }
    }
  }

  return result;
}

/**
 * Applies regularized, shrunk context adjustment to assist_pct without
 * mutating the raw enrichment record or inventing any setting attempts.
 */
export function applyContextAdjustedAssistPct(
  enrichment: SetterProfileMatchRow | null,
  ctx: PreMatchTeamContext | undefined,
  params: SetterContextParams
): SetterProfileMatchRow | null {
  if (!enrichment || enrichment.assist_pct === null || !ctx) return enrichment;
  if (ctx.preAtkEff === null || ctx.preRecPos === null) return enrichment;

  const wAtk = ctx.atkAttempts / (ctx.atkAttempts + params.atkShrinkK);
  const wRec = ctx.recAttempts / (ctx.recAttempts + params.recShrinkK);
  const expShift =
    params.betaAtk * wAtk * (ctx.preAtkEff - params.muPreAtk) +
    params.betaRec * wRec * (ctx.preRecPos - params.muPreRec);

  return {
    ...enrichment,
    assist_pct: Math.max(
      0,
      Math.min(100, enrichment.assist_pct - params.lambda * expShift)
    ),
  };
}
