export type Position = "OH" | "OPP" | "MB" | "S" | "L";

export type FormatType = "A" | "B";

export type WeightProfileId = "balanced" | "moneyball" | "scoring" | "custom";

export interface PlayerRawStats {
  id: string;
  no: number;
  name: string;
  isLibero: boolean;
  /** S1..S5 raw markers: "1"-"6" (started), "*" (sub), or "" (did not play) */
  sets: [string, string, string, string, string];
  pts: number; // Sum / Points
  bp: number; // Break Points
  bal: number; // Balance (Format A) or Ratio (Format B)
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
  dig?: number;
  assist?: number;
  detectedFormat: FormatType;
}

export interface TeamData {
  name: string;
  setsWon?: number;
  setScores?: string[];
  players: PlayerRawStats[];
  format?: FormatType;
}

export interface MatchData {
  home: TeamData;
  away: TeamData;
  matchTitle?: string;
  setScores?: string[];
  sourceUrl?: string;
  fetchedAt?: string;
}

export interface PositionWeights {
  OH: {
    attackImpact: number;
    scoringVolume: number;
    receptionImpact: number;
    blockScore: number;
    serveScore: number;
    bpBalScore: number;
  };
  OPP: {
    attackImpact: number;
    scoringVolume: number;
    blockScore: number;
    serveScore: number;
    bpBalScore: number;
  };
  MB: {
    attackImpact: number;
    scoringVolume: number;
    blockScore: number;
    serveScore: number;
    bpBalScore: number;
  };
  S: {
    teamEff: number;
    teamMbEff: number;
    blockScore: number;
    serveScore: number;
    pts: number;
    assist: number;
    dig: number;
  };
  L: {
    receptionOnly: number;
    receptionWithDig: number;
    dig: number;
  };
}

export interface ScoringConfig {
  profile: WeightProfileId;
  slope: number;
  weights: PositionWeights;
}

export interface BreakdownItem {
  key: "attack" | "reception" | "block" | "serve" | "impact";
  label: string;
  value: number; // Raw weighted contribution
  normalized: number; // 0..100 for bar visualization
}

export interface ScoreBreakdown {
  attack: number;
  reception: number;
  block: number;
  serve: number;
  impact: number;
  items: BreakdownItem[];
  rawScore: number;
  dampedRaw: number;
  effSets: number;
  startedSets: number;
  subSets: number;
  totalActions: number;
  volumeConfidence: number;
  subScores: {
    serveScore: number;
    blockScore: number;
    bpBalScore: number;
    attackImpact: number;
    scoringVolume: number;
    receptionImpact: number;
  };
}

export interface RatedPlayer extends PlayerRawStats {
  autoPosition: Position;
  position: Position;
  isManualPosition: boolean;
  isActive: boolean;
  exactRating: number;
  finalRating: number;
  breakdown: ScoreBreakdown;
}
