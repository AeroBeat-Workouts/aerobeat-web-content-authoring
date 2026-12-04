// @ts-check
import assert from "node:assert/strict";
import { bakeAuthoredStanceActions, bakeMusicalKneePlan, bakeMusicalVariantPlan } from "../src/musical-variant-planner.js";
import { musicalVariantAnnotationsV3Schema, validateMusicalVariantAnnotations } from "../src/musical-variant-annotations.js";

const timing = { anchorMs: 125, tempoSegments: [{ startBeat: 0, bpm: 120 }, { startBeat: 10, bpm: 60 }], stopSegments: [{ startBeat: 4, durationMs: 750 }], timeSignatureSegments: [{ startBeat: 0, numerator: 4, denominator: 4 }] };
const policy = { cueLeadMs: 100, recoveryMs: 200, maximumShiftMs: 0, minimumSpacingMs: 0, beatStep: 1 };
/** @type {import('../src/musical-variant-planner.js').StanceTransitionPlan} */
const mixedPlan = { variant: "mixed", initialState: { mode: "flow" }, transitions: [
  { id: "mixed:section:in", sourceCandidateId: "in", sourceCandidateKind: "section", cueTimeMs: 900, cutTimeMs: 1000, authoredBeat: 1, state: { mode: "boxing" } },
  { id: "mixed:section:out", sourceCandidateId: "out", sourceCandidateKind: "section", cueTimeMs: 7900, cutTimeMs: 8000, authoredBeat: 15, state: { mode: "flow" } }
] };
function fixture() {
  return { schema: "aerobeat.musical-variants", schemaVersion: 3, plannerVersion: "3.0.0", durationMs: 12000, policy, lateJudgementMs: 0,
    activityIntervalsMs: [], chartBindings: [{ packageId: "p", packageHash: `sha256:${"a".repeat(64)}`, chartIds: ["b", "f"] }], plans: [structuredClone(mixedPlan)],
    stanceActions: [{ id: "stance-a", actionType: "stance_switch", targetStance: "left-front", authoredBeat: 4, startTimeMs: 2875, endTimeMs: 3875 }] };
}
const valid = fixture(), bytes = JSON.stringify(valid);
assert.equal(validateMusicalVariantAnnotations(valid), valid);
assert.equal(JSON.stringify(valid), bytes);
assert.equal(musicalVariantAnnotationsV3Schema.properties.schemaVersion.const, 3);
let negatives = 0;
/** @param {(value: ReturnType<typeof fixture>) => void} mutate */
function reject(mutate) { const value = fixture(); mutate(value); assert.throws(() => validateMusicalVariantAnnotations(value)); negatives++; }
for (const key of Object.keys(valid.stanceActions[0])) reject((v) => { Reflect.deleteProperty(v.stanceActions[0], key); });
reject((v) => { Object.assign(v.stanceActions[0], { extra: true }); });
reject((v) => { v.stanceActions[0].targetStance = "both"; });
reject((v) => { v.stanceActions[0].endTimeMs++; });
reject((v) => { v.stanceActions.push({ ...v.stanceActions[0], id: "overlap" }); });
reject((v) => { Object.assign(v.stanceActions[0], { startTimeMs: 500, endTimeMs: 1500 }); });
reject((v) => { Object.assign(v.stanceActions[0], { startTimeMs: 7500, endTimeMs: 8500 }); });
reject((v) => { Object.assign(v.stanceActions[0], { startTimeMs: 1200, endTimeMs: 2200 }); });
reject((v) => { Object.assign(v, { activityIntervalsMs: [{ startMs: 3875, endMs: 4000 }] }); });
reject((v) => { Object.assign(v, { kneePlans: [] }); });
reject((v) => { Object.assign(v, { schemaVersion: 2, plannerVersion: "2.0.0", kneePlans: [] }); });
reject((v) => { Object.assign(v, { schemaVersion: 1, plannerVersion: "1.0.0" }); });
reject((v) => { const action = v.stanceActions[0]; Object.defineProperty(action, "id", { get() { throw new Error("accessor invoked"); }, enumerable: true }); });
const directional = { variant: "ninety", initialState: { clockPosition: 12, headingDegrees: 0 }, transitions: [{ id: "ninety:drop:d", sourceCandidateId: "d", sourceCandidateKind: "drop", cueTimeMs: 3800, cutTimeMs: 3900, authoredBeat: 5, state: { clockPosition: 1, headingDegrees: 30 } }] };
reject((v) => { Object.assign(v, { plans: [...v.plans, directional] }); });
const actions = [{ id: "at-stop", authoredBeat: 4, targetStance: /** @type {const} */ ("right-front") }, { id: "unsafe", authoredBeat: 14, targetStance: /** @type {const} */ ("left-front") }];
// Baker assertions follow its explicit reservation contract below.
const input = { timing, durationMs: 12000, actions, mixedPlan, occupiedIntervalsMs: [], transitionPlans: [{ plan: mixedPlan, recoveryMs: 200 }] };
const before = JSON.stringify(input);
const baked = bakeAuthoredStanceActions(input);
assert.deepEqual(baked, [{ id: "at-stop", authoredBeat: 4, targetStance: "right-front", actionType: "stance_switch", startTimeMs: 2875, endTimeMs: 3875 }]);
assert.equal(JSON.stringify(input), before);
assert.deepEqual(bakeAuthoredStanceActions({ ...input, occupiedIntervalsMs: [{ startMs: 3875, endMs: 4000 }] }), []);
const extraCandidate = { ...actions[0], extra: true };
assert.throws(() => bakeAuthoredStanceActions({ ...input, actions: [extraCandidate] }));
assert.throws(() => bakeAuthoredStanceActions({ ...input, actions: [actions[0], actions[0]] }));
assert.throws(() => bakeAuthoredStanceActions({ ...input, transitionPlans: [] }));
const kneePlan = bakeMusicalKneePlan({ analysis: { schema: "bsgen.musical-analysis", schemaVersion: 1, sections: [], drops: [{ id: "k", chartSeconds: 3.875, strength: 1, confidence: 1, reasons: ["sustained_energy_release"] }] }, durationMs: 12000,
  hands: ["left"], durations: { prepareMs: 100, holdMs: 100, descentMs: 100, recoveryMs: 100 }, handActivityIntervalsMs: [] });
