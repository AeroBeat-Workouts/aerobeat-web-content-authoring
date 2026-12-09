// @ts-check

import assert from "node:assert/strict";
import { test } from "node:test";
import { indexedDB, IDBObjectStore } from "fake-indexeddb";
import { createAeroWebContentAuthoringService, createIndexedDbPersistenceAdapter, createMemoryPersistenceAdapter } from "../src/index.js";

const hash = `sha256:${"a".repeat(64)}`;
const members = [record("selected-easy", "Easy"), record("selected-expert", "Expert")];
const batch = {
  collection: { collectionId: "selected", songName: "Selected song", sourceProvider: "beatsaver", sourceId: "map", sourceVersionHash: "version", converterProfileId: "profile", converterProfileHash: "profile-hash", modifierIds: [], packageKeys: members.map((row) => row.key), packages: members.map((row) => ({ packageKey: row.key, packageId: String(row.package.packageId), difficultyId: String(row.package.source.difficulty), difficultyLabel: String(row.package.source.difficulty) })), createdAtMs: 123, schemaVersion: 8, writeToken: "selected-write" },
  packages: members,
  assets: [{ contentHash: hash, bytes: new Uint8Array([1, 2, 3]) }]
};

for (const kind of ["memory", "indexeddb"]) {
  test(`${kind}: targeted public summary preserves order, provenance and missing IDs without lists`, async () => {
    const name = `targeted-${kind}-${Date.now()}`;
    const adapter = kind === "memory" ? createMemoryPersistenceAdapter() : createIndexedDbPersistenceAdapter({ indexedDB, databaseName: name });
    await adapter.putCollection(batch);
    await adapter.put(record("unrelated", "Hard"));
    const baseline = (await adapter.listCollections()).find((row) => row.collectionId === "selected");
    const persistence = { ...adapter, list: forbidden, listCollections: forbidden };
    const service = createAeroWebContentAuthoringService({ persistence });
    /** @type {string[]} */
    const reads = [];
    const originalGet = IDBObjectStore.prototype.get;
    const originalGetAll = IDBObjectStore.prototype.getAll;
    const originalCursor = IDBObjectStore.prototype.openCursor;
    if (kind === "indexeddb") {
      IDBObjectStore.prototype.get = function (key) { reads.push(`${this.name}:${String(key)}`); return originalGet.call(this, key); };
      IDBObjectStore.prototype.getAll = forbidden;
      IDBObjectStore.prototype.openCursor = forbidden;
    }
    try {
      const actual = await service.getCollection("selected");
      assert.deepEqual(actual, baseline);
      assert.deepEqual(actual?.packages.map((row) => row.packageKey), ["selected-easy", "selected-expert"]);
      assert.ok(Object.isFrozen(actual) && Object.isFrozen(actual?.packages) && actual?.packages.every(Object.isFrozen));
      if (kind === "indexeddb") assert.deepEqual(reads.splice(0), ["collections:selected", "packages:selected-easy", "packages:selected-expert"]);
      assert.deepEqual(await service.getCollectionReimportSource("selected"), { collectionId: "selected", sourceProvider: "beatsaver", sourceId: "map", sourceVersionHash: "version" });
      reads.length = 0;
      assert.equal(await service.getCollection("missing"), null);
      if (kind === "indexeddb") assert.deepEqual(reads.splice(0), ["collections:missing"]);
      assert.equal(await service.getCollection("legacy:missing"), null);
      reads.length = 0;
      assert.equal((await service.getCollection("legacy:unrelated"))?.packages[0].packageKey, "unrelated");
      if (kind === "indexeddb") assert.deepEqual(reads.splice(0), ["collections:legacy:unrelated", "packages:unrelated"]);
      await assert.rejects(() => service.getCollection(""), { code: "collection_invalid" });
      service.destroy();
      await assert.rejects(() => service.getCollection("selected"), { code: "service_destroyed" });
    } finally {
      IDBObjectStore.prototype.get = originalGet;
      IDBObjectStore.prototype.getAll = originalGetAll;
      IDBObjectStore.prototype.openCursor = originalCursor;
      service.destroy(); adapter.destroy();
    }
  });
}

test("IndexedDB: corrupt selected records fail, unrelated corruption is not read, missing members fail", async () => {
  const name = `targeted-corrupt-${Date.now()}`;
  const adapter = createIndexedDbPersistenceAdapter({ indexedDB, databaseName: name });
  await adapter.putCollection(batch);
  const service = createAeroWebContentAuthoringService({ persistence: adapter });
  const baseline = await service.getCollection("selected");
  const database = await new Promise((resolve, reject) => { const request = indexedDB.open(name); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
  /** @param {string} store @param {(store: IDBObjectStore) => void} change */
  const mutate = (store, change) => new Promise((resolve, reject) => { const tx = database.transaction(store, "readwrite"); change(tx.objectStore(store)); tx.oncomplete = () => resolve(undefined); tx.onabort = () => reject(tx.error); });
  try {
    await mutate("packages", (store) => { store.put({ key: "unrelated", broken: true }); });
    assert.deepEqual(await service.getCollection("selected"), baseline);
    const stored = await new Promise((resolve, reject) => { const request = database.transaction("packages").objectStore("packages").get("selected-easy"); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    for (const bad of [{ ...stored, unexpected: true }, { ...stored, packageHash: "invalid" }, { ...stored, flowCellOrientation: "forged" }, { ...stored, obstacleContract: "forged" }, { ...stored, package: { ...stored.package, bad: undefined } }]) {
      await mutate("packages", (store) => { store.put(bad); });
      await assert.rejects(() => service.getCollection("selected"), { code: "storage_record_invalid" });
    }
    await mutate("packages", (store) => { store.delete("selected-easy"); });
    await assert.rejects(() => service.getCollection("selected"), { code: "storage_record_invalid" });
    await mutate("collections", (store) => { store.put({ ...batch.collection, packageKeys: [] }); });
    await assert.rejects(() => service.getCollection("selected"), { code: "storage_record_invalid" });
  } finally { database.close(); service.destroy(); adapter.destroy(); }
});

/** @returns {never} */
function forbidden() { throw new Error("Targeted getCollection must not list, getAll or scan unrelated records"); }
/** @param {string} key @param {string} difficulty */
function record(key, difficulty) {
  return { key, package: { schemaId: "aerobeat.song-package.v3", schemaVersion: 3, packageVersion: "3.0.0", packageId: `package-${key}`, songName: "Selected song", source: { difficulty }, charts: [] }, packageHash: hash, assets: [], sourceCache: [], assetRefs: [{ path: "song.ogg", contentHash: hash }], createdAtMs: 123, schemaVersion: 8, writeToken: "selected-write" };
}
