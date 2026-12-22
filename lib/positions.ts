import { PlayerRawStats, Position } from "./types";

export const POSITION_CYCLE: Position[] = ["OH", "OPP", "MB", "S", "L"];

export function getNextPosition(current: Position): Position {
  const idx = POSITION_CYCLE.indexOf(current);
  if (idx === -1) return "OH";
  return POSITION_CYCLE[(idx + 1) % POSITION_CYCLE.length];
}

export const POSITION_LABELS: Record<Position, string> = {
  OH: "Smaçör",
  OPP: "Pasör Çaprazı",
  MB: "Orta Oyuncu",
  S: "Pasör",
  L: "Libero",
};

export function isPlayerActive(player: PlayerRawStats): boolean {
  const hasSetActivity = player.sets.some((s) => s.trim() !== "");
  const hasStatActivity =
    player.pts !== 0 ||
    player.bp !== 0 ||
    player.bal !== 0 ||
    player.serveSum !== 0 ||
    player.serveErr !== 0 ||
    player.ace !== 0 ||
    player.recSum !== 0 ||
    player.recErr !== 0 ||
    player.spikeSum !== 0 ||
    player.spikeErr !== 0 ||
    player.spikeBlock !== 0 ||
    player.spikePts !== 0 ||
    player.blockPts !== 0 ||
    player.blockTouch !== 0 ||
    (player.dig ?? 0) !== 0 ||
    (player.assist ?? 0) !== 0;

  return hasSetActivity || hasStatActivity;
}

function getStartingRotation(player: PlayerRawStats, setIndex: number): number | null {
  const marker = player.sets[setIndex]?.trim();
  if (marker && /^[1-6]$/.test(marker)) {
    return parseInt(marker, 10);
  }
  return null;
}

/**
 * Automatically detects each player's position (L, S, OPP, OH, MB) using
 * starting rotation numbers (S1..S5) and stat profiles.
 */
export function detectTeamPositions(
  players: PlayerRawStats[]
): Record<string, Position> {
  const positions: Record<string, Position> = {};
  const assigned = new Set<string>();

  // 1. Libero (L)
  for (const p of players) {
    if (
      p.isLibero ||
      (p.spikeSum === 0 && p.serveSum === 0 && p.blockPts === 0 && p.recSum > 0)
    ) {
      positions[p.id] = "L";
      assigned.add(p.id);
    }
  }

  // 2. Setter (S)
  const setterCandidates = players.filter((p) => {
    if (assigned.has(p.id)) return false;
    if ((p.assist ?? 0) >= 10) return true;
    return (
      p.recSum <= 2 &&
      p.spikeSum <= 6 &&
      p.serveSum >= 6 &&
      p.blockPts <= 3
    );
  });

  let mainSetter: PlayerRawStats | null = null;
  if (setterCandidates.length > 0) {
    // Pick main setter by highest serveSum, tie-break by lowest spikeSum
    const sorted = [...setterCandidates].sort((a, b) => {
      if ((b.assist ?? 0) !== (a.assist ?? 0)) {
        return (b.assist ?? 0) - (a.assist ?? 0);
      }
      if (b.serveSum !== a.serveSum) return b.serveSum - a.serveSum;
      return a.spikeSum - b.spikeSum;
    });
    mainSetter = sorted[0];
    for (const sc of setterCandidates) {
      positions[sc.id] = "S";
      assigned.add(sc.id);
    }
  }

  // 3. Opposite (OPP)
  const oppCandidates = players.filter(
    (p) => !assigned.has(p.id) && p.recSum <= 3
  );

  let mainOpp: PlayerRawStats | null = null;

  if (mainSetter) {
    // Look for player starting in the same set at opposite rotation (|pos - setterPos| === 3)
    const rotationMatches = oppCandidates.filter((p) => {
      for (let s = 0; s < 5; s++) {
        const sPos = getStartingRotation(mainSetter!, s);
        const pPos = getStartingRotation(p, s);
        if (sPos !== null && pPos !== null && Math.abs(pPos - sPos) === 3) {
          return true;
        }
      }
      return false;
    });

    if (rotationMatches.length > 0) {
      rotationMatches.sort((a, b) => b.spikeSum - a.spikeSum);
      mainOpp = rotationMatches[0];
    }
  }

  // Fallback: recSum <= 3 && spikeSum >= 12 highest attack volume
  if (!mainOpp) {
    const highAttackOpps = oppCandidates
      .filter((p) => p.spikeSum >= 12)
      .sort((a, b) => b.spikeSum - a.spikeSum);
    if (highAttackOpps.length > 0) {
      mainOpp = highAttackOpps[0];
    }
  }

  if (mainOpp) {
    positions[mainOpp.id] = "OPP";
    assigned.add(mainOpp.id);
  }

  // 4. Outside Hitter (OH) - not L and recSum >= 5
  for (const p of players) {
    if (assigned.has(p.id)) continue;
    if (p.recSum >= 5) {
      positions[p.id] = "OH";
      assigned.add(p.id);
    }
  }

  // 5. Middle Blocker (MB), Backup Opposite (OPP), and remaining players
  for (const p of players) {
    if (assigned.has(p.id)) continue;
    const blockActivity = p.blockPts + p.blockTouch;

    // Backup/substitute OPP profile: virtually no reception, clear attack attempts,
    // and minimal block presence relative to attack volume (e.g., Stysiak subbing for Vargas).
    // Never classify high-block middle blockers (like Eda Erdem) as OPP just for spikeSum >= 15.
    const isBackupOpp =
      p.recSum <= 2 &&
      p.spikeSum >= 6 &&
      blockActivity <= 3 &&
      p.blockPts <= 1 &&
      p.spikeSum >= blockActivity * 3;

    if (isBackupOpp) {
      positions[p.id] = "OPP";
    } else if (p.recSum <= 4 && blockActivity >= 2) {
      positions[p.id] = "MB";
    } else if (p.recSum <= 4) {
      positions[p.id] = "MB";
    } else {
      positions[p.id] = "OH";
    }
    assigned.add(p.id);
  }

  return positions;
}
