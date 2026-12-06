// @ts-check

import { canonicalJson, createAeroWebContentAuthoringService, createBrowserAuthoringWorkerAdapter, inspectAuthoredPackageExport } from "../../src/index.js";

const status = document.querySelector("#status");

/** @param {string} value */
function show(value) { if (status) status.textContent = value; }

const harnessWindow = /** @type {Window & typeof globalThis & {runAuthoringHarness: () => Promise<Record<string, unknown>>}} */ (/** @type {unknown} */ (window));

harnessWindow.runAuthoringHarness = async () => {
  const databaseName = "aerobeat-authoring-browser-hash-parity-v1";
  const browserWorker = createBrowserAuthoringWorkerAdapter();
  const operations = [];
  const service = createAeroWebContentAuthoringService({ useIndexedDb: true, worker: {
    kind: browserWorker.kind,
    convert(request, runtime) { operations.push(request && typeof request === "object" && "kind" in request ? request.kind : null); return browserWorker.convert(request, runtime); },
    destroy() { browserWorker.destroy(); }
  } });
  const source = syntheticSource();
  const snapshots = [];
  service.subscribe((snapshot) => { snapshots.push(snapshot.state); show(`${snapshot.state} ${Math.round(snapshot.progress * 100)}%`); });
  const authored = await service.convertAndPersist({ providerId: "synthetic", sourceHash: "browser-v1", source }, { difficulty: "Hard", sourceId: databaseName, sourceVersionHash: "browser-v1", includeAudio: true, cacheSourceEntries: true });
  const preview = await service.reprocessBoxing(authored.handle, {});
  const previewParity = canonicalJson(preview.package) === canonicalJson(authored.package) && preview.packageHash === `sha256:${authored.handle.packageHash.value}`;
  if (operations.at(-1) !== "reprocess-boxing" || !previewParity) throw new Error("Actual service/module Worker preview dispatch or byte/hash parity failed");
  const list = await service.listPackages();
  const loaded = await service.loadPackage(authored.handle);
  const audio = await service.readAsset(authored.handle, "song.ogg");
  const exported = await service.exportPackage(authored.handle);
  const inspected = await inspectAuthoredPackageExport(exported.bytes);
  await service.deletePackage(authored.handle);
  const remaining = await service.listPackages();
  const malformed = [];
  for (const format of /** @type {const} */ (["v2", "v3", "v4"])) {
    let code = "";
    try {
      await service.convertAndPersist({ providerId: "synthetic", sourceHash: `malformed-${format}`, source: malformedSource(format) }, { difficulty: "Hard", sourceId: `malformed-${format}`, sourceVersionHash: "invalid-container", includeAudio: false });
    } catch (error) { code = errorCode(error); }
    malformed.push({ format, code, state: service.getSnapshot().state, snapshotCode: service.getSnapshot().errorCode, packageCount: (await service.listPackages()).length, collectionCount: (await service.listCollections()).length });
  }
  const snapshot = service.getSnapshot();
  service.destroy(); browserWorker.destroy();
  const authoredPackage = /** @type {{charts: unknown[]}} */ (authored.package);
  const loadedPackage = /** @type {{packageId: string}} */ (loaded.package);
  return { previewParity, previewOperation: operations[1], chartCount: authoredPackage.charts.length, listCount: list.length, loadedPackageId: loadedPackage.packageId, packageHash: inspected.packageHash, audioBytes: [...audio], audioSha256: inspected.assets[0]?.sha256, exportPackageId: inspected.packageId, exportAssetCount: inspected.assets.length, remaining: remaining.length, states: snapshots, malformed, snapshotHasRawBytes: containsByteArray(snapshot) };
};

/** @param {unknown} value */
function containsByteArray(value) { if (value instanceof Uint8Array || value instanceof ArrayBuffer) return true; if (Array.isArray(value)) return value.some(containsByteArray); if (value && typeof value === "object") return Object.values(value).some(containsByteArray); return false; }

function syntheticSource() {
  return sourceForDocument("v3", { version: "3.3.0", colorNotes: [{ b: 1, x: 0, y: 2, c: 0, d: 1 }, { b: 2, x: 1, y: 1, c: 1, d: 0 }, { b: 3, x: 2, y: 0, c: 0, d: 2 }], bombNotes: [], obstacles: [{ b: 4, d: 1, x: 0, y: 0, w: 1, h: 3 }], sliders: [], burstSliders: [] });
}

/** @param {"v2" | "v3" | "v4"} format */
function malformedSource(format) {
  const field = format === "v2" ? "_obstacles" : "obstacles";
  return sourceForDocument(format, { [field]: { malformed: true }, ...(format === "v4" ? { obstaclesData: [] } : {}) });
}

/** @param {"v2"|"v3"|"v4"} beatMapFormat @param {Record<string, unknown>} map */
function sourceForDocument(beatMapFormat, map) {
  const path = "Hard.dat";
  const entries = new Map([["info.dat", new TextEncoder().encode("{}")], [path.toLowerCase(), new TextEncoder().encode(JSON.stringify(map))], ["song.ogg", new Uint8Array([4, 3, 2, 1])]]);
  return Object.freeze({
    manifest: Object.freeze({ schemaId: "aerobeat.beatsaver-source-manifest.v2",infoFormatMajor:beatMapFormat==="v4"?4:2,infoFormat:beatMapFormat==="v4"?"v4":"v2",infoVersion:beatMapFormat==="v4"?"4.0.0":"2.1.0", infoPath: "Info.dat",hashInputPaths:Object.freeze([path]), songName: "Browser Synthetic",songSubName:"", songAuthorName: "AeroBeat", levelAuthorName: "AeroBeat", audioPath: "song.ogg",coverPath:"", bpm: 120,previewStartSeconds:0,previewDurationSeconds:0, difficulties: Object.freeze([{ characteristic: "Standard", difficulty: "Hard",difficultyRank:5, path,beatMapFormatMajor:Number(beatMapFormat.slice(1)),beatMapFormat,beatMapVersion:beatMapFormat==="v2"?"2.6.0":beatMapFormat==="v3"?"3.3.0":"4.0.0",notePalette:null,noteJumpMovementSpeed:10,noteJumpStartBeatOffset:0 }]), entries: Object.freeze([]),archiveBytes:0,expandedBytes:0 }),
    listEntryPaths() { return Object.freeze(["Info.dat", path, "song.ogg"]); },
    readEntry(entryPath) { const value = entries.get(entryPath.toLowerCase()); if (!value) throw new Error("missing"); return Uint8Array.from(value); }
  });
}

/** @param {unknown} error */
function errorCode(error) { return error && typeof error === "object" && "code" in error && typeof error.code === "string" ? error.code : ""; }

show("ready");
