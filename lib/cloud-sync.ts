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

function sha256Fallback(bytes: Uint8Array): string {
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const rotr = (n: number, x: number) => (x >>> n) | (x << (32 - n));
  const len = bytes.length;
  const bitLen = len * 8;
  const paddedLen = Math.ceil((len + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[len] = 0x80;
  const dv = new DataView(padded.buffer);
  dv.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  dv.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);

  for (let i = 0; i < paddedLen; i += 64) {
    for (let t = 0; t < 16; t++) w[t] = dv.getUint32(i + t * 4, false);
    for (let t = 16; t < 64; t++) {
      const s0 = rotr(7, w[t - 15]) ^ rotr(18, w[t - 15]) ^ (w[t - 15] >>> 3);
      const s1 = rotr(17, w[t - 2]) ^ rotr(19, w[t - 2]) ^ (w[t - 2] >>> 10);
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let t = 0; t < 64; t++) {
      const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[t] + w[t]) >>> 0;
      const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((x) => x.toString(16).padStart(8, "0"))
    .join("");
}

export async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  if (globalThis.crypto?.subtle?.digest) {
    const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  return sha256Fallback(bytes);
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
