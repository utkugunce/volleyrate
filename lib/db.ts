import { SavedMatchEntry } from "./history";
import { VBLineupBaseline } from "./scoring-vblineup-v2";
import { Position } from "./types";
import { VBLineupMatchRaw } from "./vblineup-adapter";

const DB_NAME = "volleyrate_db";
const DB_VERSION = 1;
const STORE_MATCHES = "matches";
const STORE_META = "meta";

const META_MIGRATED_KEY = "migrated_from_localstorage_v1";
const META_OVERRIDES_KEY = "player_overrides_v1";
const META_VBLINEUP_MATCHES_KEY = "vblineup_matches_v1";
const META_VBLINEUP_BASELINE_KEY = "vblineup_baseline_v2";
const META_WATCHLIST_KEY = "vblineup_watchlist_v1";
const META_DATA_CENTER_KEY = "vblineup_datacenter_meta_v1";
const META_SETTER_ENRICHMENT_KEY = "vblineup_setter_enrichment_v1";
const META_SETTER_BASELINE_KEY = "vblineup_setter_baseline_v1";
const META_LIBERO_ENRICHMENT_KEY = "vblineup_libero_enrichment_v1";
const META_LIBERO_BASELINE_KEY = "vblineup_libero_baseline_v1";
const META_CLOUD_SNAPSHOT_KEY = "vblineup_cloud_snapshot_v1";

export interface CloudSnapshotRecord {
  sha256: string;
  savedAt: string;
  matches: VBLineupMatchRaw[];
  baseline: VBLineupBaseline | null;
  setterEnrichment: unknown | null;
  setterBaseline: unknown | null;
  liberoEnrichment: unknown | null;
  liberoBaseline: unknown | null;
}

export interface WatchlistItem {
  playerKey: string;
  note: string;
  updatedAt: string;
}

export interface DataCenterMeta {
  lastUpdatedAt: string | null;
  lastImportSource: string | null;
  lastAddedCount: number;
  lastSkippedDuplicates: number;
}

export const LEGACY_HISTORY_KEY = "volleyrate_match_history_v1";
export const LEGACY_OVERRIDES_KEY = "volleyrate_player_overrides_v1";

export function isIndexedDBAvailable(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.indexedDB !== "undefined" &&
    window.indexedDB !== null
  );
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_MATCHES)) {
        db.createObjectStore(STORE_MATCHES, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: "key" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function getMeta<T>(db: IDBDatabase, key: string): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_META, "readonly");
    const store = tx.objectStore(STORE_META);
    const req = store.get(key);
    req.onsuccess = () => resolve(req.result?.value as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

function setMeta<T>(db: IDBDatabase, key: string, value: T): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_META, "readwrite");
    const store = tx.objectStore(STORE_META);
    const req = store.put({ key, value });
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

function getAllMatchesRaw(db: IDBDatabase): Promise<SavedMatchEntry[]> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_MATCHES, "readonly");
    const store = tx.objectStore(STORE_MATCHES);
    const req = store.getAll();
    req.onsuccess = () => resolve((req.result ?? []) as SavedMatchEntry[]);
    req.onerror = () => reject(req.error);
  });
}

function putMatchesBatch(
  db: IDBDatabase,
  entries: SavedMatchEntry[]
): Promise<void> {
  if (entries.length === 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_MATCHES, "readwrite");
    const store = tx.objectStore(STORE_MATCHES);
    for (const entry of entries) {
      store.put(entry);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function dbPutMatch(entry: SavedMatchEntry): Promise<void> {
  if (!isIndexedDBAvailable()) return;
  try {
    const db = await openDB();
    await putMatchesBatch(db, [entry]);
    db.close();
  } catch {
    // Fallback ignored; callers maintain state
  }
}

export async function dbPutMatches(entries: SavedMatchEntry[]): Promise<void> {
  if (!isIndexedDBAvailable() || entries.length === 0) return;
  try {
    const db = await openDB();
    await putMatchesBatch(db, entries);
    db.close();
  } catch {
    // Fallback ignored
  }
}

export async function dbDeleteMatch(id: string): Promise<void> {
  if (!isIndexedDBAvailable()) return;
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_MATCHES, "readwrite");
      const req = tx.objectStore(STORE_MATCHES).delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
    db.close();
  } catch {
    // Ignore errors
  }
}

export async function dbClearMatches(): Promise<void> {
  if (!isIndexedDBAvailable()) return;
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_MATCHES, "readwrite");
      const req = tx.objectStore(STORE_MATCHES).clear();
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
    db.close();
  } catch {
    // Ignore errors
  }
}

/**
 * Opens IndexedDB, runs one-time migration from legacy localStorage without
 * losing any data, and returns all stored matches (unlimited count).
 */
