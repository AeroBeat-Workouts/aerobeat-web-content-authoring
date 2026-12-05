// @ts-check
// Real Worker executor + normal memory-service batch/export/cached regeneration.
// Synthetic local source/analysis only; no browser, network or audio analysis.
import assert from "node:assert/strict";
import { createAeroWebContentAuthoringService, createMemoryPersistenceAdapter, inspectAuthoredPackageExport } from "../src/index.js";
import { executeWorkerConversion } from "../src/worker-protocol.js";
import { reprocessBoxingChart } from "../src/converter.js";
import { parseBeatMapDifficulty } from "../src/beatmap.js";
import { prefixedSha256 } from "../src/canonical.js";
import { normalizeImportMusicalKnees } from "../src/import-musical-knees.js";
import { validateMusicalVariantPackageBinding } from "../src/musical-variant-annotations.js";

const encode = (value) => new TextEncoder().encode(JSON.stringify(value));
const difficultyBytes = encode({ version: "3.3.0", colorNotes: Array.from({ length: 48 }, (_, index) => ({ b: 2 + index, x: index % 2 ? 2 : 1, y: 1, c: index % 2, d: 1 })), bombNotes: [], obstacles: [], sliders: [], burstSliders: [] });
const audio = new Uint8Array([1, 2, 3, 4]);
const info = encode({});
const entries = new Map([["info.dat", info], ["hard.dat", difficultyBytes], ["expert.dat", difficultyBytes], ["song.ogg", audio]]);
const source = {
  manifest: { schemaId: "aerobeat.beatsaver-source-manifest.v2", infoFormatMajor: 2, infoFormat: "v2", infoVersion: "2.1.0", infoPath: "Info.dat", hashInputPaths: ["Hard.dat", "Expert.dat"], songName: "Transport Song", songSubName: "", songAuthorName: "AeroBeat", levelAuthorName: "AeroBeat", audioPath: "song.ogg", coverPath: "", bpm: 120, previewStartSeconds: 0, previewDurationSeconds: 0,
    difficulties: ["Hard", "Expert"].map((difficulty, index) => ({ characteristic: "Standard", difficulty, difficultyRank: index ? 7 : 5, path: `${difficulty}.dat`, beatMapFormatMajor: 3, beatMapFormat: "v3", beatMapVersion: "3.3.0", notePalette: null, noteJumpMovementSpeed: 10, noteJumpStartBeatOffset: 0 })), entries: [], archiveBytes: 0, expandedBytes: 0 },
  listEntryPaths() { return ["Info.dat", "Hard.dat", "Expert.dat", "song.ogg"]; },
  readEntry(path) { const bytes = entries.get(path.toLowerCase()); if (!bytes) throw new Error("Missing source entry"); return Uint8Array.from(bytes); }
};
const point = (seconds) => ({ sourceSeconds: seconds, chartSeconds: seconds, beat: null });
const input = normalizeImportMusicalKnees({ audioContentHash: await prefixedSha256(audio), sourceVersionHash: "a".repeat(40),
  sourceBinding: { difficulty: "Hard", sourceInfoHash: await prefixedSha256(info), sourceDifficultyHash: await prefixedSha256(difficultyBytes) },
  analysis: { schema: "bsgen.musical-analysis", schemaVersion: 1, algorithmVersion: "1.0.0", timing: { audioLeadInSeconds: 0, durationSourceSeconds: 40 },
    energy: { normalization: "relative-to-song-peak-rms", bins: Array.from({ length: 20 }, (_, index) => ({ start: point(index * 2), end: point((index + 1) * 2), rmsRelative: [0.1, 0.3, 0.9, 0.6, 0.2][index % 5], peakRelative: 1 })) }, sections: [], drops: [] },
  durations: { prepareMs: 500, holdMs: 500, descentMs: 300, recoveryMs: 500 }, lateJudgementMs: 100 });
