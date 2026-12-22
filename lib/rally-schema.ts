/**
 * Offline Rally-Data Import Schema & Validator.
 *
 * NOTE: Pure schema/validation/metrics module. NO scraping or live fetching.
 * Requires explicit permission/export before automated collection.
 *
 * Validates every set strictly against official score, rejects duplicate or
 * incomplete rally records, handles replayed/challenge rallies cleanly, and
 * computes SO%, BP%, and R1-R6 rotation rates ONLY from verified complete sets.
 * Front/back-row attack splits remain unavailable unless an actual verified
 * `attackZone` or `lineupAtTouch` field exists on attack touches.
 */

export type RallySide = "home" | "away";
export type RallySkill =
  | "serve"
  | "reception"
  | "set"
  | "attack"
  | "block"
  | "dig"
  | "freeball";

export interface RallyTouch {
  order: number;
  team: RallySide;
  playerId: string;
  skill: RallySkill;
  quality: string | null;
  /** Attack location/zone on court (e.g., "4", "2", "pipe") — distinct from player row status. */
  attackZone?: string | null;
  /** Verified front/back-row status of attacker at touch time (independent of attackZone). */
  playerRowStatus?: "front" | "back" | null;
  /** Only populated when verified 6-player lineup-at-touch exists. */
  lineupAtTouch?: string[] | null;
}

export interface RallyRecord {
  rallyNumber: number;
  servingTeam: RallySide;
  winner: RallySide | null;
  replayed?: boolean;
  challengeOutcome?: "overturned" | "confirmed" | "inconclusive" | null;
  touches: RallyTouch[];
}

export interface RallySubstitution {
  afterRallyNumber: number;
  team: RallySide;
  playerOut: string;
  playerIn: string;
}

export interface RallySetRecord {
  setNumber: number;
  officialHomePoints: number;
  officialAwayPoints: number;
  startingRotation: {
    home: [string, string, string, string, string, string];
    away: [string, string, string, string, string, string];
  };
  substitutions: RallySubstitution[];
  rallies: RallyRecord[];
}

export interface RallyMatchRecord {
  schemaVersion: "volleyrate-rally-0.1";
  source: string;
  matchId: string;
  matchDate: string; // YYYY-MM-DD
  homeTeam: string;
  awayTeam: string;
  sets: RallySetRecord[];
}

export interface RallySetValidation {
  setNumber: number;
  complete: boolean;
  countedHomePoints: number;
  countedAwayPoints: number;
  officialHomePoints: number;
  officialAwayPoints: number;
  replayedCount: number;
  duplicateRallyNumbers: number[];
  errors: string[];
}

export interface RallyMatchValidation {
  valid: boolean;
  allSetsComplete: boolean;
  sets: RallySetValidation[];
  errors: string[];
}

