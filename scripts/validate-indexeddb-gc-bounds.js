// @ts-check
// Every write collects unused audio. That pass must not load or copy the whole
// stored library (it ran the package-import worker out of memory on headsets).

import assert from "node:assert/strict";
import { mock } from "node:test";
import { IDBObjectStore, indexedDB } from "fake-indexeddb";
import { canonicalJson, createIndexedDbPersistenceAdapter, prefixedSha256 } from "../src/index.js";

const name = `gc-bounds-${Date.now()}-${Math.random()}`;
const marker = "unrelated-library-chart";
const hashOf = (digit) => `sha256:${digit.repeat(64)}`;
const adapter = createIndexedDbPersistenceAdapter({ indexedDB, databaseName: name });
// Two unrelated stored songs: one through a collection, one standalone legacy row without assetRefs.
await adapter.putCollection(await batch("library", `${marker}-a`, hashOf("1")));
await adapter.put((await batch("x", `${marker}-b`, hashOf("5"), { inline: true })).packages[0]);

const getAll = mock.method(IDBObjectStore.prototype, "getAll");
const encode = mock.method(TextEncoder.prototype, "encode");
const writes = {
  putCollection: async () => { await adapter.putCollection(await batch("new", "new-song", hashOf("2"))); },
  put: async () => { await adapter.put((await batch("y", "solo-song", hashOf("5"), { inline: true })).packages[0]); },
  delete: async () => { assert.equal(await adapter.delete("solo-song"), true); },
  deleteCollection: async () => { assert.equal(await adapter.deleteCollection("new"), true); },
  deleteIfToken: async () => {
    await adapter.putCollection(await batch("token", "token-song", hashOf("3")));
    assert.equal(await adapter.deleteIfToken("token-song", "token-token-song"), true);
  }
};
for (const [operation, write] of Object.entries(writes)) {
  getAll.mock.resetCalls(); encode.mock.resetCalls();
  await write();
  assert.equal(getAll.mock.calls.filter((call) => /** @type {any} */ (call.this).name === "packages").length, 0,
    `${operation} must not load the whole package store`);
  assert.equal(encode.mock.calls.filter((call) => String(call.arguments[0]).includes(marker)).length, 0,
    `${operation} must not copy unrelated stored charts`);
}
mock.restoreAll();

// Collection still works: the referenced audio stays, every orphan goes.
assert.deepEqual(await assetKeys(), [hashOf("1")]);
assert.ok(await adapter.get(`${marker}-a`));
assert.equal(await adapter.deleteCollection("library"), true);
assert.deepEqual(await assetKeys(), []);
adapter.destroy();
await new Promise((resolve, reject) => { const request = indexedDB.deleteDatabase(name); request.onsuccess = resolve; request.onerror = () => reject(request.error); });
console.log("IndexedDB asset collection bounds validation passed (5 writes: no package getAll, no unrelated chart copies)");

/** @returns {Promise<IDBValidKey[]>} */
function assetKeys() {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(name);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const request = open.result.transaction("assets").objectStore("assets").getAllKeys();
      request.onsuccess = () => { open.result.close(); resolve(request.result); };
      request.onerror = () => reject(request.error);
    };
  });
}

/** @param {string} collectionId @param {string} key @param {string} contentHash @param {{inline?: boolean}} [options] */
async function batch(collectionId, key, contentHash, options = {}) {
  const bytes = new Uint8Array([3, 1, 4, 1, 5]);
  const pkg = {
    schemaId: "aerobeat.song-package.v6", schemaVersion: 6, packageVersion: "6.0.0", packageId: `package-${key}`, songName: key,
    source: { difficulty: "Hard", spawnTiming: { schema: "aerobeat/beatsaber_spawn_timing", version: 1 }, obstacleContract: "normalized_obstacle_v2" }, notePalette: null,
    charts: [{ schemaId: "aerobeat.chart.flow.v5", schemaVersion: 5, mode: "flow", rulesetId: "flow_colliders_v1", rulesetVariants: ["flow_colliders_v1"], notePalette: null, beats: [] }]
  };
  const record = { key, package: pkg, packageHash: await prefixedSha256(canonicalJson(pkg)), assets: [], sourceCache: [], createdAtMs: 1, schemaVersion: 8, writeToken: `token-${key}`, assetRefs: [{ path: "media/audio/song.ogg", contentHash }] };
  if (options.inline) delete (/** @type {{assetRefs?: unknown}} */ (record)).assetRefs;
  return {
    collection: { collectionId, songName: key, sourceProvider: "synthetic", sourceId: collectionId, sourceVersionHash: "version", converterProfileId: "profile", converterProfileHash: hashOf("9"), modifierIds: [], packageKeys: [key], packages: [{ packageKey: key, packageId: `package-${key}`, difficultyId: "Hard", difficultyLabel: "Hard" }], createdAtMs: 1, schemaVersion: 8, writeToken: `collection-${collectionId}` },
    packages: [record],
    assets: [{ contentHash, bytes }]
  };
}
