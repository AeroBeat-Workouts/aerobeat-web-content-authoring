// @ts-check
import assert from "node:assert/strict";
import { indexedDB } from "fake-indexeddb";
import { deepFreeze } from "../src/canonical.js";
import { createMemoryPersistenceAdapter, createIndexedDbPersistenceAdapter } from "../src/persistence.js";

// Exercise real adapters, not a parallel persistence implementation. These fixtures
// test the storage boundary only; they are not complete authored song packages.
const hash = `sha256:${"a".repeat(64)}`;
const NativeChannel = globalThis.MessageChannel;
let hostYields = 0;
globalThis.MessageChannel = class extends NativeChannel {
  constructor() { super(); hostYields += 1; }
};
try {
  for (const kind of ["memory", "indexeddb"]) {
    const databaseName = `cooperative-persistence-${Date.now()}-${Math.random()}`;
    const adapter = kind === "memory" ? createMemoryPersistenceAdapter() : createIndexedDbPersistenceAdapter({ indexedDB, databaseName });
    const record = makeRecord("single");
    const before = hostYields;
    const pending = adapter.put(record);
    record.package.songName = "mutated";
    record.package.charts[0].beats[0].start = 99;
    record.assets[0].bytes[0] = 99;
    record.sourceCache[0].bytes[0] = 99;
    await pending;
    assert.ok(hostYields > before, `${kind} put must yield after its caller snapshot`);
    const stored = await adapter.get("single");
    assert.equal(stored?.package.songName, "Original");
    assert.equal(stored?.package.charts[0].beats[0].start, 1);
    assert.equal(stored?.assets[0].bytes[0], 1);
    assert.equal(stored?.sourceCache[0].bytes[0], 4);
    stored.package.songName = "returned mutation";
    stored.assets[0].bytes[0] = 88;
    assert.equal((await adapter.get("single"))?.package.songName, "Original");
    assert.equal((await adapter.get("single"))?.assets[0].bytes[0], 1);

    const shallowFrozen = makeRecord("shallow-frozen");
    Object.freeze(shallowFrozen.package);
    const frozenWrite = adapter.put(shallowFrozen);
    shallowFrozen.package.charts[0].beats[0].start = 99;
    await frozenWrite;
    assert.equal((await adapter.get("shallow-frozen"))?.package.charts[0].beats[0].start, 1, "frozen parent must not authorize sharing a mutable descendant");

    const batch = makeBatch();
    const writing = adapter.putCollection(batch);
    batch.collection.songName = "mutated";
    batch.packages[0].package.songName = "mutated";
    batch.assets[0].bytes[0] = 99;
    await writing;
    assert.equal((await adapter.getCollection("collection"))?.songName, "Original");
    const readBefore = hostYields;
    const shared = await adapter.get("shared");
    assert.equal(shared?.package.songName, "Original");
    assert.equal(shared?.assets[0].bytes[0], 7);
    if (kind === "indexeddb") assert.ok(hostYields - readBefore >= 5, "IDB native encode, clone and byte-copy phases must have distinct host boundaries");
    shared.assets[0].bytes[0] = 88;
    assert.equal((await adapter.get("shared"))?.assets[0].bytes[0], 7, "private read reuse must not alias durable shared bytes");

    let checkpoints = 0;
    await adapter.getForExport("single", { beforeContentWork() { checkpoints += 1; } });
    assert.ok(checkpoints >= 5, `${kind} export read must forward each phase checkpoint`);
    const readAbort = new AbortController();
    let abortChecks = 0;
    await assert.rejects(adapter.getForExport("single", { signal: readAbort.signal, beforeContentWork() { if (++abortChecks === 2) readAbort.abort(); } }), (error) => hasCode(error, "operation_aborted") && error instanceof Error && error.name === "AbortError", "export read cancellation must not become storage_record_invalid");

    let releaseGate = () => {}, enteredGate = () => {};
    const gateEntered = new Promise((resolve) => { enteredGate = () => resolve(undefined); });
    const gate = new Promise((resolve) => { releaseGate = () => resolve(undefined); });
    const snapshotRead = adapter.getForExport("single", { beforeContentWork() { enteredGate(); return gate; } });
    await gateEntered;
    await adapter.delete("single");
    releaseGate();
    assert.equal((await snapshotRead)?.package.songName, "Original", "deletion while gated must not tear the entry storage snapshot");

    const controller = new AbortController();
    const cancelling = adapter.putCollection(makeBatch(), { signal: controller.signal });
    controller.abort();
    await assert.rejects(cancelling, (error) => hasCode(error, "operation_aborted"));
    assert.equal((await adapter.get("shared"))?.assets[0].bytes[0], 7);
    let calls = 0;
    const hostile = makeRecord("hostile");
    Object.defineProperty(hostile.package, "songName", { enumerable: true, get() { calls += 1; return "hostile"; } });
    await assert.rejects(adapter.put(hostile), (error) => hasCode(error, "storage_record_invalid"));
    assert.equal(calls, 0, "snapshot must reject rather than invoke accessors");
    const frozenInvalid = makeRecord("frozen-invalid");
    frozenInvalid.package.charts[0].beats[0].start = NaN;
    deepFreeze(frozenInvalid.package);
    const invalidError = (error) => hasCode(error, "storage_record_invalid") && error instanceof Error && error.name === "AeroAuthoringStorageError" && error.message === "Stored package must contain canonical plain data";
    await assert.rejects(adapter.put(frozenInvalid), invalidError, "memoized frozen data still needs canonical validation with bounded storage error shape");
    assert.equal(await adapter.getForExport("frozen-invalid"), null);
    const frozenInvalidBatch = makeBatch();
    frozenInvalidBatch.packages[0].package.charts[0].beats[0].start = NaN;
    deepFreeze(frozenInvalidBatch.packages[0].package);
    await assert.rejects(adapter.putCollection(frozenInvalidBatch), invalidError);
    assert.equal((await adapter.get("shared"))?.assets[0].bytes[0], 7, "invalid frozen batch must retain previous committed rows");
    adapter.destroy();
    if (kind === "indexeddb") await new Promise((resolve, reject) => { const request = indexedDB.deleteDatabase(databaseName); request.onsuccess = resolve; request.onerror = reject; });
  }
} finally { globalThis.MessageChannel = NativeChannel; }
console.log("Cooperative persistence source checks passed: memory/IDB snapshot isolation, shared-byte isolation, host boundaries, cancellation and accessor rejection.");

