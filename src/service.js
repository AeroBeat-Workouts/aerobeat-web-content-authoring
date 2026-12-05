// @ts-check

import { canonicalJson, cloneData, deepFreeze, isPlainRecord, prefixedSha256 } from "./canonical.js";
import { normalizeConverterProfile } from "./converter-profile.js";
import { reprocessBoxingChart } from "./converter.js";
import { parseBeatMapDifficulty } from "./beatmap.js";
import { supportedModifiers } from "./definitions.js";
import { exportAuthoredPackage, readAuthoredPackageExport } from "./export.js";
import { authoringPersistenceNamespace, createIndexedDbPersistenceAdapter, createMemoryPersistenceAdapter } from "./persistence.js";
import { semanticParityHash } from "./parity.js";
import { prepareAllStandardSourceMaterials, prepareSourceMaterial } from "./source-material.js";
import { createBrowserAuthoringWorkerAdapter, createInlineAuthoringWorkerAdapter } from "./worker-protocol.js";
import { validateAuthoredPackage } from "./validator.js";
import { createAuthoredNotePalette, flowPaletteReference, verifySourceNotePalette } from "./note-palette.js";
import { verifyBeatSaberSpawnTiming } from "./spawn-timing.js";
import { annotateImportedMusicalKnees, normalizeImportMusicalKnees } from "./import-musical-knees.js";

/** @typedef {ReturnType<typeof createMemoryPersistenceAdapter> | ReturnType<typeof createIndexedDbPersistenceAdapter>} PersistenceAdapter */
/** @typedef {{kind: string, convert: (request: unknown, runtime?: {signal?: AbortSignal, onProgress?: (progress: number, phase: string) => void}) => Promise<unknown>, destroy: () => void}} WorkerAdapter */
/** @typedef {{difficulty:string,modifiers:string[],sourceProvider?:string,sourceId?:string,sourceVersionHash?:string,replaceCollectionId?:string,expectedAudioContentHash?:string,expectedDifficultyContentHashes?:Record<string,string>,presentationSuggestion?:Record<string,unknown>,converterProfile?:Record<string,unknown>,converterSettings?:Record<string,unknown>,limits?:Record<string,number>,cacheSourceEntries?:boolean,includeAudio?:boolean,signal?:AbortSignal,musicalKnees?:import("./import-musical-knees.js").ImportMusicalKnees}} NormalizedRequestOptions */
/**
 * Providers whose collection may be replaced in place: BeatSaver, and `local` for a song
 * imported from a ZIP file whose source is rebuilt from the cache written at import time.
 * @type {readonly string[]}
 */
const replaceableSourceProviders = Object.freeze(["beatsaver", "local"]);

/**
 * Create one reconnectable browser content-authoring service instance.
 *
 * @param {{worker?: WorkerAdapter, persistence?: PersistenceAdapter, useBrowserWorker?: boolean, useIndexedDb?: boolean, now?: () => number, onListenerError?: (error: unknown) => void}} [options]
 */
