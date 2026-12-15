// @ts-check
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { bakeMusicalKneePlan, bakeMusicalVariantPlan } from "@aerobeat/web-content-authoring/musical-variant-planner";
import {
  musicalVariantAnnotationsSchema, musicalVariantAnnotationsV2Schema, musicalVariantAnnotationsV5Schema,
  validateMusicalKneePlan, validateMusicalVariantAnnotations, validateMusicalVariantPackageBinding
} from "@aerobeat/web-content-authoring/musical-variant-annotations";
import { maximumAuthoredTimelineMs } from "@aerobeat/web-contracts/authored-timing";

const durationMs = 20_000;
const durations = { prepareMs: 500.1, holdMs: 700.2, descentMs: 300.3, recoveryMs: 800.4 };
const analysis = { schema: "bsgen.musical-analysis", schemaVersion: 1, sections: [], drops: [3.317, 7.319, 11.321].map((chartSeconds, index) => ({
  id: `drop-${index}`, chartSeconds, strength: 0.8, confidence: 0.7, reasons: ["sustained_energy_release"]
})) };
const policy = { cueLeadMs: 200, recoveryMs: 300, maximumShiftMs: 600, minimumSpacingMs: 1000, beatStep: 0.25 };
const timing = { anchorMs: 0, tempoSegments: [{ startBeat: 0, bpm: 120 }], stopSegments: [], timeSignatureSegments: [{ startBeat: 0, numerator: 4, denominator: 4 }] };
const packageHash = `sha256:${"a".repeat(64)}`;
/** @param {readonly ("left" | "right")[]} hands @param {boolean} [empty] */
function kneePlan(hands, empty = false) {
  return bakeMusicalKneePlan({ analysis: empty ? null : analysis, durationMs, hands, durations, handActivityIntervalsMs: [] });
}
function v1Fixture() {
  return {
    schema: "aerobeat.musical-variants", schemaVersion: 1, plannerVersion: "1.0.0", durationMs,
    policy: { ...policy }, lateJudgementMs: 1000, activityIntervalsMs: [],
    chartBindings: [{ packageId: "package-a", packageHash, chartIds: ["boxing", "flow"] }],
    plans: [bakeMusicalVariantPlan({ analysis, timing, policy, durationMs, occupiedIntervalsMs: [], variant: "mixed" })]
  };
}
function fixture() {
  // Lexical hands.join('+') order is left, left+right, right (not length order).
  return { ...v1Fixture(), schemaVersion: 2, plannerVersion: "2.0.0", kneePlans: [kneePlan(["left"]), kneePlan(["left", "right"]), kneePlan(["right"])] };
}

/** @param {unknown} value @returns {Record<string, unknown>} */
function record(value) {
  assert.ok(value !== null && typeof value === "object");
  return /** @type {Record<string, unknown>} */ (value);
}
/** @param {unknown} value @param {(string | number)[]} path @returns {Record<string, unknown>} */
function at(value, path) {
  for (const key of path) value = record(value)[key];
  return record(value);
}
let rejected = 0;
/** @param {(value: ReturnType<typeof fixture>) => void} mutate @param {string} label */
function reject(mutate, label) {
  const value = structuredClone(positive);
  mutate(value);
  assert.throws(() => validateMusicalVariantAnnotations(value), (error) => error instanceof TypeError || error instanceof RangeError, label);
  rejected += 1;
}
/** @param {(string | number)[]} path @param {unknown} value */
function rejectField(path, value) {
  reject((root) => { at(root, path.slice(0, -1))[path.at(-1) ?? ""] = value; }, `reject ${path.join(".")} = ${String(value)}`);
}