export function validateRallyMatch(match: RallyMatchRecord): RallyMatchValidation {
  const errors: string[] = [];
  if (!match || match.schemaVersion !== "volleyrate-rally-0.1") {
    return { valid: false, allSetsComplete: false, sets: [], errors: ["Invalid schemaVersion"] };
  }
  if (!match.matchId || !/^\d{4}-\d{2}-\d{2}$/.test(match.matchDate)) {
    errors.push("Missing matchId or invalid matchDate (YYYY-MM-DD expected)");
  }
  if (!Array.isArray(match.sets) || match.sets.length === 0) {
    errors.push("Match must contain at least one set");
  }

  const setResults: RallySetValidation[] = [];
  let allSetsComplete = true;

  for (const s of match.sets ?? []) {
    const sErrors: string[] = [];
    const seen = new Set<number>();
    const dupes: number[] = [];
    let countedHome = 0;
    let countedAway = 0;
    let replayedCount = 0;

    let prevWinner: RallySide | null = null;
    for (const r of s.rallies ?? []) {
      if (seen.has(r.rallyNumber)) {
        dupes.push(r.rallyNumber);
        sErrors.push(`Set ${s.setNumber}: duplicate rallyNumber ${r.rallyNumber}`);
      }
      seen.add(r.rallyNumber);

      if (r.servingTeam !== "home" && r.servingTeam !== "away") {
        sErrors.push(`Set ${s.setNumber} R${r.rallyNumber}: invalid servingTeam`);
      }

      // Serving sequence check: winner of previous scored rally must serve next
      if (prevWinner !== null && r.servingTeam !== prevWinner) {
        sErrors.push(
          `Set ${s.setNumber} R${r.rallyNumber}: serving sequence mismatch (expected ${prevWinner}, got ${r.servingTeam})`
        );
      }

      // Check touch ordering & attackZone vs lineupAtTouch consistency
      if (Array.isArray(r.touches)) {
        for (let i = 1; i < r.touches.length; i += 1) {
          if (r.touches[i].order <= r.touches[i - 1].order) {
            sErrors.push(`Set ${s.setNumber} R${r.rallyNumber}: unordered touches`);
            break;
          }
        }
        for (const t of r.touches) {
          if (
            t.skill === "attack" &&
            t.attackZone &&
            Array.isArray(t.lineupAtTouch) &&
            t.lineupAtTouch.length === 6
          ) {
            const idx = t.lineupAtTouch.indexOf(t.playerId);
            const isFrontZone = ["2", "3", "4"].includes(t.attackZone);
            const isBackZone = ["1", "5", "6", "pipe"].includes(t.attackZone.toLowerCase());
            if (idx >= 0) {
              const isFrontRow = idx === 1 || idx === 2 || idx === 3;
              if (isFrontZone && !isFrontRow) {
                sErrors.push(
                  `Set ${s.setNumber} R${r.rallyNumber}: back-row player ${t.playerId} tagged with front-row attackZone ${t.attackZone}`
                );
              } else if (isBackZone && isFrontRow) {
                sErrors.push(
                  `Set ${s.setNumber} R${r.rallyNumber}: front-row player ${t.playerId} tagged with back-row attackZone ${t.attackZone}`
                );
              }
            }
          }
        }
      }

      if (r.replayed || r.winner === null) {
        replayedCount += 1;
        continue;
      }
      if (r.winner === "home") countedHome += 1;
      else if (r.winner === "away") countedAway += 1;
      else sErrors.push(`Set ${s.setNumber} R${r.rallyNumber}: invalid winner`);
      prevWinner = r.winner;
    }

    const scoreMatches =
      countedHome === s.officialHomePoints &&
      countedAway === s.officialAwayPoints;
    if (!scoreMatches) {
      sErrors.push(
        `Set ${s.setNumber}: score mismatch (counted ${countedHome}-${countedAway} vs official ${s.officialHomePoints}-${s.officialAwayPoints})`
      );
    }

    const complete = scoreMatches && dupes.length === 0 && sErrors.length === 0;
    if (!complete) allSetsComplete = false;

    setResults.push({
      setNumber: s.setNumber,
      complete,
      countedHomePoints: countedHome,
      countedAwayPoints: countedAway,
      officialHomePoints: s.officialHomePoints,
      officialAwayPoints: s.officialAwayPoints,
      replayedCount,
      duplicateRallyNumbers: dupes,
      errors: sErrors,
    });
  }

  return {
    valid: errors.length === 0 && setResults.every((s) => s.duplicateRallyNumbers.length === 0),
    allSetsComplete,
    sets: setResults,
    errors,
  };
}

export interface ComputedSideRallyMetrics {
  sideOutWon: number;
  sideOutTotal: number;
  sideOutPct: number | null;
  breakPointWon: number;
  breakPointTotal: number;
  breakPointPct: number | null;
  byRotation: Record<number, { soWon: number; soTotal: number; bpWon: number; bpTotal: number }>;
  frontBackAttackAvailable: boolean;
}

export interface RallyMetricsResult {
  completeSetsUsed: number;
  incompleteSetsSkipped: number;
  home: ComputedSideRallyMetrics;
  away: ComputedSideRallyMetrics;
}

