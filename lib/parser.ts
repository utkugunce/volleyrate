import { FormatType, PlayerRawStats } from "./types";

const IGNORE_ROW_PATTERNS = [
  /^total/i,
  /^toplam/i,
  /^team\s*total/i,
  /^set\b/i,
  /^pts\b/i,
  /^points\b/i,
  /^sayı\b/i,
  /^serve\b/i,
  /^servis\b/i,
  /^reception\b/i,
  /^manşet\b/i,
  /^karşılama\b/i,
  /^attack\b/i,
  /^spike\b/i,
  /^hücum\b/i,
  /^block\b/i,
  /^blok\b/i,
  /^player\b/i,
  /^oyuncu\b/i,
  /^no\.?\s*$/i,
  /^#\s*$/i,
  /^sum\b/i,
  /^err\b/i,
  /^ace\b/i,
  /^eff/i,
  /^pos/i,
  /^perf/i,
  /^kill/i,
  /^bp\b/i,
  /^bal\b/i,
  /^ratio\b/i,
  /^dig\b/i,
  /^assist\b/i,
  /^s1\b/i,
];

function cleanNum(token: string | undefined): number {
  if (!token) return 0;
  const trimmed = token.trim().replace(/[%\u00a0]/g, "");
  if (
    trimmed === "" ||
    trimmed === "-" ||
    trimmed === "." ||
    trimmed === "—" ||
    trimmed === "–" ||
    trimmed.toLowerCase() === "n/a"
  ) {
    return 0;
  }
  const normalized = trimmed.replace(/\+/g, "").replace(",", ".");
  const val = parseFloat(normalized);
  return Number.isFinite(val) ? val : 0;
}

function isSetMarker(token: string): boolean {
  const t = token.trim();
  if (t === "" || t === "-" || t === "." || t === "—") return true;
  if (t === "*" || t === "□" || t === "■" || t === "▪") return true;
  if (/^[1-6]$/.test(t)) return true;
  return false;
}

function normalizeSetMarker(token: string | undefined): string {
  if (!token) return "";
  const t = token.trim();
  if (/^[1-6]$/.test(t)) return t;
  if (t === "*" || t === "□" || t === "■" || t === "▪") return "*";
  return "";
}

function isNumericOrDash(token: string): boolean {
  const t = token.trim();
  if (
    t === "" ||
    t === "-" ||
    t === "." ||
    t === "—" ||
    t === "–" ||
    t.toLowerCase() === "n/a"
  ) {
    return true;
  }
  return /^[+-]?\d+([.,]\d+)?%?$/.test(t);
}

function extractLiberoFromName(rawName: string): {
  name: string;
  isLibero: boolean;
} {
  let name = rawName.trim().replace(/\s+/g, " ");
  let isLibero = false;

  // Match standalone (L), [L], " L", "L " markers at start or end
  const patterns = [
    /\(\s*L\s*\)\s*$/i,
    /\[\s*L\s*\]\s*$/i,
    /\s+L$/i,
    /^L\s+/i,
    /\(\s*L\s*\)/i,
    /\s+Libero$/i,
    /\s*\(Libero\)\s*/i,
  ];

  for (const pat of patterns) {
    if (pat.test(name)) {
      isLibero = true;
      name = name.replace(pat, " ").trim();
    }
  }

  // Also strip captain marker (C) cleanly without altering libero flag
  name = name.replace(/\(\s*C\s*\)/i, "").replace(/\s+/g, " ").trim();

  // Strip trailing non-letter punctuation artifacts
  name = name.replace(/^[-–•·]\s*/, "").replace(/\s*[-–•·]$/, "").trim();

  return { name, isLibero };
}

function splitRow(line: string): string[] {
  // Prefer tab split if tabs are present (browser table copy)
  if (line.includes("\t")) {
    return line.split("\t").map((cell) => cell.trim());
  }
  // Fallback: split on 2+ spaces or pipe
  if (line.includes("|")) {
    return line
      .split("|")
      .map((cell) => cell.trim())
      .filter((c, i, arr) => !(c === "" && (i === 0 || i === arr.length - 1)));
  }
  // Otherwise split on 2+ spaces
  if (/\s{2,}/.test(line)) {
    return line.split(/\s{2,}/).map((cell) => cell.trim());
  }
  // Last resort: single whitespace split
  return line.trim().split(/\s+/);
}

/**
 * Detect whether a pasted table is Format A (Sultanlar Ligi VolleyStation)
 * or Format B (Extended VS/CEV with Ratio + Dig + Assist).
 */