const positive = fixture();
const before = JSON.stringify(positive);
assert.equal(validateMusicalVariantAnnotations(positive), positive);
for (const plan of positive.kneePlans) {
  assert.equal(validateMusicalKneePlan(plan, durationMs), plan);
  assert.equal(plan.cues.length, 3);
  for (const cue of plan.cues) {
    const contact = analysis.drops.find((drop) => drop.id === cue.sourceCandidateId)?.chartSeconds;
    assert.notEqual(contact, undefined);
    const contactMs = Number(contact) * 1000;
    // Match the planner's successive subtractions, not an algebraic regrouping.
    const descentStartMs = contactMs - durations.descentMs;
    const holdStartMs = descentStartMs - durations.holdMs;
    const prepareStartMs = holdStartMs - durations.prepareMs;
    assert.deepEqual(cue.phases, { prepareStartMs, holdStartMs, descentStartMs, contactMs, recoveryEndMs: contactMs + durations.recoveryMs });
    assert.equal(cue.eventId, `knee:${plan.hands.join("+")}:drop:${cue.sourceCandidateId}`);
    assert.equal(cue.actionType, `knee_drop_${cue.endpointSide}`);
    assert.deepEqual(cue.placement, { kind: "calibrated_upper_reach", side: cue.endpointSide });
  }
  assert.equal(validateMusicalVariantAnnotations({ ...positive, kneePlans: [plan] }).kneePlans[0], plan);
}
assert.deepEqual(positive.kneePlans[1].cues.map((cue) => cue.endpointSide), ["left", "right", "left"]);
const packageRecord = { packageId: "package-a", charts: [{ chartId: "flow" }, { chartId: "boxing" }] };
assert.equal(validateMusicalVariantPackageBinding(positive, packageRecord, packageHash), positive);
assert.equal(JSON.stringify(positive), before, "helpers must not mutate input");
assert.equal(validateMusicalVariantAnnotations(JSON.parse(before)).schemaVersion, 2);

// Empty plans from actual missing evidence and from fully blocked drops are valid.
for (const hands of /** @type {const} */ ([["left"], ["left", "right"], ["right"]])) {
  const empty = kneePlan(hands, true);
  const blocked = bakeMusicalKneePlan({ analysis, durationMs, hands, durations,
    handActivityIntervalsMs: [{ hands, startMs: 0, endMs: durationMs }] });
  for (const plan of [empty, blocked]) {
    assert.deepEqual(plan.cues, []);
    assert.deepEqual(plan.reservations, []);
    assert.equal(validateMusicalKneePlan(plan, durationMs), plan);
    validateMusicalVariantAnnotations({ ...positive, kneePlans: [plan] });
  }
}
// Exact song boundaries remain valid.
const boundary = bakeMusicalKneePlan({ analysis: { ...analysis, drops: [{ ...analysis.drops[0], chartSeconds: 1.5 }] },
  durationMs: 2300, hands: ["left"], durations: { prepareMs: 500, holdMs: 700, descentMs: 300, recoveryMs: 800 }, handActivityIntervalsMs: [] });
assert.equal(boundary.cues.length, 1);
assert.equal(validateMusicalKneePlan(boundary, 2300), boundary);
assert.throws(() => validateMusicalKneePlan(boundary, 2299));
for (const invalid of [-1, NaN, Infinity, "20000", undefined, maximumAuthoredTimelineMs + 1]) {
  // @ts-expect-error Deliberately exercise malformed runtime duration types.
  assert.throws(() => validateMusicalKneePlan(positive.kneePlans[0], invalid));
}

