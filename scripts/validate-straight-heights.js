// @ts-check
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { unzipSync } from "fflate";
import { convertDifficulty, deriveBeatSaberSpawnTiming, validateAuthoredPackage } from "../src/index.js";
import { readAuthoredPackageExport } from "../src/export.js";
import { parseBeatMapDifficulty } from "../src/beatmap.js";

/** @typedef {{start:number,type:string,eventId:string,spatialTarget?:{targetCell:number,acceptedSubcells:number[]}}} Beat */
/** @typedef {{mode:string,beats:Beat[]}} Chart */
const hash = `sha256:${"0".repeat(64)}`;
const options = { difficulty: /** @type {const} */ ("Hard"), songToken: "energy", songName: "Energy", bpm: 120, noteJumpMovementSpeed: 10, noteJumpStartBeatOffset: 0, spawnTiming: deriveBeatSaberSpawnTiming(120, 10, 0), sourceProvider: "synthetic", sourceId: "energy", sourceVersionHash: "0".repeat(40), sourceInfoFormat: /** @type {const} */ ("v2"), sourceInfoVersion: "2.1.0", sourceInfoHash: hash, sourceDifficultyPath: "Hard.dat", sourceBeatmapFormat: /** @type {const} */ ("v3"), sourceBeatmapVersion: "3.3.0", sourceDifficultyHash: hash, notePalette: null, audioContentHash: hash };
const point = (/** @type {number} */ seconds) => ({ sourceSeconds: seconds, chartSeconds: seconds, beat: null });
const analysis = { schema: "bsgen.musical-analysis", schemaVersion: 1, algorithmVersion: "1.0.0", timing: { audioLeadInSeconds: 0, durationSourceSeconds: 100 }, energy: { normalization: "relative-to-song-peak-rms", bins: Array.from({ length: 50 }, (_, index) => ({ start: point(index * 2), end: point(index * 2 + 2), rmsRelative: [0.1, 0.5, 0.9, 0.9, 0.5, 0.1][index % 6], peakRelative: 1 })) }, sections: [], drops: [] };
const metadata = { audioContentHash: hash, sourceVersionHash: options.sourceVersionHash, analysis, durations: { prepareMs: 500, holdMs: 500, descentMs: 300, recoveryMs: 500 }, lateJudgementMs: 100 };
const notes = Array.from({ length: 120 }, (_, index) => ({ start: 2 + index, hand: index % 2 ? "right" : "left", cell: index % 2 ? 6 : 5, direction: 1, sourceIndex: index }));
const summary = { colorNotes: notes, bombNotes: [], obstacles: [], sliders: [], burstSliders: [] };
/** @param {unknown} result @returns {Chart[]} */
function charts(result) { return /** @type {{package:{charts:Chart[]}}} */ (result).package.charts; }
/** Forbidden mixed-family edges keyed by actual event pair, globally/per hand.
 * @param {Beat[]} beats
 */
