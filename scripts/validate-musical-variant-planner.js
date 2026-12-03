// @ts-check
import assert from "node:assert/strict";
import { bakeMusicalVariantPlan } from "@aerobeat/web-content-authoring/musical-variant-planner";
import { createAuthoredBeatToTimelineMs } from "@aerobeat/web-contracts/authored-timing";

/** @typedef {import('../src/musical-variant-planner.js').MusicalVariant} MusicalVariant */
/** @typedef {import('../src/musical-variant-planner.js').OccupiedInterval} OccupiedInterval */
const timing = {
  anchorMs: 0,
  tempoSegments: [{ startBeat: 0, bpm: 120 }],
  stopSegments: [],
  timeSignatureSegments: [{ startBeat: 0, numerator: 4, denominator: 4 }]
};
const policy = { cueLeadMs: 200, recoveryMs: 300, maximumShiftMs: 600, minimumSpacingMs: 1_000, beatStep: 1 };
/** @param {number} chartSeconds @param {string} id */
const drop = (chartSeconds, id) => ({ id, chartSeconds, strength: 0.8, confidence: 0.7, reasons: ["sustained_energy_release"] });
/** @param {number[]} times */
const analysisAt = (times) => ({ schema: "bsgen.musical-analysis", schemaVersion: 1, sections: [], drops: times.map((time, index) => drop(time, `drop-${index}`)) });
/** @param {number[]} times @param {MusicalVariant} [variant] @param {readonly OccupiedInterval[]} [occupiedIntervalsMs] */
function inputAt(times, variant = "mixed", occupiedIntervalsMs = []) {
  return { analysis: analysisAt(times), timing, durationMs: 100_000, occupiedIntervalsMs, policy, variant };
}

// Real public function boundary, with canonical mapper, not an imitation clock.
const plain = inputAt([2.1, 4.1, 6.1]);
const before = JSON.stringify(plain);
const mixed = bakeMusicalVariantPlan(plain);
assert.deepEqual(mixed.initialState, { mode: "flow" });
assert.deepEqual(mixed.transitions.map((cut) => cut.state), [{ mode: "boxing" }, { mode: "flow" }, { mode: "boxing" }]);
assert.deepEqual(mixed.transitions.map((cut) => [cut.cueTimeMs, cut.cutTimeMs, cut.authoredBeat]), [[2300, 2500, 5], [4300, 4500, 9], [6300, 6500, 13]]);
assert.equal(mixed.transitions[0].id, "mixed:drop:drop-0");
assert.equal(mixed.transitions[0].sourceCandidateId, "drop-0");
assert.equal(JSON.stringify(plain), before);
assert.deepEqual(bakeMusicalVariantPlan(plain), mixed);
assert.deepEqual(JSON.parse(JSON.stringify(mixed)), mixed);
const reordered = { ...plain, analysis: { ...plain.analysis, drops: [...plain.analysis.drops].reverse() } };
assert.deepEqual(bakeMusicalVariantPlan(reordered), mixed);
const fractional = bakeMusicalVariantPlan({ ...inputAt([2.1]), policy: { ...policy, beatStep: 0.5 } });
assert.equal(fractional.transitions[0].authoredBeat, 4.5);
assert.equal(fractional.transitions[0].cutTimeMs, 2250);

// No evidence means no forced periodic transition, even in a completely empty chart.
assert.equal(bakeMusicalVariantPlan(inputAt([])).transitions.length, 0);
assert.equal(bakeMusicalVariantPlan({ ...plain, analysis: null }).transitions.length, 0);
const sectionEvidence = {
  schema: "bsgen.musical-analysis", schemaVersion: 1,
  sections: [
    { ...drop(0, "source"), start: { chartSeconds: 0 }, reasons: ["source_start"] },
    { ...drop(3.1, "section-1"), start: { chartSeconds: 3.1 } }
  ], drops: [{ ...drop(5, "zero"), confidence: 0 }]
};
const sectionPlan = bakeMusicalVariantPlan({ ...plain, analysis: sectionEvidence });
assert.equal(sectionPlan.transitions.length, 1);
assert.equal(sectionPlan.transitions[0].sourceCandidateKind, "section");
assert.equal(sectionPlan.transitions[0].sourceCandidateId, "section-1");
assert.equal(sectionPlan.transitions[0].cutTimeMs, 3500);