export async function dbLoadHistoryWithMigration(
  deduplicate: (entries: SavedMatchEntry[]) => SavedMatchEntry[]
): Promise<SavedMatchEntry[]> {
  if (!isIndexedDBAvailable()) {
    try {
      const raw = window.localStorage.getItem(LEGACY_HISTORY_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? deduplicate(parsed) : [];
    } catch {
      return [];
    }
  }

  try {
    const db = await openDB();
    const migrated = await getMeta<boolean>(db, META_MIGRATED_KEY);

    if (!migrated) {
      let legacyEntries: SavedMatchEntry[] = [];
      try {
        const raw = window.localStorage.getItem(LEGACY_HISTORY_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            legacyEntries = deduplicate(parsed as SavedMatchEntry[]);
          }
        }
      } catch {
        legacyEntries = [];
      }

      if (legacyEntries.length > 0) {
        await putMatchesBatch(db, legacyEntries);
      }
      await setMeta(db, META_MIGRATED_KEY, true);
    }

    const all = await getAllMatchesRaw(db);
    db.close();
    return deduplicate(all);
  } catch {
    try {
      const raw = window.localStorage.getItem(LEGACY_HISTORY_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? deduplicate(parsed) : [];
    } catch {
      return [];
    }
  }
}

export async function dbLoadPlayerOverrides(): Promise<
  Record<string, Position>
> {
  if (!isIndexedDBAvailable()) {
    try {
      const raw = window.localStorage.getItem(LEGACY_OVERRIDES_KEY);
      if (!raw) return {};
      return JSON.parse(raw) as Record<string, Position>;
    } catch {
      return {};
    }
  }

  try {
    const db = await openDB();
    const saved = await getMeta<Record<string, Position>>(
      db,
      META_OVERRIDES_KEY
    );
    db.close();
    if (saved && typeof saved === "object") return saved;
    return {};
  } catch {
    return {};
  }
}

export async function dbSavePlayerOverrides(
  overrides: Record<string, Position>
): Promise<void> {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(
        LEGACY_OVERRIDES_KEY,
        JSON.stringify(overrides)
      );
    } catch {
      // Ignore quota errors
    }
  }

  if (!isIndexedDBAvailable()) return;
  try {
    const db = await openDB();
    await setMeta(db, META_OVERRIDES_KEY, overrides);
    db.close();
  } catch {
    // Ignore IDB errors
  }
}