function extremeEdges(beats) {
  const punches = beats.filter((beat) => /^(straight|hook|uppercut)_(left|right)$/u.test(beat.type));
  /** @type {string[]} */ const edges = [];
  for (const [name, sequence] of /** @type {[string,Beat[]][]} */ ([["global", punches], ["left", punches.filter((beat) => beat.type.endsWith("_left"))], ["right", punches.filter((beat) => beat.type.endsWith("_right"))]])) {
    for (let index = 1; index < sequence.length; index++) {
      const a = sequence[index - 1], b = sequence[index];
      if (Math.abs(Math.floor(Number(a.spatialTarget?.targetCell) / 4) - Math.floor(Number(b.spatialTarget?.targetCell) / 4)) > 1) edges.push(`${name}:${a.eventId}->${b.eventId}`);
    }
  }
  return edges;
}
/** @param {Beat[]} beats */
function metrics(beats) {
  const rows = beats.filter((beat) => beat.type.startsWith("straight_")).map((beat) => Math.floor(Number(beat.spatialTarget?.targetCell) / 4));
  let previous = -1, run = 0, longest = 0, changes = 0;
  for (const row of rows) { if (row !== previous && previous !== -1) changes++; run = row === previous ? run + 1 : 1; longest = Math.max(longest, run); previous = row; }
  return { straights: rows.length, high: rows.filter((row) => row === 0).length, middle: rows.filter((row) => row === 1).length, low: rows.filter((row) => row === 2).length, changes, longest, extremeEdges: extremeEdges(beats).length };
}
/** @param {unknown} before @param {unknown} after */
function invariant(before, after) {
  const old = charts(before), next = charts(after);
  for (let index = 0; index < old.length; index++) {
    assert.equal(next[index].beats.length, old[index].beats.length);
    if (old[index].mode !== "boxing") { assert.deepEqual(next[index], old[index]); continue; }
    const existingEdges = new Set(extremeEdges(old[index].beats));
    assert.deepEqual(extremeEdges(next[index].beats).filter((edge) => !existingEdges.has(edge)), [], "no new global or same-hand extreme edges across ANY punch family, forward or backward");
    let previous = 1;
    /** @type {Record<string,number>} */ const hands = {};
    for (let i = 0; i < old[index].beats.length; i++) {
      const a = old[index].beats[i], b = next[index].beats[i];
      if (!a.type.startsWith("straight_")) { assert.deepEqual(b, a); continue; }
      assert.deepEqual({ ...b, spatialTarget: a.spatialTarget }, a, "only straight spatial target changes; IDs, family, hand, times and all other fields survive");
      assert.equal(Number(b.spatialTarget?.targetCell) % 4, Number(a.spatialTarget?.targetCell) % 4, "same lateral lane");
      const row = Math.floor(Number(b.spatialTarget?.targetCell) / 4), hand = b.type.endsWith("left") ? "left" : "right";
      assert.ok(row >= 0 && row <= 2 && Math.abs(row - previous) <= 1);
      assert.ok(hands[hand] === undefined || Math.abs(row - hands[hand]) <= 1);
      assert.ok(b.spatialTarget?.acceptedSubcells.every((cell) => Math.floor(cell / 16) === row), "judged subcells match authored row");
      // Existing runtime tier mapping is (1-row)*spacing; this source never extends it.
      for (const spacing of [0, 0.2, 0.4]) assert.ok(Math.abs((1 - row) * spacing) <= 0.4);
      previous = row; hands[hand] = row;
    }
  }
}
const before = await convertDifficulty(summary, options);
const after = await convertDifficulty(summary, { ...options, musicalKnees: metadata });
invariant(before, after);
assert.deepEqual(after, await convertDifficulty(summary, { ...options, musicalKnees: metadata }), "deterministic full package and trace");
assert.equal((await validateAuthoredPackage(after.package)).valid, true);
for (const chart of charts(after).filter((chart) => chart.mode === "boxing")) {
  const result = metrics(chart.beats); assert.ok(result.high && result.middle && result.low); assert.ok(result.longest <= 4); assert.ok(result.changes > 20);
}
// QA d9: fixed hook/uppercut before OR after a changed straight. The low
// first bin used to introduce a valid-package high->low jump at only500ms.
const edgeMetadata = { ...metadata, analysis: { ...analysis, timing: { audioLeadInSeconds: 0, durationSourceSeconds: 10 },
  energy: { ...analysis.energy, bins: [{ start: point(0), end: point(5), rmsRelative: 0.1, peakRelative: 1 }, { start: point(5), end: point(10), rmsRelative: 0.9, peakRelative: 1 }] } } };
for (const fixedCell of [9, 1]) {
  for (const cells of [[fixedCell, 5], [5, fixedCell], [fixedCell, 5, 5], [5, 5, fixedCell]]) {
    for (const separateHands of [false, true]) {
      const fixture = { ...summary, colorNotes: cells.map((cell, index) => ({ start: 2 + index, cell, direction: 1, sourceIndex: index,
        hand: separateHands && index === 1 ? "right" : "left" })) };
      const plain = await convertDifficulty(fixture, options);
      const placed = await convertDifficulty(fixture, { ...options, musicalKnees: edgeMetadata });
      invariant(plain, placed);
      assert.equal((await validateAuthoredPackage(placed.package)).valid, true);
      for (const chart of charts(placed).filter((chart) => chart.mode === "boxing")) assert.deepEqual(extremeEdges(chart.beats), [], "fixed mixed-family neighbors force safe middle, including separated same-hand neighbors");
    }
  }
}
// Repeated-hand, mixed families and avoidance use the same ordinary selection.
const mixed = { ...summary, colorNotes: notes.map((note, index) => ({ ...note, hand: "left", cell: index % 3 === 0 ? 1 : index % 3 === 1 ? 5 : 9 })),
  obstacles: [{ start: 30, duration: 4, sourceIndex: 0,
    sourceGeometry: { schema: "aerobeat/obstacle_source_geometry", version: 1, coordinateSpace: "beatsaber_v3_obstacle_rect", kind: "v3_rect", x: 0, y: 0, width: 2, height: 3 },
    gameplayGeometry: { schema: "aerobeat/obstacle_gameplay_geometry", version: 1, coordinateSpace: "aerobeat_top_left_grid", x: 0, y: 0, width: 2, height: 3 } }] };
