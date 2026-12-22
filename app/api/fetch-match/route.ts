import { NextRequest, NextResponse } from "next/server";
import * as cheerio from "cheerio";
import { parseTableRows } from "@/lib/parser";
import { MatchData, PlayerRawStats, TeamData } from "@/lib/types";

const BROWSER_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36";

function extractSetScoresFromText(text: string): string[] {
  const matches = text.match(/\b(?:[1-3]?\d)\s*[-:]\s*(?:[1-3]?\d)\b/g) ?? [];
  const valid: string[] = [];
  for (const m of matches) {
    const [aStr, bStr] = m.split(/[-:]/).map((s) => s.trim());
    const a = parseInt(aStr, 10);
    const b = parseInt(bStr, 10);
    if (
      ((a >= 15 && a <= 45) || (b >= 15 && b <= 45)) &&
      Math.abs(a - b) >= 2 &&
      Math.max(a, b) >= 15
    ) {
      valid.push(`${a}-${b}`);
    }
    if (valid.length >= 5) break;
  }
  return valid;
}

function tryExtractTeamNamesFromTitle(title: string): [string, string] {
  const cleaned = title
    .replace(/\|.*$/, "")
    .replace(/\s*-\s*VolleyStation.*$/i, "")
    .replace(/\s*-\s*Sultanlar.*$/i, "")
    .trim();

  const separators = [" - ", " vs ", " vs. ", " – ", " — ", " : "];
  for (const sep of separators) {
    if (cleaned.includes(sep)) {
      const parts = cleaned.split(sep).map((s) => s.trim()).filter(Boolean);
      if (parts.length >= 2) {
        return [parts[0], parts[1]];
      }
    }
  }
  return ["Ev Sahibi", "Deplasman"];
}

function deepFindPlayerArrays(
  obj: unknown,
  found: Array<{ teamName?: string; players: Record<string, unknown>[] }>,
  depth = 0
): void {
  if (depth > 8 || obj === null || obj === undefined) return;
  if (Array.isArray(obj)) {
    if (
      obj.length >= 4 &&
      typeof obj[0] === "object" &&
      obj[0] !== null &&
      (("name" in obj[0] || "playerName" in obj[0] || "surname" in obj[0]) &&
        ("spike" in obj[0] ||
          "attack" in obj[0] ||
          "serve" in obj[0] ||
          "points" in obj[0] ||
          "pts" in obj[0] ||
          "number" in obj[0] ||
          "shirtNumber" in obj[0]))
    ) {
      found.push({ players: obj as Record<string, unknown>[] });
      return;
    }
    for (const item of obj) {
      deepFindPlayerArrays(item, found, depth + 1);
    }
    return;
  }

  if (typeof obj === "object") {
    const record = obj as Record<string, unknown>;
    const possibleTeamName =
      typeof record.name === "string"
        ? record.name
        : typeof record.teamName === "string"
          ? record.teamName
          : undefined;
    for (const [k, v] of Object.entries(record)) {
      if (k === "players" || k === "roster" || k === "stats" || k === "athletes") {
        if (Array.isArray(v) && v.length >= 4 && typeof v[0] === "object" && v[0] !== null) {
          const beforeLen = found.length;
          deepFindPlayerArrays(v, found, depth + 1);
          if (found.length > beforeLen && possibleTeamName && !found[beforeLen].teamName) {
            found[beforeLen].teamName = possibleTeamName;
          }
          continue;
        }
      }
      deepFindPlayerArrays(v, found, depth + 1);
    }
  }
}

