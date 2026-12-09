// @ts-check
import assert from "node:assert/strict";
import { bakeMusicalVariantPlan, musicalVariantAnnotationsSchema, validateMusicalVariantAnnotations } from "@aerobeat/web-content-authoring";
import * as subpath from "@aerobeat/web-content-authoring/musical-variant-annotations";
import { maximumAuthoredTimelineMs } from "@aerobeat/web-contracts/authored-timing";

assert.equal(subpath.validateMusicalVariantAnnotations, validateMusicalVariantAnnotations);
assert.equal(subpath.musicalVariantAnnotationsSchema, musicalVariantAnnotationsSchema);
const timing = { anchorMs: 0, tempoSegments: [{ startBeat: 0, bpm: 137 }], stopSegments: [], timeSignatureSegments: [{ startBeat: 0, numerator: 4, denominator: 4 }] };
const policy = { cueLeadMs: 200, recoveryMs: 300, maximumShiftMs: 600, minimumSpacingMs: 1000, beatStep: 0.25 };
const analysis = { schema: "bsgen.musical-analysis", schemaVersion: 1, sections: [], drops: Array.from({ length: 16 }, (_, i) => ({ id: `drop-${i}`, chartSeconds: 2 + 2 * i, strength: 0.8, confidence: 0.7, reasons: ["sustained_energy_release"] })) };
const variants = /** @type {const} */ (["mixed", "ninety", "full-circle"]);
function fixture(empty = false) {
  return {
    schema: "aerobeat.musical-variants", schemaVersion: 1, plannerVersion: "1.0.0", durationMs: 100_000,
    policy: { ...policy }, lateJudgementMs: 1000, activityIntervalsMs: [{ startMs: 90_000, endMs: 91_000 }],
    chartBindings: [{ packageId: "package-a", packageHash: `sha256:${"a".repeat(64)}`, chartIds: ["boxing", "flow"] }],
    plans: variants.map((variant) => bakeMusicalVariantPlan({ analysis: empty ? null : analysis, timing, policy, durationMs: 100_000, occupiedIntervalsMs: [], variant }))
  };
}
const positive = fixture();
const before = JSON.stringify(positive);
assert.equal(validateMusicalVariantAnnotations(positive), positive);
assert.equal(JSON.stringify(positive), before);
assert.ok(positive.plans[0].transitions.some((cut) => !Number.isInteger(cut.cutTimeMs)));
validateMusicalVariantAnnotations(fixture(true));
for (const plan of positive.plans) validateMusicalVariantAnnotations({ ...positive, plans: [plan] });

/** @param {(value: ReturnType<typeof fixture>) => void} mutate */
function reject(mutate) {
  const value = structuredClone(positive);
  mutate(value);
  assert.throws(() => validateMusicalVariantAnnotations(value), (error) => error instanceof TypeError || error instanceof RangeError);
}
// Every object boundary rejects extra fields; every required field is mandatory.
const objects = [positive, positive.policy, positive.activityIntervalsMs[0], positive.chartBindings[0], ...positive.plans,
  ...positive.plans.flatMap((plan) => [plan.initialState, plan.transitions[0], plan.transitions[0].state])];
