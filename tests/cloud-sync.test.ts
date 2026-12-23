import test from "node:test";
import assert from "node:assert/strict";
import { dbLoadBootstrapState, LEGACY_OVERRIDES_KEY } from "../lib/db";
import {
  CLOUD_MANIFEST_FORMAT,
  EXPECTED_OWNER_UID,
  isAuthorizedOwner,
  sha256Hex,
  shouldSkipCloudSync,
  validateCloudManifest,
  verifyBundleIntegrity,
} from "../lib/cloud-sync";
import {
  deriveCombinedDatasets,
  isCloudEpochActive,
  isCloudSnapshotUpToDate,
  LocalDatasetsBundle,
} from "../lib/cloud-snapshot";

test("validates well-formed cloud manifest and rejects malformed/mismatched ones", async () => {
  const body = JSON.stringify({ format: "volleyrate-bundle-v1", matches: [] });
  const hash = await sha256Hex(body);
  const valid = validateCloudManifest({
    format: CLOUD_MANIFEST_FORMAT,
    schemaVersion: 1,
    sha256: hash,
    path: `bundles/${hash}.json`,
    bytes: body.length,
    matchCount: 94,
    publishedAt: "2026-12-22T20:00:00Z",
  });
  assert.equal(valid.sha256, hash);
  await verifyBundleIntegrity(body, valid);

  // Wrong hash on tampered body must reject
  await assert.rejects(() => verifyBundleIntegrity(body + " ", valid));

  // Wrong path must reject
  assert.throws(() =>
    validateCloudManifest({ ...valid, path: "bundles/other.json" })
  );

  // Uppercase hex or short hash must reject
  assert.throws(() =>
    validateCloudManifest({
      ...valid,
      sha256: hash.toUpperCase(),
      path: `bundles/${hash.toUpperCase()}.json`,
    })
  );
  assert.throws(() =>
    validateCloudManifest({ ...valid, format: "unknown-format" })
  );
});

test("authorizes only the configured owner Auth UID", () => {
  assert.equal(isAuthorizedOwner(EXPECTED_OWNER_UID), true);
  assert.equal(isAuthorizedOwner("00000000-0000-0000-0000-000000000000"), false);
  assert.equal(isAuthorizedOwner(""), false);
});

test("shouldSkipCloudSync forces reload when local data is empty or incomplete", () => {
  const sha = "a".repeat(64);
  assert.equal(
    shouldSkipCloudSync({ lastSha: sha, manifestSha: sha, localMatchCount: 0, force: false }),
    false
  );
  assert.equal(
    shouldSkipCloudSync({
      lastSha: sha,
      manifestSha: sha,
      localMatchCount: 94,
      hasSetterEnrichment: false,
      hasLiberoEnrichment: true,
      force: false,
    }),
    false
  );
  assert.equal(
    shouldSkipCloudSync({
      lastSha: sha,
      manifestSha: sha,
      localMatchCount: 94,
      hasSetterEnrichment: true,
      hasLiberoEnrichment: false,
      force: false,
    }),
    false
  );
  assert.equal(
    shouldSkipCloudSync({
      lastSha: sha,
      manifestSha: sha,
      localMatchCount: 94,
      hasSetterEnrichment: true,
      hasLiberoEnrichment: true,
      force: false,
    }),
    true
  );
  assert.equal(
    shouldSkipCloudSync({
      lastSha: sha,
      manifestSha: sha,
      localMatchCount: 94,
      hasSetterEnrichment: true,
      hasLiberoEnrichment: true,
      force: true,
    }),
    false
  );
});

