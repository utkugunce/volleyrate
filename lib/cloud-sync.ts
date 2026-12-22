/**
 * Private owner-only cross-device cloud sync client for VolleyRate.
 *
 * Uses ONLY the public Supabase URL and publishable key.
 * - NO signup UI, NO anonymous sign-in, NO service-role keys.
 * - Validates manifest schema, path regex, owner UID, and SHA-256 digest
 *   (via Web Crypto API) before merging any bundle into IndexedDB.
 * - Preserves local watchlist, private notes, preferences, and frozen baselines.
 */

export const SUPABASE_URL = "https://ybxuxxahzliacekyugnx.supabase.co";
export const SUPABASE_PUBLISHABLE_KEY =
  "sb_publishable_X9qbvwPpzKyu_64hwsDGow_U3WCPul-";
export const CLOUD_BUCKET = "volleyrate-private";
export const EXPECTED_OWNER_UID = "a06517b8-2454-4159-a760-94ce0ed6b49e";
export const CLOUD_MANIFEST_FORMAT = "volleyrate-cloud-manifest-v1";
export const CLOUD_MANIFEST_SCHEMA_VERSION = 1;

export const STORAGE_CLOUD_SESSION_KEY = "vr_cloud_session_v1";
export const STORAGE_CLOUD_LAST_SHA_KEY = "vr_cloud_last_sha256_v1";
export const STORAGE_CLOUD_ORIGIN_KEY = "vr_cloud_origin_v1";
export const STORAGE_CLOUD_REFRESH_LOCK_KEY = "vr_cloud_refresh_lock_v1";
const REFRESH_LOCK_TTL_MS = 10_000;

const SHA256_HEX_RE = /^[a-f0-9]{64}$/;

export interface CloudManifestV1 {
  format: typeof CLOUD_MANIFEST_FORMAT;
  schemaVersion: typeof CLOUD_MANIFEST_SCHEMA_VERSION;
  sha256: string;
  path: string;
  bytes: number;
  matchCount: number;
  publishedAt: string;
}

export interface CloudAuthSession {
  accessToken: string;
  refreshToken: string;
  expiresAt: number; // unix epoch ms
  userId: string;
  email: string;
}

export function validateCloudManifest(raw: unknown): CloudManifestV1 {
  if (!raw || typeof raw !== "object") {
    throw new Error("Bulut manifest dosyası geçersiz JSON nesnesi.");
  }
  const m = raw as Record<string, unknown>;
  if (m.format !== CLOUD_MANIFEST_FORMAT) {
    throw new Error(`Desteklenmeyen manifest formatı: ${String(m.format)}`);
  }
  if (m.schemaVersion !== CLOUD_MANIFEST_SCHEMA_VERSION) {
    throw new Error(`Desteklenmeyen manifest şema sürümü: ${String(m.schemaVersion)}`);
  }
  if (typeof m.sha256 !== "string" || !SHA256_HEX_RE.test(m.sha256)) {
    throw new Error("Manifest içindeki sha256 değeri 64 karakter küçük harf hex olmalıdır.");
  }
  const expectedPath = `bundles/${m.sha256}.json`;
  if (m.path !== expectedPath) {
    throw new Error("Manifest dosya yolu sha256 özeti ile eşleşmiyor.");
  }
  if (typeof m.bytes !== "number" || !Number.isFinite(m.bytes) || m.bytes <= 0) {
    throw new Error("Manifest bytes alanı geçersiz.");
  }
  if (
    typeof m.matchCount !== "number" ||
    !Number.isFinite(m.matchCount) ||
    m.matchCount < 0
  ) {
    throw new Error("Manifest matchCount alanı geçersiz.");
  }
  if (typeof m.publishedAt !== "string" || Number.isNaN(Date.parse(m.publishedAt))) {
    throw new Error("Manifest publishedAt alanı geçersiz tarih.");
  }
  return {
    format: CLOUD_MANIFEST_FORMAT,
    schemaVersion: CLOUD_MANIFEST_SCHEMA_VERSION,
    sha256: m.sha256,
    path: expectedPath,
    bytes: m.bytes,
    matchCount: m.matchCount,
    publishedAt: m.publishedAt,
  };
}

export function isAuthorizedOwner(userId: string): boolean {
  return userId === EXPECTED_OWNER_UID;
}

export async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function verifyBundleIntegrity(
  rawBundleText: string,
  manifest: CloudManifestV1
): Promise<void> {
  const actualHash = await sha256Hex(rawBundleText);
  if (actualHash !== manifest.sha256) {
    throw new Error(
      `SHA-256 doğrulaması başarısız (beklenen: ${manifest.sha256.slice(0, 12)}…, gerçek: ${actualHash.slice(0, 12)}…).`
    );
  }
}

export function loadStoredCloudSession(): CloudAuthSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_CLOUD_SESSION_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as CloudAuthSession;
    if (!s?.accessToken || !s?.refreshToken || !s?.userId) return null;
    return s;
  } catch {
    return null;
  }
}

export function saveCloudSession(session: CloudAuthSession | null): void {
  if (typeof window === "undefined") return;
  try {
    if (!session) {
      window.localStorage.removeItem(STORAGE_CLOUD_SESSION_KEY);
    } else {
      window.localStorage.setItem(
        STORAGE_CLOUD_SESSION_KEY,
        JSON.stringify(session)
      );
    }
  } catch {
    // ignore storage errors
  }
}

function authHeaders(accessToken?: string): Record<string, string> {
  return {
    apikey: SUPABASE_PUBLISHABLE_KEY,
    "Content-Type": "application/json",
    ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
  };
}

