// @ts-check
// 0.1.1 (m5ix.25): the VR-controller Boxing chart (boxing_collider_vr_v1) follows every webcam
// collider rule except the event floor (200 ms instead of 250 ms) and it never carries knees.
// Stored packages without it (Flow + no-knee, Flow + no-knee + knee) still validate and reprocess.
import assert from "node:assert/strict";
import {
  canonicalJson,
  convertDifficulty,
  createAeroWebContentAuthoringService,
  createInlineAuthoringWorkerAdapter,
  deriveBeatSaberSpawnTiming,
  prefixedSha256,
  semanticParityHash,
  validateAuthoredPackage
} from "../src/index.js";

/** @typedef {{chartId:string, chartName:string, mode:string, prototype:{rulesetId:string, contentHash:string, rulesetHash:string}, beats:{start:number,type:string}[]}} TestChart */
const hash = `sha256:${"0".repeat(64)}`;
const bpm = 120;
const options = { difficulty: /** @type {const} */ ("Hard"), songToken: "vr-floor", songName: "VR Floor", bpm, noteJumpMovementSpeed: 10, noteJumpStartBeatOffset: 1, spawnTiming: deriveBeatSaberSpawnTiming(bpm, 10, 1), sourceProvider: "synthetic", sourceId: "vr-floor", sourceVersionHash: "0".repeat(40), sourceInfoFormat: /** @type {const} */ ("v2"), sourceInfoVersion: "2.1.0", sourceInfoHash: hash, sourceDifficultyPath: "Hard.dat", sourceBeatmapFormat: /** @type {const} */ ("v3"), sourceBeatmapVersion: "3.3.0", sourceDifficultyHash: hash, notePalette: null };
const ms = (/** @type {{start:number}} */ beat) => Number(beat.start) * 60000 / bpm;
const isEvent = (/** @type {{type:string}} */ beat) => /^(straight|hook|uppercut|knee)_|^guard$/u.test(String(beat.type));
const handOf = (/** @type {{type:string}} */ beat) => /_(left|right)$/u.exec(String(beat.type))?.[1];

