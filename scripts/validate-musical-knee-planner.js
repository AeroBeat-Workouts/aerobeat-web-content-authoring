// @ts-check
import assert from "node:assert/strict";
import { bakeMusicalKneePlan } from "@aerobeat/web-content-authoring/musical-variant-planner";

/** @typedef {import('../src/musical-variant-planner.js').KneeHand} KneeHand */
/** @typedef {Parameters<typeof bakeMusicalKneePlan>[0]} KneeInput */
/** @param {number} chartSeconds @param {string} id */
function drop(chartSeconds, id) {
  return { id, chartSeconds, strength: 0.8, confidence: 0.7, reasons: ["sustained_energy_release"] };
}
/** @param {number[]} times @param {readonly KneeHand[]} [hands] @returns {KneeInput} */
function inputAt(times, hands = ["left", "right"]) {
  return {
    analysis: { schema: "bsgen.musical-analysis", schemaVersion: 1, sections: [], drops: times.map((time, index) => drop(time, `drop-${index}`)) },
    durationMs: 20_000, hands,
    durations: { prepareMs: 500, holdMs: 700, descentMs: 300, recoveryMs: 800 },
    handActivityIntervalsMs: []
  };
}
const input = inputAt([3.317, 7.3]);
const before = JSON.stringify(input);
const plan = bakeMusicalKneePlan(input);
assert.deepEqual(plan.hands, ["left", "right"]);
assert.deepEqual(plan.durations, input.durations);
assert.equal(plan.cues.length, 2);
assert.equal(plan.cues[0].eventId, "knee:left+right:drop:drop-0");
assert.equal(plan.cues[0].sourceCandidateId, "drop-0");
assert.deepEqual(plan.cues[0].hands, ["left", "right"]);
assert.deepEqual(plan.cues[0].phases, {
  prepareStartMs: 1817, holdStartMs: 2317, descentStartMs: 3017, contactMs: 3317, recoveryEndMs: 4117
});
assert.deepEqual(plan.reservations[0], { eventId: plan.cues[0].eventId, hands: ["left", "right"], startMs: 1817, endMs: 4117 });
assert.equal(JSON.stringify(input), before);
assert.deepEqual(bakeMusicalKneePlan(input), plan);
assert.deepEqual(JSON.parse(JSON.stringify(plan)), plan);
assert.notEqual(plan.durations, input.durations);
assert.notEqual(plan.hands, input.hands);
assert.notEqual(plan.cues[0].hands, input.hands);
assert.notEqual(plan.reservations[0].hands, input.hands);

// Chart seconds already include the 0.3 s lead. Contact is not snapped to
// the 120 BPM beat grid, nor offset by another 0.3 s, nor shifted for safety.
assert.equal(plan.cues[1].phases.contactMs, 7300);
assert.equal(plan.cues[0].phases.contactMs, 3.317 * 1000);
const leftInput = inputAt([3.3], ["left"]);
const rightOnly = { hands: ["right"], startMs: 0, endMs: 20_000 };
/** @type {import('../src/musical-variant-planner.js').HandActivityInterval} */
const rightActivity = { ...rightOnly, hands: ["right"] };
assert.equal(bakeMusicalKneePlan({ ...leftInput, handActivityIntervalsMs: [rightActivity] }).cues.length, 1);
assert.equal(bakeMusicalKneePlan({ ...inputAt([3.3], ["right"]), handActivityIntervalsMs: [{ ...rightActivity, hands: ["left"] }] }).cues.length, 1);
assert.equal(bakeMusicalKneePlan({ ...inputAt([3.3]), handActivityIntervalsMs: [rightActivity] }).cues.length, 0);
assert.equal(bakeMusicalKneePlan(inputAt([3.3], ["right"])).cues[0].eventId, "knee:right:drop:drop-0");

// Every phase and both exact closed boundaries reserve the involved hands.
for (const [startMs, endMs] of [[1800, 1800], [1900, 2000], [2500, 2600], [3100, 3200], [3500, 3600], [4100, 4100]]) {
  const result = bakeMusicalKneePlan({ ...leftInput, handActivityIntervalsMs: [{ hands: ["left"], startMs, endMs }] });
  assert.equal(result.cues.length, 0);
  assert.equal(result.reservations.length, 0);
}
assert.equal(bakeMusicalKneePlan({ ...leftInput, handActivityIntervalsMs: [{ hands: ["left"], startMs: 4101, endMs: 4200 }] }).cues.length, 1);
assert.equal(bakeMusicalKneePlan(inputAt([1.499, 19.201])).cues.length, 0);
const exactBounds = bakeMusicalKneePlan({ ...inputAt([1.5]), durationMs: 2300 });
assert.equal(exactBounds.cues.length, 1);
assert.equal(exactBounds.cues[0].phases.prepareStartMs, 0);
assert.equal(exactBounds.cues[0].phases.recoveryEndMs, 2300);
assert.deepEqual(bakeMusicalKneePlan(inputAt([3, 5.3, 8])).cues.map((cue) => cue.sourceCandidateId), ["drop-0", "drop-2"]);