// A section and drop at the same acoustic time are ONE opportunity, even when
// the shift budget could otherwise schedule a second switch a second later.
const coincident = { ...inputAt([2]), analysis: {
  ...analysisAt([2]), sections: [{ ...drop(2, "same-section"), start: { chartSeconds: 2 } }]
}, policy: { ...policy, maximumShiftMs: 3000 } };
const coincidentPlan = bakeMusicalVariantPlan(coincident);
assert.equal(coincidentPlan.transitions.length, 1);
assert.equal(coincidentPlan.transitions[0].sourceCandidateKind, "drop");
assert.equal(coincidentPlan.transitions[0].cutTimeMs, 2000);
assert.deepEqual(bakeMusicalVariantPlan(coincident), coincidentPlan);

// Preparation and recovery count, not only a note-free cut instant.
for (const occupied of [
  [{ startMs: 2300, endMs: 2400 }], // preparation
  [{ startMs: 2650, endMs: 3000 }], // recovery
  [{ startMs: 0, endMs: 100_000 }],
  [{ startMs: 2800, endMs: 2800 }] // closed-interval boundary
]) assert.equal(bakeMusicalVariantPlan(inputAt([2.1], "mixed", occupied)).transitions.length, 0);
const shifted = bakeMusicalVariantPlan({ ...inputAt([2.1], "mixed", [{ startMs: 2300, endMs: 2400 }]), policy: { ...policy, maximumShiftMs: 1000 } });
assert.equal(shifted.transitions[0].cutTimeMs, 3000);
assert.ok(shifted.transitions[0].cutTimeMs - 2100 <= 1000);
assert.equal(bakeMusicalVariantPlan({ ...plain, policy: { ...policy, maximumShiftMs: 399 } }).transitions.length, 0);
assert.equal(bakeMusicalVariantPlan({ ...inputAt([0]), policy: { ...policy, maximumShiftMs: 0 } }).transitions.length, 0); // cue before zero
assert.equal(bakeMusicalVariantPlan({ ...inputAt([2.1]), durationMs: 2700 }).transitions.length, 0);
assert.equal(bakeMusicalVariantPlan(inputAt([2.1, 2.2])).transitions.length, 1);
assert.equal(bakeMusicalVariantPlan({ ...inputAt([2, 3]), policy: { ...policy, cueLeadMs: 600, recoveryMs: 600, maximumShiftMs: 0, minimumSpacingMs: 0 } }).transitions.length, 1);

// Tempo change at beat 4, stop at beat 6. Beat 6 maps to 6000,
// not 4000: no explicit grid beat exists inside the [4000,6000) stop gap.
const changingTiming = {
  ...timing, tempoSegments: [{ startBeat: 0, bpm: 120 }, { startBeat: 4, bpm: 60 }],
  stopSegments: [{ startBeat: 6, durationMs: 2000 }]
};
const changing = { ...inputAt([2.1, 4.5, 6.1]), timing: changingTiming, policy: { ...policy, maximumShiftMs: 1600 } };
const tempoPlan = bakeMusicalVariantPlan(changing);
assert.deepEqual(tempoPlan.transitions.map((cut) => [cut.authoredBeat, cut.cutTimeMs]), [[5, 3000], [6, 6000], [7, 7000]]);
const canonical = createAuthoredBeatToTimelineMs(changingTiming);
for (const cut of tempoPlan.transitions) assert.equal(cut.cutTimeMs, canonical(cut.authoredBeat));
assert.equal(bakeMusicalVariantPlan({ ...changing, analysis: analysisAt([4.5]), policy: { ...policy, maximumShiftMs: 1000 } }).transitions.length, 0);
const anchored = bakeMusicalVariantPlan({ ...inputAt([2.1]), timing: { ...timing, anchorMs: 300 } });
assert.equal(anchored.transitions[0].cutTimeMs, 2300); // lead already in chart time, never reapplied