// Pin the pre-v2 v1 schema and preserve acceptance of its actual planner output.
assert.equal(createHash("sha256").update(JSON.stringify(musicalVariantAnnotationsSchema)).digest("hex"), "b33c255e7b816302d39a6c4a22dcef8a2159805328a4c7eba104654f25dddba4");
const v1 = v1Fixture(), v1Before = JSON.stringify(v1);
assert.equal(validateMusicalVariantAnnotations(v1), v1);
assert.equal(validateMusicalVariantPackageBinding(v1, packageRecord, packageHash), v1);
assert.equal(JSON.stringify(v1), v1Before);
assert.throws(() => validateMusicalVariantAnnotations({ ...v1, kneePlans: [] }));
assert.equal(musicalVariantAnnotationsV2Schema.properties.schemaVersion.const, 2);
assert.equal(musicalVariantAnnotationsV2Schema.properties.plannerVersion.const, "2.0.0");
assert.deepEqual([...musicalVariantAnnotationsV2Schema.required].sort(), [...musicalVariantAnnotationsSchema.required, "kneePlans"].sort());
/** @param {unknown} node */
function closed(node) {
  if (node === null || typeof node !== "object") return;
  const object = record(node);
  if (object.type === "object") assert.equal(object.additionalProperties, false, "every schema object is closed");
  for (const child of Object.values(object)) closed(child);
}
closed(musicalVariantAnnotationsSchema);
closed(musicalVariantAnnotationsV2Schema);

// Every required field at each knee object boundary is mandatory; aliases fail.
const paths = [[], ["kneePlans", 0], ["kneePlans", 0, "durations"], ["kneePlans", 0, "cues", 0],
  ["kneePlans", 0, "cues", 0, "phases"], ["kneePlans", 0, "cues", 0, "placement"], ["kneePlans", 0, "reservations", 0]];
