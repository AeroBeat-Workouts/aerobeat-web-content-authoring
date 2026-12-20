// @ts-check

import assert from "node:assert/strict";
import { createReadStream, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { join, normalize } from "node:path";
import { chromium } from "playwright";

const root = normalize(new URL("..", import.meta.url).pathname);
const server = createServer((request, response) => {
  const pathname = new URL(request.url ?? "/", "http://127.0.0.1").pathname;
  if (pathname === "/") { response.writeHead(200, { "content-type": "text/html" }); response.end("<!doctype html><title>IDB callback bounds</title>"); return; }
  const path = normalize(join(root, pathname.slice(1)));
  if (!path.startsWith(root) || !statSafe(path)) { response.writeHead(404).end(); return; }
  response.setHeader("Content-Type", "text/javascript; charset=utf-8");
  response.setHeader("Cache-Control", "no-store");
  if (pathname === "/src/canonical.js") {
    const source = readFileSync(path, "utf8");
    const rewritten = source.replace('from "@aerobeat/web-hash"', 'from "/node_modules/@aerobeat/web-hash/src/index.js"');
    if (rewritten === source) { response.writeHead(500).end("Declared hash import was not found"); return; }
    response.end(rewritten); return;
  }
  if (pathname === "/src/persistence.js" || pathname === "/src/converter.js" || pathname === "/src/validator.js" || pathname === "/src/note-palette.js") {
    const source = readFileSync(path, "utf8");
    const rewritten = source.replace('from "@aerobeat/web-contracts/obstacle-contracts"', 'from "/node_modules/@aerobeat/web-contracts/src/obstacle-contracts.js"').replace('from "@aerobeat/web-contracts/note-palette-contracts"', 'from "/node_modules/@aerobeat/web-contracts/src/note-palette-contracts.js"');
    if (rewritten === source) { response.writeHead(500).end("Declared contract import was not found"); return; }
    response.end(rewritten); return;
  }
  if (pathname === "/src/musical-variant-annotations.js" || pathname === "/src/musical-variant-planner.js" || pathname === "/src/import-musical-knees.js") {
    response.end(readFileSync(path, "utf8").replace('from "@aerobeat/web-contracts/authored-timing"', 'from "/node_modules/@aerobeat/web-contracts/src/authored-timing.js"')); return;
  }
  createReadStream(path).pipe(response);
});
await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", () => resolve(undefined)); });
const address = server.address();
if (!address || typeof address === "string") throw new Error("callback-bound server did not bind");
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
/** @type {string[]} */ const noise = [];
page.on("console", (message) => { if (message.type() === "warning" || message.type() === "error") noise.push(`${message.type()}:${message.text()}`); });
page.on("pageerror", (error) => noise.push(`pageerror:${error.message}`));
await page.addInitScript(() => addEventListener("unhandledrejection", (event) => console.error(`unhandledrejection:${event.reason instanceof Error ? event.reason.message : String(event.reason)}`)));
try {
  await page.goto(`http://127.0.0.1:${address.port}/`, { waitUntil: "load" });
  const result = await page.evaluate(async () => {
    // @ts-expect-error Browser-served absolute module path is intentionally unavailable to Node's checker.
    const [{ createIndexedDbPersistenceAdapter }, { createAeroWebContentAuthoringService }] = await Promise.all([import("/src/persistence.js"), import("/src/service.js")]);
    const hash = `sha256:${"3".repeat(64)}`, assetBytes = new Uint8Array([3, 1, 4, 1, 5]);
    const operations = ["list", "get", "getForExport", "listCollections", "getCollection", "put", "putCollection", "delete", "deleteCollection", "deleteIfToken"];
    const hostileCases = [
      ["package", "list"], ["package", "get"], ["package", "getForExport"], ["package", "listCollections"], ["package", "put"], ["package", "putCollection"], ["package", "delete"], ["package", "deleteCollection"], ["package", "deleteIfToken"],
      ["collection", "listCollections"], ["collection", "getCollection"], ["collection", "delete"], ["collection", "deleteCollection"], ["collection", "deleteIfToken"], ["asset", "get"], ["asset", "getForExport"]
    ];
    const expect = (condition, message) => { if (!condition) throw new Error(message); };
    const packageValue = (key) => ({ schemaId: "aerobeat.song-package.v6", schemaVersion: 6, packageVersion: "6.0.0", packageId: `package-${key}`, songName: "Song", source: { difficulty: "Hard", spawnTiming: { schema: "aerobeat/beatsaber_spawn_timing", version: 1 }, obstacleContract: "normalized_obstacle_v2" },notePalette:null, charts: [{ schemaId: "aerobeat.chart.flow.v5", schemaVersion: 5, mode: "flow", rulesetId: "flow_colliders_v1", rulesetVariants: ["flow_colliders_v1"],notePalette:null, beats: [{ start: 1, end: 2, type: "obstacle", sourceGeometry: { schema: "aerobeat/obstacle_source_geometry", version: 1, coordinateSpace: "beatsaber_v2_legacy_obstacle", kind: "v2_type_1", x: 1, y: 2, width: 1, height: 3 }, gameplayGeometry: { schema: "aerobeat/obstacle_gameplay_geometry", version: 1, coordinateSpace: "aerobeat_top_left_grid", x: 1, y: 0, width: 1, height: 3 }, gridMask: [1, 5, 9] }] }] });
    const record = (key, writeToken) => ({ key, package: packageValue(key), packageHash: `sha256:${"a".repeat(64)}`, assets: [], sourceCache: [], createdAtMs: 1, schemaVersion: 8, writeToken, assetRefs: [{ path: "media/audio/song.ogg", contentHash: hash }], flowCellOrientation: "aerobeat_top_left_v1", obstacleContract: "normalized_obstacle_v2" });
    const collection = (key, writeToken) => ({ collectionId: "collection", songName: "Song", sourceProvider: "synthetic", sourceId: "song", sourceVersionHash: "version", converterProfileId: "profile", converterProfileHash: "profile-hash", modifierIds: [], packageKeys: [key], packages: [{ packageKey: key, packageId: `package-${key}`, difficultyId: "Hard", difficultyLabel: "Hard" }], createdAtMs: 1, schemaVersion: 8, writeToken, flowCellOrientation: "aerobeat_top_left_v1", obstacleContract: "normalized_obstacle_v2" });
    const batch = (key, token) => ({ collection: collection(key, token), packages: [record(key, token)], assets: [{ contentHash: hash, bytes: assetBytes }] });
    const seed = (name, hostileKind) => new Promise((resolve, reject) => { const request = indexedDB.open(name, 8); request.onupgradeneeded = () => { const database = request.result, packages = database.createObjectStore("packages", { keyPath: "key" }), assets = database.createObjectStore("assets", { keyPath: "contentHash" }), collections = database.createObjectStore("collections", { keyPath: "collectionId" }); database.createObjectStore("meta", { keyPath: "key" }); const target = record("target", "target-token"), targetCollection = collection("target", "target-token"), asset = { contentHash: hash, bytes: assetBytes, byteLength: assetBytes.byteLength }; if (hostileKind === "package") { packages.put(target); packages.put({ ...record("hostile", "hostile-token"), unknownField: true }); } else if (hostileKind === "target-package") packages.put({ ...record("hostile", "hostile-token"), unknownField: true }); else packages.put(target); if (hostileKind === "collection") collections.put({ ...targetCollection, unknownField: true }); else if (hostileKind === "target-package") collections.put(collection("hostile", "hostile-token")); else collections.put(targetCollection); assets.put(hostileKind === "asset" ? { ...asset, unknownField: true } : asset); }; request.onerror = () => reject(request.error); request.onsuccess = () => { request.result.close(); resolve(undefined); }; });
    const inspect = (name) => new Promise((resolve, reject) => { const request = indexedDB.open(name); request.onerror = () => reject(request.error); request.onsuccess = () => { const database = request.result, tx = database.transaction(["packages", "assets", "collections"], "readonly"), packages = tx.objectStore("packages").getAll(), assets = tx.objectStore("assets").getAll(), collections = tx.objectStore("collections").getAll(); tx.onerror = () => reject(tx.error); tx.oncomplete = () => { resolve(JSON.stringify({ packages: packages.result, assets: assets.result, collections: collections.result })); database.close(); }; }; });
    const remove = (name) => new Promise((resolve, reject) => { const request = indexedDB.deleteDatabase(name); request.onsuccess = () => resolve(undefined); request.onerror = () => reject(request.error); request.onblocked = () => reject(new Error("database delete blocked")); });
    const invoke = (adapter, operation, target = "target") => { if (operation === "list") return adapter.list(); if (operation === "get") return adapter.get(target); if (operation === "getForExport") return adapter.getForExport(target); if (operation === "listCollections") return adapter.listCollections(); if (operation === "getCollection") return adapter.getCollection("collection"); if (operation === "put") return adapter.put(record("replacement", "replacement-token")); if (operation === "putCollection") return adapter.putCollection(batch("replacement", "replacement-token")); if (operation === "delete") return adapter.delete(target); if (operation === "deleteCollection") return adapter.deleteCollection("collection"); if (operation === "deleteIfToken") return adapter.deleteIfToken(target, target === "hostile" ? "hostile-token" : "target-token"); throw new Error(`unknown ${operation}`); };
    const settledOnce = async (promise) => { let settlements = 0; promise.then(() => { settlements += 1; }, () => { settlements += 1; }); const outcome = await Promise.race([promise.then((value) => ({ status: "fulfilled", value }), (error) => ({ status: "rejected", name: error?.name, code: error?.code, message: error?.message })), new Promise((_, reject) => setTimeout(() => reject(new Error("operation exceeded 2000 ms")), 2000))]); await Promise.resolve(); expect(settlements === 1, "operation did not settle exactly once"); return outcome; };
    for (const operation of operations) { const name = `browser-valid-${operation}-${crypto.randomUUID()}`; await seed(name, "valid"); const adapter = createIndexedDbPersistenceAdapter({ databaseName: name }); const outcome = await settledOnce(invoke(adapter, operation)); expect(outcome.status === "fulfilled", `valid ${operation} failed`); adapter.destroy(); await remove(name); }
    for (const [hostileKind, operation] of hostileCases) { const name = `browser-hostile-${hostileKind}-${operation}-${crypto.randomUUID()}`; await seed(name, hostileKind); const before = await inspect(name); const adapter = createIndexedDbPersistenceAdapter({ databaseName: name }); const target = hostileKind === "package" && (operation === "get" || operation === "getForExport") ? "hostile" : "target"; const outcome = await settledOnce(invoke(adapter, operation, target)); const message = hostileKind === "package" ? "Stored package record shape is invalid" : hostileKind === "collection" ? "Stored collection shape is invalid" : "Stored shared asset shape is invalid";
      if (hostileKind === "package" && (operation === "list" || operation === "listCollections")) {
        expect(outcome.status === "fulfilled" && outcome.value.length === 2 && outcome.value.some((row) => operation === "list" ? row.key === "hostile" : row.collectionId === "legacy:hostile"), `${operation} lost hostile package metadata`);
      } else expect(outcome.status === "rejected" && outcome.name === "AeroAuthoringStorageError" && outcome.code === "storage_record_invalid" && outcome.message === message, `${hostileKind}/${operation} lost original bounded error: ${JSON.stringify(outcome)}`); expect(await inspect(name) === before, `${hostileKind}/${operation} was not atomic`); adapter.destroy(); await remove(name); }
    for (const operation of ["delete", "deleteIfToken"]) { const name = `browser-target-${operation}-${crypto.randomUUID()}`; await seed(name, "target-package"); const adapter = createIndexedDbPersistenceAdapter({ databaseName: name }); const outcome = await settledOnce(invoke(adapter, operation, "hostile")); expect(outcome.status === "fulfilled" && outcome.value === true, `${operation} lost hostile target key/token semantics`); const after = await inspect(name); expect(after === JSON.stringify({ packages: [], assets: [], collections: [] }), `${operation} did not clean hostile target atomically`); adapter.destroy(); await remove(name); }
    const race = async (mode) => {
      const name = `browser-race-${mode}-${crypto.randomUUID()}`; await seed(name, mode === "decoder-first" ? "package" : "valid");
      const before = await inspect(name), adapter = createIndexedDbPersistenceAdapter({ databaseName: name }), controller = new AbortController(); await adapter.migrate();
      const originalAbort = IDBTransaction.prototype.abort, originalGetAll = IDBObjectStore.prototype.getAll; let abortCalls = 0, cancellationTriggered = false;
      IDBTransaction.prototype.abort = function () { abortCalls += 1; const value = originalAbort.call(this); if (mode === "decoder-first" && abortCalls === 1) { controller.abort(); controller.signal.dispatchEvent(new Event("abort")); } return value; };
      IDBObjectStore.prototype.getAll = function (...arguments_) { const request = originalGetAll.apply(this, arguments_); if (mode === "cancellation-first" && !cancellationTriggered && this.name === "packages") { cancellationTriggered = true; controller.abort(); controller.signal.dispatchEvent(new Event("abort")); } return request; };
      try {
        if (mode === "pre-aborted") controller.abort();
        const outcome = await settledOnce(adapter.putCollection(batch("replacement", "replacement-token"), { signal: controller.signal }));
        if (mode === "post-completion") { expect(outcome.status === "fulfilled", "post-completion operation failed"); const committed = await inspect(name), beforeLate = abortCalls; controller.abort(); controller.signal.dispatchEvent(new Event("abort")); expect(abortCalls === beforeLate, "post-completion listener was not removed"); expect(await inspect(name) === committed, "post-completion signal changed committed data"); }
        else { const code = mode === "decoder-first" ? "storage_record_invalid" : "operation_aborted", message = mode === "decoder-first" ? "Stored package record shape is invalid" : "Persistence operation was cancelled"; expect(outcome.status === "rejected" && outcome.name === "AeroAuthoringStorageError" && outcome.code === code && outcome.message === message, `${mode} lost first cause: ${JSON.stringify(outcome)}`); expect(abortCalls === (mode === "pre-aborted" ? 0 : 1), `${mode} initiated ${abortCalls} aborts`); const beforeLate = abortCalls; controller.signal.dispatchEvent(new Event("abort")); expect(abortCalls === beforeLate, `${mode} terminal listener was not removed`); expect(await inspect(name) === before, `${mode} was not atomic`); }
      } finally { IDBTransaction.prototype.abort = originalAbort; IDBObjectStore.prototype.getAll = originalGetAll; adapter.destroy(); await remove(name); }
    };
    for (const mode of ["decoder-first", "cancellation-first", "pre-aborted", "post-completion"]) await race(mode);
    const sourceBundle = () => { const bytes = new TextEncoder().encode(JSON.stringify({ version: "3.3.0", colorNotes: [], bombNotes: [], obstacles: [], sliders: [], burstSliders: [] })), entries = new Map([["info.dat", new TextEncoder().encode("{}")], ["hard.dat", bytes], ["expert.dat", bytes], ["song.ogg", new Uint8Array([1, 2, 3, 4])]]); return Object.freeze({ manifest: Object.freeze({ schemaId: "aerobeat.beatsaver-source-manifest.v2",infoFormatMajor:2,infoFormat:"v2",infoVersion:"2.1.0", infoPath: "Info.dat",hashInputPaths:Object.freeze(["Hard.dat","Expert.dat"]), songName: "Race Song",songSubName:"", songAuthorName: "AeroBeat", levelAuthorName: "AeroBeat", audioPath: "song.ogg",coverPath:"", bpm: 120,previewStartSeconds:0,previewDurationSeconds:0, difficulties: Object.freeze([{ characteristic: "Standard", difficulty: "Expert",difficultyRank:7, path: "Expert.dat",beatMapFormatMajor:3,beatMapFormat:"v3",beatMapVersion:"3.3.0",notePalette:null,noteJumpMovementSpeed:10,noteJumpStartBeatOffset:0 }, { characteristic: "Standard", difficulty: "Hard",difficultyRank:5, path: "Hard.dat",beatMapFormatMajor:3,beatMapFormat:"v3",beatMapVersion:"3.3.0",notePalette:null,noteJumpMovementSpeed:10,noteJumpStartBeatOffset:0 }]), entries: Object.freeze([]),archiveBytes:0,expandedBytes:0 }), listEntryPaths() { return Object.freeze(["Info.dat", "Hard.dat", "Expert.dat", "song.ogg"]); }, readEntry(path) { const value = entries.get(path.toLowerCase()); if (!value) throw new Error("missing entry"); return Uint8Array.from(value); } }); };
    const serviceRace = async (action) => {
      const name = `browser-service-${action}-${crypto.randomUUID()}`, base = createIndexedDbPersistenceAdapter({ databaseName: name }); let service, triggered = false, replacement = null, abortCalls = 0;
      const persistence = Object.freeze({ ...base, putCollection(value, options) { return base.putCollection(value, options); } });
      service = createAeroWebContentAuthoringService({ persistence });
      const originalAbort = IDBTransaction.prototype.abort, originalGetAll = IDBObjectStore.prototype.getAll;
      IDBTransaction.prototype.abort = function () { abortCalls += 1; return originalAbort.call(this); };
      IDBObjectStore.prototype.getAll = function (...arguments_) { const request = originalGetAll.apply(this, arguments_); if (!triggered && this.name === "packages") { triggered = true; if (action === "cancel") service.cancel(); else if (action === "replace") replacement = service.convertAllStandardAndPersist({ providerId: "synthetic", sourceHash: "v2", source: sourceBundle() }, { sourceId: "replacement", sourceVersionHash: "v2" }); else service.destroy(); } return request; };
      try {
        const first = service.convertAllStandardAndPersist({ providerId: "synthetic", sourceHash: "v1", source: sourceBundle() }, { sourceId: `${action}-first`, sourceVersionHash: "v1" }), outcome = await settledOnce(first);
        expect(outcome.status === "rejected" && outcome.code === "operation_aborted", `${action} service operation lost cancellation: ${JSON.stringify(outcome)}`); expect(abortCalls === 1, `${action} service path initiated ${abortCalls} aborts`);
        if (replacement) { const second = await settledOnce(replacement); expect(second.status === "fulfilled", "service replacement failed"); const stored = JSON.parse(await inspect(name)); expect(stored.packages.length === 2 && stored.collections.length === 1 && stored.assets.length === 1, "service replacement did not commit one exact collection"); }
        else { const stored = JSON.parse(await inspect(name)); expect(stored.packages.length === 0 && stored.collections.length === 0 && stored.assets.length === 0, `${action} service path partially committed`); }
      } finally { IDBTransaction.prototype.abort = originalAbort; IDBObjectStore.prototype.getAll = originalGetAll; service.destroy(); base.destroy(); await remove(name); }
    };
    for (const action of ["cancel", "replace", "destroy"]) await serviceRace(action);
    return { validOperations: operations.length, hostileOperations: hostileCases.length + 2, raceOperations: 4, serviceOperations: 3, schemaVersion: 8 };
  });
  assert.deepEqual(result, { validOperations: 10, hostileOperations: 18, raceOperations: 4, serviceOperations: 3, schemaVersion: 8 });
  assert.deepEqual(noise, [], "real Chromium callback matrix must emit zero pageerror, unhandledrejection, warning, or error noise");
  console.log(JSON.stringify({ currentDb8CallbackBounds: "PASS", ...result, settlements: "exactly-once", timeoutMs: 2000, rollback: "package+collection+asset" }));
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}

/** @param {string} path */
function statSafe(path) { try { return statSync(path).isFile(); } catch { return false; } }