export async function signInWithPassword(
  email: string,
  password: string
): Promise<CloudAuthSession> {
  const resp = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ email: email.trim(), password }),
  });
  if (!resp.ok) {
    throw new Error("Giriş başarısız. E-posta veya şifrenizi kontrol edin.");
  }
  const data = (await resp.json()) as {
    access_token: string;
    refresh_token: string;
    expires_in: number;
    user: { id: string; email: string };
  };
  if (!isAuthorizedOwner(data.user.id)) {
    throw new Error("Bu hesap yetkili VolleyRate sahibi değil (erişim reddedildi).");
  }
  const session: CloudAuthSession = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() + data.expires_in * 1000,
    userId: data.user.id,
    email: data.user.email,
  };
  saveCloudSession(session);
  return session;
}

let refreshInFlight: Promise<CloudAuthSession> | null = null;

function tryAcquireCrossTabLock(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const now = Date.now();
    const raw = window.localStorage.getItem(STORAGE_CLOUD_REFRESH_LOCK_KEY);
    if (raw) {
      const ts = Number(raw);
      if (Number.isFinite(ts) && now - ts < REFRESH_LOCK_TTL_MS) {
        return false;
      }
    }
    window.localStorage.setItem(STORAGE_CLOUD_REFRESH_LOCK_KEY, String(now));
    return true;
  } catch {
    return true;
  }
}

function releaseCrossTabLock(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(STORAGE_CLOUD_REFRESH_LOCK_KEY);
  } catch {
    // ignore
  }
}

export function shouldSkipCloudSync(params: {
  lastSha: string | null;
  manifestSha: string;
  localMatchCount: number;
  force: boolean;
  hasSetterEnrichment?: boolean;
  hasLiberoEnrichment?: boolean;
}): boolean {
  if (params.force) return false;
  if (params.localMatchCount === 0) return false;
  if (params.hasSetterEnrichment === false || params.hasLiberoEnrichment === false) {
    return false;
  }
  return Boolean(params.lastSha && params.lastSha === params.manifestSha);
}

export async function refreshCloudSession(
  session: CloudAuthSession
): Promise<CloudAuthSession> {
  if (Date.now() < session.expiresAt - 60_000) return session;
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    // Cross-tab lock: wait briefly if another tab is currently refreshing
    let acquired = tryAcquireCrossTabLock();
    if (!acquired) {
      await new Promise((r) => setTimeout(r, 400));
      const latest = loadStoredCloudSession();
      if (latest && Date.now() < latest.expiresAt - 60_000) {
        return latest;
      }
      acquired = tryAcquireCrossTabLock();
    }
    try {
      const latestBeforeCall = loadStoredCloudSession() ?? session;
      if (Date.now() < latestBeforeCall.expiresAt - 60_000) {
        return latestBeforeCall;
      }
      const resp = await fetch(
        `${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`,
        {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify({ refresh_token: latestBeforeCall.refreshToken }),
        }
      );
      if (!resp.ok) {
        saveCloudSession(null);
        throw new Error("Oturum süresi doldu; lütfen yeniden giriş yapın.");
      }
      const data = (await resp.json()) as {
        access_token: string;
        refresh_token: string;
        expires_in: number;
        user: { id: string; email: string };
      };
      if (!isAuthorizedOwner(data.user.id)) {
        saveCloudSession(null);
        throw new Error("Yetkisiz hesap.");
      }
      const next: CloudAuthSession = {
        accessToken: data.access_token,
        refreshToken: data.refresh_token,
        expiresAt: Date.now() + data.expires_in * 1000,
        userId: data.user.id,
        email: data.user.email,
      };
      saveCloudSession(next);
      return next;
    } finally {
      if (acquired) releaseCrossTabLock();
    }
  })();
  try {
    return await refreshInFlight;
  } finally {
    refreshInFlight = null;
  }
}

export async function signOutCloud(session: CloudAuthSession | null): Promise<void> {
  try {
    if (session?.accessToken) {
      // Local-scope sign-out: keep other devices and the DPAPI updater session active.
      await fetch(`${SUPABASE_URL}/auth/v1/logout?scope=local`, {
        method: "POST",
        headers: authHeaders(session.accessToken),
      });
    }
  } catch {
    // Best-effort remote revoke
  } finally {
    saveCloudSession(null);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.removeItem(STORAGE_CLOUD_LAST_SHA_KEY);
      } catch {
        // ignore
      }
    }
  }
}

export async function fetchCloudManifest(
  accessToken: string
): Promise<CloudManifestV1> {
  const resp = await fetch(
    `${SUPABASE_URL}/storage/v1/object/${CLOUD_BUCKET}/latest.json`,
    {
      method: "GET",
      headers: {
        apikey: SUPABASE_PUBLISHABLE_KEY,
        Authorization: `Bearer ${accessToken}`,
      },
      cache: "no-store",
    }
  );
  if (!resp.ok) {
    throw new Error(`Bulut manifest okunamadı (HTTP ${resp.status}).`);
  }
  const raw = await resp.json();
  return validateCloudManifest(raw);
}

export async function fetchVerifiedCloudBundle(
  accessToken: string,
  manifest: CloudManifestV1
): Promise<string> {
  const resp = await fetch(
    `${SUPABASE_URL}/storage/v1/object/${CLOUD_BUCKET}/${manifest.path}`,
    {
      method: "GET",
      headers: {
        apikey: SUPABASE_PUBLISHABLE_KEY,
        Authorization: `Bearer ${accessToken}`,
      },
      cache: "no-store",
    }
  );
  if (!resp.ok) {
    throw new Error(`Bulut paket indirilemedi (HTTP ${resp.status}).`);
  }
  const text = await resp.text();
  await verifyBundleIntegrity(text, manifest);
  return text;
}