// Dense alternating stream: one note every 210 ms (each hand every 420 ms), with guard-shaped
// single up-left/up-right middle-row notes sprinkled in and a few both-hand pairs.
/** @type {Record<string, unknown>[]} */
const colorNotes = [];
for (let index = 0; index < 120; index += 1) {
  const timeMs = 500 + index * 210; const right = index % 2 === 1;
  const guardShaped = index % 11 === 10;
  colorNotes.push({ start: timeMs * bpm / 60000, hand: right ? "right" : "left", cell: right ? 6 : 5, direction: guardShaped ? (right ? 5 : 4) : (index % 3 === 0 ? 1 : 8), sourceIndex: colorNotes.length });
  if (index % 17 === 16) colorNotes.push({ start: timeMs * bpm / 60000, hand: right ? "left" : "right", cell: right ? 5 : 6, direction: 1, sourceIndex: colorNotes.length });
}
const dense = { colorNotes, bombNotes: [], obstacles: [], sliders: [], burstSliders: [] };
const result = await convertDifficulty(dense, { ...options, converterSettings: { kneeStrikeChancePercent: 100 } });
assert.deepEqual((await validateAuthoredPackage(result.package)).issues, [], "three-collider package validates");
const charts = /** @type {TestChart[]} */ (/** @type {unknown} */ (result.package.charts));
assert.deepEqual(charts.map((chart) => chart.mode), ["boxing", "boxing", "boxing", "flow"]);
assert.deepEqual(charts.slice(0, 3).map((chart) => chart.prototype.rulesetId), ["boxing_collider_v1", "boxing_collider_knee_v1", "boxing_collider_vr_v1"]);
const [noKnee, knee, vr] = charts;
assert.equal(vr.chartId, "ab-chart-vr-floor-boxing-collider-vr-hard");
assert.equal(vr.chartName, "Vr Floor Hard Boxing - Collider VR");
assert.equal(vr.prototype.rulesetHash, await prefixedSha256(canonicalJson({ contractId: "aerobeat.boxing.prototype.v1", rulesetId: "boxing_collider_vr_v1", version: "1.0.0" })), "VR rulesetHash derives from its own rulesetId");
assert.equal(vr.prototype.contentHash, await prefixedSha256(canonicalJson({ beats: vr.beats, sourceHash: result.sourceHash, rulesetId: "boxing_collider_vr_v1" })), "VR contentHash binds beats/source/ruleset like the other collider charts");
const traces = /** @type {{chartId:string, rulesetId:string, optimizer:Record<string,unknown>}[]} */ (/** @type {unknown} */ (/** @type {Record<string,unknown>} */ (result.package.conversionTrace).boxing));
assert.deepEqual(traces.map((trace) => trace.chartId), charts.slice(0, 3).map((chart) => chart.chartId), "traces bound in no-knee, knee, VR order");
assert.deepEqual(traces.map((trace) => trace.optimizer.punchMinGapMs), [250, 250, 200]);
assert.deepEqual(traces.map((trace) => trace.optimizer.sameHandPunchMinGapMs), [400, 400, 400]);
assert.equal(Object.hasOwn(traces[2].optimizer, "kneeStrikeChancePercent"), false, "knee chance does not apply to the VR chart");
assert.equal(vr.beats.some((beat) => String(beat.type).startsWith("knee_")), false, "VR chart has no knees");
assert.ok(knee.beats.some((beat) => String(beat.type).startsWith("knee_")), "the knee chart does take the 100% knee chance");
/** @param {TestChart} chart */
const gaps = (chart) => { const starts = chart.beats.filter(isEvent).map(ms); return starts.slice(1).map((value, index) => value - starts[index]); };
assert.ok(gaps(vr).every((gap) => gap >= 200 - 0.0001), "VR consecutive events keep the 200 ms floor");
assert.ok(gaps(vr).some((gap) => gap < 250), "the VR chart actually uses spacing below the webcam floor");
for (const chart of [noKnee, knee]) assert.ok(gaps(chart).every((gap) => gap >= 250 - 0.0001), `${chart.prototype.rulesetId} keeps the 250 ms webcam floor`);
for (const chart of [noKnee, knee, vr]) for (const hand of ["left", "right"]) {
  const starts = chart.beats.filter((beat) => isEvent(beat) && !String(beat.type).startsWith("knee_") && handOf(beat) === hand).map(ms);
  assert.ok(starts.every((value, index) => index === 0 || value - starts[index - 1] >= 400 - 0.0001), `${chart.prototype.rulesetId} ${hand} same-hand punches keep 400 ms`);
}
assert.ok(vr.beats.filter(isEvent).length > noKnee.beats.filter(isEvent).length, "the 200 ms floor keeps more of a dense stream than the 250 ms floor");
const guardShare = vr.beats.filter((beat) => beat.type === "guard").length / vr.beats.filter(isEvent).length;
assert.ok(guardShare > 0 && guardShare <= 0.12 + 1e-9, "the VR chart keeps the guard rule and 12% cap");
// The same-hand setting applies to the VR chart exactly as to the webcam charts.
const slowHands = await convertDifficulty(dense, { ...options, converterSettings: { sameHandPunchMinGapMs: 1000 } });
const slowVr = /** @type {TestChart[]} */ (/** @type {unknown} */ (slowHands.package.charts))[2];
for (const hand of ["left", "right"]) {
  const starts = slowVr.beats.filter((beat) => isEvent(beat) && handOf(beat) === hand).map(ms);
  assert.ok(starts.every((value, index) => index === 0 || value - starts[index - 1] >= 1000 - 0.0001), `VR ${hand} honors sameHandPunchMinGapMs`);
}
// A tampered VR chart (knee beat, wrong identity) is rejected.
const kneeInVr = structuredClone(result.package); /** @type {any} */ (kneeInVr).charts[2].beats = structuredClone(/** @type {any} */ (kneeInVr).charts[1].beats);
assert.ok((await validateAuthoredPackage(kneeInVr)).issues.some((issue) => issue.code === "boxing_vr_variant_invalid"));

