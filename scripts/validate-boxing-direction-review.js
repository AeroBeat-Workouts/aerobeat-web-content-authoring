// @ts-check
// Private reconstructed comparison; exercise the real converter and validator, not a simulator.
import assert from "node:assert/strict";
import { canonicalJson, convertDifficulty, createAeroWebContentAuthoringService, createInlineAuthoringWorkerAdapter, deriveBeatSaberSpawnTiming, reprocessBoxingChart, validateAuthoredPackage } from "../src/index.js";

const hash = `sha256:${"0".repeat(64)}`;
const bpm = 120;
const options = { difficulty: /** @type {const} */ ("Expert"), songToken: "direction-review", songName: "Direction Review", bpm, noteJumpMovementSpeed: 10, noteJumpStartBeatOffset: 1, spawnTiming: deriveBeatSaberSpawnTiming(bpm, 10, 1), sourceProvider: "synthetic", sourceId: "direction-review", sourceVersionHash: "0".repeat(40), sourceInfoFormat: /** @type {const} */ ("v2"), sourceInfoVersion: "2.1.0", sourceInfoHash: hash, sourceDifficultyPath: "Expert.dat", sourceBeatmapFormat: /** @type {const} */ ("v3"), sourceBeatmapVersion: "3.3.0", sourceDifficultyHash: hash, notePalette: null };
// All 9 directions at every original bottom-left row. Wide spacing isolates family selection.
const colorNotes = Array.from({ length: 27 }, (_, index) => {
  const y = Math.floor(index / 9), direction = index % 9, x = index % 2 ? 2 : 1;
  return { sourceIndex: index, start: 2 + index * 2, x, y, cell: y * 4 + x, color: index % 2, hand: index % 2 ? "right" : "left", direction, angleOffset: 0, hasAngleOffset: false };
});
const source = { colorNotes, bombNotes: [], obstacles: [], sliders: [], burstSliders: [] };
const original = canonicalJson(source);
const row = await convertDifficulty(source, options);
const explicitDefault = await convertDifficulty(source, { ...options, reviewBoxingDirectionFamilies: false });
assert.equal(canonicalJson(explicitDefault), canonicalJson(row), "explicit false is byte-identical to shipping omission");
const direction = await convertDifficulty(source, { ...options, reviewBoxingDirectionFamilies: true });
const directVr = await reprocessBoxingChart(source, { ...options, reviewBoxingDirectionFamilies: true }, "vr");
assert.equal(canonicalJson(directVr.chart), canonicalJson(direction.charts[2]), "direct VR reprocess seam matches full conversion");
assert.equal(canonicalJson(directVr.trace), canonicalJson(direction.traces[2]));
assert.equal(canonicalJson(source), original, "source rows/cells/directions/times remain untouched");
assert.equal(direction.sourceHash, row.sourceHash);
assert.notEqual(direction.package.packageId, row.package.packageId);
assert.notEqual(direction.packageHash, row.packageHash);
for (const index of [0, 1, 3]) assert.equal(canonicalJson(direction.charts[index]), canonicalJson(row.charts[index]), "webcam and Flow charts remain byte-identical");
for (const index of [0, 1]) assert.equal(canonicalJson(direction.traces[index]), canonicalJson(row.traces[index]));
assert.equal(canonicalJson(direction.flowTrace), canonicalJson(row.flowTrace));
assert.notEqual(direction.charts[2].chartId, row.charts[2].chartId);
assert.match(String(direction.charts[2].chartId), /-review-direction-boxing-collider-vr-expert$/u);
assert.deepEqual((await validateAuthoredPackage(direction.package)).issues, [], "private review output still passes existing package floors");
assert.deepEqual(direction.traces[2].optimizer, row.traces[2].optimizer, "all density/recovery settings remain unchanged");
/** @type {Record<string, unknown>[]} */
const events = /** @type {Record<string, unknown>[]} */ (direction.traces[2].events);
const punches = events.filter((event) => event.action === "emit" && event.kind === "punch");
assert.ok(punches.length >= 20, "family cases actually emitted");
assert.deepEqual([...new Set(punches.map((event) => event.sourceDirection))].sort(), [0, 1, 2, 3, 4, 5, 6, 7, 8], "every direction is tested as an emitted punch");
for (const event of punches) {
  const notes = /** @type {typeof colorNotes} */ (event.sourceNotes);
  const note = notes[0];
  assert.deepEqual(note, colorNotes[note.sourceIndex], "exact original row/cell/direction metadata is retained");
  assert.equal(event.start, note.start, "note time is not shifted");
  assert.equal(event.sourceDirection, note.direction);
  assert.equal(event.family, note.direction === 0 ? "uppercut" : note.direction === 2 || note.direction === 3 ? "hook" : "straight");
}
for (const sourceRow of [0, 1, 2]) assert.ok(punches.some((event) => /** @type {typeof colorNotes} */ (event.sourceNotes)[0].y === sourceRow), `source row${sourceRow} covered`);
const rowPunches = /** @type {Record<string, unknown>[]} */ (row.traces[2].events).filter((event) => event.action === "emit" && event.kind === "punch");
for (const event of rowPunches) {
  const note = colorNotes.find((entry) => entry.start === event.start);
  assert.ok(note);
  assert.equal(event.family, note.y === 2 ? "uppercut" : note.y === 1 ? "straight" : "hook", "shipping source-row mapping unchanged");
}
// Deliberately too-dense notes: existing floors drop candidates, never retime them.
const dense = { ...source, colorNotes: colorNotes.map((note, index) => ({ ...note, start: 2 + index * 0.125 })) };
const denseResult = await convertDifficulty(dense, { ...options, reviewBoxingDirectionFamilies: true });
const denseEvents = /** @type {Record<string, unknown>[]} */ (denseResult.traces[2].events);
assert.ok(denseEvents.some((event) => event.action === "drop" && event.reason === "event_min_gap"));
for (const event of denseEvents) {
  const notes = /** @type {typeof colorNotes} */ (event.sourceNotes);
  assert.ok(notes.length > 0, "dropped notes retain source metadata too");
  assert.equal(event.start, notes[0].start);
}
assert.deepEqual((await validateAuthoredPackage(denseResult.package)).issues, []);
// Existing product import seam: service → actual inline Worker → validator → persistence.
// No alternate conversion/export path, and the cached selection preview must retain review IDs.
const mapBytes = new TextEncoder().encode(JSON.stringify({ version: "3.3.0", colorNotes: colorNotes.map((note) => ({ b: note.start, x: note.x, y: note.y, c: note.color, d: note.direction })), bombNotes: [], obstacles: [], sliders: [], burstSliders: [] }));
const audioBytes = new Uint8Array([1, 2, 3, 4]);
const entries = new Map([["info.dat", new TextEncoder().encode("{}")], ["expert.dat", mapBytes], ["song.ogg", audioBytes]]);
const bundle = {
  manifest: { schemaId: "aerobeat.beatsaver-source-manifest.v2", infoFormatMajor: 2, infoFormat: "v2", infoVersion: "2.1.0", infoPath: "Info.dat", hashInputPaths: ["Expert.dat"], songName: "Direction Review", songSubName: "", songAuthorName: "AeroBeat", levelAuthorName: "AeroBeat", audioPath: "song.ogg", coverPath: "", bpm, previewStartSeconds: 0, previewDurationSeconds: 0, difficulties: [{ characteristic: "Standard", difficulty: "Expert", difficultyRank: 7, path: "Expert.dat", beatMapFormatMajor: 3, beatMapFormat: "v3", beatMapVersion: "3.3.0", notePalette: null, noteJumpMovementSpeed: 10, noteJumpStartBeatOffset: 1 }], entries: [], archiveBytes: 0, expandedBytes: 0 },
  listEntryPaths() { return ["Info.dat", "Expert.dat", "song.ogg"]; },
  /** @param {string} path */
  readEntry(path) { return Uint8Array.from(/** @type {Uint8Array} */ (entries.get(path.toLowerCase()))); }
};
const honest = createInlineAuthoringWorkerAdapter();
/** @type {Record<string, unknown>[]} */ const requests = [];
const service = createAeroWebContentAuthoringService({ now: () => 1, worker: { kind: "inline", async convert(request, runtime) { requests.push(structuredClone(/** @type {Record<string, unknown>} */ (request))); return honest.convert(request, runtime); }, destroy() { honest.destroy(); } } });
const importOptions = { sourceProvider: "synthetic", sourceId: "304ea-fixture", sourceVersionHash: "0".repeat(40), includeAudio: true, cacheSourceEntries: true };
const storedRow = await service.convertAllStandardAndPersist(bundle, importOptions);
const storedFalse = await service.convertAllStandardAndPersist(bundle, { ...importOptions, reviewBoxingDirectionFamilies: false });
assert.equal(canonicalJson(storedFalse), canonicalJson(storedRow), "service false preserves default collection/handles");
const storedReview = await service.convertAllStandardAndPersist(bundle, { ...importOptions, reviewBoxingDirectionFamilies: true });
assert.notEqual(storedReview.collection.collectionId, storedRow.collection.collectionId, "normal batch collection identity separates review from row");
assert.notEqual(storedReview.defaultPackage.packageId, storedRow.defaultPackage.packageId);
const loadedReview = await service.loadPackage(storedReview.defaultPackage.handle);
const loadedRow = await service.loadPackage(storedRow.defaultPackage.handle);
const loadedCharts = /** @type {Record<string, unknown>[]} */ (loadedReview.package.charts);
const rowCharts = /** @type {Record<string, unknown>[]} */ (loadedRow.package.charts);
for (const index of [0, 1, 3]) assert.equal(canonicalJson(loadedCharts[index]), canonicalJson(rowCharts[index]));
assert.match(String(loadedCharts[2].chartId), /-review-direction-boxing-collider-vr-expert$/u);
assert.deepEqual(await service.readAsset(storedReview.defaultPackage.handle, "song.ogg"), audioBytes, "existing shared audio path is preserved");
const preview = await service.reprocessBoxing(storedReview.defaultPackage.handle, { guardSpacing: 0.25 });
assert.equal(canonicalJson(preview.package), canonicalJson(loadedReview.package), "ordinary cached selection preview retains direction family and exact identity");
const singleReview = await service.convertAndPersist(bundle, { ...importOptions, difficulty: "Expert", reviewBoxingDirectionFamilies: true });
assert.equal(canonicalJson(singleReview.package), canonicalJson(loadedReview.package), "single import and normal batch import use identical opted-in conversion");
await assert.rejects(() => service.convertAllStandardAndPersist(bundle, { ...importOptions, reviewBoxingDirectionFamilies: /** @type {boolean} */ (/** @type {unknown} */ ("yes")) }), /boolean/u);
const invalidWorkerRequest = structuredClone(requests.find((request) => /** @type {Record<string, unknown>} */ (request.options).reviewBoxingDirectionFamilies === true));
assert.ok(invalidWorkerRequest);
/** @type {Record<string, unknown>} */ (invalidWorkerRequest.options).reviewBoxingDirectionFamilies = "yes";
await assert.rejects(() => honest.convert(invalidWorkerRequest), /boolean/u);
service.destroy();
console.log("Direction review: nine directions/three source rows; unchanged defaults/Flow/webcam/floors; source metadata; existing single/batch import→Worker→persistence/audio and cached preview PASS");