for (const path of paths) {
  reject((root) => { at(root, path).extra = true; }, `closed ${path.join(".")}`);
  for (const key of Object.keys(at(positive, path))) {
    reject((root) => { delete at(root, path)[key]; }, `required ${[...path, key].join(".")}`);
  }
}
for (const [version, planner] of [[1, "2.0.0"], [2, "1.0.0"], [3, "2.0.0"], [2, "2.0.1"], ["2", "2.0.0"]]) {
  reject((root) => { Object.assign(root, { schemaVersion: version, plannerVersion: planner }); }, "explicit supported version pair");
}
rejectField(["schema"], "other");
rejectField(["kneePlans"], []);
reject((root) => { root.kneePlans.reverse(); }, "canonical profile order");
reject((root) => { root.kneePlans[1] = root.kneePlans[0]; }, "unique hand profiles");
reject((root) => { root.kneePlans.push(root.kneePlans[0]); }, "at most three profiles");
for (const hands of [[], ["right", "left"], ["left", "left"], ["foot"], ["left", "right", "left"], null]) {
  for (const path of [["kneePlans", 0, "hands"], ["kneePlans", 0, "cues", 0, "hands"], ["kneePlans", 0, "reservations", 0, "hands"]]) rejectField(path, hands);
}
rejectField(["kneePlans", 0, "cues", 0, "hands"], ["right"]);
rejectField(["kneePlans", 1, "reservations", 0, "hands"], ["left"]);
for (const field of Object.keys(durations)) {
  for (const invalid of [0, -1, NaN, Infinity, "500", undefined, maximumAuthoredTimelineMs + 1]) rejectField(["kneePlans", 0, "durations", field], invalid);
}
for (const field of Object.keys(positive.kneePlans[0].cues[0].phases)) {
  const path = ["kneePlans", 0, "cues", 0, "phases", field];
  for (const invalid of [-1, NaN, Infinity, "3000", durationMs + 1]) rejectField(path, invalid);
  rejectField(path, Number(record(positive.kneePlans[0].cues[0].phases)[field]) + 1);
}
// Wrong endpoint, action or placement must not reinterpret a cue as a legacy leg.
for (const action of ["knee_left", "knee_right", "knee_drop_right", "straight_left", "other"]) rejectField(["kneePlans", 0, "cues", 0, "actionType"], action);
for (const side of ["right", "both", "foot", null]) rejectField(["kneePlans", 0, "cues", 0, "endpointSide"], side);
rejectField(["kneePlans", 0, "cues", 0, "placement", "kind"], "authored_cell");
rejectField(["kneePlans", 0, "cues", 0, "placement", "side"], "right");
reject((root) => { Object.assign(root.kneePlans[1].cues[1], { endpointSide: "left", actionType: "knee_drop_left", placement: { kind: "calibrated_upper_reach", side: "left" } }); }, "both-hand accepted cues alternate endpoints");
for (const eventId of ["", "knee:left:drop:wrong", "knee:right:drop:drop-0", "legacy-id"]) rejectField(["kneePlans", 0, "cues", 0, "eventId"], eventId);
rejectField(["kneePlans", 0, "cues", 0, "sourceCandidateId"], "");
rejectField(["kneePlans", 0, "cues", 0, "sourceCandidateId"], "wrong");
rejectField(["kneePlans", 0, "cues", 0, "eventId"], "e".repeat(281));
// Keep derived identities and reservation correspondence valid so the candidate
// limit, rather than a mismatched event identity, is what rejects this record.
reject((root) => {
  const candidate = "c".repeat(257), eventId = `knee:left:drop:${candidate}`;
  root.kneePlans[0].cues[0].sourceCandidateId = candidate;
  root.kneePlans[0].cues[0].eventId = eventId;
  root.kneePlans[0].reservations[0].eventId = eventId;
}, "bounded source candidate identity");
reject((root) => { root.kneePlans[0].cues[1] = structuredClone(root.kneePlans[0].cues[0]); root.kneePlans[0].reservations[1] = structuredClone(root.kneePlans[0].reservations[0]); }, "duplicate event identities");
reject((root) => { root.kneePlans[0].cues.reverse(); root.kneePlans[0].reservations.reverse(); }, "chronological cue order");
reject((root) => { root.kneePlans[0].reservations.reverse(); }, "matching reservation order");
reject((root) => { root.kneePlans[0].reservations.pop(); }, "one reservation per cue");
reject((root) => { root.kneePlans[0].reservations.push(structuredClone(root.kneePlans[0].reservations[0])); }, "no extra reservation");
reject((root) => { root.kneePlans[0].cues = []; }, "no orphan reservations");
for (const [field, value] of [["eventId", "wrong"], ["startMs", 0], ["endMs", durationMs], ["startMs", -1], ["endMs", NaN]]) rejectField(["kneePlans", 0, "reservations", 0, String(field)], value);
// Preserve all phase equations while forcing two closed reservations to touch.
reject((root) => {
  const plan = bakeMusicalKneePlan({ analysis, durationMs, hands: ["left"],
    durations: { prepareMs: 500, holdMs: 700, descentMs: 300, recoveryMs: 800 }, handActivityIntervalsMs: [] });
  plan.cues[0].phases = { prepareStartMs: 1500, holdStartMs: 2000, descentStartMs: 2700, contactMs: 3000, recoveryEndMs: 3800 };
  plan.cues[1].phases = { prepareStartMs: 3800, holdStartMs: 4300, descentStartMs: 5000, contactMs: 5300, recoveryEndMs: 6100 };
  for (let index = 0; index < 2; index += 1) {
    plan.reservations[index].startMs = plan.cues[index].phases.prepareStartMs;
    plan.reservations[index].endMs = plan.cues[index].phases.recoveryEndMs;
  }
  root.kneePlans[0] = plan;
}, "closed preparation/recovery spans must not touch");
assert.throws(() => validateMusicalVariantPackageBinding(positive, packageRecord, `sha256:${"b".repeat(64)}`));
assert.throws(() => validateMusicalVariantPackageBinding(positive, { ...packageRecord, charts: [{ chartId: "flow" }] }, packageHash));
process.stdout.write(`musical knee annotations: planner outputs, v1/v2 closure, same-reference binding and ${rejected} malformed cases passed\n`);