// State advances ONLY after accepted cuts. Every approved heading is visited.
const manyTimes = Array.from({ length: 16 }, (_, index) => 2 + index * 2);
const ninety = bakeMusicalVariantPlan(inputAt(manyTimes, "ninety"));
const clock = (/** @type {import('../src/musical-variant-planner.js').VariantState} */ state) => {
  assert.ok("clockPosition" in state);
  return state.clockPosition;
};
assert.deepEqual([clock(ninety.initialState), ...ninety.transitions.slice(0, 8).map((cut) => clock(cut.state))], [12, 1, 2, 1, 12, 11, 10, 11, 12]);
assert.deepEqual([...new Set(ninety.transitions.map((cut) => clock(cut.state)))].sort((a, b) => a - b), [1, 2, 10, 11, 12]);
const circle = bakeMusicalVariantPlan(inputAt(manyTimes, "full-circle"));
assert.deepEqual(circle.transitions.slice(0, 12).map((cut) => clock(cut.state)), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
assert.deepEqual(circle.transitions[11].state, { clockPosition: 12, headingDegrees: 0 });
for (let index = 1; index < circle.transitions.length; index += 1) {
  const previous = circle.transitions[index - 1].state;
  const current = circle.transitions[index].state;
  assert.ok("headingDegrees" in previous && "headingDegrees" in current);
  assert.equal((current.headingDegrees - previous.headingDegrees + 360) % 360, 30);
}
const skipped = bakeMusicalVariantPlan(inputAt([2, 4, 6], "mixed", [{ startMs: 1800, endMs: 2300 }]));
assert.deepEqual(skipped.transitions.map((cut) => cut.state), [{ mode: "boxing" }, { mode: "flow" }]);

// Use the same union, not individual difficulty gaps, to retain a shared plan.
const commonReservations = [{ startMs: 1800, endMs: 2400 }, { startMs: 4300, endMs: 4900 }];
const common = inputAt([2, 4, 6], "mixed", commonReservations);
const unionBefore = JSON.stringify(common);
assert.deepEqual(bakeMusicalVariantPlan(common), bakeMusicalVariantPlan({ ...common, occupiedIntervalsMs: [...commonReservations].reverse() }));
assert.equal(bakeMusicalVariantPlan(common).transitions.length, 1);
assert.equal(JSON.stringify(common), unionBefore);
assert.equal(bakeMusicalVariantPlan(inputAt([2, 4, 6])).transitions.length, 3);

// Invalid input fails finitely and without coercion or unbounded grid walks.
for (const badAnalysis of [undefined, {}, { ...analysisAt([]), schemaVersion: 2 }, { ...analysisAt([]), schema: "other" },
  { ...analysisAt([]), drops: [drop(NaN, "bad")] }, { ...analysisAt([]), drops: [drop(1, "same"), drop(2, "same")] },
  { ...analysisAt([]), drops: Array.from({ length: 4097 }, (_, index) => drop(index, String(index))) }]) {
  assert.throws(() => bakeMusicalVariantPlan({ ...plain, analysis: badAnalysis }));
}
for (const field of ["cueLeadMs", "recoveryMs", "maximumShiftMs", "minimumSpacingMs", "beatStep"]) {
  for (const value of [NaN, Infinity, -1, undefined]) {
    assert.throws(() => bakeMusicalVariantPlan({ ...plain, policy: { ...policy, [field]: value } }));
  }
}
assert.throws(() => bakeMusicalVariantPlan({ ...plain, policy: { ...policy, beatStep: 0 } }));
assert.throws(() => bakeMusicalVariantPlan({ ...plain, policy: { ...policy, beatStep: 1e-12 } }));
assert.throws(() => bakeMusicalVariantPlan({ ...plain, timing: {} }));
assert.throws(() => bakeMusicalVariantPlan({ ...plain, durationMs: Infinity }));
assert.throws(() => bakeMusicalVariantPlan({ ...plain, occupiedIntervalsMs: [{ startMs: 5, endMs: 4 }] }));
assert.throws(() => bakeMusicalVariantPlan({ ...plain, occupiedIntervalsMs: [{ startMs: NaN, endMs: 4 }] }));
// @ts-expect-error Exercise runtime validation for an unsupported combined variant.
assert.throws(() => bakeMusicalVariantPlan({ ...plain, variant: "mixed-ninety" }));
process.stdout.write("musical variant planner: all focused assertions passed\n");
