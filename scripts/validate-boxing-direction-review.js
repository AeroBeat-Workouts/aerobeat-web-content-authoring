// @ts-check
// Private reconstructed comparison; exercise the real converter and validator, not a simulator.
import assert from "node:assert/strict";
import { canonicalJson, convertDifficulty, deriveBeatSaberSpawnTiming, reprocessBoxingChart, validateAuthoredPackage } from "../src/index.js";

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
console.log("Direction review: all 9 directions / source row0,1,2; default/Flow/webcam identity; private IDs; unchanged timing floors and emit/drop source metadata PASS");
