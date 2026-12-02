// @ts-check
import assert from "node:assert/strict";
import { convertDifficulty, deriveBeatSaberSpawnTiming, validateAuthoredPackage } from "../src/index.js";

const hash = `sha256:${"0".repeat(64)}`;
const options = { difficulty: /** @type {const} */ ("Hard"), songToken: "hand-gap", songName: "Hand Gap", bpm: 120, noteJumpMovementSpeed: 10, noteJumpStartBeatOffset: 1, spawnTiming: deriveBeatSaberSpawnTiming(120, 10, 1), sourceProvider: "synthetic", sourceId: "hand-gap", sourceVersionHash: "0".repeat(40), sourceInfoFormat: /** @type {const} */ ("v2"), sourceInfoVersion: "2.1.0", sourceInfoHash: hash, sourceDifficultyPath: "Hard.dat", sourceBeatmapFormat: /** @type {const} */ ("v3"), sourceBeatmapVersion: "3.3.0", sourceDifficultyHash: hash, notePalette: null };
const source = { colorNotes: [
  { start: 1, cell: 5, hand: "left", direction: 8, sourceIndex: 0 },
  { start: 1.8, cell: 6, hand: "right", direction: 8, sourceIndex: 1 },
  { start: 2.6, cell: 5, hand: "left", direction: 8, sourceIndex: 2 },
  { start: 3.4, cell: 6, hand: "right", direction: 8, sourceIndex: 3 },
  { start: 4.2, cell: 5, hand: "left", direction: 8, sourceIndex: 4 },
  { start: 5, cell: 6, hand: "right", direction: 8, sourceIndex: 5 }
], bombNotes: [], obstacles: [], sliders: [], burstSliders: [] };
// 0.1.1 m5ix.23: an absent or zero sameHandPunchMinGapMs means the 400 ms same-hand default
// (no 360 ms optimizer any more); every two consecutive Boxing events also need >= 250 ms.
const baseline = await convertDifficulty(source, options);
const zero = await convertDifficulty(source, { ...options, converterSettings: { sameHandPunchMinGapMs: 0 } });
assert.equal(zero.packageHash, baseline.packageHash, "explicit zero retains current package identity");
assert.deepEqual(zero.package, baseline.package, "zero retains complete current chart and trace");
const explicitDefault = await convertDifficulty(source, { ...options, converterSettings: { sameHandPunchMinGapMs: 400 } });
assert.deepEqual(explicitDefault.charts, baseline.charts, "absent/zero gap behaves exactly like the 400 ms default");
const baselineOptimizer = /** @type {Record<string,unknown>} */ (baseline.traces[0].optimizer);
assert.equal(baselineOptimizer.sameHandPunchMinGapMs, 400, "trace reports the effective 400 ms default");
assert.equal(baselineOptimizer.punchMinGapMs, 250, "trace reports the 250 ms event floor");
assert.equal(Object.hasOwn(baselineOptimizer, "selectedStableIds"), false, "no optimizer selection remains");
const tuned = await convertDifficulty(source, { ...options, converterSettings: { sameHandPunchMinGapMs: 1000 } });
assert.equal((await validateAuthoredPackage(tuned.package)).valid, true);
const boxing = /** @type {Record<string,unknown>} */ (tuned.charts.find((chart) => chart.mode === "boxing"));
const punches = /** @type {Record<string,unknown>[]} */ (boxing.beats).filter((beat) => /^straight_|^hook_|^uppercut_/u.test(String(beat.type)));
const ms = (beat) => Number(beat.start) * 60000 / options.bpm;
for (const hand of ["left", "right"]) {
  const emitted = punches.filter((beat) => String(beat.type).endsWith(`_${hand}`));
  assert.ok(emitted.length >= 2, `${hand} retains punches`);
  for (let i = 1; i < emitted.length; i += 1) assert.ok(ms(emitted[i]) - ms(emitted[i - 1]) >= 1000 - 0.0001, `${hand} punches meet actual song milliseconds`);
}
const events = /** @type {Record<string,unknown>[]} */ (tuned.traces[0].events);
assert.ok(events.some((event) => event.reason === "same_hand_beat_min_gap" && event.action === "drop"), "dropped same-hand source is traced");
const baselineBoxing = /** @type {Record<string,unknown>} */ (baseline.charts.find((chart) => chart.mode === "boxing"));
const baselinePunches = /** @type {Record<string,unknown>[]} */ (baselineBoxing.beats).filter((beat) => /^straight_|^hook_|^uppercut_/u.test(String(beat.type)));
for (const beat of baselinePunches) {
  if (punches.some((entry) => entry.eventId === beat.eventId)) continue;
  const hand = String(beat.type).split("_").at(-1);
  assert.ok(punches.some((prior) => String(prior.type).endsWith(`_${hand}`) && ms(beat) - ms(prior) >= 0 && ms(beat) - ms(prior) < 1000), `removed ${hand} punch must follow the same hand inside its gap`);
  assert.ok(punches.some((opposite) => String(opposite.type).endsWith(hand === "left" ? "_right" : "_left") && Math.abs(ms(beat) - ms(opposite)) < 1000), "opposite-hand punch remains available inside the removed punch's interval");
}
assert.deepEqual(tuned.charts.find((chart) => chart.mode === "flow"), baseline.charts.find((chart) => chart.mode === "flow"), "Flow chart remains unchanged");
// Chronological selection must leave later feasible punches available after
// dropping a candidate that conflicts with an earlier beat on the same hand.
const conflict = { ...source, colorNotes: [[1, "left", 5], [1.8, "right", 6], [2.6, "left", 5], [3, "right", 6], [3.3, "left", 5], [4, "right", 6]].map(([start, hand, cell], sourceIndex) => ({ start, hand, cell, direction: 8, sourceIndex })) };
const conflictBaseline = await convertDifficulty(conflict, options);
const conflictZero = await convertDifficulty(conflict, { ...options, converterSettings: { sameHandPunchMinGapMs: 0 } });
assert.equal(conflictZero.packageHash, conflictBaseline.packageHash, "conflicting sequence at zero retains exact package identity");
const resolved = await convertDifficulty(conflict, { ...options, converterSettings: { sameHandPunchMinGapMs: 1000 } });
const conflictBeats = /** @type {Record<string,unknown>[]} */ (resolved.charts.find((chart) => chart.mode === "boxing")?.beats ?? []);
const conflictEmits = /** @type {Record<string,unknown>[]} */ (resolved.traces[0].events).filter((event) => event.action === "emit" && event.kind === "punch");
const conflictDrops = /** @type {Record<string,unknown>[]} */ (resolved.traces[0].events).filter((event) => event.action === "drop");
// note times (ms): 500 L, 900 R, 1300 L, 1500 R, 1650 L, 2000 R. At 1000 ms: 1300 L and 1500 R conflict
// with earlier winners; 1650 L (1150 ms after 500) and 2000 R (1100 ms after 900, 350 ms >= 250 ms event floor) stay.
assert.deepEqual(conflictEmits.map((event) => event.sourceEventIds), [["note-000"], ["note-001"], ["note-004"], ["note-005"]], "later feasible punches follow earlier winners after skipped conflicts");
assert.equal(conflictDrops.find((event) => /** @type {string[]} */ (event.sourceEventIds).includes("note-002"))?.reason, "same_hand_beat_min_gap", "earlier left punch wins the hand conflict");
assert.equal(conflictDrops.find((event) => /** @type {string[]} */ (event.sourceEventIds).includes("note-003"))?.reason, "same_hand_beat_min_gap", "earlier right punch wins the hand conflict");
assert.ok(conflictBeats.some((beat) => /** @type {string[]} */ (beat.sourceEventIds ?? []).includes("note-004") && beat.type === "straight_left"));
assert.ok(conflictBeats.some((beat) => /** @type {string[]} */ (beat.sourceEventIds ?? []).includes("note-005") && beat.type === "straight_right"));
// Default 400 ms, chronological: 1500 R is only 200 ms after the emitted 1300 L (event floor), and
// 1650 L is 350 ms after 1300 L (same-hand gap); 2000 R is 1100 ms after 900 R and stays.
const conflictDefaultDrops = /** @type {Record<string,unknown>[]} */ (conflictBaseline.traces[0].events).filter((event) => event.action === "drop");
assert.deepEqual(conflictDefaultDrops.map((event) => [event.sourceEventIds, event.reason]), [[["note-003"], "event_min_gap"], [["note-004"], "same_hand_beat_min_gap"]], "default floors drop the <250 ms event and the 350 ms same-hand repeat");
assert.ok(Number(conflictDefaultDrops[0].spacingMs) < 250 && conflictDefaultDrops[1].previousHand === "left" && Number(conflictDefaultDrops[1].spacingMs) < 400);
assert.deepEqual(resolved.charts.find((chart) => chart.mode === "flow"), conflictBaseline.charts.find((chart) => chart.mode === "flow"));
// The earlier-wins sequence keeps an addable 1280-ms left punch between
// right-hand pulses, without an exhaustive optimizer. (At the 400 ms default the 1090 R
// pulse wins instead and 1280 L falls to the 250 ms event floor.)
const pulseTimes = [[500, "right", 6], [1090, "right", 6], [1280, "left", 5], [1470, "right", 6], [1820, "right", 6], [2170, "right", 6], [2840, "right", 6], [3750, "left", 5]];
const pulses = { ...source, colorNotes: pulseTimes.map(([timeMs, hand, cell], sourceIndex) => ({ start: Number(timeMs) * options.bpm / 60000, hand, cell, direction: 8, sourceIndex })) };
const pulseBaseline = await convertDifficulty(pulses, options);
const pulseZero = await convertDifficulty(pulses, { ...options, converterSettings: { sameHandPunchMinGapMs: 0 } });
assert.equal(pulseZero.packageHash, pulseBaseline.packageHash, "eight-event conflicting timeline keeps exact zero package identity");
const pulseTuned = await convertDifficulty(pulses, { ...options, converterSettings: { sameHandPunchMinGapMs: 1000 } });
const pulseBoxing = /** @type {Record<string,unknown>[]} */ (pulseTuned.charts.find((chart) => chart.mode === "boxing")?.beats ?? []);
const pulsePunches = pulseBoxing.filter((beat) => /^straight_|^hook_|^uppercut_/u.test(String(beat.type)));
assert.ok(pulsePunches.some((beat) => /** @type {string[]} */ (beat.sourceEventIds ?? []).includes("note-002") && beat.type === "straight_left" && Math.abs(ms(beat) - 1280) < 0.0001), "feasible 1280-ms opposite-hand punch must be emitted");
for (const hand of ["left", "right"]) {
  const handTimes = pulsePunches.filter((beat) => String(beat.type).endsWith(`_${hand}`)).map(ms);
  for (let index = 1; index < handTimes.length; index += 1) assert.ok(handTimes[index] - handTimes[index - 1] >= 999.9999);
}
assert.deepEqual(pulseTuned.charts.find((chart) => chart.mode === "flow"), pulseBaseline.charts.find((chart) => chart.mode === "flow"));

