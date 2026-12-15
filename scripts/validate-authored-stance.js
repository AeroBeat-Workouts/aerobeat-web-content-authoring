// @ts-check
import assert from "node:assert/strict";
import { bakeAuthoredStanceActions, bakeAuthoredVariantPlan, bakeMusicalKneePlan, bakeMusicalVariantPlan } from "../src/musical-variant-planner.js";
import { musicalVariantAnnotationsV3Schema, validateMusicalVariantAnnotations, validateMusicalVariantPackageBinding } from "../src/musical-variant-annotations.js";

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
const directional = { variant: "ninety", initialState: { clockPosition: 12, headingDegrees: 0 }, transitions: [1, 2, 1, 12].map((clockPosition, index) => ({ id: `ninety:drop:d${index}`, sourceCandidateId: `d${index}`, sourceCandidateKind: /** @type {const} */ ("drop"), cueTimeMs: 3800 + index * 1000, cutTimeMs: 3900 + index * 1000, authoredBeat: 5 + index, state: { clockPosition, headingDegrees: clockPosition === 12 ? 0 : clockPosition * 30 } })) };
reject((v) => { Object.assign(v, { plans: [...v.plans, directional] }); });
const actions = [{ id: "at-stop", authoredBeat: 4, targetStance: /** @type {const} */ ("right-front") }, { id: "unsafe", authoredBeat: 14, targetStance: /** @type {const} */ ("left-front") }];
// Baker assertions follow its explicit reservation contract below.
const input = { timing, durationMs: 12000, actions, mixedPlan, occupiedIntervalsMs: [], transitionPlans: [{ plan: mixedPlan, recoveryMs: 200 }] };
const before = JSON.stringify(input);
const baked = bakeAuthoredStanceActions(input);
assert.deepEqual(baked, [{ id: "at-stop", authoredBeat: 4, targetStance: "right-front", actionType: "stance_switch", startTimeMs: 2875, endTimeMs: 3875 }]);
assert.equal(JSON.stringify(input), before);
const boxing = { variant: "mixed", initialState: { mode: "boxing" }, transitions: [] };
const boxingInput = { ...input, mixedPlan: boxing, transitionPlans: [], actions: [
  { ...actions[0], authoredBeat: 0 }, actions[1]
] };
const throughout = bakeAuthoredStanceActions(boxingInput);
assert.deepEqual(throughout.map(({ startTimeMs, endTimeMs }) => [startTimeMs, endTimeMs]), [[125, 1125], [9875, 10875]]);
const boxingPacket = { ...fixture(), plans: [boxing], stanceActions: throughout };
assert.equal(validateMusicalVariantAnnotations(boxingPacket), boxingPacket);
assert.throws(() => validateMusicalVariantAnnotations({ ...boxingPacket, plans: [{ ...boxing, initialState: { mode: "flow" } }] }), /Whole stance/);
assert.throws(() => validateMusicalVariantAnnotations({ ...boxingPacket, plans: [{ ...boxing, transitions: mixedPlan.transitions }] }), /alternating Mixed/);
assert.throws(() => validateMusicalVariantAnnotations({ ...boxingPacket, stanceActions: [{ ...throughout[0], endTimeMs: 1124 }] }), /stance span/);
assert.throws(() => bakeAuthoredStanceActions({ ...boxingInput, transitionPlans: [{ plan: { ...boxing, initialState: { mode: "flow" } }, recoveryMs: 0 }] }), /mismatch/);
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
const manualInput = { actions: [{ id: "manual", authoredBeat: 4.123 }], timing, durationMs: 12000, occupiedIntervalsMs: [], policy, variant: /** @type {const} */ ("mixed") };
const manualBefore = JSON.stringify(manualInput);
const manual = bakeAuthoredVariantPlan(manualInput);
assert.equal(manual.transitions[0].sourceCandidateKind, "authored");
assert.equal(manual.transitions[0].id, "mixed:authored:manual");
assert.equal(manual.transitions[0].cutTimeMs, 125 + 4.123 * 500 + 750, "fractional manual beat is exact, not snapped");
assert.equal(JSON.stringify(manualInput), manualBefore);
const manualAnnotations = { ...fixture(), plans: [manual], stanceActions: [] };
validateMusicalVariantAnnotations(manualAnnotations);
assert.throws(() => validateMusicalVariantAnnotations({ ...manualAnnotations, schemaVersion: 1, plannerVersion: "1.0.0" }));
const { stanceActions: omitted, ...legacyManual } = manualAnnotations;
assert.throws(() => validateMusicalVariantAnnotations({ ...legacyManual, schemaVersion: 1, plannerVersion: "1.0.0" }), "v1 forbids authored candidate kind");
assert.throws(() => validateMusicalVariantAnnotations({ ...legacyManual, schemaVersion: 2, plannerVersion: "2.0.0", kneePlans: [kneePlan] }), "v2 forbids authored candidate kind");
assert.deepEqual(bakeAuthoredVariantPlan({ ...manualInput, occupiedIntervalsMs: [{ startMs: 0, endMs: 12000 }] }).transitions, []);
assert.throws(() => bakeAuthoredVariantPlan({ ...manualInput, actions: [manualInput.actions[0], manualInput.actions[0]] }));
const fakeEvidence = { ...manualInput, analysis: null };
assert.throws(() => bakeAuthoredVariantPlan(fakeEvidence), "manual API does not accept detector evidence");
for (const variant of /** @type {const} */ (["ninety", "full-circle"])) {
  for (let count = 0; count <= 25; count++) {
    const complete = bakeAuthoredVariantPlan({ ...manualInput, variant, durationMs: 30000,
      timing: { ...timing, anchorMs: 0, tempoSegments: [{ startBeat: 0, bpm: 120 }], stopSegments: [] },
      actions: Array.from({ length: count }, (_, i) => ({ id: `manual-${i}`, authoredBeat: (i + 1) * 2 })) });
    const cycle = variant === "ninety" ? 2 : 12;
    assert.equal(complete.transitions.length, count - count % cycle);
    if (variant === "ninety" && complete.transitions.length) assert.deepEqual(complete.transitions.slice(0, 2).map((cut) => cut.state), [{ clockPosition: 11, headingDegrees: 330 }, { clockPosition: 12, headingDegrees: 0 }], "manual review is12→11→12, left then right");
    assert.deepEqual(complete.transitions.at(-1)?.state ?? complete.initialState, { clockPosition: 12, headingDegrees: 0 });
    assert.ok(complete.transitions.every((cut) => cut.sourceCandidateKind === "authored" && cut.cutTimeMs < 30000));
    validateMusicalVariantAnnotations({ ...manualAnnotations, durationMs: 30000, plans: [complete] });
  }
}
const authoredMixed = bakeAuthoredVariantPlan({ ...manualInput, actions: [{ id: "enter", authoredBeat: 1 }] });
assert.equal(bakeAuthoredStanceActions({ ...input, mixedPlan: authoredMixed, transitionPlans: [{ plan: authoredMixed, recoveryMs: policy.recoveryMs }] }).length, 2, "stance baker accepts v3 manual global reservations");
const bindingPackage = { packageId: "p", charts: [{ chartId: "b" }, { chartId: "f" }], song: { timing } };
const bindingHash = `sha256:${"a".repeat(64)}`;
validateMusicalVariantPackageBinding(fixture(), bindingPackage, bindingHash);
const driftedStance = fixture(); driftedStance.stanceActions[0].startTimeMs++; driftedStance.stanceActions[0].endTimeMs++;
assert.throws(() => validateMusicalVariantPackageBinding(driftedStance, bindingPackage, bindingHash));
const driftedCut = structuredClone(manualAnnotations); driftedCut.plans[0].transitions[0].cutTimeMs++; driftedCut.plans[0].transitions[0].cueTimeMs++;
assert.throws(() => validateMusicalVariantPackageBinding(driftedCut, bindingPackage, bindingHash));
const unfinished = { ...fixture(), stanceActions: [], plans: [structuredClone(directional)] };
unfinished.plans[0].transitions.pop();
assert.throws(() => validateMusicalVariantAnnotations(unfinished));
const crossed = { ...fixture(), stanceActions: [], plans: [mixedPlan, { ...directional, transitions: directional.transitions.map((cut, index) => ({ ...cut, cueTimeMs: 900 + index * 1000, cutTimeMs: 1000 + index * 1000 })) }] };
assert.throws(() => validateMusicalVariantAnnotations(crossed));
const kneeCross = { ...fixture(), stanceActions: [], kneePlans: [kneePlan], plans: [mixedPlan, directional] };
assert.throws(() => validateMusicalVariantAnnotations(kneeCross));
const lateKnee = structuredClone(kneePlan);
for (const key of Object.keys(lateKnee.cues[0].phases)) Reflect.set(lateKnee.cues[0].phases, key, Reflect.get(lateKnee.cues[0].phases, key) + 6000);
lateKnee.reservations[0].startMs += 6000; lateKnee.reservations[0].endMs += 6000;
const reusedKneeId = { ...fixture(), kneePlans: [lateKnee] }; reusedKneeId.stanceActions[0].id = lateKnee.cues[0].eventId;
assert.throws(() => validateMusicalVariantAnnotations(reusedKneeId));
const atEnd = { ...fixture(), stanceActions: [], policy: { ...policy, recoveryMs: 0 }, plans: [structuredClone(directional)] };
atEnd.plans[0].transitions[3].cutTimeMs = 12000; atEnd.plans[0].transitions[3].cueTimeMs = 11900;
assert.throws(() => validateMusicalVariantAnnotations(atEnd));
// Explicit v3 per-plan durations, without changing the legacy root-policy path.
const durationTiming = { anchorMs: 0, tempoSegments: [{ startBeat: 0, bpm: 120 }], stopSegments: [], timeSignatureSegments: [{ startBeat: 0, numerator: 4, denominator: 4 }] };
const durationPolicy = { ...policy, cueLeadMs: 2400, recoveryMs: 0 };
const durationCommon = { timing: durationTiming, durationMs: 30000, occupiedIntervalsMs: [], policy: durationPolicy };
const durationMixed = bakeAuthoredVariantPlan({ ...durationCommon, variant: "mixed", actions: [{ id: "mode-in", authoredBeat: 10 }, { id: "mode-out", authoredBeat: 50 }] });
const durationNinety = bakeAuthoredVariantPlan({ ...durationCommon, policy: { ...durationPolicy, cueLeadMs: 600 }, variant: "ninety", actions: [{ id: "left", authoredBeat: 20 }, { id: "right", authoredBeat: 24 }] });
const durationStance = bakeAuthoredStanceActions({ timing: durationTiming, durationMs: 30000, occupiedIntervalsMs: [], actions: [{ id: "timed-stance", authoredBeat: 14, targetStance: "right-front" }], mixedPlan: durationMixed, transitionPlans: [{ plan: durationMixed, recoveryMs: 0 }, { plan: durationNinety, recoveryMs: 0 }] });
const durationAnnotations = { ...fixture(), durationMs: 30000, policy: durationPolicy, plans: [durationMixed, durationNinety], stanceActions: durationStance };
validateMusicalVariantAnnotations(durationAnnotations);
assert.deepEqual(durationAnnotations.plans.map((p) => [p.cueDurationMs, ...p.transitions.map((c) => c.cutTimeMs - c.cueTimeMs)]), [[2400, 2400, 2400], [600, 600, 600]]);
assert.equal(durationStance[0].endTimeMs - durationStance[0].startTimeMs, 1000);
for (const invalid of [-1, NaN, Infinity, "600", null, undefined, 601]) {
  const bad = structuredClone(durationAnnotations); Reflect.set(bad.plans[1], "cueDurationMs", invalid);
  assert.throws(() => validateMusicalVariantAnnotations(bad));
}
const durationFallback = structuredClone(durationAnnotations);
Reflect.deleteProperty(durationFallback.plans[0], "cueDurationMs");
validateMusicalVariantAnnotations(durationFallback);
Reflect.deleteProperty(durationFallback.plans[1], "cueDurationMs");
assert.throws(() => validateMusicalVariantAnnotations(durationFallback), "fallback root2400 cannot silently admit600ms turns");
const durationTouch = structuredClone(durationAnnotations);
Object.assign(durationTouch, { activityIntervalsMs: [{ startMs: 0, endMs: 2600 }] });
assert.throws(() => validateMusicalVariantAnnotations(durationTouch), "full2400ms mode preparation stays reserved");
let durationGetterInvoked = false;
const durationAccessor = structuredClone(durationAnnotations);
Object.defineProperty(durationAccessor.plans[1], "cueDurationMs", { enumerable: true, get() { durationGetterInvoked = true; return 600; } });
assert.throws(() => validateMusicalVariantAnnotations(durationAccessor));
assert.equal(durationGetterInvoked, false);
const { stanceActions: legacyOmitted, ...legacyDurations } = fixture();
Object.assign(legacyDurations.plans[0], { cueDurationMs: 100 });
assert.throws(() => validateMusicalVariantAnnotations({ ...legacyDurations, schemaVersion: 1, plannerVersion: "1.0.0" }));
assert.throws(() => validateMusicalVariantAnnotations({ ...legacyDurations, schemaVersion: 2, plannerVersion: "2.0.0", kneePlans: [kneePlan] }));
console.log("V3 exact mode2400/turn600/stance1000, legacy fallback/closed versions, malformed duration, activity and accessor checks passed");
console.log("V3 binding/concurrent global/knee identity/forward-finish: 7 focused negative gates passed");
console.log(`Authored globals: direct fractional beat/stop mapping, v3-only evidence kind, nonmutation, unsafe omission, 52 finish12 prefixes passed`);
console.log(`Authored stance: canonical stop/tempo mapping, nonmutation, unsafe omission, closed codec (${negatives} negative cases), finish12 passed`);
