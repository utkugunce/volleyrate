"use client";

import { useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Bookmark,
  ClipboardPaste,
  Link2,
  Loader2,
  Sparkles,
} from "lucide-react";
import { parseBoxScore } from "@/lib/parser";
import { MatchData } from "@/lib/types";

interface InputPanelProps {
  onMatchLoaded: (match: MatchData, sourceLabel: string) => void;
  onLoadDemo: () => void;
  onOpenBookmarklet: () => void;
}

export function InputPanel({
  onMatchLoaded,
  onLoadDemo,
  onOpenBookmarklet,
}: InputPanelProps) {
  const [activeTab, setActiveTab] = useState<"url" | "paste">("url");

  // URL mode state
  const [matchUrl, setMatchUrl] = useState(
    "https://sultanlar.volleystation.com/tr/matches/2602784/"
  );
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [suggestFallback, setSuggestFallback] = useState(false);

  // Paste mode state
  const [homeName, setHomeName] = useState("");
  const [awayName, setAwayName] = useState("");
  const [homeRaw, setHomeRaw] = useState("");
  const [awayRaw, setAwayRaw] = useState("");
  const [pasteError, setPasteError] = useState<string | null>(null);

  const handleFetchUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!matchUrl.trim()) return;
    if (process.env.NEXT_PUBLIC_STATIC_EXPORT === "1") {
      setFetchError(
        "GitHub Pages statik sürümünde sunucu taraflı link çekme devre dışıdır. Açık maç sekmesinden 'Tek Tık Yer İmi ile Aktar' veya 'Tablo Yapıştır' sekmesini kullanın."
      );
      setSuggestFallback(true);
      return;
    }
    setLoading(true);
    setFetchError(null);
    setSuggestFallback(false);

    try {
      const res = await fetch("/api/fetch-match", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: matchUrl.trim() }),
      });

      const payload = await res.json();
      if (!res.ok || !payload.success || !payload.data) {
        setFetchError(
          payload.error ||
            "Maç verisi çekilemedi. Tablo Yapıştır sekmesini kullanabilirsiniz."
        );
        setSuggestFallback(Boolean(payload.fallbackRecommended ?? true));
        return;
      }

      onMatchLoaded(
        payload.data as MatchData,
        payload.source === "embedded-json"
          ? "VolleyStation (Gömülü JSON)"
          : "VolleyStation (HTML Tablo)"
      );
    } catch {
      setFetchError(
        "Sunucu ile bağlantı kurulamadı. Lütfen 'Tablo Yapıştır' sekmesini deneyin."
      );
      setSuggestFallback(true);
    } finally {
      setLoading(false);
    }
  };

  const handleParsePaste = (e: React.FormEvent) => {
    e.preventDefault();
    setPasteError(null);

    const homeParsed = parseBoxScore(homeRaw);
    const awayParsed = parseBoxScore(awayRaw);

    if (homeParsed.players.length === 0 && awayParsed.players.length === 0) {
      setPasteError(
        "Hiçbir oyuncu satırı okunamadı. Lütfen VolleyStation veya CEV/TVF istatistik tablosunu kopyalayıp Ev Sahibi / Deplasman alanlarına yapıştırın."
      );
      return;
    }

    const match: MatchData = {
      home: {
        name: homeName.trim() || "Ev Sahibi",
        players: homeParsed.players,
        format: homeParsed.format,
      },
      away: {
        name: awayName.trim() || "Deplasman",
        players: awayParsed.players,
        format: awayParsed.format,
      },
      matchTitle: `${homeName.trim() || "Ev Sahibi"} vs ${awayName.trim() || "Deplasman"}`,
    };

    const fmtLabel =
      homeParsed.format === "B" || awayParsed.format === "B"
        ? "Format B (Genişletilmiş VS/CEV)"
        : "Format A (Sultanlar Ligi VS)";

    onMatchLoaded(match, `Manuel Yapıştır · ${fmtLabel}`);
  };

  return (
    <div className="rounded-2xl bg-zinc-900/60 border border-zinc-800/90 overflow-hidden shadow-lg">
      {/* Tabs */}
      <div className="flex items-center justify-between border-b border-zinc-800/90 px-2 pt-2 gap-2 flex-wrap">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setActiveTab("url")}
            className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-t-xl transition-colors cursor-pointer ${
              activeTab === "url"
                ? "bg-zinc-950/90 text-emerald-300 border-t border-x border-zinc-800"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Link2 className="w-3.5 h-3.5" />
            Link ile Çek (VolleyStation)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("paste")}
            className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-t-xl transition-colors cursor-pointer ${
              activeTab === "paste"
                ? "bg-zinc-950/90 text-emerald-300 border-t border-x border-zinc-800"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <ClipboardPaste className="w-3.5 h-3.5" />
            Tablo Yapıştır (Manuel / Yedek)
          </button>
        </div>

        <button
          type="button"
          onClick={onLoadDemo}
          className="mb-1.5 mr-1 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 transition-colors cursor-pointer"
        >
          <Sparkles className="w-3.5 h-3.5" />
          Demo Veri Yükle
        </button>
      </div>

      {/* Tab Content */}
      <div className="p-4 sm:p-5 bg-zinc-950/50">
        {activeTab === "url" ? (
          <form onSubmit={handleFetchUrl} className="space-y-3">
            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <Link2 className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="url"
                  value={matchUrl}
                  onChange={(e) => setMatchUrl(e.target.value)}
                  placeholder="https://sultanlar.volleystation.com/tr/matches/2602784/"
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-zinc-900 border border-zinc-700/80 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500/60"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-zinc-950 text-sm font-semibold transition-colors shrink-0 cursor-pointer"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Çekiliyor...
                  </>
                ) : (
                  <>
                    Veriyi Çek
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </div>

            <p className="text-[11px] text-zinc-500">
              Sunucu tarafından HTML tabloları ve gömülü JSON state taranır.
              İstemci taraflı yüklenen sayfalarda tek tıkla{" "}
              <button
                type="button"
                onClick={() => setActiveTab("paste")}
                className="text-emerald-400 hover:underline cursor-pointer"
              >
                Tablo Yapıştır
              </button>{" "}
              moduna geçebilirsiniz.
            </p>

            {fetchError && (
              <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <p className="text-xs text-amber-200 leading-relaxed">
                    {fetchError}
                  </p>
                </div>
                {suggestFallback && (
                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    <button
                      type="button"
                      onClick={onOpenBookmarklet}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 text-xs font-semibold border border-emerald-500/40 transition-colors cursor-pointer"
                    >
                      <Bookmark className="w-3.5 h-3.5" />
                      Tek Tık Yer İmi ile Aktar
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab("paste")}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 text-xs font-semibold border border-amber-500/40 transition-colors cursor-pointer"
                    >
                      Tablo Yapıştır&apos;a Geç
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            )}
          </form>
        ) : (
          <form onSubmit={handleParsePaste} className="space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Home */}
              <div className="space-y-2">
                <input
                  type="text"
                  value={homeName}
                  onChange={(e) => setHomeName(e.target.value)}
                  placeholder="Ev Sahibi Takım Adı (opsiyonel)"
                  className="w-full px-3.5 py-2 rounded-xl bg-zinc-900 border border-zinc-700/80 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                />
                <textarea
                  value={homeRaw}
                  onChange={(e) => setHomeRaw(e.target.value)}
                  rows={7}
                  placeholder={
                    "Ev Sahibi box-score tablosunu yapıştırın (tab veya çoklu boşluk ayrımlı)...\nFormat A: No | Oyuncu | S1..S5 | Sum | BP | Bal | Serve(4) | Rec(4) | Spike(6) | Block(2)\nFormat B: Aynı sütunlar + Ratio + Dig | Assist"
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-900 border border-zinc-700/80 text-xs font-mono text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 resize-y"
                />
              </div>

              {/* Away */}
              <div className="space-y-2">
                <input
                  type="text"
                  value={awayName}
                  onChange={(e) => setAwayName(e.target.value)}
                  placeholder="Deplasman Takım Adı (opsiyonel)"
                  className="w-full px-3.5 py-2 rounded-xl bg-zinc-900 border border-zinc-700/80 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                />
                <textarea
                  value={awayRaw}
                  onChange={(e) => setAwayRaw(e.target.value)}
                  rows={7}
                  placeholder={
                    "Deplasman box-score tablosunu yapıştırın...\n(Libero rozeti 'L' otomatik algılanıp isimden temizlenir)"
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-900 border border-zinc-700/80 text-xs font-mono text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 resize-y"
                />
              </div>
            </div>

            {pasteError && (
              <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3 flex items-center gap-2 text-xs text-rose-200">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                {pasteError}
              </div>
            )}

            <div className="flex items-center justify-between gap-3 flex-wrap">
              <span className="text-[11px] text-zinc-500">
                Format A (Sultanlar Ligi VolleyStation) ve Format B (Genişletilmiş
                VS/CEV) otomatik algılanır.
              </span>
              <button
                type="submit"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-semibold transition-colors cursor-pointer"
              >
                <ClipboardPaste className="w-4 h-4" />
                Tabloları Çözümle ve Puanla
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