assert.equal(kneePlan.cues.length, 1);
assert.throws(() => validateMusicalVariantAnnotations({ ...fixture(), kneePlans: [kneePlan] }), "knee preparation/contact/recovery conflicts");
assert.deepEqual(bakeAuthoredStanceActions({ ...input, kneePlans: [kneePlan] }), []);
assert.deepEqual(bakeAuthoredStanceActions({ ...input, transitionPlans: [...input.transitionPlans, { plan: /** @type {import('../src/musical-variant-planner.js').StanceTransitionPlan} */ (directional), recoveryMs: 200 }] }), []);
assert.deepEqual(bakeAuthoredStanceActions({ ...input, occupiedIntervalsMs: [{ startMs: 0, endMs: 10000 }, { startMs: 100, endMs: 200 }, { startMs: 1000, endMs: 2000 }] }), [], "nested reservations are merged before binary conflict search");
const atTempo = bakeAuthoredStanceActions({ ...input, actions: [{ id: "tempo", authoredBeat: 10, targetStance: "left-front" }] });
assert.equal(atTempo[0].startTimeMs, 5875);
assert.deepEqual(bakeAuthoredStanceActions({ ...input, actions: [actions[0], { id: "later-overlap", authoredBeat: 5, targetStance: "left-front" }] }).map((a) => a.id), ["at-stop"]);
let invoked = false;
const hostile = { ...actions[0] };
Object.defineProperty(hostile, "authoredBeat", { enumerable: true, get() { invoked = true; return 4; } });
assert.throws(() => bakeAuthoredStanceActions({ ...input, actions: [hostile] }));
assert.equal(invoked, false);
assert.throws(() => bakeAuthoredStanceActions({ ...input, kneePlans: [] }));
assert.throws(() => bakeAuthoredStanceActions({ ...input, actions: [{ ...actions[0], id: mixedPlan.transitions[0].id }] }), "baker and codec both reject transition ID reuse");
// Preserve finish-at12: no unfinished directional excursion is emitted.
for (const variant of /** @type {const} */ (["ninety", "full-circle"])) {
  const plan = bakeMusicalVariantPlan({ analysis: null, timing, durationMs: 12000, occupiedIntervalsMs: [], policy, variant });
  assert.deepEqual(plan.transitions, []); assert.deepEqual(plan.initialState, { clockPosition: 12, headingDegrees: 0 });
}
console.log(`Authored stance: canonical stop/tempo mapping, nonmutation, unsafe omission, closed codec (${negatives} negative cases), finish12 passed`);