export function createAeroWebContentAuthoringService(options = {}) {
  const ownsWorker = options.worker === undefined;
  const ownsPersistence = options.persistence === undefined;
  const worker = options.worker ?? (options.useBrowserWorker && typeof Worker !== "undefined" ? createBrowserAuthoringWorkerAdapter() : createInlineAuthoringWorkerAdapter());
  const persistence = options.persistence ?? (options.useIndexedDb && globalThis.indexedDB ? createIndexedDbPersistenceAdapter() : createMemoryPersistenceAdapter());
  const now = options.now ?? (() => Date.now());
  const listeners = new Set();
  let destroyed = false; let sequence = 0;
  /** @type {{jobId: string, generation: number, abort: AbortController} | null} */
  let active = null;
  let snapshot = makeSnapshot("idle-0", "queued", 0, null, null, null, null, null, null);

  const service = {
    /**
     * Convert, validate and atomically persist one selected source difficulty.
     *
     * @param {unknown} acquired Provider-neutral vendor acquisition/source bundle.
     * @param {{difficulty: string, sourceProvider?: string, sourceId?: string, sourceVersionHash?: string, replaceCollectionId?: string, expectedAudioContentHash?: string, expectedDifficultyContentHashes?: Readonly<Record<string, string>>, modifiers?: readonly string[], presentationSuggestion?: Readonly<Record<string, unknown>>, converterProfile?: Readonly<Record<string, unknown>>, converterSettings?: Readonly<Record<string, unknown>>, cacheSourceEntries?: boolean, includeAudio?: boolean, limits?: Readonly<Record<string, number>>, signal?: AbortSignal}} requestOptions
     */
    async convertAndPersist(acquired, requestOptions) {
      assertOpen();
      const normalizedOptions = normalizeRequestOptions(requestOptions);
      const converterProfile = normalizedOptions.converterProfile ? await normalizeConverterProfile(normalizedOptions.converterProfile) : null;
      assertOpen();
      active?.abort.abort();
      const generation = ++sequence; const jobId = `authoring-${generation}`; const abort = new AbortController(); active = { jobId, generation, abort };
      const externalAbort = () => abort.abort(); normalizedOptions.signal?.addEventListener("abort", externalAbort, { once: true });
      let persistedKey = "";
      try {
        publish(makeSnapshot(jobId, "inspecting", 0.04, normalizedOptions.sourceId ?? null, normalizedOptions.sourceVersionHash ?? null, normalizedOptions.difficulty, null, null, null));
        const material = await prepareSourceMaterial(acquired, normalizedOptions);
        checkCurrent(generation, abort.signal);
        const manifest = material.requestManifest;
        const workerRequest = {
          schema: "aerobeat/authoring_worker_request", version: 2, kind: "convert", jobId,
          manifest: cloneData(manifest), difficultyBytes: Uint8Array.from(material.difficultyBytes),
          options: {
            difficulty: manifest.selectedDifficulty.difficulty,
            songToken: slug(String(manifest.songName || manifest.sourceId)), songName: manifest.songName, bpm: manifest.bpm,
            noteJumpMovementSpeed: manifest.selectedDifficulty.noteJumpMovementSpeed, noteJumpStartBeatOffset: manifest.selectedDifficulty.noteJumpStartBeatOffset, spawnTiming: cloneData(manifest.selectedDifficulty.spawnTiming),
            sourceProvider: manifest.sourceProvider, sourceId: manifest.sourceId, sourceVersionHash: manifest.sourceVersionHash,
            sourceInfoFormat: manifest.infoFormat, sourceInfoVersion: manifest.infoVersion, sourceInfoHash: manifest.infoHash,
            sourceDifficultyPath: manifest.selectedDifficulty.path, sourceBeatmapFormat: manifest.selectedDifficulty.beatMapFormat, sourceBeatmapVersion: manifest.selectedDifficulty.beatMapVersion,
            sourceDifficultyHash: manifest.selectedDifficulty.contentHash, notePalette: cloneData(manifest.selectedDifficulty.notePalette), audioPath: normalizedOptions.includeAudio === false ? "" : manifest.audioPath, audioContentHash: normalizedOptions.includeAudio === false ? "" : manifest.audioContentHash,
            modifiers: [...normalizedOptions.modifiers],
            ...(converterProfile ? { converterProfile: cloneData(converterProfile) } : {}),
            ...(normalizedOptions.converterSettings ? { converterSettings: cloneData(normalizedOptions.converterSettings) } : {}),
            ...(normalizedOptions.presentationSuggestion ? { presentationSuggestion: cloneData(normalizedOptions.presentationSuggestion) } : {})
          }
        };
        publish(makeSnapshot(jobId, "converting", 0.1, String(manifest.sourceId), String(manifest.sourceVersionHash), String(manifest.selectedDifficulty.difficulty), null, null, null));
        const result = await worker.convert(workerRequest, { signal: abort.signal, onProgress(progress, phase) { if (!isCurrent(generation)) return; const state = phase === "validating" ? "validating" : "converting"; publish(makeSnapshot(jobId, state, bounded(progress), String(manifest.sourceId), String(manifest.sourceVersionHash), String(manifest.selectedDifficulty.difficulty), null, null, null)); } });
        checkCurrent(generation, abort.signal);
        if (!isPlainRecord(result)) throw authoringError("worker_result_invalid", "Worker did not return a validated package");
        const resultPackage=dataProperty(result,"package");const resultPackageHash=dataProperty(result,"packageHash");const resultParityHash=dataProperty(result,"semanticParityHash");const resultSourceHash=dataProperty(result,"sourceHash");
        if(!isPlainRecord(resultPackage)||typeof resultPackageHash!=="string"||typeof resultParityHash!=="string"||typeof resultSourceHash!=="string")throw authoringError("worker_result_invalid","Worker did not return a validated package");
        const trustedValidation = await validateAuthoredPackage(resultPackage);
        if (!trustedValidation.valid || trustedValidation.packageHash !== resultPackageHash || !await workerResultMatchesManifestFinal(resultPackage,manifest,normalizedOptions.includeAudio!==false,converterProfile,resultParityHash,resultSourceHash)) throw authoringError("worker_result_invalid", "Worker package failed main-thread validation, source/profile/projection binding or hash verification");
        checkCurrent(generation, abort.signal);
        publish(makeSnapshot(jobId, "persisting", 0.94, String(manifest.sourceId), String(manifest.sourceVersionHash), String(manifest.selectedDifficulty.difficulty), null, null, null));
        const packageRecord = resultPackage; const packageIdValue=dataProperty(packageRecord,"packageId");if(typeof packageIdValue!=="string")throw authoringError("worker_result_invalid","Worker package identity is invalid");const packageId=packageIdValue; persistedKey = `${packageId}@${resultPackageHash.slice(7, 19)}`;
        const assets = normalizedOptions.includeAudio === false ? [] : material.audio;
        await persistence.put({ key: persistedKey, package: /** @type {Record<string, unknown>} */ (cloneData(packageRecord)), packageHash: resultPackageHash, assets, sourceCache: material.sourceCache, createdAtMs: now(), schemaVersion: persistence.schemaVersion, writeToken: jobId });
        checkCurrent(generation, abort.signal);
        const handle = persistenceHandle(persistence.kind, persistedKey, packageId, resultPackageHash);
        const completed = makeSnapshot(jobId, "complete", 1, String(manifest.sourceId), String(manifest.sourceVersionHash), String(manifest.selectedDifficulty.difficulty), null, null, handle);
        publish(completed); active = null;
        return deepFreeze({ job: completed, handle, package: /** @type {Record<string, unknown>} */ (cloneData(packageRecord)), semanticParityHash: resultParityHash, sourceHash: resultSourceHash });
      } catch (cause) {
        if (persistedKey) await persistence.deleteIfToken(persistedKey, jobId).catch(() => false);
        const cancelled = abort.signal.aborted || errorCode(cause) === "operation_aborted" || !isCurrent(generation);
        const failed = makeSnapshot(jobId, cancelled ? "cancelled" : "failed", cancelled ? snapshot.progress : 1, snapshot.sourceId, snapshot.sourceVersionHash, normalizedOptions.difficulty, cancelled ? "operation_aborted" : errorCode(cause), cancelled ? "Conversion was cancelled" : errorMessage(cause), null);
        if (isCurrent(generation)) { publish(failed); active = null; }
        throw cause;
      } finally { normalizedOptions.signal?.removeEventListener("abort", externalAbort); }
    },
    /**
     * Convert every exact Standard difficulty sequentially and atomically persist one collection.
     * @param {unknown} acquired
     * @param {{musicalKnees?: import("./import-musical-knees.js").ImportMusicalKnees, sourceProvider?: string, sourceId?: string, sourceVersionHash?: string, replaceCollectionId?: string, expectedAudioContentHash?: string, expectedDifficultyContentHashes?: Readonly<Record<string, string>>, modifiers?: readonly string[], presentationSuggestion?: Readonly<Record<string, unknown>>, converterProfile?: Readonly<Record<string, unknown>>, converterSettings?: Readonly<Record<string, unknown>>, cacheSourceEntries?: boolean, includeAudio?: boolean, limits?: Readonly<Record<string, number>>, signal?: AbortSignal}} requestOptions
     */
    async convertAllStandardAndPersist(acquired, requestOptions) {
      assertOpen();
      const normalizedOptions = normalizeBatchRequestOptions(requestOptions);
      if (normalizedOptions.replaceCollectionId && (!replaceableSourceProviders.includes(String(normalizedOptions.sourceProvider)) || !normalizedOptions.sourceId || !normalizedOptions.sourceVersionHash)) throw authoringError("request_invalid", "Replacement requires an exact provider source");
      if (normalizedOptions.includeAudio === false) throw authoringError("request_invalid", "Batch conversion requires shared audio");
      const converterProfile = normalizedOptions.converterProfile ? await normalizeConverterProfile(normalizedOptions.converterProfile) : null;
      assertOpen(); active?.abort.abort();
      const generation = ++sequence; const jobId = `authoring-${generation}`; const abort = new AbortController(); active = { jobId, generation, abort };
      const externalAbort = () => abort.abort(); normalizedOptions.signal?.addEventListener("abort", externalAbort, { once: true });
      let persistedCollectionId = "";
      try {
        publish(makeSnapshot(jobId, "inspecting", 0.04, normalizedOptions.sourceId ?? null, normalizedOptions.sourceVersionHash ?? null, null, null, null, null));
        const prepared = await prepareAllStandardSourceMaterials(acquired, normalizedOptions);
        checkCurrent(generation, abort.signal);
        if (!prepared.audioPath || !prepared.audioContentHash || prepared.audio.length !== 1) throw authoringError("audio_required", "Batch conversion requires one verified audio asset");
        const packageRows = []; const resultRows = []; const packageHashes = [];
        for (let index = 0; index < prepared.materials.length; index += 1) {
          checkCurrent(generation, abort.signal);
          const material = prepared.materials[index]; const manifest = material.requestManifest; const difficulty = String(manifest.selectedDifficulty.difficulty);
          const workerRequest = {
            schema: "aerobeat/authoring_worker_request", version: 2, kind: "convert", jobId: `${jobId}-${index + 1}`,
            manifest: cloneData(manifest), difficultyBytes: Uint8Array.from(material.difficultyBytes),
            options: {
              difficulty, songToken: slug(String(manifest.songName || manifest.sourceId)), songName: manifest.songName, bpm: manifest.bpm,
              noteJumpMovementSpeed: manifest.selectedDifficulty.noteJumpMovementSpeed, noteJumpStartBeatOffset: manifest.selectedDifficulty.noteJumpStartBeatOffset, spawnTiming: cloneData(manifest.selectedDifficulty.spawnTiming),
              sourceProvider: manifest.sourceProvider, sourceId: manifest.sourceId, sourceVersionHash: manifest.sourceVersionHash,
              sourceInfoFormat: manifest.infoFormat, sourceInfoVersion: manifest.infoVersion, sourceInfoHash: manifest.infoHash,
              sourceDifficultyPath: manifest.selectedDifficulty.path, sourceBeatmapFormat: manifest.selectedDifficulty.beatMapFormat, sourceBeatmapVersion: manifest.selectedDifficulty.beatMapVersion,
              sourceDifficultyHash: manifest.selectedDifficulty.contentHash, notePalette: cloneData(manifest.selectedDifficulty.notePalette), audioPath: manifest.audioPath, audioContentHash: manifest.audioContentHash,
              modifiers: [...normalizedOptions.modifiers],
              ...(converterProfile ? { converterProfile: cloneData(converterProfile) } : {}),
              ...(normalizedOptions.converterSettings ? { converterSettings: cloneData(normalizedOptions.converterSettings) } : {}),
              ...(normalizedOptions.musicalKnees ? { musicalKnees: cloneData(normalizedOptions.musicalKnees) } : {}),
              ...(normalizedOptions.presentationSuggestion ? { presentationSuggestion: cloneData(normalizedOptions.presentationSuggestion) } : {})
            }
          };
          publish(makeSnapshot(jobId, "converting", 0.1 + index / prepared.materials.length * 0.8, prepared.sourceId, prepared.sourceVersionHash, difficulty, null, null, null));
          const result = await worker.convert(workerRequest, { signal: abort.signal, onProgress(progress, phase) { if (!isCurrent(generation)) return; publish(makeSnapshot(jobId, phase === "validating" ? "validating" : "converting", 0.1 + (index + bounded(progress)) / prepared.materials.length * 0.8, prepared.sourceId, prepared.sourceVersionHash, difficulty, null, null, null)); } });
          checkCurrent(generation, abort.signal);
          if (!isPlainRecord(result)) throw authoringError("worker_result_invalid", "Worker did not return a validated package");
          const resultPackage = dataProperty(result, "package"), resultPackageHash = dataProperty(result, "packageHash"), resultParityHash = dataProperty(result, "semanticParityHash"), resultSourceHash = dataProperty(result, "sourceHash");
          if (!isPlainRecord(resultPackage) || typeof resultPackageHash !== "string" || typeof resultParityHash !== "string" || typeof resultSourceHash !== "string") throw authoringError("worker_result_invalid", "Worker did not return a validated package");
          const trustedValidation = await validateAuthoredPackage(resultPackage);
          if (!trustedValidation.valid || trustedValidation.packageHash !== resultPackageHash || !await workerResultMatchesManifestFinal(resultPackage, manifest, true, converterProfile, resultParityHash, resultSourceHash)) throw authoringError("worker_result_invalid", "Worker batch package failed validation or source/profile binding");
          const packageIdValue = dataProperty(resultPackage, "packageId"); if (typeof packageIdValue !== "string") throw authoringError("worker_result_invalid", "Worker package identity is invalid");
          const key = `${packageIdValue}@${resultPackageHash.slice(7, 19)}`;
          const musical = normalizedOptions.musicalKnees ? annotateImportedMusicalKnees(resultPackage, resultPackageHash, normalizedOptions.musicalKnees) : null;
          packageRows.push({ key, package: cloneData(resultPackage), packageHash: resultPackageHash, assets: [], sourceCache: material.sourceCache, createdAtMs: now(), schemaVersion: persistence.schemaVersion, writeToken: jobId, assetRefs: [{ path: prepared.audioPath, contentHash: prepared.audioContentHash }], ...(musical ? { musicalVariants: musical.annotation } : {}) });
          packageHashes.push(resultPackageHash);
          resultRows.push({ difficultyId: difficulty, difficultyLabel: difficulty, packageId: packageIdValue, handle: persistenceHandle(persistence.kind, key, packageIdValue, resultPackageHash), ...(musical ? { musicalKneeDiagnostics: musical.diagnostics } : {}) });
        }
        checkCurrent(generation, abort.signal);
        const profileId = converterProfile ? String(converterProfile.profileId) : "aero.converter.legacy";
        const profileHash = converterProfile ? String(converterProfile.contentHash) : "unprofiled";
        const collectionIdentity = { sourceProvider: prepared.sourceProvider, sourceId: prepared.sourceId, sourceVersionHash: prepared.sourceVersionHash, converterProfileId: profileId, converterProfileHash: profileHash, modifierIds: [...normalizedOptions.modifiers], packageHashes };
        persistedCollectionId = normalizedOptions.replaceCollectionId ?? `collection:${(await prefixedSha256(canonicalJson(collectionIdentity))).slice(7)}`;
        const collectionRecord = { collectionId: persistedCollectionId, songName: prepared.songName, sourceProvider: prepared.sourceProvider, sourceId: prepared.sourceId, sourceVersionHash: prepared.sourceVersionHash, converterProfileId: profileId, converterProfileHash: profileHash, modifierIds: [...normalizedOptions.modifiers], packageKeys: packageRows.map((row) => row.key), packages: resultRows.map((row, index) => ({ packageKey: packageRows[index].key, packageId: row.packageId, difficultyId: row.difficultyId, difficultyLabel: row.difficultyLabel })), createdAtMs: now(), schemaVersion: persistence.schemaVersion, writeToken: jobId };
        publish(makeSnapshot(jobId, "persisting", 0.94, prepared.sourceId, prepared.sourceVersionHash, null, null, null, null));
        const collection = await persistence.putCollection({ collection: collectionRecord, packages: packageRows, assets: [{ contentHash: prepared.audioContentHash, bytes: prepared.audio[0].bytes }] }, { signal: abort.signal, replaceCollectionId: normalizedOptions.replaceCollectionId });
        checkCurrent(generation, abort.signal);
        const packages = resultRows.map((row) => deepFreeze(row)); const defaultPackage = packages[0];
        const completed = makeSnapshot(jobId, "complete", 1, prepared.sourceId, prepared.sourceVersionHash, null, null, null, defaultPackage.handle);
        publish(completed); active = null;
        return deepFreeze({ collection, packages, defaultPackage });
      } catch (cause) {
        if (persistedCollectionId && !normalizedOptions.replaceCollectionId) { const stored = await persistence.getCollection(persistedCollectionId).catch(() => null); if (stored?.writeToken === jobId) await persistence.deleteCollection(persistedCollectionId).catch(() => false); }
        const cancelled = abort.signal.aborted || errorCode(cause) === "operation_aborted" || !isCurrent(generation);
        const failed = makeSnapshot(jobId, cancelled ? "cancelled" : "failed", cancelled ? snapshot.progress : 1, snapshot.sourceId, snapshot.sourceVersionHash, null, cancelled ? "operation_aborted" : errorCode(cause), cancelled ? "Conversion was cancelled" : errorMessage(cause), null);
        if (isCurrent(generation)) { publish(failed); active = null; }
        throw cause;
      } finally { normalizedOptions.signal?.removeEventListener("abort", externalAbort); }
    },
    /**
     * Import existing AEROPKG1 metadata-v1/v2 bytes without conversion or new provenance.
     * Returns the same bounded collection/packages/defaultPackage shape as batch conversion.
     * @param {Uint8Array} bytes
     * @param {{signal?: AbortSignal}} [requestOptions]
     */
    async importPackage(bytes, requestOptions = {}) {
      assertOpen();
      if (!isPlainRecord(requestOptions) || Reflect.ownKeys(requestOptions).some((key) => key !== "signal" || !Object.getOwnPropertyDescriptor(requestOptions, key)?.enumerable || !("value" in Object.getOwnPropertyDescriptor(requestOptions, key)))) throw authoringError("request_invalid", "Import options accept only a signal data property");
      const signal = dataProperty(requestOptions, "signal");
      if (Object.hasOwn(requestOptions, "signal") && !(signal instanceof AbortSignal)) throw authoringError("request_invalid", "signal must be an AbortSignal");
      active?.abort.abort();
      const generation = ++sequence, jobId = `authoring-${generation}`, abort = new AbortController();
      active = { jobId, generation, abort };
      const externalAbort = () => abort.abort();
      signal?.addEventListener("abort", externalAbort, { once: true });
      if (signal?.aborted) abort.abort();
      let persistedCollectionId = "";
      try {
        publish(makeSnapshot(jobId, "inspecting", 0.04, null, null, null, null, null, null));
        checkCurrent(generation, abort.signal);
        const decoded = await readAuthoredPackageExport(bytes);
        checkCurrent(generation, abort.signal);
        publish(makeSnapshot(jobId, "validating", 0.8, null, null, null, null, null, null));
        const validation = await validateAuthoredPackage(decoded.package);
        if (!validation.valid || validation.packageHash !== decoded.packageHash) throw authoringError("package_invalid", "Imported package failed strict v6 validation");
        const pkg = /** @type {{packageId:string,songName:string,song:{audio?:{filePath:string,contentHash:string}},source:{provider:string,sourceId:string,sourceVersionHash:string,difficulty:string,converterProfile?:{profileId:string,contentHash:string}}}} */ (decoded.package);
        const source = pkg.source;
        const audio = pkg.song.audio;
        if (audio && !decoded.assets.some((asset) => asset.path === audio.filePath && asset.contentHash === audio.contentHash)) throw authoringError("package_invalid", "Imported package audio is missing or does not match its bound hash");
        const identity = await prefixedSha256(canonicalJson({ packageHash: decoded.packageHash, assets: decoded.assets.map(({ path, contentHash }) => ({ path, contentHash })), ...(Object.hasOwn(decoded, "musicalVariants") ? { musicalVariants: decoded.musicalVariants } : {}) }));
        const collectionId = `collection:${identity.slice(7)}`;
        // A sidecar is outside the song hash; distinct transports must not overwrite each other.
        const key = `${pkg.packageId}@${decoded.packageHash.slice(7, 19)}-${identity.slice(7)}`;
        const result = { difficultyId: source.difficulty, difficultyLabel: source.difficulty, packageId: pkg.packageId, handle: persistenceHandle(persistence.kind, key, pkg.packageId, decoded.packageHash) };
        const packageRow = { key, package: pkg, packageHash: decoded.packageHash, assets: [], sourceCache: [], createdAtMs: now(), schemaVersion: persistence.schemaVersion, writeToken: jobId, assetRefs: decoded.assets.map(({ path, contentHash }) => ({ path, contentHash })), ...(Object.hasOwn(decoded, "musicalVariants") ? { musicalVariants: decoded.musicalVariants } : {}) };
        const profile = source.converterProfile;
        const collectionRecord = { collectionId, songName: pkg.songName, sourceProvider: source.provider, sourceId: source.sourceId, sourceVersionHash: source.sourceVersionHash, converterProfileId: profile?.profileId ?? "aero.converter.legacy", converterProfileHash: profile?.contentHash ?? "unprofiled", modifierIds: [], packageKeys: [key], packages: [{ packageKey: key, packageId: pkg.packageId, difficultyId: source.difficulty, difficultyLabel: source.difficulty }], createdAtMs: now(), schemaVersion: persistence.schemaVersion, writeToken: jobId };
        checkCurrent(generation, abort.signal);
        const previous = await persistence.getCollection(collectionId);
        checkCurrent(generation, abort.signal);
        publish(makeSnapshot(jobId, "persisting", 0.94, source.sourceId, source.sourceVersionHash, source.difficulty, null, null, null));
        let collection;
        if (previous) collection = (await persistence.listCollections()).find((entry) => entry.collectionId === collectionId);
        else {
          persistedCollectionId = collectionId;
          const assets = [...new Map(decoded.assets.map((asset) => [asset.contentHash, { contentHash: asset.contentHash, bytes: asset.bytes }])).values()];
          collection = await persistence.putCollection({ collection: collectionRecord, packages: [packageRow], assets }, { signal: abort.signal });
        }
        checkCurrent(generation, abort.signal);
        const completed = makeSnapshot(jobId, "complete", 1, source.sourceId, source.sourceVersionHash, source.difficulty, null, null, result.handle);
        publish(completed); active = null;
        return deepFreeze({ collection, packages: [result], defaultPackage: result });
      } catch (cause) {
        if (persistedCollectionId) { const stored = await persistence.getCollection(persistedCollectionId).catch(() => null); if (stored?.writeToken === jobId) await persistence.deleteCollection(persistedCollectionId).catch(() => false); }
        const cancelled = abort.signal.aborted || errorCode(cause) === "operation_aborted" || !isCurrent(generation);
        if (isCurrent(generation)) { publish(makeSnapshot(jobId, cancelled ? "cancelled" : "failed", 1, snapshot.sourceId, snapshot.sourceVersionHash, snapshot.difficultyId, cancelled ? "operation_aborted" : errorCode(cause), cancelled ? "Import was cancelled" : errorMessage(cause), null)); active = null; }
        throw cause;
      } finally { signal?.removeEventListener("abort", externalAbort); }
    },
    /** Reprocess a stored difficulty from its local source cache; never fetch or reauthor Flow/audio.
     * Optional original analysis is freshly baked against the regenerated root;
     * stored bound annotations must never be copied onto changed charts.
     * @param {string | Readonly<Record<string,unknown>>} handle @param {unknown} converterSettings
     * @param {{musicalKnees?:unknown}} [requestOptions]
     */
    async reprocessBoxing(handle, converterSettings, requestOptions = {}) {
      assertOpen();
      if (!isPlainRecord(requestOptions)) throw authoringError("request_invalid", "Reprocess options must be a plain record");
      for (const key of Reflect.ownKeys(requestOptions)) {
        const descriptor = Object.getOwnPropertyDescriptor(requestOptions, key);
        if (key !== "musicalKnees" || !descriptor?.enumerable || !("value" in descriptor)) throw authoringError("request_invalid", "Reprocess options only accept musicalKnees data");
      }
      const musicalKnees = requestOptions.musicalKnees == null ? null : normalizeImportMusicalKnees(requestOptions.musicalKnees);
      const record = await requireRecord(handle);
      const existing = record.package;
      const validation = await validateAuthoredPackage(existing);
      if (!validation.valid || validation.packageHash !== record.packageHash) throw authoringError("package_invalid", "Stored package failed validation");
      const source = existing.source;
      const options = normalizeRequestOptions({ difficulty: source.difficulty, converterSettings });
      const difficultyCache = record.sourceCache.find((entry) => entry.path === source.sourceDifficultyPath);
      if (!difficultyCache) throw authoringError("source_cache_unavailable", "Original difficulty is not cached; reimport this song to enable live lane changes");
      if (await prefixedSha256(difficultyCache.bytes) !== source.sourceDifficultyHash) throw authoringError("source_hash_mismatch", "Cached difficulty hash does not match package provenance");
      const summary = parseBeatMapDifficulty(difficultyCache.bytes, source.sourceBeatmapFormat);
      if (await prefixedSha256(canonicalJson(summary)) !== source.sourceHash) throw authoringError("source_hash_mismatch", "Cached difficulty does not match package source hash");
      const boxingBefore = existing.charts.filter((chart) => chart.mode === "boxing");
      // Stored shapes: [no-knee], [no-knee, knee] or (0.1.1 m5ix.25) [no-knee, knee, vr]; each regenerates with its own variant.
      const storedVariants = /** @type {const} */ (["standard", "knee", "vr"]).slice(0, boxingBefore.length);
      const variantRulesets = { standard: "boxing_collider_v1", knee: "boxing_collider_knee_v1", vr: "boxing_collider_vr_v1" };
      if (![1, 2, 3].includes(boxingBefore.length) || existing.conversionTrace.boxing.length !== boxingBefore.length || storedVariants.some((variant, index) => boxingBefore[index].prototype?.rulesetId !== variantRulesets[variant])) throw authoringError("boxing_reprocess_unsupported", "Only current collider Boxing packages can be reprocessed");
      const oldChart = boxingBefore[0];
      const oldTrace = existing.conversionTrace.boxing[0];
       // Selection's live lane preview omits reimport-only B chances. Recover
       // their authored values from the validated stored Boxing trace.
       const optimizer = oldTrace.optimizer;
       const reprocessSettings = { ...(options.converterSettings ?? {}) };
       for (const key of ["repeatedPunchSwitchChancePercent", "repeatedGuardReplaceChancePercent"]) {
         if (Object.hasOwn(reprocessSettings, key) || !isPlainRecord(optimizer) || !Object.hasOwn(optimizer, key)) continue;
         const value = Object.getOwnPropertyDescriptor(optimizer, key)?.value;
         if (!Number.isInteger(value) || value < 0 || value > 100) throw authoringError("boxing_reprocess_unsupported", `Stored ${key} is invalid`);
         if (value > 0) Object.assign(reprocessSettings, { [key]: value });
       }
      if (boxingBefore.length >= 2) {
         const storedKneeChance = existing.conversionTrace.boxing[1].optimizer?.kneeStrikeChancePercent;
         if (storedKneeChance !== undefined && (!Number.isInteger(storedKneeChance) || storedKneeChance < 0 || storedKneeChance > 100)) throw authoringError("boxing_reprocess_unsupported", "Stored knee chance is invalid");
         if (!Object.hasOwn(reprocessSettings, "kneeStrikeChancePercent") && storedKneeChance > 0) reprocessSettings.kneeStrikeChancePercent = storedKneeChance;
       }
       const suffix = `-boxing-collider-${source.difficulty.toLowerCase()}`;
      if (!oldChart.chartId.startsWith("ab-chart-") || !oldChart.chartId.endsWith(suffix)) throw authoringError("boxing_reprocess_unsupported", "Stored Boxing chart identity is inconsistent");
      const songToken = oldChart.chartId.slice("ab-chart-".length, -suffix.length);
      const regenerate = async (/** @type {"standard"|"knee"|"vr"} */ variant) => reprocessBoxingChart(summary, {
        difficulty: source.difficulty, songToken, songName: existing.songName,
        bpm: source.spawnTiming.bpm, noteJumpMovementSpeed: source.spawnTiming.noteJumpMovementSpeed,
        noteJumpStartBeatOffset: source.spawnTiming.noteJumpStartBeatOffset, spawnTiming: source.spawnTiming,
        sourceProvider: source.provider, sourceId: source.sourceId, sourceVersionHash: source.sourceVersionHash,
        sourceInfoFormat: source.sourceInfoFormat, sourceInfoVersion: source.sourceInfoVersion,
        sourceInfoHash: source.sourceInfoHash, sourceDifficultyPath: source.sourceDifficultyPath,
        sourceBeatmapFormat: source.sourceBeatmapFormat, sourceBeatmapVersion: source.sourceBeatmapVersion,
        sourceDifficultyHash: source.sourceDifficultyHash, converterProfile: source.converterProfile,
        converterSettings: reprocessSettings,
        ...(musicalKnees ? { musicalKnees, audioContentHash: existing.song.audio?.contentHash } : {}),
        modifiers: oldChart.prototype.modifiers.filter((modifier) => supportedModifiers.includes(modifier)),
        presentationSuggestion: oldChart.presentationSuggestion
      }, variant);
      const regenerated = [];
      for (const variant of storedVariants) regenerated.push(await regenerate(variant));
      if (regenerated.some((result, index) => result.chart.chartId !== boxingBefore[index].chartId || result.trace.chartId !== existing.conversionTrace.boxing[index].chartId)) throw authoringError("boxing_reprocess_unsupported", "Stored Boxing chart identity is inconsistent");
      const byId = new Map(regenerated.map((result) => [result.chart.chartId, result]));
      const updated = /** @type {{charts:Record<string,unknown>[],conversionTrace:{boxing:unknown[]},packageId:string,song:Record<string,unknown>}} */ (cloneData(existing));
      updated.charts = updated.charts.map((chart) => chart.mode === "boxing" ? /** @type {Record<string,unknown>} */ (cloneData(byId.get(String(chart.chartId)).chart)) : chart);
      updated.conversionTrace.boxing = regenerated.map((result) => cloneData(result.trace));
      const verified = await validateAuthoredPackage(updated);
      if (!verified.valid || !verified.packageHash) throw authoringError("boxing_reprocess_invalid", "Regenerated Boxing chart failed package validation");
      const musical = musicalKnees ? annotateImportedMusicalKnees(updated, verified.packageHash, musicalKnees) : null;
      assertOpen();
      // Preserve original package and collection references. This is a private, ephemeral
      // preview for the current song: no persistence mutation or audio duplication.
      return deepFreeze({ package: updated, packageHash: verified.packageHash,
        ...(musical ? { musicalVariants: musical.annotation, musicalKneeDiagnostics: musical.diagnostics } : {}) });
    },
    /** @param {string} [jobId] */
    cancel(jobId) { if (active && (!jobId || active.jobId === jobId)) { active.abort.abort(); return true; } return false; },
    getSnapshot() { return snapshot; },
    /** @param {(snapshot: ReturnType<typeof makeSnapshot>) => void} listener */
    subscribe(listener) { assertOpen(); if (typeof listener !== "function") throw authoringError("listener_invalid", "Listener must be a function"); listeners.add(listener); notify(listener); return () => listeners.delete(listener); },
    async listPackages() { assertOpen(); return deepFreeze(await persistence.list()); },
    async listCollections() { assertOpen(); return deepFreeze(await persistence.listCollections()); },
    /** @param {string} collectionId */
    async getCollection(collectionId) { assertOpen(); const id = collectionKey(collectionId); const collections = await persistence.listCollections(); assertOpen(); return collections.find((collection) => collection.collectionId === id) ?? null; },
    /** Return only bounded persisted source provenance for an explicitly selected collection. @param {string} collectionId */
    async getCollectionReimportSource(collectionId) {
      assertOpen();
      const id = collectionKey(collectionId);
      const stored = await persistence.getCollection(id);
      assertOpen();
      if (stored === null) return null;
      const fields = ["collectionId", "sourceProvider", "sourceId", "sourceVersionHash"];
      const values = fields.map((field) => dataProperty(stored, field));
      if (values.some((value) => typeof value !== "string" || !value || value.length > 1024) || values[0] !== id) throw authoringError("collection_invalid", "Stored collection source identity is invalid");
      return deepFreeze({ collectionId: values[0], sourceProvider: values[1], sourceId: values[2], sourceVersionHash: values[3] });
    },
    /**
     * Return the exact cached source material a stored collection can be rebuilt from: the
     * Info.dat and difficulty bytes captured at import time plus the stored audio. Nothing new is
     * stored for this, and a collection imported before source caching answers `null`.
     *
     * @param {string} collectionId
     */
    async getCollectionStoredSource(collectionId) {
      assertOpen();
      const id = collectionKey(collectionId);
      const stored = await persistence.getCollection(id);
      assertOpen();
      if (stored === null) return null;
      const source = await this.getCollectionReimportSource(id);
      if (source === null) return null;
      const packageKeys = stored.packageKeys;
      if (!Array.isArray(packageKeys) || packageKeys.length === 0) return null;
      /** @type {Map<string, Uint8Array>} */
      const entriesByPath = new Map();
      /** @type {{path: string, bytes: Uint8Array} | null} */
      let audio = null;
      for (const key of packageKeys) {
        const record = await persistence.get(key).catch(() => null);
        assertOpen();
        if (record === null) return null;
        const sourceCache = Array.isArray(record.sourceCache) ? record.sourceCache : [];
        if (sourceCache.length === 0) return null;
        for (const entry of sourceCache) {
          if (!entry || typeof entry.path !== "string" || !(entry.bytes instanceof Uint8Array)) continue;
          if (!entriesByPath.has(entry.path)) entriesByPath.set(entry.path, Uint8Array.from(entry.bytes));
        }
        if (audio === null) {
          const audioRef = Array.isArray(record.assetRefs) ? record.assetRefs[0] : undefined;
          const audioBytes = Array.isArray(record.assets) ? record.assets[0] : undefined;
          if (audioRef && typeof audioRef.path === "string" && audioBytes && audioBytes.bytes instanceof Uint8Array && typeof audioBytes.path === "string") {
            audio = { path: audioRef.path, bytes: Uint8Array.from(audioBytes.bytes) };
          }
        }
      }
      if (audio === null || entriesByPath.size === 0) return null;
      return deepFreeze({
        collectionId: source.collectionId,
        songName: dataProperty(stored, "songName"),
        sourceProvider: source.sourceProvider,
        sourceId: source.sourceId,
        sourceVersionHash: source.sourceVersionHash,
        entries: Object.freeze([...entriesByPath].map(([path, bytes]) => Object.freeze({ path, bytes }))),
        audio: Object.freeze(audio)
      });
    },
    /** @param {string} collectionId */
    async deleteCollection(collectionId) { assertOpen(); return persistence.deleteCollection(collectionKey(collectionId)); },
    /** @param {Readonly<Record<string, unknown>> | string} handle */
    async loadPackage(handle) { assertOpen(); const record = await requireRecord(handle); return deepFreeze({ handle: persistenceHandle(persistence.kind, record.key, String(record.package.packageId), record.packageHash), package: /** @type {Record<string, unknown>} */ (cloneData(record.package)), ...(Object.hasOwn(record, "musicalVariants") ? { musicalVariants: cloneData(record.musicalVariants) } : {}), assetPaths: Object.freeze(record.assets.map((entry) => entry.path)) }); },
    /** @param {Readonly<Record<string, unknown>> | string} handle @param {string} path */
    async readAsset(handle, path) { assertOpen(); if(typeof path!=="string"||!path||path.length>1024)throw authoringError("asset_path_invalid","Asset path must be a bounded string");const record = await requireRecord(handle); const normalized=path.normalize("NFC").replaceAll("\\","/").toLowerCase();const asset = record.assets.find((entry) => entry.path === normalized); if (!asset) throw authoringError("asset_not_found", "Authored package asset was not found"); return Uint8Array.from(asset.bytes); },
    /** @param {Readonly<Record<string, unknown>> | string} handle */
    async deletePackage(handle) { assertOpen(); return persistence.delete(keyFor(handle)); },
    async estimateStorage() { assertOpen(); return persistence.estimate(); },
    async migrateStorage() { assertOpen(); return persistence.migrate(); },
    /** @param {Readonly<Record<string, unknown>> | string} handle */
    async exportPackage(handle) { assertOpen(); const key=keyFor(handle);const record=await persistence.getForExport(key);assertOpen();if(!record)throw authoringError("package_not_found","Authored package was not found");const exported = await exportAuthoredPackage({package:record.package,packageHash:record.packageHash,assets:record.assets,...(Object.hasOwn(record,"musicalVariants")?{musicalVariants:record.musicalVariants}:{})}); return deepFreeze({ fileName: exported.fileName, mediaType: exported.mediaType, byteLength: exported.byteLength, bytes: Uint8Array.from(exported.bytes) }); },
    getCapabilities() { return deepFreeze({ providerNeutralSourceInput: true, conversionWorker: worker.kind === "worker", inlineWorkerFallback: worker.kind === "inline", cancellation: true, localPersistence: true, indexedDb: persistence.kind === "indexeddb", packageExport: true, sharedArrayBufferRequired: false, sourceCacheOptional: true }); },
    destroy() { if (destroyed) return; destroyed = true; active?.abort.abort(); active = null; if (ownsWorker) worker.destroy(); if (ownsPersistence) persistence.destroy(); listeners.clear(); snapshot = makeSnapshot(`destroyed-${sequence}`, "cancelled", snapshot.progress, snapshot.sourceId, snapshot.sourceVersionHash, snapshot.difficultyId, "service_destroyed", "Authoring service is destroyed", null); }
  };
  return Object.freeze(service);

  /** @param {number} generation */
  function isCurrent(generation) { return !destroyed && active?.generation === generation; }
  /** @param {number} generation @param {AbortSignal} signal */
  function checkCurrent(generation, signal) { if (signal.aborted || !isCurrent(generation)) throw authoringError("operation_aborted", "Conversion was cancelled"); }
  /** @param {ReturnType<typeof makeSnapshot>} next */
  function publish(next) { snapshot = next; for (const listener of [...listeners]) notify(listener); }
  /** @param {(snapshot: ReturnType<typeof makeSnapshot>) => void} listener */
  function notify(listener) { try { listener(snapshot); } catch (error) { try { options.onListenerError?.(error); } catch { /* diagnostics cannot break authoring */ } } }
  function assertOpen() { if (destroyed) throw authoringError("service_destroyed", "Authoring service is destroyed"); }
  /** @param {Readonly<Record<string, unknown>> | string} handle */
  async function requireRecord(handle) { const key = keyFor(handle); const record = await persistence.get(key); assertOpen(); if (!record) throw authoringError("package_not_found", "Authored package was not found"); return record; }
}

