// @ts-check
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { canonicalJson, createAeroWebContentAuthoringService, createBrowserAuthoringWorkerAdapter, createInlineAuthoringWorkerAdapter, createMemoryPersistenceAdapter, prefixedSha256, prototypeReachConverterProfile } from "../src/index.js";
import { validateAuthoredPackage, validateBoxingPreviewPackage } from "../src/validator.js";

// Five-minute full chart, not a two-note identity oracle. All three stored shapes,
// a stored profile, repeat/knee choices, changed lanes and explicit zeros use it.
const bytes = new TextEncoder().encode(JSON.stringify({ version: "3.3.0", colorNotes: Array.from({ length: 1200 }, (_, index) => ({ b: 1 + index * 0.5, x: index % 2 ? 2 : 1, y: index % 3, c: index % 2, d: index % 17 === 16 ? 4 : 8 })), bombNotes: [], obstacles: [], sliders: [], burstSliders: [] }));
const entries = new Map([["info.dat", new TextEncoder().encode("{}")], ["hard.dat", bytes], ["song.ogg", new Uint8Array([1, 2, 3, 4])]]);
const source = {
  manifest: { schemaId: "aerobeat.beatsaver-source-manifest.v2", infoFormatMajor: 2, infoFormat: "v2", infoVersion: "2.1.0", infoPath: "Info.dat", hashInputPaths: ["Hard.dat"], songName: "Whole Song Worker Parity", songSubName: "", songAuthorName: "AeroBeat", levelAuthorName: "AeroBeat", audioPath: "song.ogg", coverPath: "", bpm: 120, previewStartSeconds: 0, previewDurationSeconds: 0, difficulties: [{ characteristic: "Standard", difficulty: "Hard", difficultyRank: 5, path: "Hard.dat", beatMapFormatMajor: 3, beatMapFormat: "v3", beatMapVersion: "3.3.0", notePalette: null, noteJumpMovementSpeed: 10, noteJumpStartBeatOffset: 0 }], entries: [], archiveBytes: 0, expandedBytes: 0 },
  listEntryPaths() { return ["Info.dat", "Hard.dat", "song.ogg"]; },
  readEntry(path) { return Uint8Array.from(entries.get(path.toLowerCase())); }
};
const honest = createInlineAuthoringWorkerAdapter();
let getterReads = 0;
const accessorRequest = Object.defineProperty({}, "kind", { enumerable: true, get() { getterReads++; return "reprocess-boxing"; } });
const browserAdapter = createBrowserAuthoringWorkerAdapter({ workerFactory() { throw new Error("invalid requests must not create a Worker"); } });
await assert.rejects(() => honest.convert(accessorRequest), { code: "worker_request_invalid" });
await assert.rejects(() => browserAdapter.convert(accessorRequest), { code: "worker_request_invalid" });
assert.equal(getterReads, 0, "operation dispatch must not invoke accessor hooks before strict narrowing");
browserAdapter.destroy();
const operations = [];
const persistence = createMemoryPersistenceAdapter();
const service = createAeroWebContentAuthoringService({ persistence, worker: {
  kind: honest.kind, convert(request, runtime) { operations.push(request && typeof request === "object" && "kind" in request ? request.kind : null); return honest.convert(request, runtime); }, destroy() { honest.destroy(); }
} });
const imported = await service.convertAndPersist({ source }, { difficulty: "Hard", sourceId: "whole-song", sourceVersionHash: "abc", cacheSourceEntries: true, converterProfile: prototypeReachConverterProfile, converterSettings: { repeatedPunchSwitchChancePercent: 100, repeatedGuardReplaceChancePercent: 50, kneeStrikeChancePercent: 100 } });
const stored = await persistence.get(imported.handle.key);
assert.ok(stored);
const basePath = process.env.AEROBEAT_REPROCESS_BASE;
const baseModule = basePath ? await import(pathToFileURL(`${basePath}/src/service.js`).href) : null;
let parityCases = 0;
for (const keep of [1, 2, 3]) {
  // Test-only trimming models already-stored historical package shapes.
  const pkg = structuredClone(stored.package);
  const charts = /** @type {{mode:string,chartId:string}[]} */ (pkg.charts);
  const dropped = new Set(charts.filter((chart) => chart.mode === "boxing").slice(keep).map((chart) => chart.chartId));
  pkg.charts = charts.filter((chart) => !dropped.has(chart.chartId));
  pkg.sets = /** @type {{chartId:string}[]} */ (pkg.sets).filter((set) => !dropped.has(set.chartId));
  const trace = /** @type {{boxing:unknown[]}} */ (pkg.conversionTrace);
  trace.boxing = trace.boxing.slice(0, keep);
  const key = `whole-song-${keep}`;
  const packageHash = await prefixedSha256(canonicalJson(pkg));
  await persistence.put({ ...stored, key, package: pkg, packageHash });
  assert.deepEqual(await validateBoxingPreviewPackage(pkg), await validateAuthoredPackage(pkg), "cooperative preview retains strict validation/hash results");
  const baseline = baseModule?.createAeroWebContentAuthoringService({ persistence });
  for (const settings of [{ guardSpacing: 0.25 }, { guardSpacing: 0.5, uppercutOppositeLane: true, anyOppositeLane: false }, { repeatedPunchSwitchChancePercent: 0, repeatedGuardReplaceChancePercent: 0, kneeStrikeChancePercent: 0 }]) {
    const result = await service.reprocessBoxing(key, settings);
    assert.equal(operations.at(-1), "reprocess-boxing", "actual public service must dispatch the operation, not regenerate on Window");
    assert.equal(/** @type {unknown[]} */ (result.package.charts).length, keep + 1, "no unsolicited variants");
    if (baseline) {
      const before = await baseline.reprocessBoxing(key, settings);
      assert.equal(canonicalJson(result.package), canonicalJson(before.package), "base and fixed full package bytes, charts, traces and options must match");
      assert.equal(result.packageHash, before.packageHash);
      parityCases++;
    }
    assert.equal(canonicalJson((await persistence.get(key)).package), canonicalJson(pkg), "preview is never persisted");
  }
  baseline?.destroy();
}
const before = operations.length;
await assert.rejects(() => service.reprocessBoxing(imported.handle, { unknownSetting: true }), { code: "request_invalid" });
assert.equal(operations.length, before, "invalid settings must not dispatch");
const missingKey = "whole-song-no-cache";
await persistence.put({ ...stored, key: missingKey, sourceCache: [] });
await assert.rejects(() => service.reprocessBoxing(missingKey, {}), { code: "source_cache_unavailable" });
const corruptKey = "whole-song-corrupt-source";
await persistence.put({ ...stored, key: corruptKey, sourceCache: stored.sourceCache.map((entry) => entry.path === "hard.dat" ? { ...entry, bytes: new Uint8Array([0]) } : entry) });
await assert.rejects(() => service.reprocessBoxing(corruptKey, {}), { code: "source_hash_mismatch" });
service.destroy(); honest.destroy(); persistence.destroy();
console.log(JSON.stringify({ serviceDispatch: "PASS", storedShapes: [1, 2, 3], chartDurationSeconds: 300, strictPreviewParity: "PASS", baseParityCases: parityCases, evidence: "source-only" }));