const inputBefore = structuredClone(input);
/** @type {Record<string, unknown>[]} */
const requests = [];
const persistence = createMemoryPersistenceAdapter();
const service = createAeroWebContentAuthoringService({ persistence, worker: { kind: "inline", async convert(request, runtime) { requests.push(/** @type {Record<string, unknown>} */ (structuredClone(request))); return executeWorkerConversion(request, runtime); }, destroy() {} } });
const options = { sourceProvider: "beatsaver", sourceId: "fixture", sourceVersionHash: input.sourceVersionHash, includeAudio: true, cacheSourceEntries: true };
const plain = await service.convertAllStandardAndPersist(source, options);
assert.ok(requests.every((request) => !Object.hasOwn(/** @type {object} */ (request.options), "musicalKnees")), "absence must remain actual absence on the wire");
const plainExports = await Promise.all(plain.packages.map(async (entry) => (await service.exportPackage(entry.handle)).bytes));
const musical = await service.convertAllStandardAndPersist(source, { ...options, musicalKnees: input });
let positiveHeightChange = false;
assert.deepEqual(input, inputBefore, "service and executor must not mutate metadata");
for (let index = 0; index < musical.packages.length; index++) {
  const entry = musical.packages[index];
  const request = /** @type {Record<string, unknown> & {options: Parameters<typeof reprocessBoxingChart>[1]}} */ (requests[index + 2]);
  assert.deepEqual(request.options.musicalKnees, input, "normal service must deliver exact metadata to real Worker conversion");
  const replay = await executeWorkerConversion(structuredClone(request));
  const stored = await service.loadPackage(entry.handle);
  assert.deepEqual(stored.package, replay.package, "service persistence must retain actual Worker targets");
  const exported = await service.exportPackage(entry.handle);
  const inspected = await inspectAuthoredPackageExport(exported.bytes);
  assert.equal(inspected.packageHash, replay.packageHash);
  if (entry.difficultyId === "Hard") {
    assert.ok(stored.musicalVariants);
    validateMusicalVariantPackageBinding(stored.musicalVariants, stored.package, replay.packageHash);
    await assert.rejects(() => executeWorkerConversion({ ...request, options: { ...request.options, musicalKnees: undefined } }), "explicit undefined must be rejected, not treated as absent");
    const baseline = /** @type {{charts:{mode:string,beats:unknown[]}[],song:unknown}} */ ((await service.loadPackage(plain.packages[index].handle)).package);
    const authored = /** @type {{charts:{mode:string,beats:unknown[]}[],song:unknown}} */ (stored.package);
    positiveHeightChange = JSON.stringify(authored.charts.filter((chart) => chart.mode === "boxing").map((chart) => chart.beats)) !== JSON.stringify(baseline.charts.filter((chart) => chart.mode === "boxing").map((chart) => chart.beats));
    assert.deepEqual(authored.charts.find((chart) => chart.mode === "flow"), baseline.charts.find((chart) => chart.mode === "flow"));
    assert.deepEqual(authored.song, baseline.song);
    const settings = { guardSpacing: 0.25 };
    const regenerated = await service.reprocessBoxing(entry.handle, settings, { musicalKnees: input });
    const pkg = regenerated.package;
    const summary = parseBeatMapDifficulty(difficultyBytes, "v3");
    const expected = await Promise.all(["standard", "knee", "vr"].map((variant) => reprocessBoxingChart(summary, { ...request.options, converterSettings: settings }, /** @type {"standard"|"knee"|"vr"} */ (variant))));
    assert.deepEqual(pkg.charts.filter((chart) => chart.mode === "boxing"), expected.map((result) => result.chart), "cached normal service must match metadata-aware converter for every existing variant");
    validateMusicalVariantPackageBinding(regenerated.musicalVariants, regenerated.package, regenerated.packageHash);
    const ordinary = await service.reprocessBoxing(entry.handle, settings);
    assert.deepEqual(Object.keys(ordinary).sort(), ["package", "packageHash"]);
    assert.deepEqual((await service.exportPackage(entry.handle)).bytes, exported.bytes, "preview must not mutate persisted bytes");
  } else {
    assert.equal(stored.musicalVariants, undefined);
    assert.deepEqual(exported.bytes, plainExports[index], "other bound difficulty must remain byte-identical");
  }
  for (const bad of [{ ...input, unexpected: true }, { ...input, analysis: { ...input.analysis, algorithmVersion: "wrong" } }]) {
    await assert.rejects(() => executeWorkerConversion({ ...request, options: { ...request.options, musicalKnees: bad } }));
  }
}
const repeat = await service.convertAllStandardAndPersist(source, options);
for (let index = 0; index < repeat.packages.length; index++) assert.deepEqual((await service.exportPackage(repeat.packages[index].handle)).bytes, plainExports[index], "absent metadata remains deterministic and unchanged");
service.destroy();
assert.ok(positiveHeightChange, "bound energy must affect actual Worker Boxing placement");
console.log("Straight-height Worker/service transport, export and cached regeneration passed (local source integration; no browser/device acceptance).");