/** @param {unknown} error @param {string} code */
function hasCode(error, code) { return error !== null && typeof error === "object" && "code" in error && error.code === code; }

function makeRecord(key) {
  return { key, package: { schemaId: "aerobeat.song-package.v6", schemaVersion: 6, packageVersion: "6.0.0", packageId: key, songName: "Original", source: { difficulty: "Hard", obstacleContract: "normalized_obstacle_v2" }, notePalette: null, charts: [{ schemaId: "aerobeat.chart.flow.v5", schemaVersion: 5, mode: "flow", rulesetId: "flow_colliders_v1", rulesetVariants: ["flow_colliders_v1"], notePalette: null, beats: [{ type: "note", start: 1 }] }] }, packageHash: hash, assets: [{ path: "inline.bin", bytes: new Uint8Array([1, 2, 3]) }], sourceCache: [{ path: "source.dat", bytes: new Uint8Array([4, 5, 6]) }], createdAtMs: 1, schemaVersion: 8, writeToken: "snapshot" };
}
function makeBatch() {
  const record = { ...makeRecord("shared"), assets: [], assetRefs: [{ path: "shared.bin", contentHash: hash }] };
  return { collection: { collectionId: "collection", songName: "Original", sourceProvider: "synthetic", sourceId: "source", sourceVersionHash: "version", converterProfileId: "profile", converterProfileHash: "profile-hash", modifierIds: [], packageKeys: ["shared"], packages: [{ packageKey: "shared", packageId: "shared", difficultyId: "Hard", difficultyLabel: "Hard" }], createdAtMs: 1, schemaVersion: 8, writeToken: "snapshot" }, packages: [record], assets: [{ contentHash: hash, bytes: new Uint8Array([7, 8, 9]) }] };
}
