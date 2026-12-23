// @ts-check

import { isObstacleGameplayGeometry, isObstacleGridMask, isObstacleSourceGeometry, maximumObstaclesPerChart } from "@aerobeat/web-contracts/obstacle-contracts";
import { isAuthoredNotePalette } from "@aerobeat/web-contracts/note-palette-contracts";
import { canonicalJson, canonicalJsonSteps, cloneData, deepFreeze, isPlainRecord, snapshotCanonicalData } from "./canonical.js";
import { runCooperatively } from "./cooperative.js";
import { validateMusicalVariantPackageBinding } from "./musical-variant-annotations.js";
import { flowChartSchemaId, flowChartSchemaVersion, flowCollidersRulesetId, flowGridRulesetId, hasExactFlowRulesetVariants } from "./flow-contract.js";

export const authoringDatabaseName = "aerobeat-web-content-authoring";
export const authoringDatabaseVersion = 8;
const summaryPrefix = "package-summary:";
/** @typedef {{includeSource?: boolean}} CollectionListOptions */
export const authoringPersistenceNamespace = "aerobeat.authored-packages.v2";
const correctedFlowCellOrientation = "aerobeat_top_left_v1";
const legacyFlowCellOrientation = "beatsaber_bottom_left_legacy";
const currentObstacleContract = "normalized_obstacle_v2";
const legacyObstacleContract = "prior_obstacle_contract";
const currentNotePaletteContract = "authored_note_palette_v1";
const priorNotePaletteContract = "prior_note_palette_contract";

/** @typedef {typeof correctedFlowCellOrientation | typeof legacyFlowCellOrientation} FlowCellOrientation */
/** @typedef {typeof currentObstacleContract | typeof legacyObstacleContract} ObstacleContract */
/** @typedef {typeof currentNotePaletteContract | typeof priorNotePaletteContract} NotePaletteContract */
/** @typedef {{key: string, package: Record<string, unknown>, packageHash: string, assets: readonly {path: string, bytes: Uint8Array}[], sourceCache: readonly {path: string, bytes: Uint8Array}[], createdAtMs: number, schemaVersion: number, writeToken: string, flowCellOrientation?: FlowCellOrientation, obstacleContract?: ObstacleContract, assetRefs?: readonly {path: string, contentHash: string}[], musicalVariants?: unknown}} StoredPackageRecord */
/** @typedef {{contentHash: string, bytes: Uint8Array, byteLength: number}} SharedAssetRecord */
/** @typedef {{collectionId: string, songName: string, sourceProvider: string, sourceId: string, sourceVersionHash: string, converterProfileId: string, converterProfileHash: string, modifierIds: readonly string[], packageKeys: readonly string[], packages: readonly {packageKey: string, packageId: string, difficultyId: string, difficultyLabel: string}[], createdAtMs: number, schemaVersion: number, writeToken: string, flowCellOrientation?: FlowCellOrientation, obstacleContract?: ObstacleContract}} StoredCollectionRecord */

/**
 * Deterministic in-memory persistence adapter for tests/unsupported browsers.
 *
 * @param {{quotaBytes?: number}} [options]
 */
export function createMemoryPersistenceAdapter(options = {}) {
  const records = new Map();
  const sharedAssets = new Map();
  const collections = new Map();
  const quotaBytes = options.quotaBytes ?? 512 * 1024 * 1024;
  let destroyed = false;
  return Object.freeze({
    kind: "memory",
    schemaVersion: authoringDatabaseVersion,
    /** @param {StoredPackageRecord} record */
    async put(record) { assertOpen(); const copy = snapshotWriteRecord(record); await runCooperatively(prepareWriteRecordSteps(copy)); assertOpen(); const staged = new Map(records); staged.set(copy.key, copy); assertQuota(staged, sharedAssets, collections); records.set(copy.key, copy); },
    /** @param {string} key */
    async get(key) { assertOpen(); const value = records.get(key); return value ? resolveRecordAssets(value, sharedAssets, false) : null; },
    /** @param {string} key @param {import('./cooperative.js').CooperativeOptions} [readOptions] */
    async getForExport(key, readOptions) {
      assertOpen();
      // Capture private storage references in the entry turn. Writes replace rows
      // and assets rather than mutate them; deletion during a gate cannot tear this snapshot.
      const value = records.get(key), assets = new Map(sharedAssets);
      return value ? cooperativeRead(packageReadSteps(value, assets, true), readOptions) : null;
    },
    async list() { assertOpen(); return [...records.values()].sort((a, b) => a.key.localeCompare(b.key)).map(summaryFor); },
    /** @param {unknown} batch @param {{signal?: AbortSignal, replaceCollectionId?: string}} [batchOptions] */
    async putCollection(batch, batchOptions = {}) {
      assertOpen(); assertNotAborted(batchOptions.signal); const copy = copyCollectionBatch(batch);
      await runCooperatively(prepareWriteBatchSteps(copy)); assertOpen(); assertNotAborted(batchOptions.signal);
      const stagedRecords = new Map(records), stagedAssets = new Map(sharedAssets), stagedCollections = new Map(collections);
      if (batchOptions.replaceCollectionId) {
        const previous = stagedCollections.get(batchOptions.replaceCollectionId);
        if (!previous || previous.collectionId !== copy.collection.collectionId || previous.sourceProvider !== copy.collection.sourceProvider || previous.sourceId !== copy.collection.sourceId || previous.sourceVersionHash !== copy.collection.sourceVersionHash) throw storageError("collection_invalid", "Replacement source does not match stored collection");
        for (const key of previous.packageKeys) stagedRecords.delete(key);
      }
      for (const asset of copy.assets) stagedAssets.set(asset.contentHash, asset);
      for (const record of copy.packages) stagedRecords.set(record.key, record);
      stagedCollections.set(copy.collection.collectionId, copy.collection);
      collectUnusedAssets(stagedRecords,stagedAssets);
      assertNotAborted(batchOptions.signal); assertQuota(stagedRecords, stagedAssets, stagedCollections);
      replaceMap(records, stagedRecords); replaceMap(sharedAssets, stagedAssets); replaceMap(collections, stagedCollections);
      return collectionSummary(copy.collection);
    },
    /** @param {CollectionListOptions} [options] */
    async listCollections(options) { assertOpen(); return collectionSummaries([...records.values()].map(summaryFor), [...collections.values()], options); },
    /** @param {string} collectionId */
    async getCollection(collectionId) {
      assertOpen();
      const stored = collections.get(collectionId);
      if (!stored) return legacyCollectionForId(records, collectionId);
      const collection = copyCollection(stored);
      for (const key of collection.packageKeys) {
        const record = records.get(key);
        if (!record) throw storageError("storage_record_invalid", "Stored collection member is missing");
        copyRecord(record);
      }
      return collection;
    },
    /** @param {string} collectionId */
    async deleteCollection(collectionId) {
      assertOpen(); const stored = collections.get(collectionId);
      if (!stored) { const legacy = legacyCollectionForId(records, collectionId); if (!legacy) return false; records.delete(legacy.packageKeys[0]); collectUnusedAssets(records, sharedAssets); return true; }
      for (const key of stored.packageKeys) records.delete(key);
      collections.delete(collectionId); collectUnusedAssets(records, sharedAssets); return true;
    },
    /** @param {string} key */
    async delete(key) { assertOpen(); const deleted = records.delete(key); if (deleted) { removePackageFromCollections(collections, key); collectUnusedAssets(records, sharedAssets); } return deleted; },
    /** @param {string} key @param {string} writeToken */
    async deleteIfToken(key, writeToken) { assertOpen(); const current = records.get(key); if (!current || current.writeToken !== writeToken) return false; records.delete(key); removePackageFromCollections(collections, key); collectUnusedAssets(records, sharedAssets); return true; },
    async estimate() { assertOpen(); const usageBytes = totalUsage(records, sharedAssets, collections); return deepFreeze({ usageBytes, quotaBytes, availableBytes: Math.max(quotaBytes - usageBytes, 0), persistent: false, schemaVersion: authoringDatabaseVersion }); },
    async migrate() { assertOpen(); return deepFreeze({ fromVersion: authoringDatabaseVersion, toVersion: authoringDatabaseVersion, migratedRecords: 0 }); },
    destroy() { destroyed = true; records.clear(); sharedAssets.clear(); collections.clear(); },
    assertOpen
  });
  function assertOpen() { if (destroyed) throw storageError("storage_destroyed", "Persistence adapter is destroyed"); }
  function assertQuota(nextRecords, nextAssets, nextCollections) { if (totalUsage(nextRecords, nextAssets, nextCollections) > quotaBytes) throw storageError("quota_exceeded", "Authored collection exceeds local quota"); }
}

/**
 * Browser IndexedDB persistence with schema migration and quota diagnostics.
 *
 * @param {{indexedDB?: IDBFactory, databaseName?: string, storageManager?: Pick<StorageManager, "estimate">}} [options]
 */
