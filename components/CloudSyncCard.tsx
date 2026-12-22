"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Cloud,
  CloudOff,
  Loader2,
  LogIn,
  LogOut,
  RefreshCw,
} from "lucide-react";
import {
  CloudAuthSession,
  fetchCloudManifest,
  fetchVerifiedCloudBundle,
  loadStoredCloudSession,
  refreshCloudSession,
  signInWithPassword,
  signOutCloud,
  STORAGE_CLOUD_LAST_SHA_KEY,
} from "@/lib/cloud-sync";

interface CloudSyncCardProps {
  getCloudEpoch?: () => number;
  lastSyncedAt?: string | null;
  onApplyCloudBundle: (
    rawBundleText: string,
    sha256: string,
    expectedEpoch?: number
  ) => Promise<{ applied: boolean; reason?: string }>;
  onClearCloudCache?: () => Promise<void>;
  localMatchCount?: number;
}

type SyncState = "signed-out" | "current" | "syncing" | "offline" | "error";

function formatSyncTime(iso: string | null | undefined): string {
  if (!iso) return "Henüz eşitlenmedi";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Henüz eşitlenmedi";
  return d.toLocaleString("tr-TR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function CloudSyncCard({
  getCloudEpoch,
  lastSyncedAt,
  onApplyCloudBundle,
  onClearCloudCache,
}: CloudSyncCardProps) {
  const [session, setSession] = useState<CloudAuthSession | null>(() =>
    loadStoredCloudSession()
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [keepOfflineCache, setKeepOfflineCache] = useState(false);
  const [busy, setBusy] = useState(false);
  const [syncState, setSyncState] = useState<SyncState>(() =>
    loadStoredCloudSession() ? "current" : "signed-out"
  );
  const [localSyncedAt, setLocalSyncedAt] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const syncingRef = useRef(false);
  const effectiveSyncedAt = localSyncedAt ?? lastSyncedAt ?? null;

  const runSync = useCallback(
    async (active: CloudAuthSession, force = false) => {
      if (syncingRef.current) return;
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setSyncState("offline");
        setErr("İnternet bağlantısı yok. Çevrimdışı moddasınız.");
        return;
      }
      const startEpoch = getCloudEpoch?.() ?? 0;
      syncingRef.current = true;
      setSyncState("syncing");
      setErr(null);
      try {
        const fresh = await refreshCloudSession(active);
        if (getCloudEpoch && getCloudEpoch() !== startEpoch) return;
        setSession(fresh);
        const manifest = await fetchCloudManifest(fresh.accessToken);
        if (getCloudEpoch && getCloudEpoch() !== startEpoch) return;
        const lastSha =
          typeof window !== "undefined"
            ? window.localStorage.getItem(STORAGE_CLOUD_LAST_SHA_KEY)
            : null;
        if (!force && lastSha === manifest.sha256) {
          setSyncState("current");
          setStatus(`Güncel · ${manifest.matchCount} maç doğrulandı.`);
          return;
        }
        const rawText = await fetchVerifiedCloudBundle(fresh.accessToken, manifest);
        if (getCloudEpoch && getCloudEpoch() !== startEpoch) return;
        const res = await onApplyCloudBundle(rawText, manifest.sha256, startEpoch);
        if (!res.applied) {
          setSyncState("signed-out");
          setStatus("Eşitleme iptal edildi.");
          return;
        }
        setLocalSyncedAt(new Date().toISOString());
        setSyncState("current");
        setStatus(`Eşitlendi · ${manifest.matchCount} maç.`);
      } catch (error) {
        const offline = typeof navigator !== "undefined" && !navigator.onLine;
        setSyncState(offline ? "offline" : "error");
        setErr(
          error instanceof Error
            ? error.message
            : offline
              ? "Bağlantı yok; son yerel veriler korunuyor."
              : "Eşitleme sırasında hata oluştu."
        );
      } finally {
        syncingRef.current = false;
      }
    },
    [getCloudEpoch, onApplyCloudBundle]
  );

  // Zero-click auto-sync on startup (existing session) and window focus
  useEffect(() => {
    if (!session) return;
    const timerId = window.setTimeout(() => void runSync(session, false), 0);
    const onFocus = () => void runSync(session, false);
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void runSync(session, false);
      }
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearTimeout(timerId);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [session?.userId]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    setStatus(null);
    setSyncState("syncing");
    try {
      const s = await signInWithPassword(email, password);
      setPassword("");
      setSession(s);
      await runSync(s, true);
    } catch (error) {
      setSyncState("signed-out");
      setErr(error instanceof Error ? error.message : "Giriş başarısız.");
    } finally {
      setBusy(false);
    }
  };

  const handleManualSync = async () => {
    if (!session) return;
    setBusy(true);
    try {
      await runSync(session, true);
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    setBusy(true);
    setErr(null);
    setStatus(null);
    try {
      await signOutCloud(session);
      setSession(null);
      setSyncState("signed-out");
      if (!keepOfflineCache && onClearCloudCache) {
        try {
          await onClearCloudCache();
          setStatus("Oturum kapatıldı ve bulut önbelleği temizlendi.");
        } catch (clearErr) {
          setErr(
            clearErr instanceof Error
              ? `Oturum kapatıldı ancak önbellek temizlenemedi: ${clearErr.message}`
              : "Oturum kapatıldı ancak önbellek temizlenemedi."
          );
        }
      } else {
        setStatus("Oturum kapatıldı; çevrimdışı önbellek korundu.");
      }
    } finally {
      setBusy(false);
    }
  };

  const badge = (() => {
    if (!session || syncState === "signed-out") {
      return {
        label: "Giriş gerekli",
        cls: "bg-zinc-800/90 text-zinc-300 border-zinc-700",
        icon: <CloudOff className="w-3 h-3" />,
      };
    }
    if (syncState === "syncing" || busy) {
      return {
        label: "Eşitleniyor",
        cls: "bg-blue-500/15 text-blue-300 border-blue-500/35",
        icon: <Loader2 className="w-3 h-3 animate-spin" />,
      };
    }
    if (syncState === "offline") {
      return {
        label: "Çevrimdışı",
        cls: "bg-amber-500/15 text-amber-300 border-amber-500/35",
        icon: <CloudOff className="w-3 h-3" />,
      };
    }
    if (syncState === "error") {
      return {
        label: "Hata",
        cls: "bg-rose-500/15 text-rose-300 border-rose-500/35",
        icon: <AlertCircle className="w-3 h-3" />,
      };
    }
    return {
      label: "Güncel",
      cls: "bg-emerald-500/15 text-emerald-300 border-emerald-500/35",
      icon: <CheckCircle2 className="w-3 h-3" />,
    };
  })();

  return (
    <section
      aria-label="Bulut Senkronizasyonu"
      className="rounded-xl vr-panel border border-blue-500/25 p-4 sm:p-5 space-y-3.5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <Cloud className="w-4 h-4 text-blue-400 shrink-0" />
            <h3 className="text-sm font-bold text-zinc-100">
              Bulut Senkronizasyonu
            </h3>
            <span
              className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full border ${badge.cls}`}
            >
              {badge.icon}
              {badge.label}
            </span>
          </div>
          <p className="text-xs text-zinc-400 mt-1">
            Son eşitleme:{" "}
            <span className="font-mono text-zinc-200">
              {session ? formatSyncTime(effectiveSyncedAt) : "—"}
            </span>
          </p>
        </div>

        {session && (
          <button
            type="button"
            onClick={() => void handleManualSync()}
            disabled={busy || syncState === "syncing"}
            className="hidden sm:inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition-colors shrink-0 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${syncState === "syncing" ? "animate-spin" : ""}`}
            />
            Şimdi Eşitle
          </button>
        )}
      </div>

      {err && (
        <div
          role="alert"
          className="text-xs text-rose-200 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-2 flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <span className="break-words min-w-0">{err}</span>
        </div>
      )}

      {!err && status && session && (
        <div className="text-xs text-emerald-300/90 flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>{status}</span>
        </div>
      )}

      {!session ? (
        <form
          onSubmit={(e) => void handleLogin(e)}
          className="grid grid-cols-1 sm:grid-cols-3 gap-2.5"
        >
          <input
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="E-posta"
            className="min-h-[42px] bg-zinc-950/90 border border-zinc-700 rounded-lg px-3 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-blue-500"
          />
          <input
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Şifre"
            className="min-h-[42px] bg-zinc-950/90 border border-zinc-700 rounded-lg px-3 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-blue-500"
          />
          <button
            type="submit"
            disabled={busy}
            className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
          >
            <LogIn className="w-3.5 h-3.5" />
            {busy ? "Giriş yapılıyor..." : "Giriş Yap"}
          </button>
        </form>
      ) : (
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => void handleManualSync()}
            disabled={busy || syncState === "syncing"}
            className="sm:hidden w-full inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw
              className={`w-4 h-4 ${syncState === "syncing" ? "animate-spin" : ""}`}
            />
            Şimdi Eşitle
          </button>

          <details className="group rounded-lg bg-zinc-950/50 border border-zinc-800/90">
            <summary className="list-none cursor-pointer px-3 py-2.5 flex items-center justify-between text-xs text-zinc-300 hover:text-zinc-100 select-none">
              <span className="font-medium">Hesap ve önbellek</span>
              <ChevronDown className="w-4 h-4 text-zinc-500 transition-transform group-open:rotate-180" />
            </summary>
            <div className="px-3 pb-3 pt-1 space-y-3 border-t border-zinc-800/70">
              <p className="text-[11px] font-mono text-zinc-400 break-all">
                {session.email}
              </p>
              <label className="flex items-start gap-2 text-xs text-zinc-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={keepOfflineCache}
                  onChange={(e) => setKeepOfflineCache(e.target.checked)}
                  className="mt-0.5 rounded border-zinc-600 bg-zinc-900"
                />
                <span>
                  Çıkışta çevrimdışı önbelleği koru (ortak cihazlarda kapalı tutun)
                </span>
              </label>
              <button
                type="button"
                onClick={() => void handleLogout()}
                disabled={busy}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs font-semibold border border-zinc-700 cursor-pointer disabled:opacity-50"
              >
                <LogOut className="w-3.5 h-3.5" />
                Çıkış Yap
              </button>
            </div>
          </details>
        </div>
      )}
    </section>
  );
}