for (const object of objects) {
  const bad = structuredClone(positive);
  // Replace by path through an independent clone so the real planner output stays untouched.
  /** @param {unknown} node @returns {boolean} */
  function patch(node) {
    if (!node || typeof node !== "object") return false;
    if (JSON.stringify(node) === JSON.stringify(object)) {
      Object.assign(node, { extra: true });
      return true;
    }
    return Object.values(node).some(patch);
  }
  assert.ok(patch(bad));
  assert.throws(() => validateMusicalVariantAnnotations(bad));
}
for (const key of Object.keys(positive)) {
  const bad = /** @type {Record<string, unknown>} */ (structuredClone(positive));
  delete bad[key];
  assert.throws(() => validateMusicalVariantAnnotations(bad));
}
reject((v) => { v.schema = "other"; });
reject((v) => { v.schemaVersion = 2; });
reject((v) => { v.plannerVersion = "1.0.1"; });
for (const invalid of [NaN, Infinity, -1, maximumAuthoredTimelineMs + 1]) {
  reject((v) => { v.durationMs = invalid; });
  reject((v) => { v.lateJudgementMs = invalid; });
  for (const field of ["cueLeadMs", "recoveryMs", "maximumShiftMs", "minimumSpacingMs", "beatStep"]) {
    if (invalid === maximumAuthoredTimelineMs + 1) continue;
    reject((v) => { Object.assign(v.policy, { [field]: invalid }); });
  }
}
reject((v) => { v.policy.beatStep = 0; });
reject((v) => { v.activityIntervalsMs[0].endMs = 89_000; });
const lateReservation = fixture();
lateReservation.activityIntervalsMs = [{ startMs: 99_000, endMs: 101_000 }, { startMs: 110_000, endMs: maximumAuthoredTimelineMs }];
assert.equal(validateMusicalVariantAnnotations(lateReservation), lateReservation);
reject((v) => { v.activityIntervalsMs[0].endMs = maximumAuthoredTimelineMs + 1; });
reject((v) => { v.activityIntervalsMs = [{ startMs: v.plans[0].transitions[0].cueTimeMs, endMs: v.plans[0].transitions[0].cueTimeMs }]; });
for (const hash of ["a".repeat(64), `sha256:${"A".repeat(64)}`, "sha256:abc"]) reject((v) => { v.chartBindings[0].packageHash = hash; });
reject((v) => { v.chartBindings = []; });
reject((v) => { v.chartBindings.push(v.chartBindings[0]); });
reject((v) => { v.chartBindings = [{ ...v.chartBindings[0], packageId: "z" }, v.chartBindings[0]]; });
reject((v) => { v.chartBindings[0].chartIds = []; });
reject((v) => { v.chartBindings[0].chartIds = ["flow", "boxing"]; });
reject((v) => { v.chartBindings[0].chartIds = ["flow", "flow"]; });
reject((v) => { v.plans = []; });
reject((v) => { v.plans.reverse(); });
reject((v) => { v.plans[1] = v.plans[0]; });
reject((v) => { Object.assign(v.plans[0].initialState, { mode: "boxing" }); });
reject((v) => { Object.assign(v.plans[0].transitions[0].state, { mode: "flow" }); });
reject((v) => { v.plans[0].initialState = { clockPosition: 12, headingDegrees: 0 }; });
for (const state of [{ clockPosition: 0, headingDegrees: 0 }, { clockPosition: 12.5, headingDegrees: 0 }, { clockPosition: 12, headingDegrees: 360 }, { clockPosition: 1, headingDegrees: 0 }]) {
  reject((v) => { v.plans[1].initialState = state; });
}
reject((v) => { v.plans[1].transitions[2].state = { clockPosition: 3, headingDegrees: 90 }; });
reject((v) => { v.plans[2].transitions[11].state = { clockPosition: 1, headingDegrees: 30 }; });
reject((v) => { v.plans[0].transitions[1].id = v.plans[0].transitions[0].id; });
reject((v) => { v.plans[0].transitions.reverse(); });
reject((v) => { v.plans[0].transitions[0].cueTimeMs += 1; });
reject((v) => { v.plans[0].transitions[0].cutTimeMs = v.durationMs + 1; });
reject((v) => { v.policy.recoveryMs = v.durationMs; });
reject((v) => { v.policy.minimumSpacingMs = v.durationMs; });
reject((v) => { v.plans[0].transitions[0].authoredBeat = NaN; });
reject((v) => { v.plans[0].transitions[1].authoredBeat = v.plans[0].transitions[0].authoredBeat; });
reject((v) => { Object.assign(v.plans[0].transitions[0], { sourceCandidateKind: "other" }); });
reject((v) => { v.plans[0].transitions[0].sourceCandidateId = ""; });
// Preparation intervals may not touch even when minimum cut spacing permits it.
reject((v) => {
  const a = v.plans[0].transitions[0], b = v.plans[0].transitions[1];
  b.cutTimeMs = a.cutTimeMs + policy.recoveryMs + policy.cueLeadMs;
  b.cueTimeMs = b.cutTimeMs - policy.cueLeadMs;
  v.policy.minimumSpacingMs = 0;
});
// Closed schema recursively: every object schema has explicit false, no catchall.
/** @param {unknown} node */
function closed(node) {
  if (!node || typeof node !== "object") return;
  const record = /** @type {Record<string, unknown>} */ (node);
  if (record.type === "object") assert.equal(record.additionalProperties, false);
  for (const value of Object.values(record)) closed(value);
}
closed(musicalVariantAnnotationsSchema);
process.stdout.write("musical variant annotations: all focused assertions passed\n");