export function createIndexedDbPersistenceAdapter(options = {}) {
  const factory = options.indexedDB ?? globalThis.indexedDB;
  if (!factory) throw storageError("indexeddb_unavailable", "IndexedDB is unavailable");
  const databaseName = options.databaseName ?? authoringDatabaseName;
  let closed = false;
  /** @type {Promise<IDBDatabase> | null} */
  let databasePromise = null;
  const open = () => {
    if (closed) return Promise.reject(storageError("storage_destroyed", "Persistence adapter is destroyed"));
    if (!databasePromise) databasePromise = new Promise((resolve, reject) => {
      const request = factory.open(databaseName, authoringDatabaseVersion);
      let upgradeError = null;
      request.onupgradeneeded = (event) => {
        const database = request.result;
        if (!database.objectStoreNames.contains("packages")) database.createObjectStore("packages", { keyPath: "key" });
        if (!database.objectStoreNames.contains("assets")) database.createObjectStore("assets", { keyPath: "contentHash" });
        if (!database.objectStoreNames.contains("collections")) database.createObjectStore("collections", { keyPath: "collectionId" });
        if (!database.objectStoreNames.contains("meta")) database.createObjectStore("meta", { keyPath: "key" });
        if (request.transaction) {
          const transaction = request.transaction;
          transaction.objectStore("meta").put({ key: "schema", version: authoringDatabaseVersion });
          if (event.oldVersion > 0 && event.oldVersion < authoringDatabaseVersion) {
            const failUpgrade = (error) => { if(upgradeError)return;upgradeError=boundedStorageError(error,"storage_migration_failed","Stored authoring data could not be migrated");try{transaction.abort();}catch{} };
            const packageCursor = transaction.objectStore("packages").openCursor();
            packageCursor.onsuccess = () => { if(upgradeError)return;try { const cursor=packageCursor.result;if(!cursor)return;cursor.update(migratePackageRecord(cursor.value,event.oldVersion));cursor.continue(); } catch(error) { failUpgrade(error); } };
            const collectionCursor = transaction.objectStore("collections").openCursor();
            collectionCursor.onsuccess = () => { if(upgradeError)return;try { const cursor=collectionCursor.result;if(!cursor)return;cursor.update(migrateCollectionRecord(cursor.value,event.oldVersion));cursor.continue(); } catch(error) { failUpgrade(error); } };
            const assetCursor = transaction.objectStore("assets").openCursor();
            assetCursor.onsuccess = () => { if(upgradeError)return;try { const cursor=assetCursor.result;if(!cursor)return;copySharedAssetRecord(cursor.value);cursor.continue(); } catch(error) { failUpgrade(error); } };
            transaction.objectStore("meta").put({ key: "flow-orientation-invalidation", invalidatedBeforeVersion: Math.min(authoringDatabaseVersion,4), mode: "preserved-reimport-required" });
            transaction.objectStore("meta").put({ key: "flow-obstacle-contract-invalidation", invalidatedBeforeVersion: 7, mode: "preserved-reimport-required" });
            transaction.objectStore("meta").put({ key: "flow-colliders-contract-invalidation", invalidatedBeforeVersion: authoringDatabaseVersion, mode: "preserved-reimport-required" });
          }
        }
      };
      request.onerror = () => reject(upgradeError ?? storageError("indexeddb_open_failed", request.error?.message ?? "IndexedDB could not open"));
      request.onblocked = () => reject(storageError("indexeddb_blocked", "IndexedDB migration is blocked by another page"));
      request.onsuccess = () => { request.result.onversionchange = () => request.result.close(); resolve(request.result); };
    });
    return databasePromise;
  };
  return Object.freeze({
    kind: "indexeddb",
    schemaVersion: authoringDatabaseVersion,
    /** @param {StoredPackageRecord} record */
    async put(record) { const copy=snapshotWriteRecord(record);await runCooperatively(prepareWriteRecordSteps(copy));await putIndexedDbPackage(await open(),copy); },
    /** @param {string} key */
    async get(key) { return getIndexedDbPackage(await open(), key, false); },
    /** @param {string} key @param {import('./cooperative.js').CooperativeOptions} [readOptions] */
    async getForExport(key, readOptions) { return getIndexedDbPackage(await open(), key, true, readOptions); },
    async list() { const { packages } = await listMetadata(await open()); return packages.sort((a, b) => a.key.localeCompare(b.key)); },
    /** @param {unknown} batch @param {{signal?: AbortSignal, replaceCollectionId?: string}} [batchOptions] */
    async putCollection(batch, batchOptions = {}) { const copy=copyCollectionBatch(batch);assertNotAborted(batchOptions.signal);await runCooperatively(prepareWriteBatchSteps(copy));assertNotAborted(batchOptions.signal);await putIndexedDbCollection(await open(),copy,batchOptions.signal,batchOptions.replaceCollectionId);return collectionSummary(copy.collection); },
    /** @param {CollectionListOptions} [options] */
    async listCollections(options) {
      const { packages, collections } = await listMetadata(await open());
      try { return collectionSummaries(packages, collections.map((value) => copyCollection(value)), options); }
      catch (error) { throw boundedStorageError(error, "storage_record_invalid", "Stored collection metadata is invalid"); }
    },
    /** @param {string} collectionId */
    async getCollection(collectionId) { return getIndexedDbCollection(await open(),collectionId); },
    /** @param {string} collectionId */
    async deleteCollection(collectionId) { return deleteIndexedDbCollection(await open(),collectionId); },
    /** @param {string} key */
    async delete(key) { return deleteExisting(await open(), key); },
    /** @param {string} key @param {string} writeToken */
    async deleteIfToken(key, writeToken) { return conditionalDelete(await open(), key, writeToken); },
    async estimate() { const estimate = await (options.storageManager ?? globalThis.navigator?.storage)?.estimate?.() ?? {}; return deepFreeze({ usageBytes: finite(estimate.usage), quotaBytes: finite(estimate.quota), availableBytes: Math.max(finite(estimate.quota) - finite(estimate.usage), 0), persistent: true, schemaVersion: authoringDatabaseVersion }); },
    async migrate() { await open(); return deepFreeze({ fromVersion: authoringDatabaseVersion, toVersion: authoringDatabaseVersion, migratedRecords: 0 }); },
    destroy() { closed = true; databasePromise?.then((database) => database.close()).catch(() => undefined); databasePromise = null; }
  });
}

