"use client";

import { useMemo, useRef, useState } from "react";
import {
  Calendar,
  Clock,
  Download,
  History,
  Search,
  Trash2,
  Trophy,
  Upload,
  X,
} from "lucide-react";
import { SavedMatchEntry } from "@/lib/history";
import { getRatingBadgeClasses } from "@/lib/scoring";

interface HistoryDrawerProps {
  open: boolean;
  onClose: () => void;
  entries: SavedMatchEntry[];
  activeMatchId: string | null;
  onSelect: (entry: SavedMatchEntry) => void;
  onDelete: (id: string) => void;
  onClearAll: () => void;
  onUpdateWeek: (id: string, week: number | undefined) => void;
  onExportBackup: () => void;
  onImportBackup: (rawJson: string) => Promise<void>;
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString("tr-TR", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

const WEEK_OPTIONS = Array.from({ length: 30 }, (_, i) => i + 1);

export function HistoryDrawer({
  open,
  onClose,
  entries,
  activeMatchId,
  onSelect,
  onDelete,
  onClearAll,
  onUpdateWeek,
  onExportBackup,
  onImportBackup,
}: HistoryDrawerProps) {
  const [query, setQuery] = useState("");
  const [weekFilter, setWeekFilter] = useState<"ALL" | "NONE" | number>("ALL");
  const [confirmClear, setConfirmClear] = useState(false);
  const [backupMsg, setBackupMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const availableWeeks = useMemo(() => {
    const set = new Set<number>();
    let hasNone = false;
    for (const e of entries) {
      if (e.week) set.add(e.week);
      else hasNone = true;
    }
    return {
      weeks: Array.from(set).sort((a, b) => b - a),
      hasNone,
    };
  }, [entries]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((e) => {
      if (weekFilter === "NONE" && e.week !== undefined) return false;
      if (typeof weekFilter === "number" && e.week !== weekFilter) return false;
      if (!q) return true;
      return (
        e.summary.homeName.toLowerCase().includes(q) ||
        e.summary.awayName.toLowerCase().includes(q) ||
        (e.match.matchTitle ?? "").toLowerCase().includes(q) ||
        e.summary.mvpName.toLowerCase().includes(q)
      );
    });
  }, [entries, query, weekFilter]);

  const grouped = useMemo(() => {
    const map = new Map<string, { label: string; sortKey: number; items: SavedMatchEntry[] }>();
    for (const e of filtered) {
      const key = e.week ? `w-${e.week}` : "none";
      const label = e.week ? `${e.week}. Hafta` : "Hafta Belirtilmemiş";
      const sortKey = e.week ?? -1;
      let g = map.get(key);
      if (!g) {
        g = { label, sortKey, items: [] };
        map.set(key, g);
      }
      g.items.push(e);
    }
    return Array.from(map.values()).sort((a, b) => b.sortKey - a.sortKey);
  }, [filtered]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="absolute inset-0 bg-black/70 backdrop-blur-xs"
        onClick={onClose}
      />

      <aside className="relative z-10 w-full max-w-md h-full bg-zinc-950 border-l border-zinc-800 flex flex-col shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-cyan-500/15 text-cyan-400">
              <History className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">
                Maç Geçmişi ({entries.length})
              </h2>
              <p className="text-[11px] text-zinc-400">
                Haftaya göre gruplanan maçlar ve puanlar
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900 transition-colors cursor-pointer"
            aria-label="Kapat"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search & Week Filter Chips */}
        {entries.length > 0 && (
          <div className="px-4 py-3 border-b border-zinc-800/80 space-y-2.5">
            {entries.length >= 2 && (
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Takım veya oyuncu ara..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/40"
                />
              </div>
            )}

            {(availableWeeks.weeks.length > 0 || availableWeeks.hasNone) && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                <button
                  type="button"
                  onClick={() => setWeekFilter("ALL")}
                  className={`shrink-0 px-2.5 py-1 rounded-lg text-[10px] font-semibold border transition-colors cursor-pointer ${
                    weekFilter === "ALL"
                      ? "bg-cyan-500/20 text-cyan-200 border-cyan-500/40"
                      : "bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-zinc-200"
                  }`}
                >
                  Tümü
                </button>
                {availableWeeks.weeks.map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => setWeekFilter(w)}
                    className={`shrink-0 px-2.5 py-1 rounded-lg text-[10px] font-mono font-semibold border transition-colors cursor-pointer ${
                      weekFilter === w
                        ? "bg-emerald-500/20 text-emerald-200 border-emerald-500/40"
                        : "bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-zinc-200"
                    }`}
                  >
                    {w}.H
                  </button>
                ))}
                {availableWeeks.hasNone && availableWeeks.weeks.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setWeekFilter("NONE")}
                    className={`shrink-0 px-2.5 py-1 rounded-lg text-[10px] font-medium border transition-colors cursor-pointer ${
                      weekFilter === "NONE"
                        ? "bg-amber-500/20 text-amber-200 border-amber-500/40"
                        : "bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-zinc-200"
                    }`}
                  >
                    Haftasız
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Grouped List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          {grouped.length === 0 ? (
            <div className="py-16 text-center space-y-2">
              <History className="w-8 h-8 text-zinc-700 mx-auto" />
              <p className="text-xs text-zinc-400">
                {entries.length === 0
                  ? "Henüz kaydedilmiş maç yok. Tek Tık Yer İmi ile maç ekledikçe burada otomatik listelenir."
                  : "Filtrenizle eşleşen maç bulunamadı."}
              </p>
            </div>
          ) : (
            grouped.map((group) => (
              <div key={group.label} className="space-y-2.5">
                <div className="flex items-center justify-between px-1">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    <Calendar className="w-3 h-3 text-emerald-400" />
                    {group.label}
                  </span>
                  <span className="text-[10px] font-mono text-zinc-500">
                    {group.items.length} maç
                  </span>
                </div>

                {group.items.map((entry) => {
                  const isCurrent = entry.id === activeMatchId;
                  return (
                    <div
                      key={entry.id}
                      className={`group rounded-xl border p-3.5 transition-all cursor-pointer ${
                        isCurrent
                          ? "bg-emerald-500/10 border-emerald-500/40"
                          : "bg-zinc-900/60 border-zinc-800 hover:bg-zinc-900 hover:border-zinc-700"
                      }`}
                      onClick={() => {
                        onSelect(entry);
                        onClose();
                      }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-zinc-100 truncate">
                            {entry.summary.homeName}{" "}
                            <span className="text-zinc-500 font-normal">vs</span>{" "}
                            {entry.summary.awayName}
                          </div>
                          <div className="flex items-center gap-2 mt-1.5 text-[10px] text-zinc-400 flex-wrap">
                            <span className="inline-flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              {formatDate(entry.savedAt)}
                            </span>
                            <select
                              value={entry.week ?? ""}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) => {
                                e.stopPropagation();
                                const v = e.target.value;
                                onUpdateWeek(
                                  entry.id,
                                  v ? parseInt(v, 10) : undefined
                                );
                              }}
                              aria-label="Hafta seç"
                              className="px-1.5 py-0.5 rounded bg-zinc-800 border border-zinc-700 text-[10px] text-emerald-300 font-mono focus:outline-none cursor-pointer"
                            >
                              <option value="" className="bg-zinc-900 text-zinc-400">
                                Hafta seç...
                              </option>
                              {WEEK_OPTIONS.map((w) => (
                                <option
                                  key={w}
                                  value={w}
                                  className="bg-zinc-900 text-zinc-100"
                                >
                                  {w}. Hafta
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDelete(entry.id);
                          }}
                          title="Bu maçı geçmişten sil"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-medium text-rose-300/90 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 transition-colors cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3 h-3" />
                          Sil
                        </button>
                      </div>

                      {/* Averages & MVP */}
                      <div className="flex items-center justify-between gap-2 mt-3 pt-2.5 border-t border-zinc-800/80 text-[11px]">
                        <div className="flex items-center gap-2 font-mono text-zinc-300">
                          <span>
                            Ort:{" "}
                            <strong className="text-zinc-100">
                              {entry.summary.homeAvg.toFixed(1)}
                            </strong>{" "}
                            -{" "}
                            <strong className="text-zinc-100">
                              {entry.summary.awayAvg.toFixed(1)}
                            </strong>
                          </span>
                          <span className="text-zinc-600">·</span>
                          <span className="text-zinc-400">
                            {entry.summary.activeCount} oyuncu
                          </span>
                        </div>

                        {entry.summary.mvpRating > 0 && (
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-mono font-bold shrink-0 ${getRatingBadgeClasses(
                              entry.summary.mvpRating
                            )}`}
                          >
                            <Trophy className="w-2.5 h-2.5" />
                            {entry.summary.mvpName.split(" ")[0]}{" "}
                            {entry.summary.mvpRating}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ))
          )}
        </div>

        {/* Footer with Backup/Restore & Clear All */}
        <div className="p-4 border-t border-zinc-800 space-y-2.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onExportBackup}
              disabled={entries.length === 0}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-zinc-900 hover:bg-zinc-800 disabled:opacity-40 text-zinc-200 border border-zinc-800 transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-emerald-400" />
              Yedek İndir (JSON)
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border border-zinc-800 transition-colors cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 text-cyan-400" />
              Yedek Yükle
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                try {
                  const text = await file.text();
                  await onImportBackup(text);
                  setBackupMsg("Yedek başarıyla geri yüklendi.");
                } catch (err) {
                  setBackupMsg(
                    err instanceof Error ? err.message : "Yedek yüklenemedi."
                  );
                } finally {
                  e.target.value = "";
                }
              }}
            />
          </div>

          {backupMsg && (
            <div className="text-[11px] text-cyan-300 bg-cyan-500/10 border border-cyan-500/25 rounded-lg px-2.5 py-1.5">
              {backupMsg}
            </div>
          )}

          {entries.length > 0 && (
            <div className="flex items-center justify-between gap-2 pt-1">
              {confirmClear ? (
                <>
                  <span className="text-xs text-rose-300">
                    Tüm geçmiş silinsin mi?
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmClear(false)}
                      className="px-3 py-1.5 rounded-lg text-xs bg-zinc-900 text-zinc-300 hover:bg-zinc-800 border border-zinc-700 cursor-pointer"
                    >
                      Vazgeç
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onClearAll();
                        setConfirmClear(false);
                      }}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-500 text-white hover:bg-rose-400 cursor-pointer"
                    >
                      Evet, Sil
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <span className="text-[11px] text-zinc-500">
                    IndexedDB · Sınırsız maç
                  </span>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs text-zinc-400 hover:text-rose-300 hover:bg-rose-500/10 border border-zinc-800 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Tümünü Temizle
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