function asNum(v: unknown): number {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const n = parseFloat(v.replace(/[%\s]/g, "").replace(",", "."));
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

function mapEmbeddedPlayer(raw: Record<string, unknown>, idx: number): PlayerRawStats | null {
  const no = asNum(raw.shirtNumber ?? raw.number ?? raw.no ?? idx + 1);
  const firstName = typeof raw.firstName === "string" ? raw.firstName : "";
  const lastName = typeof raw.lastName === "string" ? raw.lastName : typeof raw.surname === "string" ? raw.surname : "";
  const name =
    (typeof raw.playerName === "string" && raw.playerName) ||
    (typeof raw.name === "string" && raw.name) ||
    `${firstName} ${lastName}`.trim();
  if (!name) return null;

  const isLibero = Boolean(raw.isLibero || raw.libero || raw.position === "L" || raw.role === "L");

  const serve = (typeof raw.serve === "object" && raw.serve !== null ? raw.serve : {}) as Record<string, unknown>;
  const reception = (typeof raw.reception === "object" && raw.reception !== null ? raw.reception : {}) as Record<string, unknown>;
  const spike = (typeof raw.spike === "object" && raw.spike !== null
    ? raw.spike
    : typeof raw.attack === "object" && raw.attack !== null
      ? raw.attack
      : {}) as Record<string, unknown>;
  const block = (typeof raw.block === "object" && raw.block !== null ? raw.block : {}) as Record<string, unknown>;

  const rawSets = Array.isArray(raw.sets) ? raw.sets : [];
  const sets: [string, string, string, string, string] = [
    String(rawSets[0] ?? ""),
    String(rawSets[1] ?? ""),
    String(rawSets[2] ?? ""),
    String(rawSets[3] ?? ""),
    String(rawSets[4] ?? ""),
  ];

  const dig = raw.dig !== undefined ? asNum(raw.dig) : undefined;
  const assist = raw.assist !== undefined ? asNum(raw.assist) : undefined;

  return {
    id: `${no}-${name.toLowerCase().replace(/[^a-z0-9ğüşöçıİĞÜŞÖÇ]/g, "")}-${idx}`,
    no,
    name: name.trim(),
    isLibero,
    sets,
    pts: asNum(raw.points ?? raw.pts ?? raw.sum),
    bp: asNum(raw.bp ?? raw.breakPoints),
    bal: asNum(raw.bal ?? raw.balance ?? raw.ratio),
    serveSum: asNum(serve.sum ?? serve.total ?? raw.serveSum),
    serveErr: asNum(serve.err ?? serve.errors ?? raw.serveErr),
    ace: asNum(serve.ace ?? serve.aces ?? raw.ace),
    serveEffPct: asNum(serve.eff ?? serve.efficiency ?? raw.serveEffPct),
    recSum: asNum(reception.sum ?? reception.total ?? raw.recSum),
    recErr: asNum(reception.err ?? reception.errors ?? raw.recErr),
    posPct: asNum(reception.pos ?? reception.positive ?? raw.posPct),
    perfPct: asNum(reception.perf ?? reception.perfect ?? raw.perfPct),
    spikeSum: asNum(spike.sum ?? spike.total ?? raw.spikeSum),
    spikeErr: asNum(spike.err ?? spike.errors ?? raw.spikeErr),
    spikeBlock: asNum(spike.block ?? spike.blocked ?? raw.spikeBlock),
    spikePts: asNum(spike.pts ?? spike.points ?? spike.kills ?? raw.spikePts),
    spikeKillPct: asNum(spike.kill ?? spike.killPct ?? raw.spikeKillPct),
    spikeEffPct: asNum(spike.eff ?? spike.efficiency ?? raw.spikeEffPct),
    blockPts: asNum(block.pts ?? block.points ?? raw.blockPts),
    blockTouch: asNum(block.touch ?? block.touches ?? raw.blockTouch),
    dig,
    assist,
    detectedFormat: dig !== undefined || assist !== undefined ? "B" : "A",
  };
}

export async function POST(req: NextRequest) {
  let urlStr = "";
  try {
    const body = await req.json();
    urlStr = String(body?.url ?? "").trim();
  } catch {
    return NextResponse.json(
      {
        success: false,
        error: "Geçersiz istek gövdesi. Lütfen geçerli bir maç URL'si gönderin.",
        fallbackRecommended: true,
      },
      { status: 400 }
    );
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(urlStr);
    if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
      throw new Error("Unsupported protocol");
    }
  } catch {
    return NextResponse.json(
      {
        success: false,
        error: "Geçerli bir http/https maç URL'si girin (ör. https://sultanlar.volleystation.com/tr/matches/2602784/).",
        fallbackRecommended: false,
      },
      { status: 400 }
    );
  }

  let html = "";
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    const res = await fetch(parsedUrl.toString(), {
      method: "GET",
      headers: {
        "User-Agent": BROWSER_USER_AGENT,
        Accept:
          "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
        "Accept-Language": "tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7",
        "Cache-Control": "no-cache",
      },
      signal: controller.signal,
      redirect: "follow",
    });
    clearTimeout(timeout);

    if (!res.ok) {
      return NextResponse.json(
        {
          success: false,
          error: `Hedef sayfa erişim hatası döndürdü (HTTP ${res.status}). Sayfa koruma altında olabilir; tabloyu kopyalayıp "Tablo Yapıştır" sekmesini kullanabilirsiniz.`,
          fallbackRecommended: true,
        },
        { status: 502 }
      );
    }

    html = await res.text();
  } catch (err) {
    const message = err instanceof Error ? err.message : "Bağlantı hatası";
    return NextResponse.json(
      {
        success: false,
        error: `Maç sayfası sunucudan çekilemedi (${message}). Ağ/güvenlik engeli olabilir; "Tablo Yapıştır" sekmesinden doğrudan devam edebilirsiniz.`,
        fallbackRecommended: true,
      },
      { status: 502 }
    );
  }

  const $ = cheerio.load(html);
  const pageTitle = $("title").text().trim();
  const [titleHome, titleAway] = tryExtractTeamNamesFromTitle(pageTitle);

  // Extract team names from common VolleyStation headings if available
  const headingTeams: string[] = [];
  $(
    ".team-name, [class*='team-name'], [class*='teamName'], [class*='club-name'], h2, h3"
  ).each((_, el) => {
    const txt = $(el).text().replace(/\s+/g, " ").trim();
    if (
      txt.length >= 3 &&
      txt.length <= 40 &&
      !/set|istatistik|stats|maç|match|skoru|score|oyuncu|player|toplam|total/i.test(txt) &&
      !headingTeams.includes(txt)
    ) {
      headingTeams.push(txt);
    }
  });

  const bodyText = $("body").text();
  const setScores = extractSetScoresFromText(bodyText.slice(0, 6000));

  // Strategy 1: Parse HTML tables directly with cheerio
  const parsedTables: Array<{
    teamName?: string;
    players: PlayerRawStats[];
    format: "A" | "B";
  }> = [];

  $("table").each((_, table) => {
    const $table = $(table);
    const headerText = $table.find("thead").text().replace(/\s+/g, " ").trim();
    const rows: string[][] = [];

    $table.find("tbody tr, tr").each((_, tr) => {
      const cells: string[] = [];
      $(tr)
        .find("th, td")
        .each((_, cell) => {
          cells.push($(cell).text().replace(/\s+/g, " ").trim());
        });
      if (cells.length >= 8) {
        rows.push(cells);
      }
    });

    if (rows.length >= 4) {
      const result = parseTableRows(rows, headerText);
      if (result.players.length >= 3) {
        const nearbyHeading = $table
          .prevAll("h1, h2, h3, h4, .team-name, [class*='team']")
          .first()
          .text()
          .replace(/\s+/g, " ")
          .trim();

        parsedTables.push({
          teamName:
            nearbyHeading && nearbyHeading.length <= 45
              ? nearbyHeading
              : undefined,
          players: result.players,
          format: result.format,
        });
      }
    }
  });

  if (parsedTables.length >= 2) {
    const homeTeam: TeamData = {
      name: parsedTables[0].teamName || headingTeams[0] || titleHome,
      players: parsedTables[0].players,
      format: parsedTables[0].format,
    };
    const awayTeam: TeamData = {
      name: parsedTables[1].teamName || headingTeams[1] || titleAway,
      players: parsedTables[1].players,
      format: parsedTables[1].format,
    };

    const matchData: MatchData = {
      home: homeTeam,
      away: awayTeam,
      matchTitle: pageTitle || `${homeTeam.name} - ${awayTeam.name}`,
      setScores: setScores.length > 0 ? setScores : undefined,
      sourceUrl: parsedUrl.toString(),
      fetchedAt: new Date().toISOString(),
    };

    return NextResponse.json({
      success: true,
      source: "html-table",
      data: matchData,
    });
  }

  // Strategy 2: Check embedded JSON / script state (__NEXT_DATA__, JSON scripts, inline state)
  const embeddedCandidates: Array<{
    teamName?: string;
    players: Record<string, unknown>[];
  }> = [];

  $(
    "script#__NEXT_DATA__, script[type='application/json'], script[type='application/ld+json']"
  ).each((_, el) => {
    const content = $(el).html();
    if (!content) return;
    try {
      const json = JSON.parse(content);
      deepFindPlayerArrays(json, embeddedCandidates);
    } catch {
      // Ignore non-JSON script content
    }
  });

  // Also check inline scripts for large JSON assignments
  if (embeddedCandidates.length < 2) {
    $("script:not([src])").each((_, el) => {
      const content = $(el).html();
      if (!content || content.length < 200) return;
      const jsonMatch = content.match(
        /(?:window\.__NUXT__|window\.__INITIAL_STATE__|__PRELOADED_STATE__|matchData)\s*=\s*(\{[\s\S]*?\});/
      );
      if (jsonMatch?.[1]) {
        try {
          const parsed = JSON.parse(jsonMatch[1]);
          deepFindPlayerArrays(parsed, embeddedCandidates);
        } catch {
          // Ignore JS syntax that isn't strict JSON
        }
      }
    });
  }

  if (embeddedCandidates.length >= 2) {
    const homePlayers = embeddedCandidates[0].players
      .map((p, i) => mapEmbeddedPlayer(p, i))
      .filter((p): p is PlayerRawStats => p !== null);
    const awayPlayers = embeddedCandidates[1].players
      .map((p, i) => mapEmbeddedPlayer(p, i))
      .filter((p): p is PlayerRawStats => p !== null);

    if (homePlayers.length >= 3 && awayPlayers.length >= 3) {
      const homeTeam: TeamData = {
        name: embeddedCandidates[0].teamName || headingTeams[0] || titleHome,
        players: homePlayers,
        format: homePlayers[0]?.detectedFormat ?? "A",
      };
      const awayTeam: TeamData = {
        name: embeddedCandidates[1].teamName || headingTeams[1] || titleAway,
        players: awayPlayers,
        format: awayPlayers[0]?.detectedFormat ?? "A",
      };

      const matchData: MatchData = {
        home: homeTeam,
        away: awayTeam,
        matchTitle: pageTitle || `${homeTeam.name} - ${awayTeam.name}`,
        setScores: setScores.length > 0 ? setScores : undefined,
        sourceUrl: parsedUrl.toString(),
        fetchedAt: new Date().toISOString(),
      };

      return NextResponse.json({
        success: true,
        source: "embedded-json",
        data: matchData,
      });
    }
  }

  // Fallback notice: client-side rendered SPA or unrecognized layout
  return NextResponse.json(
    {
      success: false,
      error:
        "Bu sayfanın istatistik tabloları istemci tarafında (JavaScript) yükleniyor veya HTML içinde doğrudan okunamadı. Tabloları tarayıcıdan seçip kopyalayarak 'Tablo Yapıştır' sekmesinden anında analiz edebilirsiniz.",
      fallbackRecommended: true,
    },
    { status: 422 }
  );
}