/** @param {IDBDatabase} database @param {StoredPackageRecord} record */
function putIndexedDbPackage(database,record){return new Promise((resolve,reject)=>{const tx=database.transaction(["packages","assets","collections","meta"],"readwrite");writePackage(tx,record);garbageCollectIndexedDbAssets(tx);tx.oncomplete=()=>resolve(undefined);tx.onerror=()=>reject(transactionStorageError(tx,"indexeddb_transaction_failed","IndexedDB package transaction failed"));tx.onabort=()=>reject(transactionStorageError(tx,"indexeddb_transaction_aborted","IndexedDB package transaction aborted"));});}
/** @param {IDBDatabase} database @param {string} key @param {boolean} allowStale @param {import('./cooperative.js').CooperativeOptions} [readOptions] */
async function getIndexedDbPackage(database,key,allowStale,readOptions) {
  const snapshot = await new Promise((resolve,reject) => {
    const tx=database.transaction(["packages","assets"],"readonly"),request=tx.objectStore("packages").get(key);
    const assets = new Map();
    request.onsuccess=guardedIdbCallback(tx,()=>{
      // Route bounded raw references only; the original copy/check sequence below
      // decides malformed-record errors after this one atomic snapshot completes.
      const refs=valueFor(request.result,"assetRefs");
      if(!Array.isArray(refs)||refs.length>2048)return;
      for(let index=0;index<refs.length;index+=1){
        const descriptor=Object.getOwnPropertyDescriptor(refs,String(index));
        const hash=valueFor(descriptor&&"value" in descriptor?descriptor.value:undefined,"contentHash");
        if(typeof hash!=="string"||!/^sha256:[0-9a-f]{64}$/u.test(hash))continue;
        const assetRequest=tx.objectStore("assets").get(hash);
        assetRequest.onsuccess=guardedIdbCallback(tx,()=>{if(assetRequest.result)assets.set(hash,assetRequest.result);});
      }
    });
    request.onerror=()=>reject(idbStorageError(request.error,"indexeddb_request_failed","IndexedDB package lookup failed"));
    tx.oncomplete=()=>resolve({record:request.result,assets});
    tx.onerror=()=>reject(transactionStorageError(tx,"indexeddb_transaction_failed","IndexedDB package transaction failed"));
    tx.onabort=()=>reject(transactionStorageError(tx,"indexeddb_transaction_aborted","IndexedDB package transaction aborted"));
  });
  if(!snapshot.record)return null;
  return cooperativeRead(packageReadSteps(snapshot.record,snapshot.assets,allowStale),readOptions);
}
/** @param {StoredPackageRecord} value @param {Map<string, SharedAssetRecord>} rawAssets @param {boolean} allowStale */
function* packageReadSteps(value,rawAssets,allowStale){
  const record=yield* copyRecordSteps(value),assets=new Map();
  for(const ref of record.assetRefs??[]){const raw=rawAssets.get(ref.contentHash);if(raw)assets.set(ref.contentHash,copySharedAssetRecord(raw));yield;}
  // This is a private, validated transaction-snapshot copy, never adapter storage.
  return yield* resolveRecordAssetsSteps(record,assets,allowStale,true);
}
/** @param {IDBDatabase} database @param {{collection:StoredCollectionRecord,packages:StoredPackageRecord[],assets:SharedAssetRecord[]}} batch @param {AbortSignal | undefined} signal @param {string | undefined} replaceCollectionId */
function putIndexedDbCollection(database,batch,signal,replaceCollectionId){if(signal?.aborted)return Promise.reject(storageError("operation_aborted","Persistence operation was cancelled"));return new Promise((resolve,reject)=>{const tx=database.transaction(["assets","packages","collections","meta"],"readwrite");let abortRequested=false,terminal=false;const cleanup=()=>signal?.removeEventListener("abort",cancel),safeAbort=()=>{if(abortRequested||terminal)return;abortRequested=true;try{tx.abort();}catch(error){if(!(error instanceof DOMException)||error.name!=="InvalidStateError")throw error;}},cancel=()=>{if(terminal||transactionCallbackErrors.has(tx))return;transactionCallbackErrors.set(tx,storageError("operation_aborted","Persistence operation was cancelled"));safeAbort();},terminalError=(code,message)=>transactionStorageError(tx,code,message);signal?.addEventListener("abort",cancel,{once:true});const write=()=>{for(const asset of batch.assets)tx.objectStore("assets").put(asset);for(const record of batch.packages)writePackage(tx,record);tx.objectStore("collections").put(batch.collection);garbageCollectIndexedDbAssets(tx,safeAbort);};if(replaceCollectionId){const request=tx.objectStore("collections").get(replaceCollectionId);request.onsuccess=guardedIdbCallback(tx,()=>{const previous=request.result?copyCollection(request.result):null;if(!previous||previous.collectionId!==batch.collection.collectionId||previous.sourceProvider!==batch.collection.sourceProvider||previous.sourceId!==batch.collection.sourceId||previous.sourceVersionHash!==batch.collection.sourceVersionHash){transactionCallbackErrors.set(tx,storageError("collection_invalid","Replacement source does not match stored collection"));safeAbort();return;}for(const key of previous.packageKeys)removePackage(tx,key);write();},undefined,safeAbort);}else write();tx.oncomplete=()=>{terminal=true;cleanup();resolve(undefined);};tx.onerror=()=>{terminal=true;cleanup();reject(terminalError("indexeddb_transaction_failed","IndexedDB collection transaction failed"));};tx.onabort=()=>{terminal=true;cleanup();reject(terminalError("indexeddb_transaction_aborted","IndexedDB collection transaction aborted"));};});}
/** @param {IDBTransaction} tx @param {StoredPackageRecord} record */
function writePackage(tx, record) {
  tx.objectStore("packages").put(record);
  tx.objectStore("meta").put({ key: summaryPrefix + record.key, summary: summaryFor(record) });
}
/** @param {IDBTransaction} tx @param {string} key */
function removePackage(tx, key) {
  tx.objectStore("packages").delete(key);
  tx.objectStore("meta").delete(summaryPrefix + key);
}
/** @param {IDBDatabase} database
 * @returns {Promise<{packages: ReturnType<typeof summaryFor>[], collections: StoredCollectionRecord[]}>} */
function listMetadata(database) {
  return new Promise((resolve, reject) => {
    // Serialize first-use backfill with other tabs, including older DB8 writers.
    const tx = database.transaction(["packages", "collections", "meta"], "readwrite");
    const store = tx.objectStore("packages"), meta = tx.objectStore("meta");
    const collections = tx.objectStore("collections").getAll();
    const cached = meta.getAll();
    const keys = store.getAllKeys();
    /** @type {ReturnType<typeof summaryFor>[]} */
    const packages = [];
    keys.onsuccess = guardedIdbCallback(tx, () => {
      const summaries = new Map();
      for (const collection of collections.result) {
        if (!Array.isArray(collection.packages)) continue;
        for (const member of collection.packages) {
          if (typeof member?.packageKey !== "string") continue;
          summaries.set(member.packageKey, { packageId: member.packageId, songName: collection.songName,
            difficulty: member.difficultyLabel, createdAtMs: collection.createdAtMs });
        }
      }
      const live = new Set(keys.result);
      for (const {key, summary} of cached.result) {
        if (typeof key !== "string" || !key.startsWith(summaryPrefix)) continue;
        const packageKey = key.slice(summaryPrefix.length);
        if (!live.has(packageKey)) meta.delete(key);
        else if (summary?.key === packageKey) summaries.set(packageKey, summary);
      }
      for (const key of live) {
        if (typeof key !== "string") continue;
        if (summaries.has(key)) packages.push(projectSummary(key, summaries.get(key)));
        else {
          // Only standalone old records lack both membership and summary metadata.
          const request = store.get(key);
          request.onsuccess = guardedIdbCallback(tx, () => {
            const summary = summaryFor(request.result);
            packages.push(summary);
            meta.put({ key: summaryPrefix + key, summary });
          });
        }
      }
    });
    tx.oncomplete = () => resolve({ packages, collections: collections.result });
    tx.onerror = () => reject(transactionStorageError(tx, "indexeddb_transaction_failed", "IndexedDB metadata list failed"));
    tx.onabort = () => reject(transactionStorageError(tx, "indexeddb_transaction_aborted", "IndexedDB metadata list aborted"));
  });
}
/** @template T @param {Generator<void | true, T, unknown>} steps @param {import('./cooperative.js').CooperativeOptions} [readOptions] */
async function cooperativeRead(steps,readOptions) {
  try { return await runCooperatively(steps,readOptions); }
  catch (error) {
    if (error instanceof Error && (error.name === "AbortError" || ("code" in error && error.code === "operation_aborted"))) throw error;
    throw boundedStorageError(error, "storage_record_invalid", "Stored authoring data is invalid");
  }
}
/** @param {IDBDatabase} database @param {string} collectionId */
function getIndexedDbCollection(database, collectionId) {
  return new Promise((resolve, reject) => {
    const tx = database.transaction(["packages", "collections"], "readonly");
    const collectionRequest = tx.objectStore("collections").get(collectionId);
    let result = null;
    collectionRequest.onsuccess = guardedIdbCallback(tx, () => {
      if (collectionRequest.result) {
        result = copyCollection(collectionRequest.result);
        // Retain the list path's record validation, but only for this family.
        // Do not resolve/copy shared audio or apply playback-only stale gates.
        for (const key of result.packageKeys) {
          const request = tx.objectStore("packages").get(key);
          request.onsuccess = guardedIdbCallback(tx, () => {
            if (!request.result) throw storageError("storage_record_invalid", "Stored collection member is missing");
            copyRecord(request.result);
          });
        }
        return;
      }
      if (!collectionId.startsWith("legacy:")) return;
      const request = tx.objectStore("packages").get(collectionId.slice(7));
      request.onsuccess = guardedIdbCallback(tx, () => {
        if (request.result) result = legacyCollection(copyRecord(request.result));
      });
    });
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(transactionStorageError(tx, "indexeddb_transaction_failed", "IndexedDB collection lookup failed"));
    tx.onabort = () => reject(transactionStorageError(tx, "indexeddb_transaction_aborted", "IndexedDB collection lookup aborted"));
  });
}
/** @param {IDBDatabase} database @param {string} collectionId */
function deleteIndexedDbCollection(database,collectionId){return new Promise((resolve,reject)=>{const tx=database.transaction(["packages","assets","collections","meta"],"readwrite"),packages=tx.objectStore("packages"),collections=tx.objectStore("collections"),request=collections.get(collectionId);let deleted=false;request.onsuccess=guardedIdbCallback(tx,()=>{if(request.result){const collection=copyCollection(request.result);for(const key of collection.packageKeys)removePackage(tx,key);collections.delete(collectionId);deleted=true;garbageCollectIndexedDbAssets(tx);return;}if(collectionId.startsWith("legacy:")){const key=collectionId.slice(7),legacyRequest=packages.getKey(key);legacyRequest.onsuccess=guardedIdbCallback(tx,()=>{if(legacyRequest.result!==undefined){removePackage(tx,key);deleted=true;garbageCollectIndexedDbAssets(tx);}});}});tx.oncomplete=()=>resolve(deleted);tx.onerror=()=>reject(transactionStorageError(tx,"indexeddb_transaction_failed","IndexedDB collection delete failed"));tx.onabort=()=>reject(transactionStorageError(tx,"indexeddb_transaction_aborted","IndexedDB collection delete aborted"));});}
/** Walk one row at a time and keep only asset hashes. Copying every stored chart
 * here (canonical JSON, encode, deep clone) made each write cost the whole library.
 * The record shape and references are still checked, so a row whose references
 * cannot be trusted aborts the transaction instead of losing its audio.
 * @param {IDBTransaction} tx @param {(()=>void) | undefined} [abort] */
