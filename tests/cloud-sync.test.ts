import test from "node:test";
import assert from "node:assert/strict";
import {
  CLOUD_MANIFEST_FORMAT,
  EXPECTED_OWNER_UID,
  isAuthorizedOwner,
  sha256Hex,
  shouldSkipCloudSync,
  validateCloudManifest,
  verifyBundleIntegrity,
} from "../lib/cloud-sync";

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
