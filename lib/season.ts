import {
  deduplicateHistory,
  getPlayerOverrideKey,
  SavedMatchEntry,
} from "./history";
import { isPlayerActive } from "./positions";
import { rateTeam } from "./scoring";
import { MatchData, Position, ScoringConfig } from "./types";

export function isCompleteMatch(match: MatchData): boolean {
  const hasActiveHome = match.home.players.some(isPlayerActive);
  const hasActiveAway = match.away.players.some(isPlayerActive);
  return hasActiveHome && hasActiveAway;
}

export interface SeasonAggregationOptions {
  minMatches?: number;
  minEffSets?: number;
}

export interface PlayerMatchLog {
  matchId: string;
  date: string;
  opponent: string;
  rating: number;
  exactRating: number;
  pts: number;
  spikeEffPct: number;
  recPosPct: number;
  blockPts: number;
  ace: number;
  position: Position;
}

export interface SeasonPlayerStats {
  key: string;
  name: string;
  team: string;
  position: Position;
  matches: number;
  effSets: number;
  mvpCount: number;
  pts: number;
  bp: number;
  bal: number;
  serveSum: number;
  serveErr: number;
  ace: number;
  serveEffPct: number;
  recSum: number;
  recErr: number;
  posPct: number;
  perfPct: number;
  spikeSum: number;
  spikeErr: number;
  spikeBlock: number;
  spikePts: number;
  spikeKillPct: number;
  spikeEffPct: number;
  blockPts: number;
  blockTouch: number;
  dig: number;
  assist: number;
  hasDig: boolean;
  hasAssist: boolean;
  ptsPerSet: number;
  blkPerSet: number;
  acePerSet: number;
  avgRating: number;
  avgRatingRounded: number;
  bestRating: number;
  worstRating: number;
  logs: PlayerMatchLog[];
}

export interface SeasonTeamStats {
  name: string;
  matches: number;
  avgRating: number;
  totalPts: number;
  totalAce: number;
  totalBlockPts: number;
  spikeEffPct: number;
  recPosPct: number;
  mvpCount: number;
}

export interface SeasonSummary {
  totalMatches: number;
  incompleteMatches: number;
  players: SeasonPlayerStats[];
  qualifiedPlayers: SeasonPlayerStats[];
  teams: SeasonTeamStats[];
  topRated: SeasonPlayerStats | null;
  topScorer: SeasonPlayerStats | null;
  topBlocker: SeasonPlayerStats | null;
}

function normKey(s: string): string {
  return s
    .trim()
    .toLocaleLowerCase("tr-TR")
    .replace(/\s+/g, " ");
}