function garbageCollectIndexedDbAssets(tx,abort){
  const used=new Set(),packageRequest=tx.objectStore("packages").openCursor();
  packageRequest.onsuccess=guardedIdbCallback(tx,()=>{
    const packageCursor=packageRequest.result;
    if(packageCursor){
      for(const ref of storedAssetRefs(packageCursor.value))used.add(ref.contentHash);
      packageCursor.continue();return;
    }
    const cursorRequest=tx.objectStore("assets").openCursor();
    cursorRequest.onsuccess=guardedIdbCallback(tx,()=>{const cursor=cursorRequest.result;if(!cursor)return;if(typeof cursor.key==="string"&&!used.has(cursor.key))cursor.delete();cursor.continue();},undefined,abort);
  },undefined,abort);
}
/** @param {unknown} record */
function storedAssetRefs(record){
  assertRecordShape(record);
  const refs=valueFor(record,"assetRefs");
  return refs===undefined?[]:copyAssetRefs(refs);
}
/** @param {unknown} record */
function assertRecordShape(record){
  const selected = isPlainRecord(record) && Object.hasOwn(/** @type {object} */(record), "musicalVariants");
  const baseKeys=["key","package","packageHash","assets","sourceCache","createdAtMs","schemaVersion","writeToken",...(selected ? ["musicalVariants"] : [])],refKeys=[...baseKeys,"assetRefs"],orientedBaseKeys=[...baseKeys,"flowCellOrientation"],orientedRefKeys=[...refKeys,"flowCellOrientation"],contractBaseKeys=[...orientedBaseKeys,"obstacleContract"],contractRefKeys=[...orientedRefKeys,"obstacleContract"];
  if(!exactRecord(record,baseKeys)&&!exactRecord(record,refKeys)&&!exactRecord(record,orientedBaseKeys)&&!exactRecord(record,orientedRefKeys)&&!exactRecord(record,contractBaseKeys)&&!exactRecord(record,contractRefKeys))throw storageError("storage_record_invalid","Stored package record shape is invalid");
}
/** @param {IDBTransaction} tx @param {string} key */
function removeIndexedDbPackageFromCollections(tx,key){const store=tx.objectStore("collections"),request=store.getAll();request.onsuccess=guardedIdbCallback(tx,()=>{for(const value of request.result){const collection=copyCollection(value);if(!collection.packageKeys.includes(key))continue;if(collection.packageKeys.length===1){store.delete(collection.collectionId);continue;}store.put({...collection,packageKeys:collection.packageKeys.filter((item)=>item!==key),packages:collection.packages.filter((entry)=>entry.packageKey!==key)});}});}
/** @param {unknown} value */
function copySharedAssetRecord(value){if(!exactRecord(value,["contentHash","bytes","byteLength"]))throw storageError("storage_record_invalid","Stored shared asset shape is invalid");const contentHash=valueFor(value,"contentHash"),bytes=valueFor(value,"bytes"),byteLength=valueFor(value,"byteLength");if(typeof contentHash!=="string"||!/^sha256:[0-9a-f]{64}$/u.test(contentHash)||!(bytes instanceof Uint8Array)||byteLength!==bytes.byteLength)throw storageError("storage_record_invalid","Stored shared asset values are invalid");return {contentHash,bytes:Uint8Array.from(bytes),byteLength};}

/** @param {IDBDatabase} database @param {string} key */
function deleteExisting(database,key){return new Promise((resolve,reject)=>{const tx=database.transaction(["packages","assets","collections","meta"],"readwrite"),store=tx.objectStore("packages"),request=store.getKey(key);let deleted=false;request.onsuccess=guardedIdbCallback(tx,()=>{if(request.result!==undefined){removePackage(tx,key);deleted=true;removeIndexedDbPackageFromCollections(tx,key);garbageCollectIndexedDbAssets(tx);}});request.onerror=()=>reject(idbStorageError(request.error,"indexeddb_request_failed","IndexedDB delete lookup failed"));tx.oncomplete=()=>resolve(deleted);tx.onerror=()=>reject(transactionStorageError(tx,"indexeddb_transaction_failed","IndexedDB delete transaction failed"));tx.onabort=()=>reject(transactionStorageError(tx,"indexeddb_transaction_aborted","IndexedDB delete transaction aborted"));});}
/** @param {IDBDatabase} database @param {string} key @param {string} writeToken */
function conditionalDelete(database, key, writeToken) {
  return new Promise((resolve, reject) => {
    const tx = database.transaction(["packages","assets","collections","meta"], "readwrite"); const store = tx.objectStore("packages"); const request = store.get(key); let deleted = false;
    request.onsuccess = guardedIdbCallback(tx,() => { const value = request.result; if (value && value.writeToken === writeToken) { removePackage(tx,key); removeIndexedDbPackageFromCollections(tx,key); garbageCollectIndexedDbAssets(tx); deleted = true; } });
    request.onerror = () => reject(idbStorageError(request.error,"indexeddb_request_failed","IndexedDB request failed"));
    tx.oncomplete = () => resolve(deleted); tx.onerror = () => reject(transactionStorageError(tx,"indexeddb_transaction_failed","IndexedDB transaction failed")); tx.onabort = () => reject(transactionStorageError(tx,"indexeddb_transaction_aborted","IndexedDB transaction aborted"));
  });
}

const packageBaseKeys=["key","package","packageHash","assets","sourceCache","createdAtMs","schemaVersion","writeToken"];
const collectionBaseKeys=["collectionId","songName","sourceProvider","sourceId","sourceVersionHash","converterProfileId","converterProfileHash","modifierIds","packageKeys","packages","createdAtMs","schemaVersion","writeToken"];
const historicalFlowObstacleContracts=new Set(["source_geometry_v1","bounded_mask_v1"]);

/** Reconstruct one exact known historical package shape, deliberately omitting the obsolete alias. @param {unknown} value @param {number} oldVersion @returns {StoredPackageRecord} */
function migratePackageRecord(value,oldVersion){
  const refs=exactRecord(value,[...packageBaseKeys,"assetRefs","flowCellOrientation","flowObstacleContract"])||exactRecord(value,[...packageBaseKeys,"assetRefs","flowCellOrientation","flowObstacleContract","obstacleContract"]);
  const noRefs=exactRecord(value,[...packageBaseKeys,"flowCellOrientation","flowObstacleContract"])||exactRecord(value,[...packageBaseKeys,"flowCellOrientation","flowObstacleContract","obstacleContract"]);
  if(oldVersion===5||(oldVersion===6&&valueFor(value,"flowObstacleContract")!==undefined)){
    const dual=valueFor(value,"obstacleContract")!==undefined;
    if((!refs&&!noRefs)||!historicalFlowObstacleContracts.has(String(valueFor(value,"flowObstacleContract")))||(oldVersion===5&&dual)||(oldVersion===6&&(!dual||valueFor(value,"obstacleContract")!==legacyObstacleContract)))throw storageError("storage_migration_invalid","Stored package has an unknown historical obstacle-contract shape");
    const candidate={key:valueFor(value,"key"),package:valueFor(value,"package"),packageHash:valueFor(value,"packageHash"),assets:valueFor(value,"assets"),sourceCache:valueFor(value,"sourceCache"),createdAtMs:valueFor(value,"createdAtMs"),schemaVersion:authoringDatabaseVersion,writeToken:valueFor(value,"writeToken"),flowCellOrientation:valueFor(value,"flowCellOrientation"),obstacleContract:legacyObstacleContract};
    return copyRecord(/** @type {StoredPackageRecord} */(refs?{...candidate,assetRefs:valueFor(value,"assetRefs")}:candidate));
  }
  if(oldVersion===6||oldVersion===7)return copyRecord(/** @type {StoredPackageRecord} */(value));
  if(oldVersion>0&&oldVersion<5){
    const minimalKeys=["key","package","packageHash","assets","createdAtMs","schemaVersion"],hasRefs=valueFor(value,"assetRefs")!==undefined,orientation=oldVersion<4?legacyFlowCellOrientation:(valueFor(value,"flowCellOrientation")??correctedFlowCellOrientation);
    const allowed=exactRecord(value,minimalKeys)||exactRecord(value,hasRefs?[...packageBaseKeys,"assetRefs"]:packageBaseKeys)||exactRecord(value,hasRefs?[...packageBaseKeys,"assetRefs","flowCellOrientation"]:[...packageBaseKeys,"flowCellOrientation"]);
    if(!allowed)throw storageError("storage_migration_invalid","Stored package has an unknown legacy shape");
    const candidate={key:valueFor(value,"key"),package:valueFor(value,"package"),packageHash:valueFor(value,"packageHash"),assets:valueFor(value,"assets"),sourceCache:Array.isArray(valueFor(value,"sourceCache"))?valueFor(value,"sourceCache"):[],createdAtMs:valueFor(value,"createdAtMs"),schemaVersion:authoringDatabaseVersion,writeToken:typeof valueFor(value,"writeToken")==="string"?valueFor(value,"writeToken"):"",flowCellOrientation:orientation,obstacleContract:legacyObstacleContract};
    return copyRecord(/** @type {StoredPackageRecord} */(hasRefs?{...candidate,assetRefs:valueFor(value,"assetRefs")}:candidate));
  }
  throw storageError("storage_migration_invalid","Stored package database version is unsupported");
}