export function detectFormat(
  headerText: string,
  sampleStatCount?: number
): FormatType {
  const lower = headerText.toLowerCase();
  if (
    /\bdig\b/.test(lower) ||
    /\bassist\b/.test(lower) ||
    /\bratio\b/.test(lower) ||
    /\bdigit\b/.test(lower)
  ) {
    return "B";
  }
  if (sampleStatCount !== undefined && sampleStatCount >= 21) {
    return "B";
  }
  return "A";
}

function parseSinglePlayerLine(
  line: string,
  idx: number,
  forcedFormat?: FormatType
): PlayerRawStats | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  // Skip obvious header or total lines
  for (const pat of IGNORE_ROW_PATTERNS) {
    if (pat.test(trimmed)) return null;
  }

  let tokens = splitRow(trimmed);
  if (tokens.length < 8) return null;

  // Find player jersey number at start
  let cursor = 0;
  let noStr = tokens[cursor];

  // Skip empty leading cell if any
  while (cursor < tokens.length && tokens[cursor] === "") {
    cursor++;
    noStr = tokens[cursor];
  }

  if (!noStr || !/^\d{1,3}$/.test(noStr.replace(/\.$/, ""))) {
    // Check single-space line starting with "12 Name ..."
    if (cursor === 0 && /^\d{1,3}\s+/.test(trimmed)) {
      tokens = trimmed.split(/\s+/);
      noStr = tokens[0];
    } else {
      return null;
    }
  }

  const no = parseInt(noStr.replace(/\.$/, ""), 10);
  if (!Number.isFinite(no) || no < 0 || no > 99) return null;
  cursor++;

  // Skip optional standalone libero flag cell right after number
  let standaloneLibero = false;
  if (
    cursor < tokens.length &&
    /^L$/i.test(tokens[cursor])
  ) {
    standaloneLibero = true;
    cursor++;
  }

  // Extract player name: could be a single tab cell or multiple words if space-split
  let rawName = "";
  if (line.includes("\t") || line.includes("|")) {
    rawName = tokens[cursor] ?? "";
    cursor++;
    // Handle case where tab copy puts "L" in the next cell
    if (cursor < tokens.length && /^L$/i.test(tokens[cursor])) {
      standaloneLibero = true;
      cursor++;
    }
  } else {
    // Collect tokens belonging to the name until we hit a set marker or numeric column
    const nameParts: string[] = [];
    while (cursor < tokens.length) {
      const tok = tokens[cursor];
      if (/^L$/i.test(tok)) {
        standaloneLibero = true;
        cursor++;
        continue;
      }
      if (isNumericOrDash(tok) || tok === "*" || tok === "□" || tok === "■") {
        // Stop collecting name if we already have at least one name word
        if (nameParts.length > 0) break;
      }
      nameParts.push(tok);
      cursor++;
      // If we hit a token that looks like the start of stats after name
      if (nameParts.length >= 4) break;
    }
    rawName = nameParts.join(" ");
  }

  const { name, isLibero: nameLibero } = extractLiberoFromName(rawName);
  const isLibero = standaloneLibero || nameLibero;
  if (!name || /^\d+$/.test(name)) return null;

  const rest = tokens.slice(cursor);

  // Determine how many set columns (usually 5, sometimes 3 or 4 in shorter matches)
  // Format A after sets has 19 stat columns:
  // Sum(0), BP(1), Bal(2), Serve(4: 3-6), Rec(4: 7-10), Spike(6: 11-16), Block(2: 17-18) = 19
  // Format B after sets has 21 (or 22) stat columns:
  // Same 19 + Dig(19), Assist(20) = 21
  let setsCount = 5;
  if (rest.length >= 26) {
    setsCount = 5;
  } else if (rest.length === 24) {
    setsCount = 5; // 5 + 19 = 24
  } else if (rest.length === 23) {
    setsCount = 4; // 4 + 19 = 23
  } else if (rest.length === 22) {
    setsCount = 3; // 3 + 19 = 22
  } else {
    // Count leading tokens that are valid set markers
    let leadingSets = 0;
    for (let i = 0; i < Math.min(5, rest.length); i++) {
      if (isSetMarker(rest[i])) {
        leadingSets++;
      } else {
        break;
      }
    }
    // If tab-separated with >= 24 tokens total, assume 5 set columns
    if (line.includes("\t") && rest.length >= 24) {
      setsCount = 5;
    } else if (rest.length - 19 >= 3 && rest.length - 19 <= 5) {
      setsCount = rest.length - 19;
    } else if (rest.length - 21 >= 3 && rest.length - 21 <= 5) {
      setsCount = rest.length - 21;
    } else {
      setsCount = Math.min(5, Math.max(0, leadingSets));
    }
  }

  const setTokens = rest.slice(0, setsCount);
  const stats = rest.slice(setsCount);

  // Pad sets to length 5
  const sets: [string, string, string, string, string] = [
    normalizeSetMarker(setTokens[0]),
    normalizeSetMarker(setTokens[1]),
    normalizeSetMarker(setTokens[2]),
    normalizeSetMarker(setTokens[3]),
    normalizeSetMarker(setTokens[4]),
  ];

  // Auto-detect format by stat column count if not forced
  const format: FormatType =
    forcedFormat ?? (stats.length >= 21 ? "B" : "A");

  // Map stat columns cleanly
  const pts = cleanNum(stats[0]);
  const bp = cleanNum(stats[1]);
  const bal = cleanNum(stats[2]);

  const serveSum = cleanNum(stats[3]);
  const serveErr = cleanNum(stats[4]);
  const ace = cleanNum(stats[5]);
  const serveEffPct = cleanNum(stats[6]);

  const recSum = cleanNum(stats[7]);
  const recErr = cleanNum(stats[8]);
  const posPct = cleanNum(stats[9]);
  const perfPct = cleanNum(stats[10]);

  const spikeSum = cleanNum(stats[11]);
  const spikeErr = cleanNum(stats[12]);
  const spikeBlock = cleanNum(stats[13]);
  const spikePts = cleanNum(stats[14]);
  const spikeKillPct = cleanNum(stats[15]);
  const spikeEffPct = cleanNum(stats[16]);

  const blockPts = cleanNum(stats[17]);
  const blockTouch = cleanNum(stats[18]);

  let dig: number | undefined;
  let assist: number | undefined;

  if (format === "B" && stats.length >= 21) {
    dig = cleanNum(stats[19]);
    assist = cleanNum(stats[20]);
  } else if (stats.length >= 20) {
    dig = cleanNum(stats[19]);
    if (stats.length >= 21) {
      assist = cleanNum(stats[20]);
    }
  }

  return {
    id: `${no}-${name.toLowerCase().replace(/[^a-z0-9ğüşöçıİĞÜŞÖÇ]/g, "")}-${idx}`,
    no,
    name,
    isLibero,
    sets,
    pts,
    bp,
    bal,
    serveSum,
    serveErr,
    ace,
    serveEffPct,
    recSum,
    recErr,
    posPct,
    perfPct,
    spikeSum,
    spikeErr,
    spikeBlock,
    spikePts,
    spikeKillPct,
    spikeEffPct,
    blockPts,
    blockTouch,
    dig,
    assist,
    detectedFormat: format,
  };
}