export function aggregateSeasonStats(
  entries: SavedMatchEntry[],
  config: ScoringConfig,
  playerOverrides: Record<string, Position> = {},
  options: SeasonAggregationOptions = {}
): SeasonSummary {
  // Always deduplicate by canonical match ID so 1 match is never counted twice
  const uniqueEntries = deduplicateHistory(entries);
  // Exclude incomplete / single-team imports from season stats, MVP, and Dream Team
  const completeEntries = uniqueEntries.filter((e) => isCompleteMatch(e.match));
  const incompleteMatches = uniqueEntries.length - completeEntries.length;

  // Process chronological (oldest -> newest) so match logs are in order
  const chronological = [...completeEntries].sort(
    (a, b) => new Date(a.savedAt).getTime() - new Date(b.savedAt).getTime()
  );

  interface AccPlayer {
    key: string;
    name: string;
    team: string;
    posCounts: Record<Position, number>;
    matches: number;
    effSets: number;
    mvpCount: number;
    pts: number;
    bp: number;
    bal: number;
    serveSum: number;
    serveErr: number;
    ace: number;
    serveEffWeighted: number;
    recSum: number;
    recErr: number;
    posWeighted: number;
    perfWeighted: number;
    spikeSum: number;
    spikeErr: number;
    spikeBlock: number;
    spikePts: number;
    blockPts: number;
    blockTouch: number;
    dig: number;
    assist: number;
    hasDig: boolean;
    hasAssist: boolean;
    ratingSum: number;
    bestRating: number;
    worstRating: number;
    logs: PlayerMatchLog[];
  }

  interface AccTeam {
    name: string;
    matches: number;
    ratingSum: number;
    ratingCount: number;
    totalPts: number;
    totalAce: number;
    totalBlockPts: number;
    spikeSum: number;
    spikePts: number;
    spikeErr: number;
    spikeBlock: number;
    recSum: number;
    recPosWeighted: number;
    mvpCount: number;
  }

  const playerMap = new Map<string, AccPlayer>();
  const teamMap = new Map<string, AccTeam>();

  const getOrCreateTeam = (teamName: string): AccTeam => {
    const k = normKey(teamName);
    let t = teamMap.get(k);
    if (!t) {
      t = {
        name: teamName.trim() || "Takım",
        matches: 0,
        ratingSum: 0,
        ratingCount: 0,
        totalPts: 0,
        totalAce: 0,
        totalBlockPts: 0,
        spikeSum: 0,
        spikePts: 0,
        spikeErr: 0,
        spikeBlock: 0,
        recSum: 0,
        recPosWeighted: 0,
        mvpCount: 0,
      };
      teamMap.set(k, t);
    }
    return t;
  };

  const mergeOverrides = (
    players: MatchData["home"]["players"],
    teamName: string,
    matchOverrides: Record<string, Position> = {}
  ): Record<string, Position> => {
    const merged: Record<string, Position> = {};
    for (const p of players) {
      const globalKey = getPlayerOverrideKey(teamName, p.name);
      if (matchOverrides[p.id]) {
        merged[p.id] = matchOverrides[p.id];
      } else if (playerOverrides[globalKey]) {
        merged[p.id] = playerOverrides[globalKey];
      }
    }
    return merged;
  };

  for (const entry of chronological) {
    const { match, homeOverrides, awayOverrides } = entry;
    const resolvedHomeOv = mergeOverrides(
      match.home.players,
      match.home.name,
      homeOverrides
    );
    const resolvedAwayOv = mergeOverrides(
      match.away.players,
      match.away.name,
      awayOverrides
    );

    const ratedHome = rateTeam(match.home.players, config, resolvedHomeOv);
    const ratedAway = rateTeam(match.away.players, config, resolvedAwayOv);

    // Find match MVP among active players
    const allActive = [
      ...ratedHome.filter((p) => p.isActive).map((p) => ({ p, team: match.home.name })),
      ...ratedAway.filter((p) => p.isActive).map((p) => ({ p, team: match.away.name })),
    ].sort((a, b) => b.p.exactRating - a.p.exactRating);
    const mvpItem = allActive[0] ?? null;

    const sides = [
      {
        teamName: match.home.name,
        opponent: match.away.name,
        players: ratedHome,
      },
      {
        teamName: match.away.name,
        opponent: match.home.name,
        players: ratedAway,
      },
    ];

    for (const side of sides) {
      const teamAcc = getOrCreateTeam(side.teamName);
      teamAcc.matches += 1;

      for (const p of side.players) {
        if (!isPlayerActive(p)) continue;

        const key = `${normKey(p.name)}__${normKey(side.teamName)}`;
        let acc = playerMap.get(key);
        if (!acc) {
          acc = {
            key,
            name: p.name,
            team: side.teamName,
            posCounts: { OH: 0, OPP: 0, MB: 0, S: 0, L: 0 },
            matches: 0,
            effSets: 0,
            mvpCount: 0,
            pts: 0,
            bp: 0,
            bal: 0,
            serveSum: 0,
            serveErr: 0,
            ace: 0,
            serveEffWeighted: 0,
            recSum: 0,
            recErr: 0,
            posWeighted: 0,
            perfWeighted: 0,
            spikeSum: 0,
            spikeErr: 0,
            spikeBlock: 0,
            spikePts: 0,
            blockPts: 0,
            blockTouch: 0,
            dig: 0,
            assist: 0,
            hasDig: false,
            hasAssist: false,
            ratingSum: 0,
            bestRating: 0,
            worstRating: 10,
            logs: [],
          };
          playerMap.set(key, acc);
        }

        const isMvp =
          mvpItem !== null &&
          mvpItem.p.id === p.id &&
          normKey(mvpItem.team) === normKey(side.teamName);

        acc.matches += 1;
        acc.effSets += p.breakdown.effSets;
        acc.posCounts[p.position] = (acc.posCounts[p.position] ?? 0) + 1;
        if (isMvp) {
          acc.mvpCount += 1;
          teamAcc.mvpCount += 1;
        }

        acc.pts += p.pts;
        acc.bp += p.bp;
        acc.bal += p.bal;
        acc.serveSum += p.serveSum;
        acc.serveErr += p.serveErr;
        acc.ace += p.ace;
        acc.serveEffWeighted += p.serveEffPct * p.serveSum;

        acc.recSum += p.recSum;
        acc.recErr += p.recErr;
        acc.posWeighted += p.posPct * p.recSum;
        acc.perfWeighted += p.perfPct * p.recSum;

        acc.spikeSum += p.spikeSum;
        acc.spikeErr += p.spikeErr;
        acc.spikeBlock += p.spikeBlock;
        acc.spikePts += p.spikePts;

        acc.blockPts += p.blockPts;
        acc.blockTouch += p.blockTouch;

        if (p.dig !== undefined) {
          acc.dig += p.dig;
          acc.hasDig = true;
        }
        if (p.assist !== undefined) {
          acc.assist += p.assist;
          acc.hasAssist = true;
        }

        acc.ratingSum += p.exactRating;
        acc.bestRating = Math.max(acc.bestRating, p.finalRating);
        acc.worstRating = Math.min(acc.worstRating, p.finalRating);

        acc.logs.push({
          matchId: entry.id,
          date: entry.savedAt,
          opponent: side.opponent,
          rating: p.finalRating,
          exactRating: p.exactRating,
          pts: p.pts,
          spikeEffPct: p.spikeEffPct,
          recPosPct: p.posPct,
          blockPts: p.blockPts,
          ace: p.ace,
          position: p.position,
        });

        // Team accumulation
        teamAcc.ratingSum += p.exactRating;
        teamAcc.ratingCount += 1;
        teamAcc.totalPts += p.pts;
        teamAcc.totalAce += p.ace;
        teamAcc.totalBlockPts += p.blockPts;
        teamAcc.spikeSum += p.spikeSum;
        teamAcc.spikePts += p.spikePts;
        teamAcc.spikeErr += p.spikeErr;
        teamAcc.spikeBlock += p.spikeBlock;
        teamAcc.recSum += p.recSum;
        teamAcc.recPosWeighted += p.posPct * p.recSum;
      }
    }
  }

  const players: SeasonPlayerStats[] = Array.from(playerMap.values()).map(
    (acc) => {
      const dominantPos = (Object.entries(acc.posCounts) as Array<
        [Position, number]
      >).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "OH";

      const spikeKillPct =
        acc.spikeSum > 0 ? (acc.spikePts / acc.spikeSum) * 100 : 0;
      const spikeEffPct =
        acc.spikeSum > 0
          ? ((acc.spikePts - acc.spikeErr - acc.spikeBlock) / acc.spikeSum) * 100
          : 0;
      const posPct = acc.recSum > 0 ? acc.posWeighted / acc.recSum : 0;
      const perfPct = acc.recSum > 0 ? acc.perfWeighted / acc.recSum : 0;
      const serveEffPct =
        acc.serveSum > 0 ? acc.serveEffWeighted / acc.serveSum : 0;

      const avgRating = acc.matches > 0 ? acc.ratingSum / acc.matches : 0;
      const avgRatingRounded = Math.min(
        10,
        Math.max(1, Math.round(avgRating))
      );

      const denomSets = Math.max(0.5, acc.effSets);

      return {
        key: acc.key,
        name: acc.name,
        team: acc.team,
        position: dominantPos,
        matches: acc.matches,
        effSets: Number(acc.effSets.toFixed(1)),
        mvpCount: acc.mvpCount,
        pts: acc.pts,
        bp: acc.bp,
        bal: acc.bal,
        serveSum: acc.serveSum,
        serveErr: acc.serveErr,
        ace: acc.ace,
        serveEffPct: Math.round(serveEffPct),
        recSum: acc.recSum,
        recErr: acc.recErr,
        posPct: Math.round(posPct),
        perfPct: Math.round(perfPct),
        spikeSum: acc.spikeSum,
        spikeErr: acc.spikeErr,
        spikeBlock: acc.spikeBlock,
        spikePts: acc.spikePts,
        spikeKillPct: Math.round(spikeKillPct),
        spikeEffPct: Math.round(spikeEffPct),
        blockPts: acc.blockPts,
        blockTouch: acc.blockTouch,
        dig: acc.dig,
        assist: acc.assist,
        hasDig: acc.hasDig,
        hasAssist: acc.hasAssist,
        ptsPerSet: Number((acc.pts / denomSets).toFixed(2)),
        blkPerSet: Number((acc.blockPts / denomSets).toFixed(2)),
        acePerSet: Number((acc.ace / denomSets).toFixed(2)),
        avgRating: Number(avgRating.toFixed(2)),
        avgRatingRounded,
        bestRating: acc.bestRating,
        worstRating: acc.worstRating,
        logs: acc.logs,
      };
    }
  );

  const teams: SeasonTeamStats[] = Array.from(teamMap.values())
    .map((t) => ({
      name: t.name,
      matches: t.matches,
      avgRating:
        t.ratingCount > 0
          ? Number((t.ratingSum / t.ratingCount).toFixed(2))
          : 0,
      totalPts: t.totalPts,
      totalAce: t.totalAce,
      totalBlockPts: t.totalBlockPts,
      spikeEffPct:
        t.spikeSum > 0
          ? Math.round(
              ((t.spikePts - t.spikeErr - t.spikeBlock) / t.spikeSum) * 100
            )
          : 0,
      recPosPct:
        t.recSum > 0 ? Math.round(t.recPosWeighted / t.recSum) : 0,
      mvpCount: t.mvpCount,
    }))
    .sort((a, b) => b.avgRating - a.avgRating);

  const minMatches = options.minMatches ?? 1;
  const minEffSets = options.minEffSets ?? 0;
  const qualified = players.filter(
    (p) => p.matches >= minMatches && p.effSets >= minEffSets
  );
  const qualifiedPlayers = qualified.length > 0 ? qualified : players;

  const topRated =
    [...qualifiedPlayers].sort((a, b) => b.avgRating - a.avgRating)[0] ?? null;
  const topScorer =
    [...qualifiedPlayers].sort((a, b) => b.pts - a.pts)[0] ?? null;
  const topBlocker =
    [...qualifiedPlayers].sort((a, b) => b.blockPts - a.blockPts)[0] ?? null;

  return {
    totalMatches: completeEntries.length,
    incompleteMatches,
    players,
    qualifiedPlayers,
    teams,
    topRated,
    topScorer,
    topBlocker,
  };
}
