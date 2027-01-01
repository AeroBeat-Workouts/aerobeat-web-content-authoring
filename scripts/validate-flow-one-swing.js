// @ts-check
// 0qayo: generated Flow keeps one swing per hand per start. Fixtures are the authored geometry from
// 4e22's t40nt.2 sample (beat, hand, [cell, direction]), not full songs.

import assert from "node:assert/strict";
import { convertDifficulty, deriveBeatSaberSpawnTiming, parseBeatMapDifficulty } from "../src/index.js";

const options = {
  difficulty: /** @type {const} */ ("Expert"),
  songToken: "flow-one-swing",
  songName: "Flow One Swing",
  bpm: 120,
  noteJumpMovementSpeed: 10, noteJumpStartBeatOffset: 1, spawnTiming: deriveBeatSaberSpawnTiming(120, 10, 1),
  sourceProvider: "synthetic", sourceId: "flow-one-swing", sourceVersionHash: "0".repeat(40),
  sourceInfoFormat: /** @type {const} */ ("v2"), sourceInfoVersion: "2.1.0", sourceInfoHash: `sha256:${"0".repeat(64)}`,
  sourceDifficultyPath: "Expert.dat", sourceBeatmapFormat: /** @type {const} */ ("v3"),
  sourceBeatmapVersion: "3.3.0", sourceDifficultyHash: `sha256:${"0".repeat(64)}`, notePalette: null,
};
/** Top-left cell (row 0 = top) to a v3 note. color 0 = left, 1 = right. */
const note = (/** @type {number} */ b, /** @type {number} */ cell, /** @type {number} */ c, /** @type {number} */ d) => ({ b, x: cell % 4, y: 2 - Math.floor(cell / 4), c, d, a: 0 });
/** @param {object[]} colorNotes @param {object} [links] @param {boolean} [generated] */
async function convert(colorNotes, links = {}, generated = true) {
  const summary = parseBeatMapDifficulty(JSON.stringify({ version: "3.3.0", colorNotes, bombNotes: [], obstacles: [], ...links }), "v3");
  const pkg = await convertDifficulty(summary, options, () => undefined, generated);
  const flow = /** @type {{beats:Record<string,unknown>[]}} */ (pkg.charts.find((chart) => chart.mode === "flow"));
  const trace = /** @type {{events:{result:Record<string,unknown>}[]}} */ (pkg.flowTrace).events;
  return { notes: flow.beats.filter((beat) => beat.type === "note"), trace };
}
/** @param {Record<string,unknown>[]} notes @param {number} start */
const cells = (notes, start) => notes.filter((beat) => beat.start === start).map((beat) => `${String(beat.hand)[0]}${beat.placement}:${beat.direction ?? "dot"}`).sort();

// Conflicts from the sample (left hand unless noted). Each keeps only the first note.
const conflicts = [
  ["103a3 same down-right, off the diagonal", [[1, 7], [10, 7]]],
  ["13b54 same up-left, off the diagonal", [[1, 4], [10, 4]]],
  ["1320d same down-left, off the anti-diagonal", [[2, 6], [9, 6]]],
  ["3117c same up, different columns", [[1, 0], [4, 0]]],
  ["1b358 up with down", [[6, 0], [9, 1]]],
  ["16ae7 up with right", [[1, 0], [11, 3]]],
  ["43948 up-left with down-left", [[7, 4], [9, 6]]],
  ["2476b dot off the arrow's line", [[2, 6], [9, 8]]],
];
let beat = 4;
const conflictNotes = [];
for (const [, pair] of conflicts) { for (const [cell, d] of /** @type {number[][]} */ (pair)) conflictNotes.push(note(beat, cell, 0, d)); beat += 4; }
const generated = await convert(conflictNotes);
beat = 4;
for (const [label, pair] of conflicts) {
  const [[cell, d]] = /** @type {number[][]} */ (pair);
  assert.deepEqual(cells(generated.notes, beat), [`l${cell}:${d === 8 ? "dot" : d}`], String(label));
  beat += 4;
}
const drops = generated.trace.filter((event) => event.result.action === "drop" && event.result.reason === "same-hand axis conflict");
assert.equal(drops.length, conflicts.length, "each conflict traces exactly one drop");
const original = await convert(conflictNotes, {}, false);
assert.equal(original.notes.length, conflictNotes.length, "original imports keep every note");

// Playable single swings stay whole, in any source order.
const keep = [
  ["row swing right", [[4, 3], [5, 3], [6, 3]]],
  ["column swing down", [[2, 1], [10, 1], [6, 1]]],
  ["diagonal 0-5-10 down-right with a dot at 5", [[10, 7], [0, 7], [5, 8]]],
  ["anti-diagonal down-left", [[3, 6], [6, 6]]],
  ["collinear dots", [[4, 8], [6, 8]]],
  ["single dot", [[9, 8]]],
];
const keepNotes = [];
beat = 100;
for (const [, group] of keep) { for (const [cell, d] of /** @type {number[][]} */ (group)) keepNotes.push(note(beat, cell, 0, d)); beat += 4; }
const kept = await convert(keepNotes);
beat = 100;
for (const [label, group] of keep) {
  assert.equal(cells(kept.notes, beat).length, /** @type {number[][]} */ (group).length, String(label));
  beat += 4;
}
assert.equal(kept.trace.filter((event) => event.result.action === "drop").length, 0, "no drops for single swings");

// Opposite hands are independent (Cool Kids 1271d: left 9 down with right 4 left).
const hands = await convert([note(200, 9, 0, 1), note(200, 4, 1, 2)]);
assert.deepEqual(cells(hands.notes, 200), ["l9:1", "r4:2"]);

// An arc endpoint stays even when an unlinked conflicting note comes first in source order.
const arcStart = note(300, 4, 0, 3);
const linked = await convert([note(300, 0, 0, 0), arcStart], { sliders: [{ ...arcStart, tb: 301, tx: 0, ty: 1, tc: 3, mu: 1, tmu: 1, m: 0 }] });
assert.deepEqual(cells(linked.notes, 300), ["l4:3"], "arc endpoint kept, unlinked note dropped");

// Protected notes that already disagree all stay, and no unlinked note can join them.
const arcA = note(400, 4, 0, 3), arcB = note(400, 1, 0, 0);
const broken = await convert([arcA, arcB, note(400, 5, 0, 3)], { sliders: [
  { ...arcA, tb: 401, tx: 0, ty: 1, tc: 3, mu: 1, tmu: 1, m: 0 }, { ...arcB, tb: 401, tx: 1, ty: 2, tc: 0, mu: 1, tmu: 1, m: 0 }] });
assert.deepEqual(cells(broken.notes, 400), ["l1:0", "l4:3"], "disagreeing arc endpoints kept, fitting unlinked note dropped");

// A burst endpoint is protected the same way.
const burstHead = note(500, 4, 0, 3);
const burst = await convert([note(500, 0, 0, 0), burstHead], { burstSliders: [{ ...burstHead, tb: 501, tx: 3, ty: 1, sc: 3, s: 1 }] });
assert.deepEqual(cells(burst.notes, 500), ["l4:3"], "burst endpoint kept, unlinked note dropped");

// Dots alone: the first two distinct cells set the line; an off-line dot is dropped.
const dots = await convert([note(600, 0, 0, 8), note(600, 5, 0, 8), note(600, 6, 0, 8)]);
assert.deepEqual(cells(dots.notes, 600), ["l0:dot", "l5:dot"], "off-line dot dropped");

console.log("flow one-swing: 8 conflicts dropped, 6 single swings kept; opposite hands, arc and burst endpoints, broken protected groups and dot-only lines checked");