export async function dbLoadVBLineupDataset(): Promise<VBLineupMatchRaw[]> {
  if (!isIndexedDBAvailable()) return [];
  try {
    const db = await openDB();
    const saved = await getMeta<VBLineupMatchRaw[]>(
      db,
      META_VBLINEUP_MATCHES_KEY
    );
    db.close();
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

export async function dbSaveVBLineupDataset(
  matches: VBLineupMatchRaw[]
): Promise<void> {
  if (!isIndexedDBAvailable()) return;
  try {
    const db = await openDB();
    await setMeta(db, META_VBLINEUP_MATCHES_KEY, matches);
    db.close();
  } catch {
    // Ignore IDB errors
  }
}

export async function dbLoadVBLineupBaseline(): Promise<VBLineupBaseline | null> {
  if (!isIndexedDBAvailable()) return null;
  try {
    const db = await openDB();
    const saved = await getMeta<VBLineupBaseline>(
      db,
      META_VBLINEUP_BASELINE_KEY
    );
    db.close();
    return saved && typeof saved === "object" && saved.baselineVersion
      ? saved
      : null;
  } catch {
    return null;
  }
}

export async function dbSaveVBLineupBaseline(
  baseline: VBLineupBaseline | null
): Promise<void> {
  if (!isIndexedDBAvailable()) return;
  try {
    const db = await openDB();
    await setMeta(db, META_VBLINEUP_BASELINE_KEY, baseline);
    db.close();
  } catch {
    // Ignore IDB errors
  }
}

export async function dbLoadWatchlist(): Promise<Record<string, WatchlistItem>> {
  if (!isIndexedDBAvailable()) return {};
  try {
    const db = await openDB();
    const saved = await getMeta<Record<string, WatchlistItem>>(
      db,
      META_WATCHLIST_KEY
    );
    db.close();
    return saved && typeof saved === "object" ? saved : {};
  } catch {
    return {};
  }
}

export async function dbSaveWatchlist(
  items: Record<string, WatchlistItem>
): Promise<void> {
  if (!isIndexedDBAvailable()) return;
  try {
    const db = await openDB();
    await setMeta(db, META_WATCHLIST_KEY, items);
    db.close();
  } catch {
    // Ignore IDB errors
  }
}

export async function dbLoadDataCenterMeta(): Promise<DataCenterMeta | null> {
  if (!isIndexedDBAvailable()) return null;
  try {
    const db = await openDB();
    const saved = await getMeta<DataCenterMeta>(db, META_DATA_CENTER_KEY);
    db.close();
    return saved && typeof saved === "object" ? saved : null;
  } catch {
    return null;
  }
}

export async function dbSaveDataCenterMeta(
  meta: DataCenterMeta | null
): Promise<void> {
  if (!isIndexedDBAvailable()) return;
  try {
    const db = await openDB();
    await setMeta(db, META_DATA_CENTER_KEY, meta);
    db.close();
  } catch {
    // Ignore IDB errors
  }
}

export async function dbLoadSetterEnrichment<T = unknown>(): Promise<T | null> {
  if (!isIndexedDBAvailable()) return null;
  try {
    const db = await openDB();
    const saved = await getMeta<T>(db, META_SETTER_ENRICHMENT_KEY);
    db.close();
    return saved && typeof saved === "object" ? saved : null;
  } catch {
    return null;
  }
}

export async function dbSaveSetterEnrichment<T = unknown>(
  data: T | null
): Promise<void> {
  if (!isIndexedDBAvailable()) return;
  try {
    const db = await openDB();
    await setMeta(db, META_SETTER_ENRICHMENT_KEY, data);
    db.close();
  } catch {
    // Ignore IDB errors
  }
}

export async function dbLoadSetterBaseline<T = unknown>(): Promise<T | null> {
  if (!isIndexedDBAvailable()) return null;
  try {
    const db = await openDB();
    const saved = await getMeta<T>(db, META_SETTER_BASELINE_KEY);
    db.close();
    return saved && typeof saved === "object" ? saved : null;
  } catch {
    return null;
  }
}

export async function dbSaveSetterBaseline<T = unknown>(
  data: T | null
): Promise<void> {
  if (!isIndexedDBAvailable()) return;
  try {
    const db = await openDB();
    await setMeta(db, META_SETTER_BASELINE_KEY, data);
    db.close();
  } catch {
    // Ignore IDB errors
  }
}

export async function dbLoadLiberoEnrichment<T = unknown>(): Promise<T | null> {
  if (!isIndexedDBAvailable()) return null;
  try {
    const db = await openDB();
    const saved = await getMeta<T>(db, META_LIBERO_ENRICHMENT_KEY);
    db.close();
    return saved && typeof saved === "object" ? saved : null;
  } catch {
    return null;
  }
}

export async function dbSaveLiberoEnrichment<T = unknown>(
  data: T | null
): Promise<void> {
  if (!isIndexedDBAvailable()) return;
  try {
    const db = await openDB();
    await setMeta(db, META_LIBERO_ENRICHMENT_KEY, data);
    db.close();
  } catch {
    // Ignore IDB errors
  }
}

export async function dbLoadLiberoBaseline<T = unknown>(): Promise<T | null> {
  if (!isIndexedDBAvailable()) return null;
  try {
    const db = await openDB();
    const saved = await getMeta<T>(db, META_LIBERO_BASELINE_KEY);
    db.close();
    return saved && typeof saved === "object" ? saved : null;
  } catch {
    return null;
  }
}

export async function dbSaveLiberoBaseline<T = unknown>(
  data: T | null
): Promise<void> {
  if (!isIndexedDBAvailable()) return;
  try {
    const db = await openDB();
    await setMeta(db, META_LIBERO_BASELINE_KEY, data);
    db.close();
  } catch {
    // Ignore IDB errors
  }
}

export async function dbLoadCloudSnapshot(): Promise<CloudSnapshotRecord | null> {
  if (!isIndexedDBAvailable()) return null;
  const db = await openDB();
  try {
    const saved = await getMeta<CloudSnapshotRecord>(db, META_CLOUD_SNAPSHOT_KEY);
    return saved && typeof saved === "object" && Array.isArray(saved.matches)
      ? saved
      : null;
  } finally {
    db.close();
  }
}

/**
 * Persists the entire validated cloud snapshot (all 6 datasets + SHA) inside a
 * single IndexedDB readwrite transaction. Rejects on error or abort so callers
 * never update UI state or mark a failed write as synchronized.
 */
export async function dbSaveCloudSnapshotAtomic(
  snapshot: CloudSnapshotRecord
): Promise<void> {
  if (!isIndexedDBAvailable()) {
    throw new Error("IndexedDB unavailable.");
  }
  const db = await openDB();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_META, "readwrite");
      const store = tx.objectStore(STORE_META);
      store.put({ key: META_CLOUD_SNAPSHOT_KEY, value: snapshot });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction failed."));
      tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted."));
    });
  } finally {
    db.close();
  }
}

/**
 * Removes ONLY the separate cloud snapshot in one IndexedDB transaction.
 * Local/manual matches, baselines, watchlist, overrides and notes stay intact.
 */
export async function dbClearCloudSnapshotAtomic(): Promise<void> {
  if (!isIndexedDBAvailable()) return;
  const db = await openDB();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_META, "readwrite");
      const store = tx.objectStore(STORE_META);
      store.delete(META_CLOUD_SNAPSHOT_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("IndexedDB delete failed."));
      tx.onabort = () => reject(tx.error ?? new Error("IndexedDB delete aborted."));
    });
  } finally {
    db.close();
  }
}