test("deriveCombinedDatasets merges manual+cloud non-destructively and logout removes only cloud", () => {
  const mkMatch = (id: string, date: string) =>
    ({
      schema_version: "vblineup-boxscore-0.1",
      source: "vblineup",
      match_id: id,
      source_url: `https://vblineup.com/tr/women-sultanlar2027/matches/${id}`,
      match_date: date,
      title: `Match ${id}`,
      season: "2026/27",
      home_sets: 3,
      away_sets: 0,
      boxscore_complete: true,
      sets_score: [3, 0],
      complete_match: true,
      teams: [
        {
          name: "Team A",
          side: "home",
          sets_won: 3,
          players: [{ player_id: "p1", name: "P1", position: "OH", sets_played: 3 }],
        },
        {
          name: "Team B",
          side: "away",
          sets_won: 0,
          players: [{ player_id: "p2", name: "P2", position: "OH", sets_played: 3 }],
        },
      ],
    }) as unknown as LocalDatasetsBundle["matches"][number];

  const localBaseline = {
    calibrated: true,
    version: "local-v2-frozen",
  } as unknown as LocalDatasetsBundle["baseline"];
  const cloudBaseline = {
    calibrated: true,
    version: "cloud-v2-other",
  } as unknown as LocalDatasetsBundle["baseline"];

  const local: LocalDatasetsBundle = {
    matches: [mkMatch("manual-1", "2026-10-01")],
    baseline: localBaseline,
    setterEnrichment: {
      schema_version: "vblineup-setter-enrichment-0.1",
      profiles: { p1: { player_id: "p1", name: "S1", team: "Team A", profile_url: "", fetched_at: "", season_summary: {}, profile_match_rows_count: 1, lag_missing_match_ids: [] } },
      rows: { "p1::manual-1": { match_id: "manual-1" } },
    } as unknown as LocalDatasetsBundle["setterEnrichment"],
    setterBaseline: { version: "local-s1" } as unknown as LocalDatasetsBundle["setterBaseline"],
    liberoEnrichment: {
      schema_version: "vblineup-libero-enrichment-0.1",
      profiles: { l1: { player_id: "l1" } },
      rows: { "l1::manual-1": { match_id: "manual-1" } },
    } as unknown as LocalDatasetsBundle["liberoEnrichment"],
    liberoBaseline: { baselineVersion: "local-l1" } as unknown as LocalDatasetsBundle["liberoBaseline"],
  };

  const cloud: LocalDatasetsBundle = {
    matches: [mkMatch("cloud-1", "2026-10-02"), mkMatch("cloud-2", "2026-10-03")],
    baseline: cloudBaseline,
    setterEnrichment: {
      schema_version: "vblineup-setter-enrichment-0.1",
      profiles: { p2: { player_id: "p2", name: "S2", team: "Team B", profile_url: "", fetched_at: "", season_summary: {}, profile_match_rows_count: 1, lag_missing_match_ids: [] } },
      rows: { "p2::cloud-1": { match_id: "cloud-1" } },
    } as unknown as LocalDatasetsBundle["setterEnrichment"],
    setterBaseline: { version: "cloud-s1" } as unknown as LocalDatasetsBundle["setterBaseline"],
    liberoEnrichment: {
      schema_version: "vblineup-libero-enrichment-0.1",
      profiles: { l2: { player_id: "l2" } },
      rows: { "l2::cloud-1": { match_id: "cloud-1" } },
    } as unknown as LocalDatasetsBundle["liberoEnrichment"],
    liberoBaseline: { baselineVersion: "cloud-l1" } as unknown as LocalDatasetsBundle["liberoBaseline"],
  };

  // Offline reload WITH retained cloud snapshot -> all 6 combined, local baselines win
  const combined = deriveCombinedDatasets(local, cloud);
  assert.equal(combined.source, "combined");
  assert.equal(combined.matches.length, 3);
  assert.equal((combined.baseline as unknown as { version: string }).version, "local-v2-frozen");
  assert.equal((combined.setterBaseline as unknown as { version: string }).version, "local-s1");
  assert.equal((combined.liberoBaseline as unknown as { baselineVersion: string }).baselineVersion, "local-l1");
  assert.equal(Object.keys(combined.setterEnrichment?.rows ?? {}).length, 2);
  assert.equal(Object.keys(combined.liberoEnrichment?.rows ?? {}).length, 2);

  // Logout WITHOUT retention -> ONLY local/manual datasets remain across all 6 slots
  const afterLogout = deriveCombinedDatasets(local, null);
  assert.equal(afterLogout.source, "local-only");
  assert.deepEqual(
    afterLogout.matches.map((m) => m.match_id),
    ["manual-1"]
  );
  assert.equal(Object.keys(afterLogout.setterEnrichment?.rows ?? {}).length, 1);
  assert.equal(Object.keys(afterLogout.liberoEnrichment?.rows ?? {}).length, 1);
  assert.equal((afterLogout.baseline as unknown as { version: string }).version, "local-v2-frozen");
  assert.equal(local.matches.length, 1); // original local never mutated
});

test("isCloudSnapshotUpToDate treats snapshot SHA as authoritative and guards empty matches", () => {
  const sha = "b".repeat(64);
  assert.equal(isCloudSnapshotUpToDate(null, sha, false), false);
  assert.equal(isCloudSnapshotUpToDate({ sha256: sha, matches: [] }, sha, false), false);
  assert.equal(isCloudSnapshotUpToDate({ sha256: "c".repeat(64), matches: [{}] }, sha, false), false);
  assert.equal(isCloudSnapshotUpToDate({ sha256: sha, matches: [{}] }, sha, false), true);
  assert.equal(isCloudSnapshotUpToDate({ sha256: sha, matches: [{}] }, sha, true), false);
});