invariant(await convertDifficulty(mixed, options), await convertDifficulty(mixed, { ...options, musicalKnees: metadata }));
for (const modifiers of [["no_squats"], ["no_weaves"], ["any_punch"], ["cross_body"]]) {
  const old = await convertDifficulty(summary, { ...options, modifiers });
  const next = await convertDifficulty(summary, { ...options, modifiers, musicalKnees: metadata }); invariant(old, next);
}
// Seated/One-handed are downstream composition controls, not SDK modifiers;
// the test above preserves every emitted hand and downstream input unchanged.
const flat = structuredClone(metadata); flat.analysis.energy.bins.forEach((bin) => { bin.rmsRelative = 0.5; });
const flatResult = await convertDifficulty(summary, { ...options, musicalKnees: flat });
assert.equal(metrics(charts(flatResult)[0].beats).middle, 120, "flat data honestly has no cap-driven fake intensity");
const missing = structuredClone(metadata); delete /** @type {{energy?:unknown}} */ (missing.analysis).energy;
assert.deepEqual(await convertDifficulty(summary, { ...options, musicalKnees: missing }), before, "missing energy preserves legacy package exactly");
const spectral = structuredClone(metadata);
Object.assign(spectral.analysis, { sections: [{ id: "section-0000", start: point(0), end: point(100), strength: 0.5, confidence: 0.5, reasons: ["sustained_spectral_band_change"] }] });
assert.deepEqual(await convertDifficulty(summary, { ...options, musicalKnees: spectral }), after, "spectral change alone is not high");
for (const change of ["rms", "overlap", "lead", "audio"]) {
  const bad = structuredClone(metadata);
  if (change === "rms") bad.analysis.energy.bins[0].rmsRelative = NaN;
  if (change === "overlap") bad.analysis.energy.bins[1].start = point(0);
  if (change === "lead") bad.analysis.timing.audioLeadInSeconds = 1;
  if (change === "audio") bad.audioContentHash = `sha256:${"1".repeat(64)}`;
  await assert.rejects(() => convertDifficulty(summary, { ...options, musicalKnees: bad }));
}
console.log(JSON.stringify({ synthetic: { before: metrics(charts(before)[0].beats), after: metrics(charts(after)[0].beats), flat: metrics(charts(flatResult)[0].beats) } }));

// Optional read-only genuine retained inputs: ZIP, unmodified AEROPKG1, original analysis.
// Reauthor locally; never decode/analyze audio, fetch sources or regenerate music.
if (process.argv.length > 2) {
  const [zipPath, packagePath, analysisPath] = process.argv.slice(2);
  const zip = unzipSync(new Uint8Array(await readFile(zipPath)));
  const decoded = await readAuthoredPackageExport(new Uint8Array(await readFile(packagePath)));
  const pkg = /** @type {{songName:string,song:{audio:{contentHash:string}},source:Record<string,unknown>&{difficulty:"Hard",spawnTiming:{bpm:number,noteJumpMovementSpeed:number,noteJumpStartBeatOffset:number},sourceDifficultyPath:string,sourceBeatmapFormat:"v2"}}} */ (/** @type {unknown} */ (decoded.package));
  const source = pkg.source, spawn = source.spawnTiming;
  const path = Object.keys(zip).find((entry) => entry.toLowerCase() === source.sourceDifficultyPath.toLowerCase());
  assert.ok(path, "retained archive contains exact difficulty");
  const material = parseBeatMapDifficulty(zip[path], source.sourceBeatmapFormat);
  const opts = /** @type {Parameters<typeof convertDifficulty>[1]} */ ({ ...options, ...source, bpm: spawn.bpm, noteJumpMovementSpeed: spawn.noteJumpMovementSpeed, noteJumpStartBeatOffset: spawn.noteJumpStartBeatOffset, audioContentHash: pkg.song.audio.contentHash, sourceProvider: source.provider, songName: pkg.songName });
  const original = JSON.parse(await readFile(analysisPath, "utf8"));
  const meta = { ...metadata, analysis: original, audioContentHash: opts.audioContentHash, sourceVersionHash: opts.sourceVersionHash };
  const a = await convertDifficulty(material, opts), b = await convertDifficulty(material, { ...opts, musicalKnees: meta });
  invariant(a, b); assert.equal((await validateAuthoredPackage(b.package)).valid, true);
  console.log(JSON.stringify({ retained: { zipPath, packagePath, analysisPath, charts: charts(a).filter((chart) => chart.mode === "boxing").map((chart, index) => ({ variant: index, events: chart.beats.length, before: metrics(chart.beats), after: metrics(charts(b)[index].beats) })) } }, null, 2));
}
console.log("Straight-height converter deterministic, preservation, adjacency, energy fallback and validation checks passed (source-only).");
