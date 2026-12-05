// @ts-check
import assert from "node:assert/strict";
import { musicalVariantAnnotationsV4Schema, validateMusicalVariantAnnotations, validateMusicalVariantPackageBinding } from "../src/musical-variant-annotations.js";

// Source-only codec fixture, not a musical planner or physical acceptance.
function fixture() {
  return {
    schema: "aerobeat.musical-variants", schemaVersion: 4, plannerVersion: "4.0.0", durationMs: 20000,
    policy: { recoveryMs: 100, maximumShiftMs: 0, minimumSpacingMs: 500, beatStep: 0.25 },
    lateJudgementMs: 1000, activityIntervalsMs: [], chartBindings: [{ packageId: "p", packageHash: `sha256:${"a".repeat(64)}`, chartIds: ["f"] }], stanceActions: [],
    plans: [{ variant: "lane-turns", initialState: { clockPosition: 12, headingDegrees: 0 }, transitions: [1, 3, 6, 3, 1, 12].map((clockPosition, index) => ({
      id: `lane-turns:authored:c${index}`, sourceCandidateId: `c${index}`, sourceCandidateKind: "authored",
      cueTimeMs: (index + 1) * 2000 - (index + 1) * 100, cutTimeMs: (index + 1) * 2000, authoredBeat: (index + 1) * 4,
      state: { clockPosition, headingDegrees: clockPosition === 12 ? 0 : clockPosition * 30 }
    })) }]
  };
}
const valid = fixture(), before = JSON.stringify(valid);
assert.equal(validateMusicalVariantAnnotations(valid), valid);
assert.equal(JSON.stringify(valid), before);
assert.deepEqual(JSON.parse(before), valid);
assert.equal(musicalVariantAnnotationsV4Schema.properties.schemaVersion.const, 4);
const timing = { anchorMs: 0, tempoSegments: [{ startBeat: 0, bpm: 120 }], stopSegments: [], timeSignatureSegments: [{ startBeat: 0, numerator: 4, denominator: 4 }] };
const pkg = { packageId: "p", charts: [{ chartId: "f" }], song: { timing } };
assert.equal(validateMusicalVariantPackageBinding(valid, pkg, valid.chartBindings[0].packageHash), valid);
const empty = fixture(); empty.plans[0].transitions = [];
validateMusicalVariantAnnotations(empty);
const pair = fixture(); pair.plans[0].transitions = [pair.plans[0].transitions[0], { ...pair.plans[0].transitions[1], state: { clockPosition: 12, headingDegrees: 0 } }];
validateMusicalVariantAnnotations(pair); // No multiple-of12 requirement.
let negatives = 0;
/** @param {(v: ReturnType<typeof fixture>) => void} mutate */
function reject(mutate) { const value = fixture(); mutate(value); assert.throws(() => validateMusicalVariantAnnotations(value)); negatives++; }
reject((v) => { v.schemaVersion = 3; v.plannerVersion = "3.0.0"; });
reject((v) => { v.schemaVersion = 5; });
reject((v) => { v.plannerVersion = "3.0.0"; });
reject((v) => { Object.assign(v.policy, { cueLeadMs: 100 }); });
reject((v) => { Object.assign(v.plans[0], { cueDurationMs: 100 }); });
reject((v) => { v.plans[0].variant = "ninety"; });
reject((v) => { v.plans[0].variant = "full-circle"; });
reject((v) => { v.plans = []; });
reject((v) => { v.plans.push(v.plans[0]); });
reject((v) => { v.plans[0].initialState.clockPosition = 1; });
reject((v) => { v.plans[0].transitions[0].state = { clockPosition: 12, headingDegrees: 0 }; });
reject((v) => { v.plans[0].transitions[0].state = { clockPosition: 4, headingDegrees: 120 }; });
reject((v) => { v.plans[0].transitions[0].state.headingDegrees = 60; });
reject((v) => { v.plans[0].transitions.pop(); });
reject((v) => { v.durationMs = 12000; });
reject((v) => { v.plans[0].transitions[0].cueTimeMs = 2000; });
reject((v) => { v.plans[0].transitions[0].cueTimeMs = 2001; });
reject((v) => { v.plans[0].transitions[0].cueTimeMs = NaN; });
reject((v) => { v.plans[0].transitions[1].cutTimeMs = 2000; });
reject((v) => { v.plans[0].transitions[1].cueTimeMs = 2100; });
reject((v) => { v.plans[0].transitions[1].authoredBeat = 4; });
reject((v) => { v.plans[0].transitions[1].id = v.plans[0].transitions[0].id; });
reject((v) => { Object.assign(v, { activityIntervalsMs: [{ startMs: 2000, endMs: 2100 }] }); });
reject((v) => { v.policy.beatStep = 0; });
// Every object level stays closed; unknown aliases are never normalized away.
for (const pick of [v => v, v => v.policy, v => v.chartBindings[0], v => v.plans[0], v => v.plans[0].initialState, v => v.plans[0].transitions[0], v => v.plans[0].transitions[0].state]) {
  reject((v) => { Object.assign(pick(v), { extra: true }); });
}
const wrongBeat = fixture(); wrongBeat.plans[0].transitions[0].authoredBeat++;
assert.throws(() => validateMusicalVariantPackageBinding(wrongBeat, pkg, valid.chartBindings[0].packageHash));
const mixed = { variant: "mixed", cueDurationMs: 400, initialState: { mode: "flow" }, transitions: [{ id: "mixed:authored:m", sourceCandidateId: "m", sourceCandidateKind: "authored", cueTimeMs: 14600, cutTimeMs: 15000, authoredBeat: 30, state: { mode: "boxing" } }] };
const combined = { ...fixture(), plans: [mixed, fixture().plans[0]], stanceActions: [{ id: "s", actionType: "stance_switch", targetStance: "left-front", authoredBeat: 32, startTimeMs: 16000, endTimeMs: 17000 }] };
validateMusicalVariantPackageBinding(combined, pkg, valid.chartBindings[0].packageHash);
for (const bad of [
  { ...combined, plans: [mixed] },
  { ...combined, plans: [combined.plans[1], mixed] },
  { ...combined, plans: [{ ...mixed, cueDurationMs: 401 }, combined.plans[1]] },
  { ...combined, plans: [{ ...mixed, cueDurationMs: undefined }, combined.plans[1]] },
  { ...combined, plans: [Object.fromEntries(Object.entries(mixed).filter(([key]) => key !== "cueDurationMs")), combined.plans[1]] },
  { ...combined, stanceActions: [{ ...combined.stanceActions[0], startTimeMs: 13000, endTimeMs: 14000 }] }
]) assert.throws(() => validateMusicalVariantAnnotations(bad));
// V3 never gains variable-angle lane-turns admission or new policy semantics.
assert.throws(() => validateMusicalVariantAnnotations({ ...combined, schemaVersion: 3, plannerVersion: "3.0.0", policy: { ...combined.policy, cueLeadMs: 400 } }));
for (const version of [1, 2, 3]) {
  const { stanceActions: removedStances, ...base } = fixture();
  const legacy = { ...base, schemaVersion: version, plannerVersion: `${version}.0.0`, policy: { ...base.policy, cueLeadMs: 100 },
    ...(version === 3 ? { stanceActions: [] } : {}),
    ...(version === 2 ? { kneePlans: [{ hands: ["left"], durations: { prepareMs: 1, holdMs: 1, descentMs: 1, recoveryMs: 1 }, cues: [], reservations: [] }] } : {}),
    plans: [{ variant: "ninety", initialState: { clockPosition: 12, headingDegrees: 0 }, transitions: [] }] };
  validateMusicalVariantAnnotations(legacy);
  const oldBigJump = { ...legacy, plans: [{ ...legacy.plans[0], transitions: [{ id: "ninety:drop:old90", sourceCandidateId: "old90", sourceCandidateKind: "drop", cueTimeMs: 1900, cutTimeMs: 2000, authoredBeat: 4, state: { clockPosition: 3, headingDegrees: 90 } }] }] };
  assert.throws(() => validateMusicalVariantAnnotations(oldBigJump), `old v${version} ninety still rejects literal90 jumps`);
}
console.log(`mixed-angle v4 source codec: valid ±30/60/90, empty/pair/Mixed/stance binding; ${negatives + 11} strict negatives passed`);