// Stored shapes without the VR chart still validate and reprocess through the service.
const mapBytes = new TextEncoder().encode(JSON.stringify({ version: "3.3.0", colorNotes: Array.from({ length: 40 }, (_, index) => ({ b: 1 + index * 0.42, x: index % 2 ? 2 : 1, y: 1, c: index % 2, d: index % 9 === 8 ? (index % 2 ? 5 : 4) : 8 })), bombNotes: [], obstacles: [], sliders: [], burstSliders: [] }));
const entries = new Map([["info.dat", new TextEncoder().encode("{}")], ["hard.dat", mapBytes], ["song.ogg", new Uint8Array([1, 2, 3, 4])]]);
const source = {
  manifest: { schemaId: "aerobeat.beatsaver-source-manifest.v2", infoFormatMajor: 2, infoFormat: "v2", infoVersion: "2.1.0", infoPath: "Info.dat", hashInputPaths: ["Hard.dat"], songName: "Stored", songSubName: "", songAuthorName: "AeroBeat", levelAuthorName: "AeroBeat", audioPath: "song.ogg", coverPath: "", bpm: 120, previewStartSeconds: 0, previewDurationSeconds: 0, difficulties: [{ characteristic: "Standard", difficulty: "Hard", difficultyRank: 5, path: "Hard.dat", beatMapFormatMajor: 3, beatMapFormat: "v3", beatMapVersion: "3.3.0", notePalette: null, noteJumpMovementSpeed: 10, noteJumpStartBeatOffset: 0 }], entries: [], archiveBytes: 0, expandedBytes: 0 },
  listEntryPaths() { return ["Info.dat", "Hard.dat", "song.ogg"]; },
  /** @param {string} path */
  readEntry(path) { return Uint8Array.from(/** @type {Uint8Array} */ (entries.get(path.toLowerCase()))); }
};
/** Worker that returns an honest conversion trimmed to its first `keep` collider charts (a stored older shape). @param {number} keep */
const trimmingWorker = (keep) => {
  const honest = createInlineAuthoringWorkerAdapter();
  return { kind: /** @type {const} */ ("inline"), async convert(/** @type {unknown} */ request, runtime = {}) {
    const output = /** @type {any} */ (structuredClone(await honest.convert(request, runtime)));
    const pkg = output.package; const dropped = new Set(pkg.charts.filter((/** @type {any} */ chart) => chart.mode === "boxing").slice(keep).map((/** @type {any} */ chart) => chart.chartId));
    pkg.charts = pkg.charts.filter((/** @type {any} */ chart) => !dropped.has(chart.chartId)); pkg.sets = pkg.sets.filter((/** @type {any} */ set) => !dropped.has(set.chartId)); pkg.conversionTrace.boxing = pkg.conversionTrace.boxing.slice(0, keep);
    output.packageHash = await prefixedSha256(canonicalJson(pkg)); output.semanticParityHash = await semanticParityHash(pkg);
    return output;
  }, destroy() { honest.destroy(); } };
};
for (const keep of [1, 2, 3]) {
  const service = createAeroWebContentAuthoringService({ worker: trimmingWorker(keep), now: () => 1 });
  const stored = await service.convertAndPersist({ source }, { difficulty: "Hard", sourceId: `stored-${keep}`, sourceVersionHash: "abc", includeAudio: true, cacheSourceEntries: true, converterSettings: { kneeStrikeChancePercent: 100 } });
  const storedCharts = /** @type {TestChart[]} */ (/** @type {unknown} */ (stored.package.charts));
  assert.equal(storedCharts.length, keep + 1, `stored ${keep}-collider package persisted`);
  assert.deepEqual((await validateAuthoredPackage(stored.package)).issues, [], `stored ${keep}-collider package validates`);
  const reprocessed = await service.reprocessBoxing(stored.handle, { guardSpacing: 0.25 });
  assert.equal(reprocessed.packageHash, `sha256:${stored.handle.packageHash.value}`, `stored ${keep}-collider package reprocesses to itself`);
  const flipped = await service.reprocessBoxing(stored.handle, { uppercutOppositeLane: true });
  const flippedCharts = /** @type {TestChart[]} */ (/** @type {unknown} */ (flipped.package.charts));
  assert.deepEqual(flippedCharts.map((chart) => chart.prototype?.rulesetId ?? chart.mode), storedCharts.map((chart) => chart.prototype?.rulesetId ?? chart.mode), `reprocess keeps the stored ${keep}-collider shape`);
  if (keep === 3) {
    const reVr = flippedCharts[2];
    const starts = reVr.beats.filter(isEvent).map(ms);
    assert.ok(starts.slice(1).every((value, index) => value - starts[index] >= 200 - 0.0001) && starts.slice(1).some((value, index) => value - starts[index] < 250), "reprocessed VR chart keeps its own 200 ms floor");
    assert.equal(reVr.beats.some((beat) => String(beat.type).startsWith("knee_")), false);
    assert.ok(flippedCharts[1].beats.some((beat) => String(beat.type).startsWith("knee_")), "stored knee chance carries over");
  }
  service.destroy();
}
console.log("VR Boxing chart: 200 ms event floor, 400 ms same hand, no knees, webcam charts at 250 ms; stored 1/2/3-collider packages validate and reprocess.");