// Guards (0.1.1 m5ix.23) come only from a single up-left/up-right note on a low/middle row and
// must stay under the 12% guard share cap, so each fixture starts with eight alternating straight
// punches every 250 ms (L at 500/1000/1500/2000, R at 750/1250/1750/2250; 500 ms per hand). A guard
// needs only the 250 ms event floor and does NOT reset either hand's same-hand timer.
const leadIn = Array.from({ length: 8 }, (_, index) => /** @type {[number, string]} */ ([500 + index * 250, index % 2 ? "right" : "left"]));
/** @param {[number, string][]} tail */
const guardSource = (tail) => ({ ...source, colorNotes: [...leadIn, ...tail].map(([timeMs, kind], sourceIndex) => (kind === "guard" ? { start: timeMs * options.bpm / 60000, hand: "left", cell: 1, direction: 4, sourceIndex } : { start: timeMs * options.bpm / 60000, hand: kind, cell: kind === "left" ? 5 : 6, direction: 8, sourceIndex })) });
const boxBeats = (result) => /** @type {Record<string,unknown>[]} */ (result.charts.find((chart) => chart.mode === "boxing")?.beats ?? []);
const kneeBeats = (result) => /** @type {Record<string,unknown>[]} */ (result.charts.find((chart) => /** @type {Record<string,unknown>} */ (/** @type {Record<string,unknown>} */ (chart).prototype).rulesetId === "boxing_collider_knee_v1")?.beats ?? []);
const boxDrops = (result) => /** @type {Record<string,unknown>[]} */ (result.traces[0].events).filter((event) => event.action === "drop");
const tailPunches = (result) => boxBeats(result).filter((beat) => ms(beat) >= 2500 && /^(straight|hook|uppercut)_/u.test(String(beat.type))).map((beat) => [ms(beat), beat.type]);
const dropAt = (result, timeMs) => boxDrops(result).find((event) => Math.abs(Number(event.start) * 60000 / options.bpm - timeMs) < 0.0001);
// Guard first: the 2650 L punch is 150 ms after the guard (event floor); 2750 R is only 250 ms after
// the guard but 500 ms after its own 2250 R, so the guard does not block it; 3000 R is 250 ms after
// 2750 R (400 ms default); 3250 L is 1250 ms after 2000 L.
const guardFirst = guardSource([[2500, "guard"], [2650, "left"], [2750, "right"], [3000, "right"], [3250, "left"]]);
const guardFirstDefault = await convertDifficulty(guardFirst, options);
assert.equal((await convertDifficulty(guardFirst, { ...options, converterSettings: { sameHandPunchMinGapMs: 0 } })).packageHash, guardFirstDefault.packageHash);
assert.deepEqual(boxBeats(guardFirstDefault).filter((beat) => String(beat.type) === "guard").map((beat) => ms(beat)), [2500], "single up-left low-row note after eight events is a guard");
assert.deepEqual(tailPunches(guardFirstDefault), [[2750, "straight_right"], [3250, "straight_left"]], "a punch after a guard is not blocked by the guard");
assert.equal(dropAt(guardFirstDefault, 2650)?.reason, "event_min_gap", "a punch under 250 ms after a guard drops on the event floor");
assert.ok(Number(dropAt(guardFirstDefault, 2650)?.spacingMs) < 250);
assert.equal(dropAt(guardFirstDefault, 3000)?.reason, "same_hand_beat_min_gap", "default 400 ms same-hand gap still applies across a guard");
assert.equal(dropAt(guardFirstDefault, 3000)?.previousHand, "right");
assert.equal(dropAt(guardFirstDefault, 2750), undefined, "2750 R (250 ms after the guard, 500 ms after its own hand) is not dropped");
// Punch first: the earlier punch wins and the later guard falls to the event floor; the following
// right punch is unaffected by the dropped guard.
const punchFirst = guardSource([[2500, "left"], [2650, "guard"], [2750, "right"]]);
const punchFirstDefault = await convertDifficulty(punchFirst, options);
assert.deepEqual(tailPunches(punchFirstDefault), [[2500, "straight_left"], [2750, "straight_right"]], "later dropped guard cannot reserve either hand");
assert.equal(boxBeats(punchFirstDefault).filter((beat) => beat.type === "guard").length, 0);
assert.equal(dropAt(punchFirstDefault, 2650)?.reason, "event_min_gap", "earlier punch wins over a guard inside the event floor");
for (const [result, fixture] of /** @type {const} */ ([[guardFirstDefault, guardFirst], [punchFirstDefault, punchFirst]])) {
  assert.equal((await validateAuthoredPackage(result.package)).valid, true);
  const events = boxBeats(result).filter((beat) => !String(beat.type).startsWith("obstacle")).map(ms);
  for (let index = 1; index < events.length; index += 1) assert.ok(events[index] - events[index - 1] >= 250 - 0.0001, "consecutive Boxing events keep the 250 ms floor");
  assert.deepEqual(result.charts.find((chart) => chart.mode === "flow"), (await convertDifficulty(fixture, { ...options, converterSettings: { sameHandPunchMinGapMs: 1000 } })).charts.find((chart) => chart.mode === "flow"), "Flow ignores the same-hand gap");
  assert.deepEqual(kneeBeats(result), boxBeats(result), "0% knee and no-knee charts keep identical beats");
}
const legsIndependent = await convertDifficulty(guardFirst, { ...options, converterSettings: { kneeStrikeChancePercent: 100 } });
assert.deepEqual(boxBeats(legsIndependent).filter((beat) => beat.type === "guard").map(ms), [2500], "base Boxing chart keeps the guard");
assert.deepEqual(kneeBeats(legsIndependent).filter((beat) => /^knee_/u.test(String(beat.type))).map(ms), [2500], "100% knee chance turns the guard candidate into a knee");
assert.deepEqual(kneeBeats(legsIndependent).filter((beat) => ms(beat) >= 2750 && /^(straight|hook|uppercut)_/u.test(String(beat.type))).map((beat) => [ms(beat), beat.type]), [[2750, "straight_right"], [3250, "straight_left"]], "knee remains independent of both hand gaps");
console.log("Same-hand beat gap, zero identity, guard/punch earlier wins, opposite hand, knee and Flow validation passed.");
