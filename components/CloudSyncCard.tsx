"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Cloud, LogIn, LogOut, RefreshCw, ShieldCheck } from "lucide-react";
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
  onApplyCloudBundle: (
    rawBundleText: string,
    sha256: string,
    expectedEpoch?: number
  ) => Promise<{ applied: boolean; reason?: string }>;
  onClearCloudCache?: () => Promise<void>;
  localMatchCount?: number;
}

export function CloudSyncCard({
  getCloudEpoch,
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
  const [status, setStatus] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const syncingRef = useRef(false);

  const runSync = useCallback(async (active: CloudAuthSession, force = false) => {
    if (syncingRef.current) return;
    // Capture epoch BEFORE auth refresh, manifest fetch, and bundle download
    const startEpoch = getCloudEpoch?.() ?? 0;
    syncingRef.current = true;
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
        setStatus(`Bulut güncel (${manifest.matchCount} maç · SHA doğrulandı).`);
        return;
      }
      const rawText = await fetchVerifiedCloudBundle(fresh.accessToken, manifest);
      if (getCloudEpoch && getCloudEpoch() !== startEpoch) return;
      const res = await onApplyCloudBundle(rawText, manifest.sha256, startEpoch);
      if (!res.applied) {
        setStatus("Eşitleme iptal edildi (oturum kapatıldı).");
        return;
      }
      setStatus(
        `Bulut otomatik eşitlendi: ${manifest.matchCount} maç (SHA-256 doğrulandı).`
      );
    } finally {
      syncingRef.current = false;
    }
  }, [getCloudEpoch, onApplyCloudBundle]);

  // Zero-click auto-sync on startup (existing session) and window focus
  useEffect(() => {
    if (!session) return;
    void runSync(session, false).catch((error) => {
      setErr(error instanceof Error ? error.message : "Otomatik eşitleme hatası.");
    });
    const onFocus = () => {
      void runSync(session, false).catch(() => {});
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void runSync(session, false).catch(() => {});
      }
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [session?.userId]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    setStatus(null);
    try {
      const s = await signInWithPassword(email, password);
      setPassword("");
      setSession(s);
      await runSync(s, true);
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Giriş hatası.");
    } finally {
      setBusy(false);
    }
  };

  const handleManualSync = async () => {
    if (!session) return;
    setBusy(true);
    setErr(null);
    setStatus(null);
    try {
      await runSync(session, true);
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Eşitleme hatası.");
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
      if (!keepOfflineCache && onClearCloudCache) {
        try {
          await onClearCloudCache();
          setStatus("Bulut oturumu kapatıldı ve bulut önbelleği temizlendi (yerel veriler korundu).");
        } catch (clearErr) {
          setErr(
            clearErr instanceof Error
              ? `Oturum kapatıldı ancak bulut önbelleği temizlenemedi: ${clearErr.message}`
              : "Oturum kapatıldı ancak bulut önbelleği temizlenemedi."
          );
        }
      } else {
        setStatus("Bulut oturumu kapatıldı (çevrimdışı önbellek isteğinizle korundu).");
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-xl bg-zinc-900/70 border border-blue-500/25 p-4 space-y-3">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h3 className="text-xs font-bold text-zinc-100 flex items-center gap-1.5">
            <Cloud className="w-4 h-4 text-blue-400" />
            Özel Bulut Senkronizasyonu (Sadece Sahip)
          </h3>
          <p className="text-[11px] text-zinc-400 mt-0.5">
            Kayıt olma kapalıdır. Yalnızca yetkili sahip hesabı şifreli
            bucket&apos;tan SHA-256 doğrulamalı paketi indirebilir.
          </p>
        </div>
        <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-300 border border-zinc-700">
          {session ? "Oturum Açık" : "Çevrimdışı / Giriş Yapılmadı"}
        </span>
      </div>

      {status && (
        <div className="text-[11px] text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 rounded-lg px-3 py-1.5 flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
          <span>{status}</span>
        </div>
      )}
      {err && (
        <div className="text-[11px] text-rose-300 bg-rose-500/10 border border-rose-500/25 rounded-lg px-3 py-1.5">
          {err}
        </div>
      )}

      {!session ? (
        <form onSubmit={(e) => void handleLogin(e)} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="E-posta"
            className="bg-zinc-950 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs text-zinc-100"
          />
          <input
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Şifre"
            className="bg-zinc-950 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs text-zinc-100"
          />
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-500/20 hover:bg-blue-500/30 text-blue-300 text-xs font-semibold border border-blue-500/40 cursor-pointer disabled:opacity-50"
          >
            <LogIn className="w-3.5 h-3.5" />
            {busy ? "Giriş yapılıyor..." : "Giriş Yap & Eşitle"}
          </button>
        </form>
      ) : (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap text-xs">
            <span className="font-mono text-zinc-300">{session.email}</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleManualSync()}
                disabled={busy}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 font-semibold border border-emerald-500/35 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Buluttan Eşitle
              </button>
              <button
                type="button"
                onClick={() => void handleLogout()}
                disabled={busy}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Çıkış
              </button>
            </div>
          </div>
          <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-400 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={keepOfflineCache}
              onChange={(e) => setKeepOfflineCache(e.target.checked)}
              className="rounded border-zinc-600 bg-zinc-900"
            />
            Çıkışta çevrimdışı yerel önbelleği koru (ortak cihazlarda kapalı tutun)
          </label>
        </div>
      )}
    </section>
  );
}