test("isCloudEpochActive invalidates delayed downloads after sign-out", () => {
  const startEpoch = 1;
  assert.equal(isCloudEpochActive(startEpoch, 1), true);
  assert.equal(isCloudEpochActive(startEpoch, 2), false);
});

// Mock the browser persistence boundary used by the production bootstrap entry
// point. No real user data, browser storage, or external service is touched.
function withBootstrapWindow(windowMock: object, run: () => Promise<void>): Promise<void> {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: windowMock });
  return run().finally(() => {
    if (previous) Object.defineProperty(globalThis, "window", previous);
    else Reflect.deleteProperty(globalThis, "window");
  });
}

const savedOverrides = { "sample-player": "L" };
function legacyStorage(raw: string | null = JSON.stringify(savedOverrides)) {
  return { getItem: (key: string) => key === LEGACY_OVERRIDES_KEY ? raw : null };
}

test("bootstrap restores legacy player overrides without IndexedDB", async () => {
  await withBootstrapWindow({ localStorage: legacyStorage() }, async () => {
    const state = await dbLoadBootstrapState();
    assert.deepEqual(state.playerOverrides, savedOverrides);
    assert.deepEqual(state.matches, []);
    assert.equal(state.cloudSnapshot, null);
  });
});

test("bootstrap restores overrides if IndexedDB open fails", async () => {
  await withBootstrapWindow({
    localStorage: legacyStorage(),
    indexedDB: { open() {
      const req = { error: new Error("open failed"), onerror: () => {} };
      queueMicrotask(() => req.onerror());
      return req;
    } },
  }, async () => {
    assert.deepEqual((await dbLoadBootstrapState()).playerOverrides, savedOverrides);
  });
});

test("bootstrap resolves aborted read transaction, closes DB, and restores fallback", { timeout: 1000 }, async () => {
  let closed = 0;
  let opened = 0;
  const tx = {
    error: null,
    objectStore: () => ({ get: () => ({}) }),
    onabort: () => {},
  };
  const db = {
    transaction: () => {
      queueMicrotask(() => tx.onabort());
      return tx;
    },
    close: () => { closed++; },
  };
  await withBootstrapWindow({
    localStorage: legacyStorage(),
    indexedDB: { open() {
      opened++;
      const req = { result: db, onsuccess: () => {} };
      queueMicrotask(() => req.onsuccess());
      return req;
    } },
  }, async () => {
    const state = await dbLoadBootstrapState();
    assert.deepEqual(state.playerOverrides, savedOverrides);
    assert.equal(state.cloudSnapshot, null);
    assert.equal(opened, 1);
    assert.equal(closed, 1);
  });
});

test("successful bootstrap prefers persisted IndexedDB overrides over stale legacy backup", async () => {
  const authoritative = { "sample-player": "OH" };
  let requests = 0;
  let closed = 0;
  const tx = {
    oncomplete: () => {},
    objectStore: () => ({
      get(key: string) {
        requests++;
        const req = {
          result: key === "player_overrides_v1" ? { value: authoritative } : undefined,
          onsuccess: () => {},
        };
        queueMicrotask(() => req.onsuccess());
        return req;
      },
    }),
  };
  const db = {
    transaction: () => {
      setTimeout(() => tx.oncomplete(), 0);
      return tx;
    },
    close: () => { closed++; },
  };
  await withBootstrapWindow({
    localStorage: legacyStorage(),
    indexedDB: { open() {
      const req = { result: db, onsuccess: () => {} };
      queueMicrotask(() => req.onsuccess());
      return req;
    } },
  }, async () => {
    const state = await dbLoadBootstrapState();
    assert.deepEqual(state.playerOverrides, authoritative);
    assert.equal(requests, 10);
    assert.equal(closed, 1);
  });
});

test("malformed or blocked legacy storage leaves bootstrap safely empty", async () => {
  for (const localStorage of [legacyStorage("invalid json"), legacyStorage("null"),
    legacyStorage("[]"), { getItem() { throw new Error("storage blocked"); } }]) {
    await withBootstrapWindow({ localStorage }, async () => {
      assert.deepEqual((await dbLoadBootstrapState()).playerOverrides, {});
    });
  }
});