export interface ParseResult {
  players: PlayerRawStats[];
  format: FormatType;
  warnings: string[];
}

export function parseBoxScore(rawText: string): ParseResult {
  const warnings: string[] = [];
  if (!rawText || !rawText.trim()) {
    return { players: [], format: "A", warnings: [] };
  }

  const lines = rawText
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n");

  const headerLines = lines.slice(0, 6).join(" ");
  const headerFormat = detectFormat(headerLines);

  const players: PlayerRawStats[] = [];
  let hasBCols = headerFormat === "B";

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    const player = parseSinglePlayerLine(line, i);
    if (player) {
      if (player.detectedFormat === "B") hasBCols = true;
      players.push(player);
    }
  }

  const finalFormat: FormatType = hasBCols ? "B" : "A";

  // Normalize format tag across all parsed players
  for (const p of players) {
    p.detectedFormat = finalFormat;
  }

  if (players.length === 0) {
    warnings.push(
      "Hiçbir oyuncu satırı algılanamadı. VolleyStation veya CEV/TVF tablo satırlarını başlık dahil veya sadece oyuncu satırları olarak yapıştırın."
    );
  }

  return { players, format: finalFormat, warnings };
}

/**
 * Helper to parse raw matrix rows (e.g. from cheerio HTML <tr><td> extraction).
 */
export function parseTableRows(
  rows: string[][],
  headerText = ""
): ParseResult {
  const lines = rows.map((row) => row.map((c) => c.replace(/\s+/g, " ").trim()).join("\t"));
  const combined = headerText ? `${headerText}\n${lines.join("\n")}` : lines.join("\n");
  return parseBoxScore(combined);
}