/** Reconstruct one exact known historical collection shape, deliberately omitting the obsolete alias. @param {unknown} value @param {number} oldVersion @returns {StoredCollectionRecord} */
function migrateCollectionRecord(value,oldVersion){
  const historical=exactRecord(value,[...collectionBaseKeys,"flowCellOrientation","flowObstacleContract"]),dual=exactRecord(value,[...collectionBaseKeys,"flowCellOrientation","flowObstacleContract","obstacleContract"]);
  if(oldVersion===5||(oldVersion===6&&valueFor(value,"flowObstacleContract")!==undefined)){
    if((!historical&&!dual)||!historicalFlowObstacleContracts.has(String(valueFor(value,"flowObstacleContract")))||(oldVersion===5&&dual)||(oldVersion===6&&(!dual||valueFor(value,"obstacleContract")!==legacyObstacleContract)))throw storageError("storage_migration_invalid","Stored collection has an unknown historical obstacle-contract shape");
    return copyCollection({collectionId:valueFor(value,"collectionId"),songName:valueFor(value,"songName"),sourceProvider:valueFor(value,"sourceProvider"),sourceId:valueFor(value,"sourceId"),sourceVersionHash:valueFor(value,"sourceVersionHash"),converterProfileId:valueFor(value,"converterProfileId"),converterProfileHash:valueFor(value,"converterProfileHash"),modifierIds:valueFor(value,"modifierIds"),packageKeys:valueFor(value,"packageKeys"),packages:valueFor(value,"packages"),createdAtMs:valueFor(value,"createdAtMs"),schemaVersion:authoringDatabaseVersion,writeToken:valueFor(value,"writeToken"),flowCellOrientation:valueFor(value,"flowCellOrientation"),obstacleContract:legacyObstacleContract});
  }
  if(oldVersion===6||oldVersion===7)return copyCollection(value);
  if(oldVersion>0&&oldVersion<5){
    const allowed=exactRecord(value,collectionBaseKeys)||exactRecord(value,[...collectionBaseKeys,"flowCellOrientation"]);
    if(!allowed)throw storageError("storage_migration_invalid","Stored collection has an unknown legacy shape");
    return copyCollection({collectionId:valueFor(value,"collectionId"),songName:valueFor(value,"songName"),sourceProvider:valueFor(value,"sourceProvider"),sourceId:valueFor(value,"sourceId"),sourceVersionHash:valueFor(value,"sourceVersionHash"),converterProfileId:valueFor(value,"converterProfileId"),converterProfileHash:valueFor(value,"converterProfileHash"),modifierIds:valueFor(value,"modifierIds"),packageKeys:valueFor(value,"packageKeys"),packages:valueFor(value,"packages"),createdAtMs:valueFor(value,"createdAtMs"),schemaVersion:authoringDatabaseVersion,writeToken:typeof valueFor(value,"writeToken")==="string"?valueFor(value,"writeToken"):"",flowCellOrientation:oldVersion<4?legacyFlowCellOrientation:(valueFor(value,"flowCellOrientation")??correctedFlowCellOrientation),obstacleContract:legacyObstacleContract});
  }
  throw storageError("storage_migration_invalid","Stored collection database version is unsupported");
}

/** @param {StoredPackageRecord} record @returns {StoredPackageRecord} */
function normalizeWriteRecord(record) {
  record.flowCellOrientation = correctedFlowCellOrientation;
  record.obstacleContract = obstacleContractForPackage(record.package);
  return record;
}
/** @param {StoredPackageRecord} record @returns {Generator<void | true, void, unknown>} */
function* prepareWriteRecordSteps(record) {
  yield true;
  let encoded;
  try { encoded = yield* canonicalJsonSteps(record.package); }
  catch { throw storageError('storage_record_invalid','Stored package must contain canonical plain data'); }
  yield true;
  if (new TextEncoder().encode(encoded).byteLength > 64 * 1024 * 1024) throw storageError("storage_record_invalid", "Stored package exceeds the size limit");
  yield true;
  normalizeWriteRecord(record);
}
/** Capture every caller-owned field before the first host yield. The shared
 * canonical owner freezes the snapshot; write steps validate even memoized trees.
 * @param {StoredPackageRecord} record @returns {StoredPackageRecord}
 */
function snapshotWriteRecord(record) { return copyRecord(record,legacyFlowCellOrientation,false,legacyObstacleContract,false,true); }
/** @param {{packages: StoredPackageRecord[]}} batch @returns {Generator<void | true, void, unknown>} */
function* prepareWriteBatchSteps(batch) { for (const record of batch.packages) yield* prepareWriteRecordSteps(record); }

/** @param {StoredPackageRecord} record @param {FlowCellOrientation} [assumedOrientation] @param {boolean} [forceOrientation] @returns {StoredPackageRecord} */
function copyRecord(record,assumedOrientation=legacyFlowCellOrientation,forceOrientation=false,assumedContract=legacyObstacleContract,forceContract=false,snapshotOnly=false) {
  const steps = copyRecordSteps(record, assumedOrientation, forceOrientation, assumedContract, forceContract, snapshotOnly);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}
/** Same authoritative sequence; caller-owned write snapshots and transaction
 * callbacks drain synchronously. Only private read snapshots may await steps.
 * @param {StoredPackageRecord} record @param {FlowCellOrientation} [assumedOrientation]
 * @returns {Generator<void | true, StoredPackageRecord, unknown>}
 */
function* copyRecordSteps(record,assumedOrientation=legacyFlowCellOrientation,forceOrientation=false,assumedContract=legacyObstacleContract,forceContract=false,snapshotOnly=false) {
  const selected = isPlainRecord(record) && Object.hasOwn(record, "musicalVariants");
  assertRecordShape(record);
  const key=valueFor(record,"key"),packageValue=valueFor(record,"package"),packageHash=valueFor(record,"packageHash"),createdAtMs=valueFor(record,"createdAtMs"),writeToken=valueFor(record,"writeToken"),storedOrientation=valueFor(record,"flowCellOrientation"),flowCellOrientation=forceOrientation||storedOrientation===undefined?assumedOrientation:storedOrientation,storedContract=valueFor(record,"obstacleContract"),obstacleContract=forceContract||storedContract===undefined?assumedContract:storedContract;if(typeof key!=="string"||!key||key.length>1024||!isPlainRecord(packageValue)||typeof packageHash!=="string"||!/^sha256:[0-9a-f]{64}$/u.test(packageHash)||!Number.isSafeInteger(createdAtMs)||Number(createdAtMs)<0||typeof writeToken!=="string"||writeToken.length>128||(flowCellOrientation!==correctedFlowCellOrientation&&flowCellOrientation!==legacyFlowCellOrientation)||(obstacleContract!==currentObstacleContract&&obstacleContract!==legacyObstacleContract))throw storageError("storage_record_invalid","Stored package record values are invalid");let packageCopy;
  if(snapshotOnly) {
    try { packageCopy=/** @type {Record<string, unknown>} */ (snapshotCanonicalData(packageValue)); }
    catch { throw storageError("storage_record_invalid","Stored package must contain canonical plain data"); }
  } else {
    let encoded;try{encoded=yield* canonicalJsonSteps(packageValue);}catch{throw storageError("storage_record_invalid","Stored package must contain canonical plain data");}
    yield true;
    if(new TextEncoder().encode(encoded).byteLength>64*1024*1024)throw storageError("storage_record_invalid","Stored package exceeds the size limit");
    yield true;
    packageCopy=/** @type {Record<string, unknown>} */ (cloneData(packageValue));
    yield true;
  }
  const assetCopies=copyAssets(valueFor(record,"assets"));
  yield true;
  const sourceCopies=copyAssets(valueFor(record,"sourceCache"));
  yield true;
  const result={ key, package: packageCopy, packageHash, assets: assetCopies, sourceCache: sourceCopies, createdAtMs, schemaVersion: authoringDatabaseVersion, writeToken, flowCellOrientation, obstacleContract, ...(selected ? { musicalVariants: cloneData(validateMusicalVariantPackageBinding(valueFor(record,"musicalVariants"), packageValue, packageHash)) } : {}) };const refs=valueFor(record,"assetRefs");return refs===undefined?result:{...result,assetRefs:copyAssetRefs(refs)}; }