assert.equal(musicalVariantAnnotationsV5Schema.properties.plannerVersion.const, "5.0.0");
const mixed = { variant: "mixed", initialState: { mode: "flow" }, cueDurationMs: 2400, transitions: [] };
const boxing = { ...mixed, initialState: { mode: "boxing" } };
for (const old of [v1Fixture(), fixture()]) {
  assert.throws(() => validateMusicalVariantAnnotations({ ...old, plans: [{ variant: "mixed", initialState: boxing.initialState, transitions: [] }] }), /alternating Mixed/);
}
const stance = { id: "last", actionType: "stance_switch", targetStance: "left-front", authoredBeat: 38, startTimeMs: 19000, endTimeMs: 20000 };
for (const turns of [false, true]) {
  const { cueLeadMs, ...turnPolicy } = policy;
  const route = { variant: turns ? "lane-turns" : "full-circle", initialState: { clockPosition: 12, headingDegrees: 0 }, transitions: [] };
  const legacy = { ...fixture(), schemaVersion: turns ? 4 : 3, plannerVersion: turns ? "4.0.0" : "3.0.0",
    policy: turns ? turnPolicy : policy, plans: [mixed, route], stanceActions: [] };
  assert.equal(validateMusicalVariantAnnotations(legacy), legacy);
  validateMusicalVariantAnnotations({ ...legacy, plans: [boxing, route], stanceActions: [stance] });
  const next = { ...legacy, schemaVersion: 5, plannerVersion: "5.0.0" };
  assert.throws(() => validateMusicalVariantAnnotations(next), /endpoint/);
  for (const plan of next.kneePlans) {
    validateMusicalKneePlan(plan, durationMs);
    assert.equal(plan.cues.length, 3);
    for (const [index, cue] of plan.cues.entries()) {
      const side = index === 1 ? "right" : "left";
      cue.endpointSide = cue.placement.side = side;
      cue.actionType = side === "left" ? "knee_drop_left" : "knee_drop_right";
    }
    assert.equal(validateMusicalKneePlan(plan, durationMs, 5), plan);
    for (const index of [0, 1]) {
      const bad = structuredClone(plan), cue = bad.cues[index];
      cue.endpointSide = cue.placement.side = index ? "left" : "right";
      cue.actionType = index ? "knee_drop_left" : "knee_drop_right";
      assert.throws(() => validateMusicalKneePlan(bad, durationMs, 5), /endpoint/);
    }
    for (const path of [["actionType"], ["placement", "side"]]) {
      const bad = structuredClone(plan);
      at(bad.cues[0], path.slice(0, -1))[path[path.length - 1]] = path.length === 1 ? "knee_drop_right" : "right";
      assert.throws(() => validateMusicalKneePlan(bad, durationMs, 5), /endpoint/);
    }
    for (const key of Object.keys(plan.durations)) {
      const bad = structuredClone(plan);
      record(bad.durations)[key] = 0;
      assert.throws(() => validateMusicalKneePlan(bad, durationMs, 5), /positive/);
    }
    for (const key of Object.keys(plan.cues[0].phases)) {
      const bad = structuredClone(plan), phases = record(bad.cues[0].phases);
      phases[key] = Number(phases[key]) + 1;
      assert.throws(() => validateMusicalKneePlan(bad, durationMs, 5), /phase timing/);
    }
  }
  assert.throws(() => validateMusicalVariantAnnotations(legacy), /endpoint/);
  assert.equal(validateMusicalVariantPackageBinding(next, { ...packageRecord, song: { timing } }, packageHash), next);
  const boxingPacket = { ...next, plans: [boxing, route], stanceActions: [stance] };
  assert.equal(validateMusicalVariantPackageBinding(boxingPacket, { ...packageRecord, song: { timing } }, packageHash), boxingPacket);
  validateMusicalVariantAnnotations({ ...next, plans: [route] });
  assert.throws(() => validateMusicalVariantAnnotations({ ...next, policy: turns ? policy : turnPolicy }));
}
console.log("v5 alternating knees, exact phases, Mixed, baseline and lane-turns passed");
