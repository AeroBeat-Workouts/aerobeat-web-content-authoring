// @ts-check
import assert from "node:assert/strict";
import { convertDifficulty, deriveBeatSaberSpawnTiming, validateAuthoredPackage } from "../src/index.js";

const hash = `sha256:${"0".repeat(64)}`;
const options = { difficulty: /** @type {const} */ ("Hard"), songToken: "knee", songName: "Knee", bpm: 120, noteJumpMovementSpeed: 10, noteJumpStartBeatOffset: 1, spawnTiming: deriveBeatSaberSpawnTiming(120, 10, 1), sourceProvider: "synthetic", sourceId: "knee", sourceVersionHash: "0".repeat(40), sourceInfoFormat: /** @type {const} */ ("v2"), sourceInfoVersion: "2.1.0", sourceInfoHash: hash, sourceDifficultyPath: "Hard.dat", sourceBeatmapFormat: /** @type {const} */ ("v3"), sourceBeatmapVersion: "3.3.0", sourceDifficultyHash: hash, notePalette: null };
// 0.1.1 m5ix.23: a guard is one up-left/up-right note on the bottom/middle row and guards are capped at 12%
// of emitted events, so each of 16 blocks is eight alternating straights followed by one guard note
// (direction 4 left on source cell 5, direction 5 right on source cell 6). Guard notes are never consecutive
// candidates, so B (repeated-guard replacement) leaves all 16 alone.
/** @type {{start:number,hand:string,cell:number,direction:number,sourceIndex:number}[]} */
const colorNotes = [];
for (let block = 0; block < 16; block += 1) {
  for (let index = 0; index < 8; index += 1) colorNotes.push({ start: 1 + block * 9 + index, hand: index % 2 ? "right" : "left", cell: index % 2 ? 6 : 5, direction: 8, sourceIndex: colorNotes.length });
  const left = block % 2 === 0;
  colorNotes.push({ start: 9 + block * 9, hand: left ? "left" : "right", cell: left ? 5 : 6, direction: left ? 4 : 5, sourceIndex: colorNotes.length });
}
const source = { colorNotes, bombNotes: [], obstacles: [], sliders: [], burstSliders: [] };
/** @param {number} chance @param {number} [guardChance] @param {typeof source} [input] */
const convert = (chance, guardChance = 0, input = source) => convertDifficulty(input, { ...options, converterSettings: { kneeStrikeChancePercent: chance, repeatedGuardReplaceChancePercent: guardChance, sameHandPunchMinGapMs: 1000 } });
/** @typedef {{mode:string, chartId:string, prototype:{rulesetId:string}, beats:{type:string,eventId:string,sourceEventIds:string[],spatialTarget:{targetCell:number,acceptedSubcells:number[]}}[]}} TestChart */
/** @param {Awaited<ReturnType<typeof convert>>} result */
const variants = (result) => /** @type {TestChart[]} */ (/** @type {unknown} */ (result.package.charts)).filter((chart) => chart.mode === "boxing");
/** @param {Awaited<ReturnType<typeof convert>>} result */
const trace = (result) => /** @type {{boxing:{chartId:string,events:{eventId:string,kind:string,action:string,reason?:string,start:number,sourceEventIds:string[]}[]}[]}} */ (/** @type {unknown} */ (result.package.conversionTrace));
/** @param {Awaited<ReturnType<typeof convert>>} result */
const flow = (result) => /** @type {TestChart[]} */ (/** @type {unknown} */ (result.package.charts)).find((chart) => chart.mode === "flow");
/** @param {Awaited<ReturnType<typeof convert>>} result */
const sets = (result) => /** @type {unknown[]} */ (/** @type {unknown} */ (result.package.sets));
const zero = await convert(0);
const hundred = await convert(100);
const middle = await convert(50);
for (const result of [zero, hundred, middle]) {
  const validation = await validateAuthoredPackage(result.package);
  assert.deepEqual(validation.issues, [], "dual chart package validates");
  // 0.1.1 m5ix.25: VR Boxing chart added (third collider; never carries knees).
  assert.equal(variants(result).length, 3);
  assert.equal(trace(result).boxing.length, 3);
  assert.notEqual(variants(result)[0].chartId, variants(result)[1].chartId);
  assert.equal(variants(result)[0].prototype.rulesetId, "boxing_collider_v1");
  assert.equal(variants(result)[1].prototype.rulesetId, "boxing_collider_knee_v1");
  assert.equal(variants(result)[2].prototype.rulesetId, "boxing_collider_vr_v1");
  assert.equal(variants(result)[2].beats.some((beat) => String(beat.type).startsWith("knee_")), false, "VR chart has no knees regardless of knee chance");
  assert.equal(sets(result).length, 4);
  assert.deepEqual(trace(result).boxing.map((trace) => trace.chartId), variants(result).map((chart) => chart.chartId));
  assert.equal(variants(result)[0].beats.filter((beat) => beat.type === "guard").length, 16);
  assert.equal(variants(result)[0].beats.some((beat) => String(beat.type).startsWith("knee_")), false);
  assert.deepEqual(flow(result), flow(zero), "Flow independent of knee chance");
}
assert.deepEqual(variants(zero)[0], variants(hundred)[0], "no-knee chart does not depend on knee chance");
assert.deepEqual(variants(zero)[1].beats, variants(zero)[0].beats, "0% knee variant authors exactly the no-knee beats");
const kneeBeats = (result) => variants(result)[1].beats.filter((beat) => String(beat.type).startsWith("knee_"));
assert.equal(kneeBeats(zero).length, 0);
assert.equal(kneeBeats(hundred).length, 16);
assert.equal(variants(hundred)[1].beats.filter((beat) => beat.type === "guard").length, 0);
assert.ok(kneeBeats(middle).length > 0 && kneeBeats(middle).length < 16);
assert.equal((await convert(50)).packageHash, middle.packageHash, "intermediate seed is stable");
for (const [index, beat] of kneeBeats(hundred).entries()) {
  const hand = index % 2 === 0 ? "left" : "right";
  assert.equal(beat.type, `knee_${hand}`);
  assert.equal(beat.spatialTarget.targetCell, hand === "left" ? 9 : 10);
  assert.equal(beat.sourceEventIds.length, 1, "one knee per single-note source guard");
  assert.ok(beat.spatialTarget.acceptedSubcells.length > 0);
  const event = trace(hundred).boxing[1].events.find((item) => item.eventId === beat.eventId);
  assert.equal(event?.kind, "knee");
  assert.deepEqual(event?.sourceEventIds, beat.sourceEventIds);
}
// B ordering: four consecutive guard candidates after eight lead-in punches. B (100%) replaces every
// repeated guard with a punch first, so only the first guard of the run remains for the knee pass.
const bSource = { ...source, colorNotes: [
  ...Array.from({ length: 8 }, (_, index) => ({ start: 1 + index, hand: index % 2 ? "right" : "left", cell: index % 2 ? 6 : 5, direction: 8 })),
  ...[10, 12, 14, 16].map((start, index) => ({ start, hand: index % 2 ? "right" : "left", cell: index % 2 ? 6 : 5, direction: index % 2 ? 5 : 4 }))
].map((note, sourceIndex) => ({ ...note, sourceIndex })) };
const afterB = await convert(100, 100, bSource);
assert.deepEqual((await validateAuthoredPackage(afterB.package)).issues, []);
assert.equal(kneeBeats(afterB).length, 1, "B replaces later guards first, leaving only the initial guard eligible for knee");
assert.deepEqual(kneeBeats(afterB)[0].sourceEventIds, ["note-008"]);
assert.equal(variants(afterB)[0].beats.filter((beat) => beat.type === "guard").length, 1);
assert.equal(variants(afterB)[1].beats.filter((beat) => beat.type === "guard").length, 0);
assert.equal(variants(afterB)[1].beats.filter((beat) => /^(straight|hook|uppercut)_/.test(String(beat.type))).length, variants(afterB)[0].beats.filter((beat) => /^(straight|hook|uppercut)_/.test(String(beat.type))).length);
assert.equal(trace(afterB).boxing[1].events.filter((event) => /** @type {Record<string,unknown>} */ (event).repetition && /** @type {{kind?:string}} */ (/** @type {Record<string,unknown>} */ (event).repetition).kind === "repeated_guard_replaced" && event.action === "emit").length, 3);
// Knee obstacle drop: a short bottom-row obstacle over the second guard drops that knee, and the next
// emitted knee takes the leg the dropped one would have used (legs alternate on emitted knees only).
const geometry = { x: 0, y: 2, width: 4, height: 1 };
const obstacleSource = { ...source, obstacles: [{ start: 18, duration: 0.5, sourceGeometry: { schema: "aerobeat/obstacle_source_geometry", version: 1, coordinateSpace: "beatsaber_v2_legacy_obstacle", kind: "v2_type_0", ...geometry }, gameplayGeometry: { schema: "aerobeat/obstacle_gameplay_geometry", version: 1, coordinateSpace: "aerobeat_top_left_grid", ...geometry } }] };
const obstacleKnee = await convert(100, 0, obstacleSource);
assert.deepEqual((await validateAuthoredPackage(obstacleKnee.package)).issues, []);
assert.deepEqual(trace(obstacleKnee).boxing[1].events.filter((event) => event.action === "drop").map((event) => [event.reason, event.start]), [["knee_obstacle_window_active", 18]]);
assert.equal(kneeBeats(obstacleKnee).length, 15);
assert.deepEqual(kneeBeats(obstacleKnee).slice(0, 3).map((beat) => [beat.type, beat.sourceEventIds[0]]), [["knee_left", "note-008"], ["knee_right", "note-026"], ["knee_left", "note-035"]]);
for (const [index, beat] of kneeBeats(obstacleKnee).entries()) assert.equal(beat.type, index % 2 === 0 ? "knee_left" : "knee_right");
console.log("Knee/no-knee variants validate; 0/50/100 seeded guards, 0% identity, alternation, lineage, B ordering, obstacle drop and Flow passed.");