function emptySide(): ComputedSideRallyMetrics {
  return {
    sideOutWon: 0,
    sideOutTotal: 0,
    sideOutPct: null,
    breakPointWon: 0,
    breakPointTotal: 0,
    breakPointPct: null,
    byRotation: {
      1: { soWon: 0, soTotal: 0, bpWon: 0, bpTotal: 0 },
      2: { soWon: 0, soTotal: 0, bpWon: 0, bpTotal: 0 },
      3: { soWon: 0, soTotal: 0, bpWon: 0, bpTotal: 0 },
      4: { soWon: 0, soTotal: 0, bpWon: 0, bpTotal: 0 },
      5: { soWon: 0, soTotal: 0, bpWon: 0, bpTotal: 0 },
      6: { soWon: 0, soTotal: 0, bpWon: 0, bpTotal: 0 },
    },
    frontBackAttackAvailable: false,
  };
}

function pct(won: number, tot: number): number | null {
  return tot > 0 ? Math.round((won / tot) * 1000) / 10 : null;
}

/**
 * Computes SO%, BP%, and R1-R6 rotation rates ONLY from validated complete sets.
 * Never fabricates front/back attack splits when attackZone/lineupAtTouch are absent.
 */
export function computeRallyMetrics(match: RallyMatchRecord): RallyMetricsResult {
  const validation = validateRallyMatch(match);
  const home = emptySide();
  const away = emptySide();
  let completeSetsUsed = 0;
  let incompleteSetsSkipped = 0;

  for (const s of match.sets ?? []) {
    const v = validation.sets.find((x) => x.setNumber === s.setNumber);
    if (!v || !v.complete) {
      incompleteSetsSkipped += 1;
      continue;
    }
    completeSetsUsed += 1;

    let homeRot = 1;
    let awayRot = 1;
    let prevServer: RallySide | null = null;

    const ordered = [...s.rallies].sort((a, b) => a.rallyNumber - b.rallyNumber);
    for (const r of ordered) {
      if (r.replayed || r.winner === null) continue;

      if (prevServer !== null && prevServer !== r.servingTeam) {
        if (r.servingTeam === "home") homeRot = (homeRot % 6) + 1;
        else awayRot = (awayRot % 6) + 1;
      }
      prevServer = r.servingTeam;

      // Track whether real front/back attack data exists
      for (const t of r.touches ?? []) {
        if (
          t.skill === "attack" &&
          (Boolean(t.attackZone) || (Array.isArray(t.lineupAtTouch) && t.lineupAtTouch.length === 6))
        ) {
          if (t.team === "home") home.frontBackAttackAvailable = true;
          else away.frontBackAttackAvailable = true;
        }
      }

      if (r.servingTeam === "home") {
        home.breakPointTotal += 1;
        home.byRotation[homeRot].bpTotal += 1;
        away.sideOutTotal += 1;
        away.byRotation[awayRot].soTotal += 1;
        if (r.winner === "home") {
          home.breakPointWon += 1;
          home.byRotation[homeRot].bpWon += 1;
        } else {
          away.sideOutWon += 1;
          away.byRotation[awayRot].soWon += 1;
        }
      } else {
        away.breakPointTotal += 1;
        away.byRotation[awayRot].bpTotal += 1;
        home.sideOutTotal += 1;
        home.byRotation[homeRot].soTotal += 1;
        if (r.winner === "away") {
          away.breakPointWon += 1;
          away.byRotation[awayRot].bpWon += 1;
        } else {
          home.sideOutWon += 1;
          home.byRotation[homeRot].soWon += 1;
        }
      }
    }
  }

  home.sideOutPct = pct(home.sideOutWon, home.sideOutTotal);
  home.breakPointPct = pct(home.breakPointWon, home.breakPointTotal);
  away.sideOutPct = pct(away.sideOutWon, away.sideOutTotal);
  away.breakPointPct = pct(away.breakPointWon, away.breakPointTotal);

  return { completeSetsUsed, incompleteSetsSkipped, home, away };
}