/** @param {StoredPackageRecord} record */
function summaryFor(record) {
  return projectSummary(record.key, {
    packageId: valueFor(record.package, "packageId"), packageHash: record.packageHash,
    songName: valueFor(record.package, "songName"), difficulty: valueFor(valueFor(record.package, "source"), "difficulty"),
    createdAtMs: record.createdAtMs, assetCount: record.assets?.length, sourceCacheCount: record.sourceCache?.length
  });
}
/** @param {string} key @param {Record<string, unknown>} fields */
function projectSummary(key, fields) {
  const { packageId, packageHash, songName, difficulty, createdAtMs, assetCount, sourceCacheCount } = fields;
  return deepFreeze({ key, packageId: typeof packageId === "string" ? packageId : "",
    packageHash: typeof packageHash === "string" ? packageHash : "", songName: typeof songName === "string" ? songName : "",
    difficulty: typeof difficulty === "string" ? difficulty : "", createdAtMs: finite(createdAtMs),
    assetCount: finite(assetCount), sourceCacheCount: finite(sourceCacheCount) });
}
/** @param {Map<string, StoredPackageRecord>} records */
function usage(records) { let total = 0; for (const record of records.values()) total += recordSize(record); return total; }
/** @param {StoredPackageRecord | undefined} record */
function recordSize(record) { if (!record) return 0; return new TextEncoder().encode(canonicalJson(record.package)).byteLength + (Object.hasOwn(record,"musicalVariants") ? new TextEncoder().encode(canonicalJson(record.musicalVariants)).byteLength : 0) + record.assets.reduce((total, entry) => total + entry.bytes.byteLength, 0) + record.sourceCache.reduce((total, entry) => total + entry.bytes.byteLength, 0); }
/** @param {unknown} value @param {readonly string[]} keys */
function exactRecord(value,keys){if(!isPlainRecord(value)||Reflect.ownKeys(value).length!==keys.length)return false;return keys.every((key)=>{const descriptor=Object.getOwnPropertyDescriptor(value,key);return descriptor&&"value" in descriptor&&descriptor.enumerable&&descriptor.value!==undefined;});}
/** @param {unknown} value @param {string} key */
function valueFor(value,key){if(!isPlainRecord(value))return undefined;const descriptor=Object.getOwnPropertyDescriptor(value,key);return descriptor&&"value" in descriptor?descriptor.value:undefined;}
/** @param {unknown} value */
function copyAssets(value){if(!Array.isArray(value)||Object.getPrototypeOf(value)!==Array.prototype||value.length>2048||Reflect.ownKeys(value).some((key)=>typeof key!=="string"||(key!=="length"&&(!/^(0|[1-9][0-9]*)$/u.test(key)||Number(key)>=value.length))))throw storageError("storage_record_invalid","Stored asset array is invalid");const result=[];let total=0;for(let index=0;index<value.length;index+=1){const descriptor=Object.getOwnPropertyDescriptor(value,String(index));if(!descriptor||!("value" in descriptor)||!descriptor.enumerable||(!exactRecord(descriptor.value,["path","bytes"])&&!exactRecord(descriptor.value,["path","bytes","contentHash"])))throw storageError("storage_record_invalid","Stored asset entry is invalid");const path=valueFor(descriptor.value,"path"),bytes=valueFor(descriptor.value,"bytes"),contentHash=valueFor(descriptor.value,"contentHash");if(typeof path!=="string"||!path||path.length>1024||!(bytes instanceof Uint8Array)||bytes.byteLength>128*1024*1024||(contentHash!==undefined&&(typeof contentHash!=="string"||!/^sha256:[0-9a-f]{64}$/u.test(contentHash))))throw storageError("storage_record_invalid","Stored asset values are invalid");total+=bytes.byteLength;if(!Number.isSafeInteger(total)||total>512*1024*1024)throw storageError("storage_record_invalid","Stored assets exceed the size limit");result.push({path,bytes:Uint8Array.from(bytes)});}return result;}
/** @param {unknown} value */
function copyAssetRefs(value){if(!Array.isArray(value)||Object.getPrototypeOf(value)!==Array.prototype||value.length>2048)throw storageError("storage_record_invalid","Stored asset references are invalid");const result=[];const paths=new Set();for(let index=0;index<value.length;index+=1){const descriptor=Object.getOwnPropertyDescriptor(value,String(index));if(!descriptor||!("value" in descriptor)||!exactRecord(descriptor.value,["path","contentHash"]))throw storageError("storage_record_invalid","Stored asset reference is invalid");const path=valueFor(descriptor.value,"path"),contentHash=valueFor(descriptor.value,"contentHash");if(typeof path!=="string"||!path||path.length>1024||paths.has(path)||typeof contentHash!=="string"||!/^sha256:[0-9a-f]{64}$/u.test(contentHash))throw storageError("storage_record_invalid","Stored asset reference values are invalid");paths.add(path);result.push({path,contentHash});}return result;}
/** @param {unknown} value */
function copySharedAssets(value){if(!Array.isArray(value)||Object.getPrototypeOf(value)!==Array.prototype||value.length>64)throw storageError("storage_record_invalid","Shared assets are invalid");const result=[];const hashes=new Set();for(let index=0;index<value.length;index+=1){const descriptor=Object.getOwnPropertyDescriptor(value,String(index));if(!descriptor||!("value" in descriptor)||!exactRecord(descriptor.value,["contentHash","bytes"]))throw storageError("storage_record_invalid","Shared asset entry is invalid");const contentHash=valueFor(descriptor.value,"contentHash"),bytes=valueFor(descriptor.value,"bytes");if(typeof contentHash!=="string"||!/^sha256:[0-9a-f]{64}$/u.test(contentHash)||hashes.has(contentHash)||!(bytes instanceof Uint8Array)||bytes.byteLength>128*1024*1024)throw storageError("storage_record_invalid","Shared asset values are invalid");hashes.add(contentHash);result.push({contentHash,bytes:Uint8Array.from(bytes),byteLength:bytes.byteLength});}return result;}
/** @param {unknown} value */
function copyCollection(value,assumedOrientation=legacyFlowCellOrientation,forceOrientation=false,assumedContract=legacyObstacleContract,forceContract=false){const keys=["collectionId","songName","sourceProvider","sourceId","sourceVersionHash","converterProfileId","converterProfileHash","modifierIds","packageKeys","packages","createdAtMs","schemaVersion","writeToken"],orientedKeys=[...keys,"flowCellOrientation"],contractKeys=[...orientedKeys,"obstacleContract"];if(!exactRecord(value,keys)&&!exactRecord(value,orientedKeys)&&!exactRecord(value,contractKeys))throw storageError("storage_record_invalid","Stored collection shape is invalid");const stringKeys=keys.slice(0,7);const strings=Object.fromEntries(stringKeys.map((key)=>[key,valueFor(value,key)]));if(stringKeys.some((key)=>typeof strings[key]!=="string"||!strings[key]||strings[key].length>1024)||!Number.isSafeInteger(valueFor(value,"createdAtMs"))||Number(valueFor(value,"createdAtMs"))<0||typeof valueFor(value,"writeToken")!=="string"||String(valueFor(value,"writeToken")).length>128)throw storageError("storage_record_invalid","Stored collection values are invalid");const modifierIds=copyStringArray(valueFor(value,"modifierIds"),64),packageKeys=copyStringArray(valueFor(value,"packageKeys"),8);if(packageKeys.length===0||new Set(packageKeys).size!==packageKeys.length)throw storageError("storage_record_invalid","Stored collection package keys are invalid");const entries=valueFor(value,"packages");if(!Array.isArray(entries)||entries.length!==packageKeys.length||Object.getPrototypeOf(entries)!==Array.prototype)throw storageError("storage_record_invalid","Stored collection packages are invalid");const packages=[];const difficultyIds=new Set();for(let index=0;index<entries.length;index+=1){const descriptor=Object.getOwnPropertyDescriptor(entries,String(index));if(!descriptor||!("value" in descriptor)||!exactRecord(descriptor.value,["packageKey","packageId","difficultyId","difficultyLabel"]))throw storageError("storage_record_invalid","Stored collection package entry is invalid");const entry={packageKey:valueFor(descriptor.value,"packageKey"),packageId:valueFor(descriptor.value,"packageId"),difficultyId:valueFor(descriptor.value,"difficultyId"),difficultyLabel:valueFor(descriptor.value,"difficultyLabel")};if(Object.values(entry).some((item)=>typeof item!=="string"||!item||item.length>1024)||entry.packageKey!==packageKeys[index]||difficultyIds.has(entry.difficultyId))throw storageError("storage_record_invalid","Stored collection package values are invalid");difficultyIds.add(entry.difficultyId);packages.push(entry);}const storedOrientation=valueFor(value,"flowCellOrientation"),flowCellOrientation=forceOrientation||storedOrientation===undefined?assumedOrientation:storedOrientation,storedContract=valueFor(value,"obstacleContract"),obstacleContract=forceContract||storedContract===undefined?assumedContract:storedContract;if((flowCellOrientation!==correctedFlowCellOrientation&&flowCellOrientation!==legacyFlowCellOrientation)||(obstacleContract!==currentObstacleContract&&obstacleContract!==legacyObstacleContract))throw storageError("storage_record_invalid","Stored collection orientation is invalid");return /** @type {StoredCollectionRecord} */ (/** @type {unknown} */ ({...strings,modifierIds,packageKeys,packages,createdAtMs:valueFor(value,"createdAtMs"),schemaVersion:authoringDatabaseVersion,writeToken:valueFor(value,"writeToken"),flowCellOrientation,obstacleContract}));}
/** @param {unknown} value @param {number} maximum */
function copyStringArray(value,maximum){if(!Array.isArray(value)||Object.getPrototypeOf(value)!==Array.prototype||value.length>maximum)throw storageError("storage_record_invalid","Stored string array is invalid");const result=[];for(let index=0;index<value.length;index+=1){const descriptor=Object.getOwnPropertyDescriptor(value,String(index));if(!descriptor||!("value" in descriptor)||typeof descriptor.value!=="string"||!descriptor.value||descriptor.value.length>1024)throw storageError("storage_record_invalid","Stored string array value is invalid");result.push(descriptor.value);}return result;}
/** Empty references permit no-audio binary imports; conversion still requires shared audio. @param {unknown} batch */
function copyCollectionBatch(batch){if(!exactRecord(batch,["collection","packages","assets"]))throw storageError("storage_record_invalid","Collection batch shape is invalid");const packageEntries=denseDataArray(valueFor(batch,"packages"),8);if(!packageEntries)throw storageError("storage_record_invalid","Collection batch packages are invalid");const inspectedPackages=packageEntries.map((record)=>snapshotWriteRecord(/** @type {StoredPackageRecord} */(record)));const collectionContract=inspectedPackages.length>0&&inspectedPackages.every((record)=>obstacleContractForPackage(record.package)===currentObstacleContract)?currentObstacleContract:legacyObstacleContract;const collection=copyCollection(valueFor(batch,"collection"),correctedFlowCellOrientation,true,collectionContract,true),assets=copySharedAssets(valueFor(batch,"assets"));if(packageEntries.length!==collection.packageKeys.length)throw storageError("storage_record_invalid","Collection batch packages are invalid");const packages=inspectedPackages;const hashes=new Set(assets.map((asset)=>asset.contentHash));for(let index=0;index<packages.length;index+=1){if(packages[index].key!==collection.packageKeys[index]||!packages[index].assetRefs||packages[index].assetRefs.some((ref)=>!hashes.has(ref.contentHash)))throw storageError("storage_record_invalid","Collection batch references are invalid");}return {collection,packages,assets};}
/** Derive persistence provenance from package truth; a source stamp alone is never authority. @param {Record<string, unknown>} packageValue @returns {ObstacleContract} */
function obstacleContractForPackage(packageValue){
  const schemaId=valueFor(packageValue,"schemaId"),schemaVersion=valueFor(packageValue,"schemaVersion"),packageVersion=valueFor(packageValue,"packageVersion");
  const historicalV3=schemaId==="aerobeat.song-package.v3"&&schemaVersion===3&&packageVersion==="3.0.0",currentV4=schemaId==="aerobeat.song-package.v4"&&schemaVersion===4&&packageVersion==="4.0.0",currentV5=schemaId==="aerobeat.song-package.v5"&&schemaVersion===5&&packageVersion==="5.0.0",currentV6=schemaId==="aerobeat.song-package.v6"&&schemaVersion===6&&packageVersion==="6.0.0";
  if(!historicalV3&&!currentV4&&!currentV5&&!currentV6)throw storageError("storage_record_invalid","Stored package generation is unsupported");
  const source=valueFor(packageValue,"source");if(!isPlainRecord(source)||valueFor(source,"obstacleContract")!==currentObstacleContract)return legacyObstacleContract;
  const charts=denseDataArray(valueFor(packageValue,"charts"),64);if(!charts)return legacyObstacleContract;
  const flowCharts=charts.filter((chart)=>isPlainRecord(chart)&&valueFor(chart,"mode")==="flow");if(flowCharts.length!==1)return legacyObstacleContract;
  const flow=flowCharts[0];const expectedFlowSchema=currentV6?flowChartSchemaId:currentV4||currentV5?"aerobeat.chart.flow.v4":"aerobeat.chart.flow.v3",expectedFlowVersion=currentV6?flowChartSchemaVersion:currentV4||currentV5?4:3;
  const flowRulesetId=valueFor(flow,"rulesetId");const rulesetOk=currentV6?flowRulesetId===flowCollidersRulesetId:flowRulesetId===flowGridRulesetId;const schemaOk=valueFor(flow,"schemaId")===expectedFlowSchema&&valueFor(flow,"schemaVersion")===expectedFlowVersion;if(!schemaOk||!rulesetOk)return legacyObstacleContract;
  const beats=denseDataArray(valueFor(flow,"beats"),500000);if(!beats)return legacyObstacleContract;
  let obstacleCount=0;
  for(const beat of beats){if(!isPlainRecord(beat)||valueFor(beat,"type")!=="obstacle")continue;obstacleCount+=1;if(obstacleCount>maximumObstaclesPerChart)return legacyObstacleContract;const keys=["start","end","type","sourceGeometry","gameplayGeometry","gridMask"];if(Reflect.ownKeys(beat).length!==keys.length||!keys.every((key)=>Object.hasOwn(beat,key)))return legacyObstacleContract;const start=valueFor(beat,"start"),end=valueFor(beat,"end"),sourceGeometry=valueFor(beat,"sourceGeometry"),gameplayGeometry=valueFor(beat,"gameplayGeometry"),gridMask=valueFor(beat,"gridMask");if(typeof start!=="number"||!Number.isFinite(start)||start<0||typeof end!=="number"||!Number.isFinite(end)||end<=start||end>144000||!isObstacleSourceGeometry(sourceGeometry)||!isObstacleGameplayGeometry(gameplayGeometry)||!isObstacleGridMask(gridMask,gameplayGeometry))return legacyObstacleContract;}
  return currentObstacleContract;
}
/** Derive the exact package-generation palette disposition without mutating rows or performing cryptographic verification. @param {Record<string,unknown>} packageValue @returns {NotePaletteContract} */
function notePaletteContractForPackage(packageValue){
  const schemaId=valueFor(packageValue,"schemaId"),schemaVersion=valueFor(packageValue,"schemaVersion"),packageVersion=valueFor(packageValue,"packageVersion");
  if(schemaId==="aerobeat.song-package.v3"&&schemaVersion===3&&packageVersion==="3.0.0")return priorNotePaletteContract;
  if(!((schemaId==="aerobeat.song-package.v4"&&schemaVersion===4&&packageVersion==="4.0.0")||(schemaId==="aerobeat.song-package.v5"&&schemaVersion===5&&packageVersion==="5.0.0")||(schemaId==="aerobeat.song-package.v6"&&schemaVersion===6&&packageVersion==="6.0.0")))throw storageError("storage_record_invalid","Stored package generation is unsupported");
  const palette=valueFor(packageValue,"notePalette");
  if(palette!==null&&!isAuthoredNotePalette(palette))throw storageError("storage_record_invalid","Stored v4 note palette contract is malformed");
  const charts=denseDataArray(valueFor(packageValue,"charts"),64),flow=charts?.filter((chart)=>isPlainRecord(chart)&&valueFor(chart,"mode")==="flow")??[];
  const successor=schemaVersion===6;
  if(flow.length!==1||valueFor(flow[0],"schemaId")!==(successor?flowChartSchemaId:"aerobeat.chart.flow.v4")||valueFor(flow[0],"schemaVersion")!==(successor?flowChartSchemaVersion:4)||(successor&&!hasExactFlowRulesetVariants(valueFor(flow[0],"rulesetVariants"))))throw storageError("storage_record_invalid","Stored Flow palette/ruleset contract is malformed");
  const reference=valueFor(flow[0],"notePalette"),validReference=palette===null?reference===null:exactRecord(reference,["source","paletteHash"])&&valueFor(reference,"source")==="package"&&valueFor(reference,"paletteHash")===valueFor(palette,"paletteHash");
  if(!validReference)throw storageError("storage_record_invalid","Stored v4 Flow palette reference is malformed or mismatched");
  return currentNotePaletteContract;
}
/** Descriptor-safe dense own-data array. @param {unknown} value @param {number} maximum @returns {unknown[] | null} */
function denseDataArray(value,maximum){if(!Array.isArray(value)||Object.getPrototypeOf(value)!==Array.prototype||value.length>maximum||Reflect.ownKeys(value).length!==value.length+1)return null;const result=[];for(let index=0;index<value.length;index+=1){const descriptor=Object.getOwnPropertyDescriptor(value,String(index));if(!descriptor||!("value" in descriptor)||!descriptor.enumerable)return null;result.push(descriptor.value);}return result;}
/** @param {AbortSignal | undefined} signal */
function assertNotAborted(signal){if(signal?.aborted)throw storageError("operation_aborted","Persistence operation was cancelled");}
/** @param {StoredPackageRecord} record @param {Map<string, SharedAssetRecord>} assets @param {boolean} allowStale */
function resolveRecordAssets(record,assets,allowStale){
  const steps=resolveRecordAssetsSteps(record,assets,allowStale);let step=steps.next();while(!step.done)step=steps.next();return step.value;
}
/** @param {StoredPackageRecord} record @param {Map<string, SharedAssetRecord>} assets @param {boolean} allowStale */
function* resolveRecordAssetsSteps(record,assets,allowStale,ownedCopy=false){const copy=ownedCopy?record:yield* copyRecordSteps(record);const schema=valueFor(copy.package,"schemaId"),version=valueFor(copy.package,"schemaVersion");if(!allowStale&&[1,2,3,4].some((candidate)=>schema===`aerobeat.song-package.v${candidate}`&&version===candidate))throw storageError("spawn_timing_reimport_required","Stored package predates hash-bound source spawn timing and must be reimported");if(!allowStale&&schema==="aerobeat.song-package.v6"&&version===6){const storedCharts=Array.isArray(copy.package.charts)?copy.package.charts:null;const storedFlow=storedCharts?.find((chart)=>isPlainRecord(chart)&&valueFor(chart,"mode")==="flow")??undefined;if(storedFlow&&valueFor(storedFlow,"rulesetId")!==flowCollidersRulesetId)throw storageError("flow_grid_reimport_required","Stored package binds the retired Flow Grid ruleset and must be reimported for playback");}if(!allowStale&&copy.obstacleContract===legacyObstacleContract)throw storageError("flow_obstacle_reimport_required","Stored package lacks source-faithful Flow obstacle geometry and must be reimported");if(!allowStale&&copy.flowCellOrientation===legacyFlowCellOrientation)throw storageError("flow_orientation_reimport_required","Stored package uses the legacy Flow orientation and must be reimported");if(!allowStale&&notePaletteContractForPackage(copy.package)===priorNotePaletteContract)throw storageError("note_palette_reimport_required","Stored package predates explicit note palette provenance and must be reimported");if(!allowStale&&schema==="aerobeat.song-package.v5"&&version===5)throw storageError("flow_colliders_reimport_required","Stored package predates explicit flow_colliders_v1 authoring and must be reimported");if(!allowStale&&hasLegacyCrossedGuard(copy.package))throw storageError("crossed_guard_reimport_required","Stored package binds retired crossed-guard chart/trace evidence and must be reimported");if(!copy.assetRefs?.length)return copy;const resolved=[...copy.assets];const paths=new Set(resolved.map((entry)=>entry.path));for(const ref of copy.assetRefs){const asset=assets.get(ref.contentHash);if(!asset||paths.has(ref.path))throw storageError("storage_record_invalid","Stored shared asset is unavailable");paths.add(ref.path);resolved.push({path:ref.path,bytes:Uint8Array.from(asset.bytes)});yield true;}return {...copy,assets:resolved};}
/** Inspect old signed evidence without rewriting its hash-bound package bytes. @param {Record<string,unknown>} packageValue */
function hasLegacyCrossedGuard(packageValue){
  const charts=valueFor(packageValue,"charts");
  if(Array.isArray(charts))for(const chart of charts){
    if(!isPlainRecord(chart)||valueFor(chart,"mode")!=="boxing")continue;
    const prototype=valueFor(chart,"prototype"),beats=valueFor(chart,"beats");
    const modifiers=isPlainRecord(prototype)?valueFor(prototype,"modifiers"):null;
    if(Array.isArray(modifiers)&&modifiers.includes("crossed_guard"))return true;
    if(Array.isArray(beats)&&beats.some((beat)=>{if(!isPlainRecord(beat))return false;const target=valueFor(beat,"guardTarget");return valueFor(beat,"type")==="crossed_guard"||valueFor(beat,"modifier")==="crossed_guard"||(isPlainRecord(target)&&Object.hasOwn(target,"crossed"));}))return true;
  }
  const trace=valueFor(packageValue,"conversionTrace"),boxing=isPlainRecord(trace)?valueFor(trace,"boxing"):null;
  return Array.isArray(boxing)&&boxing.some((entry)=>{const events=isPlainRecord(entry)?valueFor(entry,"events"):null;return Array.isArray(events)&&events.some((event)=>isPlainRecord(event)&&(Object.hasOwn(event,"crossed")||valueFor(event,"kind")==="crossed_guard"));});
}
/** @param {StoredCollectionRecord | ReturnType<typeof legacyMetadata>} collection @param {CollectionListOptions} [options] */
function collectionSummary(collection, options) {
  const { collectionId, songName, createdAtMs, sourceProvider, sourceId, sourceVersionHash } = collection;
  return deepFreeze({ collectionId, songName, createdAtMs,
    packages: collection.packages.map(({ packageKey, packageId, difficultyId, difficultyLabel }) => ({ packageKey, packageId, difficultyId, difficultyLabel })),
    ...(options?.includeSource === true ? { sourceProvider, sourceId, sourceVersionHash } : {}) });
}
/** @param {ReturnType<typeof summaryFor>[]} packages @param {StoredCollectionRecord[]} collections @param {CollectionListOptions} [options] */
function collectionSummaries(packages, collections, options) {
  const result = collections.map((collection) => collectionSummary(collection, options));
  const referenced = new Set(collections.flatMap((collection) => collection.packageKeys));
  for (const summary of packages) {
    if (!referenced.has(summary.key)) result.push(collectionSummary(legacyMetadata(summary), options));
  }
  return result.sort((a, b) => a.collectionId.localeCompare(b.collectionId));
}
/** @param {ReturnType<typeof summaryFor>} summary */
function legacyMetadata(summary) {
  const { key, songName, packageId, difficulty, createdAtMs } = summary;
  return { collectionId: `legacy:${key}`, songName: songName || "Downloaded song", createdAtMs,
    sourceProvider: "legacy", sourceId: key, sourceVersionHash: "legacy",
    packages: [{ packageKey: key, packageId: packageId || key, difficultyId: difficulty || "default", difficultyLabel: difficulty || "Default" }] };
}
/** @param {StoredPackageRecord} record */
function legacyCollection(record){return {...legacyMetadata(summaryFor(record)),converterProfileId:"legacy",converterProfileHash:"legacy",modifierIds:[],packageKeys:[record.key],schemaVersion:authoringDatabaseVersion,writeToken:record.writeToken,flowCellOrientation:record.flowCellOrientation??legacyFlowCellOrientation,obstacleContract:record.obstacleContract??legacyObstacleContract};}
/** @param {Map<string, StoredPackageRecord>} records @param {string} collectionId */
function legacyCollectionForId(records,collectionId){if(!collectionId.startsWith("legacy:"))return null;const record=records.get(collectionId.slice(7));return record?copyCollection(legacyCollection(record)):null;}
/** @param {Map<string, unknown>} target @param {Map<string, unknown>} source */
function replaceMap(target,source){target.clear();for(const [key,value] of source)target.set(key,value);}
/** @param {Map<string, StoredPackageRecord>} records @param {Map<string, SharedAssetRecord>} assets @param {Map<string, StoredCollectionRecord>} collections */
function totalUsage(records,assets,collections){let total=usage(records);for(const asset of assets.values())total+=asset.bytes.byteLength;for(const collection of collections.values())total+=new TextEncoder().encode(canonicalJson(collection)).byteLength;return total;}
/** @param {Map<string, StoredPackageRecord>} records @param {Map<string, SharedAssetRecord>} assets */
function collectUnusedAssets(records,assets){const used=new Set();for(const record of records.values())for(const ref of record.assetRefs??[])used.add(ref.contentHash);for(const hash of assets.keys())if(!used.has(hash))assets.delete(hash);}
/** @param {Map<string, StoredCollectionRecord>} collections @param {string} key */
function removePackageFromCollections(collections,key){for(const [id,collection] of [...collections]){const index=collection.packageKeys.indexOf(key);if(index<0)continue;if(collection.packageKeys.length===1){collections.delete(id);continue;}collections.set(id,{...collection,packageKeys:collection.packageKeys.filter((item)=>item!==key),packages:collection.packages.filter((entry)=>entry.packageKey!==key)});}}
/** @param {unknown} value */
function finite(value) { return typeof value === "number" && Number.isFinite(value) ? value : 0; }
const transactionCallbackErrors=new WeakMap();
/** @param {IDBTransaction} tx @param {()=>void} callback @param {((error:Error)=>void) | undefined} [onCompletedError] @param {(()=>void) | undefined} [abort] */
function guardedIdbCallback(tx,callback,onCompletedError,abort){return ()=>{if(transactionCallbackErrors.has(tx))return;try{callback();}catch(error){const bounded=boundedStorageError(error,"storage_record_invalid","Stored authoring data is invalid");transactionCallbackErrors.set(tx,bounded);try{if(abort)abort();else tx.abort();}catch{}onCompletedError?.(bounded);}};}
/** @param {unknown} error @param {string} fallbackCode @param {string} fallbackMessage */
function boundedStorageError(error,fallbackCode,fallbackMessage){return error instanceof Error&&error.name==="AeroAuthoringStorageError"?error:storageError(fallbackCode,error instanceof Error&&error.message?error.message:fallbackMessage);}
/** @param {IDBTransaction} tx @param {string} fallbackCode @param {string} fallbackMessage */
function transactionStorageError(tx,fallbackCode,fallbackMessage){return transactionCallbackErrors.get(tx)??idbStorageError(tx.error,fallbackCode,fallbackMessage);}
/** @param {DOMException | null} error @param {string} fallbackCode @param {string} fallbackMessage */
function idbStorageError(error,fallbackCode,fallbackMessage){return storageError(error?.name==="QuotaExceededError"?"quota_exceeded":fallbackCode,error?.message||fallbackMessage);}
/** @param {string} code @param {string} message */
function storageError(code, message) { const error = new Error(message); error.name = "AeroAuthoringStorageError"; Object.assign(error, { code }); return error; }