/** @param {string} jobId @param {"queued" | "acquiring" | "inspecting" | "converting" | "validating" | "persisting" | "complete" | "cancelled" | "failed"} state @param {number} progress @param {string | null} sourceId @param {string | null} sourceVersionHash @param {string | null} difficultyId @param {string | null} errorCodeValue @param {string | null} errorMessageValue @param {Readonly<Record<string, unknown>> | null} result */
function makeSnapshot(jobId,state,progress,sourceId,sourceVersionHash,difficultyId,errorCodeValue,errorMessageValue,result){return deepFreeze({schema:"aerobeat/content_import_job_snapshot",version:1,jobId,state,progress:bounded(progress),sourceId,sourceVersionHash,difficultyId,errorCode:errorCodeValue,errorMessage:errorMessageValue,result});}
/** @param {string} storage @param {string} key @param {string} packageId @param {string} packageHash */
function persistenceHandle(storage,key,packageId,packageHash){const [algorithm,value]=packageHash.split(":");return deepFreeze({schema:"aerobeat/persistence_handle",version:1,storage:storage==="indexeddb"?"indexeddb":"memory",namespace:authoringPersistenceNamespace,key,packageId,packageHash:{schema:"aerobeat/content_hash",version:1,algorithm,value}});}
/** @param {Readonly<Record<string, unknown>> | string} handle */
function keyFor(handle){if(typeof handle==="string"&&handle.length<=1024&&handle)return handle;if(isPlainRecord(handle)){const key=dataProperty(handle,"key");if(typeof key==="string"&&key&&key.length<=1024)return key;}throw authoringError("handle_invalid","Persistence handle is invalid");}
/** @param {unknown} value */
function collectionKey(value){if(typeof value!=="string"||!value||value.length>1024)throw authoringError("collection_invalid","Collection identity must be a bounded string");return value;}
/** @param {number} value */
function bounded(value){return Math.max(0,Math.min(1,Number.isFinite(value)?value:0));}
/** @param {string} value */
function slug(value){return value.toLowerCase().replace(/[^a-z0-9]+/gu,"-").replace(/^-+|-+$/gu,"")||"imported";}
/** @param {unknown} cause */
function errorCode(cause){if(cause&&typeof cause==="object"){const descriptor=Object.getOwnPropertyDescriptor(cause,"code");if(descriptor&&"value" in descriptor&&typeof descriptor.value==="string"&&descriptor.value.length<=128)return descriptor.value;}return"authoring_failed";}
/** @param {unknown} cause */
function errorMessage(cause){if(cause&&typeof cause==="object"){const descriptor=Object.getOwnPropertyDescriptor(cause,"message");if(descriptor&&"value" in descriptor&&typeof descriptor.value==="string"&&descriptor.value.length<=4096)return descriptor.value;}return"Content authoring failed";}
/** @param {Record<string,unknown>} packageValue @param {Record<string,unknown>} manifest @param {boolean} includeAudio @param {Readonly<Record<string,unknown>> | null} converterProfile @param {string} workerParityHash @param {string} workerSourceHash */
async function workerResultMatchesManifestFinal(packageValue,manifest,includeAudio,converterProfile,workerParityHash,workerSourceHash){
  try{
    const source=dataProperty(packageValue,"source"),selected=dataProperty(manifest,"selectedDifficulty"),song=dataProperty(packageValue,"song"),charts=dataProperty(packageValue,"charts"),trace=dataProperty(packageValue,"conversionTrace");
    if(!isPlainRecord(source)||!isPlainRecord(selected)||!isPlainRecord(song)||!Array.isArray(charts)||!isPlainRecord(trace))return false;
    const sourcePalette=verifySourceNotePalette(dataProperty(selected,"notePalette"),{infoFormat:/** @type {"v2"|"v4"} */(dataProperty(manifest,"infoFormat")),infoHash:/** @type {string} */(dataProperty(manifest,"infoHash")),difficultyHash:/** @type {string} */(dataProperty(selected,"contentHash"))});
    const expectedAuthoredPalette=await createAuthoredNotePalette(sourcePalette),expectedPaletteReference=flowPaletteReference(expectedAuthoredPalette);
    if(canonicalJson(dataProperty(packageValue,"notePalette"))!==canonicalJson(expectedAuthoredPalette)||canonicalJson(dataProperty(trace,"notePalette"))!==canonicalJson(expectedPaletteReference))return false;
    const expectedSpawnTiming=verifyBeatSaberSpawnTiming(dataProperty(selected,"spawnTiming"));
    const expected={provider:dataProperty(manifest,"sourceProvider"),sourceId:dataProperty(manifest,"sourceId"),sourceVersionHash:dataProperty(manifest,"sourceVersionHash"),difficulty:dataProperty(selected,"difficulty"),sourceInfoFormat:dataProperty(manifest,"infoFormat"),sourceInfoVersion:dataProperty(manifest,"infoVersion"),sourceInfoHash:dataProperty(manifest,"infoHash"),sourceDifficultyPath:dataProperty(selected,"path"),sourceBeatmapFormat:dataProperty(selected,"beatMapFormat"),sourceBeatmapVersion:dataProperty(selected,"beatMapVersion"),sourceDifficultyHash:dataProperty(selected,"contentHash"),sourceHash:workerSourceHash,obstacleContract:"normalized_obstacle_v2"};
    for(const [key,value] of Object.entries(expected))if(dataProperty(source,key)!==value)return false;
    if(canonicalJson(dataProperty(source,"spawnTiming"))!==canonicalJson(expectedSpawnTiming)||canonicalJson(dataProperty(trace,"spawnTiming"))!==canonicalJson(expectedSpawnTiming))return false;
    const expectedProfile=converterProfile===null?undefined:canonicalJson(converterProfile);if((converterProfile===null&&(dataProperty(source,"converterProfile")!==undefined||dataProperty(trace,"converterProfile")!==undefined))||(converterProfile!==null&&(canonicalJson(dataProperty(source,"converterProfile"))!==expectedProfile||canonicalJson(dataProperty(trace,"converterProfile"))!==expectedProfile)))return false;
    if(![2,3,4,5].includes(charts.length)||charts.length!==(Array.isArray(dataProperty(trace,"boxing"))?dataProperty(trace,"boxing").length:0)+1||charts.some((chart)=>!isPlainRecord(chart)||dataProperty(chart,"difficulty")!==dataProperty(selected,"difficulty")))return false;
    const boxing=dataProperty(trace,"boxing"),flow=dataProperty(trace,"flow");if(!Array.isArray(boxing)||![1,2,3,4].includes(boxing.length)||!Array.isArray(flow)||flow.length!==1)return false;
    for(const item of boxing)if(!isPlainRecord(item)||dataProperty(item,"sourceHash")!==workerSourceHash||dataProperty(item,"sourceInfoFormat")!==expected.sourceInfoFormat||dataProperty(item,"sourceInfoVersion")!==expected.sourceInfoVersion||dataProperty(item,"sourceInfoHash")!==expected.sourceInfoHash||dataProperty(item,"sourceDifficultyPath")!==expected.sourceDifficultyPath||dataProperty(item,"sourceBeatmapFormat")!==expected.sourceBeatmapFormat||dataProperty(item,"sourceBeatmapVersion")!==expected.sourceBeatmapVersion||dataProperty(item,"sourceDifficultyHash")!==expected.sourceDifficultyHash||canonicalJson(dataProperty(item,"spawnTiming"))!==canonicalJson(expectedSpawnTiming))return false;
    const flowItem=flow[0],flowChart=charts.find((chart)=>isPlainRecord(chart)&&dataProperty(chart,"mode")==="flow");if(!isPlainRecord(flowItem)||!isPlainRecord(flowChart)||dataProperty(flowItem,"sourceHash")!==workerSourceHash||dataProperty(flowItem,"sourceInfoFormat")!==expected.sourceInfoFormat||dataProperty(flowItem,"sourceInfoVersion")!==expected.sourceInfoVersion||dataProperty(flowItem,"sourceInfoHash")!==expected.sourceInfoHash||dataProperty(flowItem,"sourceDifficultyPath")!==expected.sourceDifficultyPath||dataProperty(flowItem,"sourceBeatmapFormat")!==expected.sourceBeatmapFormat||dataProperty(flowItem,"sourceBeatmapVersion")!==expected.sourceBeatmapVersion||dataProperty(flowItem,"sourceDifficultyHash")!==expected.sourceDifficultyHash||canonicalJson(dataProperty(flowItem,"spawnTiming"))!==canonicalJson(expectedSpawnTiming)||canonicalJson(dataProperty(flowItem,"notePalette"))!==canonicalJson(expectedPaletteReference)||canonicalJson(dataProperty(flowChart,"notePalette"))!==canonicalJson(expectedPaletteReference)||dataProperty(flowItem,"contentHash")!==dataProperty(flowChart,"contentHash"))return false;
    const audio=dataProperty(song,"audio");if(includeAudio?(!isPlainRecord(audio)||dataProperty(audio,"filePath")!==dataProperty(manifest,"audioPath")||dataProperty(audio,"contentHash")!==dataProperty(manifest,"audioContentHash")):audio!==undefined)return false;
    return await semanticParityHash(packageValue)===workerParityHash;
  }catch{return false;}
}
/** @param {unknown} value @returns {Readonly<NormalizedRequestOptions>} */
function normalizeRequestOptions(value){
  if(!isPlainRecord(value))throw authoringError("request_invalid","Authoring options must be a plain record");
  const allowed=new Set(["difficulty","sourceProvider","sourceId","sourceVersionHash","expectedAudioContentHash","expectedDifficultyContentHashes","modifiers","presentationSuggestion","converterProfile","converterSettings","cacheSourceEntries","includeAudio","limits","signal"]);
  for(const key of Reflect.ownKeys(value)){if(typeof key!=="string"||!allowed.has(key)){throw authoringError("request_invalid","Authoring options contain an unknown field");}const descriptor=Object.getOwnPropertyDescriptor(value,key);if(!descriptor||!("value" in descriptor)||!descriptor.enumerable||descriptor.value===undefined)throw authoringError("request_invalid","Authoring options must contain enumerable data properties");}
  const difficulty=dataProperty(value,"difficulty");if(typeof difficulty!=="string"||!difficulty||difficulty.length>64)throw authoringError("request_invalid","Difficulty must be a bounded string");
  /** @type {NormalizedRequestOptions} */
  const result={difficulty,modifiers:[]};
  for(const field of ["sourceProvider","sourceId","sourceVersionHash","expectedAudioContentHash"]){const entry=dataProperty(value,field);if(entry!==undefined){if(typeof entry!=="string"||entry.length>512)throw authoringError("request_invalid",`${field} must be a bounded string`);Object.assign(result,{[field]:entry});}}
  for(const field of ["cacheSourceEntries","includeAudio"]){const entry=dataProperty(value,field);if(entry!==undefined){if(typeof entry!=="boolean")throw authoringError("request_invalid",`${field} must be a boolean`);Object.assign(result,{[field]:entry});}}
  const modifiers=arrayStrings(dataProperty(value,"modifiers")??[],supportedModifiers.length,"modifiers");for(const modifier of modifiers){if(!supportedModifiers.includes(modifier))throw authoringError("request_invalid",`Unsupported modifier ${modifier}`);}result.modifiers=[...new Set(modifiers)].sort();
  for(const field of ["expectedDifficultyContentHashes","limits","presentationSuggestion","converterProfile","converterSettings"]){const entry=dataProperty(value,field);if(entry!==undefined){if(!isPlainRecord(entry))throw authoringError("request_invalid",`${field} must be a plain record`);let encoded;try{encoded=canonicalJson(entry);}catch{throw authoringError("request_invalid",`${field} must contain plain data only`);}if(new TextEncoder().encode(encoded).byteLength>64*1024)throw authoringError("request_invalid",`${field} exceeds the size limit`);Object.assign(result,{[field]:cloneData(entry)});}}
  const converterSettings=dataProperty(result,"converterSettings");
  if(converterSettings!==undefined){const allowedSettings=new Set(["guardSpacing","sameHandPunchMinGapMs","repeatedPunchSwitchChancePercent","repeatedGuardReplaceChancePercent","kneeStrikeChancePercent","uppercutOppositeLane","anyOppositeLane"]);for(const key of Reflect.ownKeys(converterSettings)){if(typeof key!=="string"||!allowedSettings.has(key))throw authoringError("request_invalid","converterSettings contains an unknown field");const descriptor=Object.getOwnPropertyDescriptor(converterSettings,key);if(!descriptor||!("value" in descriptor)||!descriptor.enumerable||(key==="guardSpacing"?(!Number.isFinite(descriptor.value)||descriptor.value<0||descriptor.value>2):key==="sameHandPunchMinGapMs"?(!Number.isInteger(descriptor.value)||descriptor.value<0||descriptor.value>2000):key==="repeatedPunchSwitchChancePercent"||key==="repeatedGuardReplaceChancePercent"||key==="kneeStrikeChancePercent"?(!Number.isInteger(descriptor.value)||descriptor.value<0||descriptor.value>100):typeof descriptor.value!=="boolean"))throw authoringError("request_invalid",`converterSettings.${key} is invalid`);}}
  const signal=dataProperty(value,"signal");if(signal!==undefined){if(typeof AbortSignal==="undefined"||!(signal instanceof AbortSignal))throw authoringError("request_invalid","signal must be an AbortSignal");Object.assign(result,{signal});}
  return Object.freeze(result);
}
/** @param {unknown} value @returns {Readonly<NormalizedRequestOptions>} */
function normalizeBatchRequestOptions(value){
  if(!isPlainRecord(value))throw authoringError("request_invalid","Batch authoring options must be a plain record");
  const allowed=new Set(["sourceProvider","sourceId","sourceVersionHash","replaceCollectionId","expectedAudioContentHash","expectedDifficultyContentHashes","modifiers","presentationSuggestion","converterProfile","converterSettings","cacheSourceEntries","includeAudio","limits","signal","musicalKnees"]);
  /** @type {Record<string, unknown>} */ const narrowed={difficulty:"Easy"};
  for(const key of Reflect.ownKeys(value)){if(typeof key!=="string"||!allowed.has(key))throw authoringError("request_invalid","Batch authoring options contain an unknown field");const descriptor=Object.getOwnPropertyDescriptor(value,key);if(!descriptor||!("value" in descriptor)||!descriptor.enumerable||descriptor.value===undefined)throw authoringError("request_invalid","Batch authoring options must contain enumerable data properties");narrowed[key]=descriptor.value;}
  const replacement=narrowed.replaceCollectionId===undefined?undefined:collectionKey(narrowed.replaceCollectionId);
  delete narrowed.replaceCollectionId;
  const musicalKnees=narrowed.musicalKnees===undefined?undefined:normalizeImportMusicalKnees(narrowed.musicalKnees);
  delete narrowed.musicalKnees;
  const normalized=normalizeRequestOptions(narrowed);
  return Object.freeze({...normalized,...(replacement===undefined?{}:{replaceCollectionId:replacement}),...(musicalKnees===undefined?{}:{musicalKnees})});
}
/** @param {Record<string, unknown>} record @param {string} key */
function dataProperty(record,key){const descriptor=Object.getOwnPropertyDescriptor(record,key);return descriptor&&"value" in descriptor&&descriptor.enumerable?descriptor.value:undefined;}
/** @param {unknown} value @param {number} maximum @param {string} field */
function arrayStrings(value,maximum,field){if(!Array.isArray(value)||Object.getPrototypeOf(value)!==Array.prototype||value.length>maximum)throw authoringError("request_invalid",`${field} must be a bounded ordinary array`);const keys=Reflect.ownKeys(value);if(keys.some((key)=>typeof key!=="string"||(key!=="length"&&(!/^(0|[1-9][0-9]*)$/u.test(key)||Number(key)>=value.length))))throw authoringError("request_invalid",`${field} contains unsupported fields`);const result=[];for(let index=0;index<value.length;index+=1){const descriptor=Object.getOwnPropertyDescriptor(value,String(index));if(!descriptor||!("value" in descriptor)||!descriptor.enumerable||typeof descriptor.value!=="string")throw authoringError("request_invalid",`${field} must contain string data properties`);result.push(descriptor.value);}return result;}
/** @param {string} code @param {string} message */
function authoringError(code,message){const error=new Error(message);error.name="AeroContentAuthoringError";Object.assign(error,{code});return error;}