// No drop evidence => no cues; sections and old knee beats are never fallback.
const section = { ...drop(4, "section"), start: { chartSeconds: 4 } };
const emptyAnalysis = { schema: "bsgen.musical-analysis", schemaVersion: 1, sections: [section], drops: [], kneeBeats: [3, 6] };
assert.equal(bakeMusicalKneePlan({ ...input, analysis: emptyAnalysis }).cues.length, 0);
assert.equal(bakeMusicalKneePlan({ ...input, analysis: null }).cues.length, 0);
assert.equal(bakeMusicalKneePlan({ ...input, analysis: { ...emptyAnalysis, drops: [{ ...drop(4, "weak"), confidence: 0 }] } }).cues.length, 0);
const candidates = [drop(8, "late"), drop(3.3, "early")];
const analysis = { ...emptyAnalysis, drops: candidates };
const orderedInput = { ...input, analysis, handActivityIntervalsMs: [
  { hands: /** @type {KneeHand[]} */ (["right"]), startMs: 15_000, endMs: 16_000 },
  { hands: /** @type {KneeHand[]} */ (["left"]), startMs: 14_000, endMs: 15_500 }
] };
const orderedBefore = JSON.stringify(orderedInput);
const ordered = bakeMusicalKneePlan(orderedInput);
assert.deepEqual(ordered.cues.map((cue) => cue.sourceCandidateId), ["early", "late"]);
assert.deepEqual(bakeMusicalKneePlan({ ...orderedInput, analysis: { ...analysis, drops: [...candidates].reverse() },
  handActivityIntervalsMs: [...orderedInput.handActivityIntervalsMs].reverse() }), ordered);
assert.equal(JSON.stringify(orderedInput), orderedBefore);

// Canonical action identity and calibrated placement, with no old aliases or
// fabricated authored beats/chart binding in these shared phase plans.
for (const cue of plan.cues) {
  assert.deepEqual(Object.keys(cue).sort(), ["eventId", "sourceCandidateId", "hands", "phases", "endpointSide", "actionType", "placement"].sort());
  assert.equal(cue.actionType, `knee_drop_${cue.endpointSide}`);
  assert.deepEqual(cue.placement, { kind: "calibrated_upper_reach", side: cue.endpointSide });
}
assert.deepEqual(plan.cues.map((cue) => cue.endpointSide), ["left", "right"]);
assert.deepEqual(plan.reservations.map((reservation) => reservation.eventId), plan.cues.map((cue) => cue.eventId));
assert.deepEqual(Object.keys(plan.reservations[0]).sort(), ["eventId", "hands", "startMs", "endMs"].sort());
for (const hand of /** @type {KneeHand[]} */ (["left", "right"])) {
  const single = bakeMusicalKneePlan(inputAt([3, 6, 9], [hand]));
  assert.deepEqual(single.cues.map((cue) => cue.endpointSide), [hand, hand, hand]);
  for (const cue of single.cues) {
    assert.equal(cue.actionType, `knee_drop_${hand}`);
    assert.deepEqual(cue.placement, { kind: "calibrated_upper_reach", side: hand });
  }
}
const omittedMiddle = bakeMusicalKneePlan({ ...inputAt([3, 6, 9, 12]), handActivityIntervalsMs: [
  { hands: ["left"], startMs: 4500, endMs: 6800 }
] });
assert.deepEqual(omittedMiddle.cues.map((cue) => [cue.sourceCandidateId, cue.endpointSide]), [["drop-0", "left"], ["drop-2", "right"], ["drop-3", "left"]]);
assert.equal(omittedMiddle.cues[1].eventId, "knee:left+right:drop:drop-2");
const priorCueConflict = bakeMusicalKneePlan(inputAt([3, 5.3, 8]));
assert.deepEqual(priorCueConflict.cues.map((cue) => cue.endpointSide), ["left", "right"]);

// Invalid callers fail rather than receiving guessed durations or hands.
for (const field of ["prepareMs", "holdMs", "descentMs", "recoveryMs"]) {
  for (const value of [0, -1, NaN, Infinity, undefined, "500"]) {
    assert.throws(() => bakeMusicalKneePlan({ ...input, durations: { ...input.durations, [field]: value } }));
  }
}
for (const hands of [[], ["right", "left"], ["left", "left"], ["foot"], ["left", "right", "left"], null, undefined]) {
  // @ts-expect-error Exercise malformed runtime hands, not a caller type escape.
  assert.throws(() => bakeMusicalKneePlan({ ...input, hands }));
}
for (const durationMs of [NaN, Infinity, -1]) assert.throws(() => bakeMusicalKneePlan({ ...input, durationMs }));
for (const interval of [
  { hands: [], startMs: 0, endMs: 1 }, { hands: ["right", "left"], startMs: 0, endMs: 1 },
  { hands: ["left"], startMs: 2, endMs: 1 }, { hands: ["right"], startMs: NaN, endMs: 1 },
  { hands: ["left"], startMs: 0, endMs: Infinity }, null
]) {
  // @ts-expect-error Exercise malformed runtime intervals.
  assert.throws(() => bakeMusicalKneePlan({ ...input, handActivityIntervalsMs: [interval] }));
}
assert.throws(() => bakeMusicalKneePlan({ ...input, analysis: { ...emptyAnalysis, schemaVersion: 2 } }));
assert.throws(() => bakeMusicalKneePlan({ ...input, analysis: { ...emptyAnalysis, drops: [drop(NaN, "bad")] } }));
assert.throws(() => bakeMusicalKneePlan({ ...input, analysis: { ...emptyAnalysis, drops: [drop(3, "same"), drop(8, "same")] } }));
assert.throws(() => bakeMusicalKneePlan({ ...input, durations: { prepareMs: Number.MAX_VALUE, holdMs: Number.MAX_VALUE, descentMs: 1, recoveryMs: 1 } }));
process.stdout.write("musical knee planner: exact-drop phases, hand reservations, determinism and invalid callers passed\n");
