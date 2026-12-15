// @ts-check
import { createAuthoredBeatToTimelineMs, maximumAuthoredTimelineMs } from "@aerobeat/web-contracts/authored-timing";

const variants = ["mixed", "ninety", "full-circle"];
const milliseconds = { type: "number", minimum: 0, maximum: maximumAuthoredTimelineMs };
const identity = { type: "string", minLength: 1, maxLength: 256 };
const mixedState = { type: "object", additionalProperties: false, required: ["mode"], properties: { mode: { enum: ["flow", "boxing"] } } };
const headingState = {
  type: "object", additionalProperties: false, required: ["clockPosition", "headingDegrees"],
  properties: { clockPosition: { type: "integer", minimum: 1, maximum: 12 }, headingDegrees: { type: "integer", minimum: 0, maximum: 330, multipleOf: 30 } }
};
const policyKeys = ["cueLeadMs", "recoveryMs", "maximumShiftMs", "minimumSpacingMs", "beatStep"];

/** Closed structural schema. Cross-field ordering, timing and state rules are enforced by the validator. */
export const musicalVariantAnnotationsSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  type: "object", additionalProperties: false,
  required: ["schema", "schemaVersion", "plannerVersion", "durationMs", "policy", "lateJudgementMs", "activityIntervalsMs", "chartBindings", "plans"],
  properties: {
    schema: { const: "aerobeat.musical-variants" }, schemaVersion: { const: 1 }, plannerVersion: { const: "1.0.0" },
    durationMs: milliseconds, lateJudgementMs: milliseconds,
    policy: {
      type: "object", additionalProperties: false, required: policyKeys,
      properties: { cueLeadMs: { type: "number", minimum: 0 }, recoveryMs: { type: "number", minimum: 0 }, maximumShiftMs: { type: "number", minimum: 0 }, minimumSpacingMs: { type: "number", minimum: 0 }, beatStep: { type: "number", exclusiveMinimum: 0 } }
    },
    activityIntervalsMs: { type: "array", maxItems: 65_536, items: {
      type: "object", additionalProperties: false, required: ["startMs", "endMs"], properties: { startMs: milliseconds, endMs: milliseconds }
    } },
    chartBindings: { type: "array", minItems: 1, maxItems: 4_096, items: {
      type: "object", additionalProperties: false, required: ["packageId", "packageHash", "chartIds"],
      properties: { packageId: identity, packageHash: { type: "string", pattern: "^sha256:[0-9a-f]{64}$" }, chartIds: { type: "array", minItems: 1, maxItems: 4_096, uniqueItems: true, items: identity } }
    } },
    plans: { type: "array", minItems: 1, maxItems: 3, items: { oneOf: variants.map((variant) => ({
      type: "object", additionalProperties: false, required: ["variant", "initialState", "transitions"],
      properties: {
        variant: { const: variant }, initialState: variant === "mixed" ? mixedState : headingState,
        transitions: { type: "array", maxItems: 4_096, items: {
          type: "object", additionalProperties: false,
          required: ["id", "sourceCandidateId", "sourceCandidateKind", "cueTimeMs", "cutTimeMs", "authoredBeat", "state"],
          properties: {
            id: { type: "string", minLength: 1, maxLength: 280 }, sourceCandidateId: identity, sourceCandidateKind: { enum: ["section", "drop"] },
            cueTimeMs: milliseconds, cutTimeMs: milliseconds, authoredBeat: { type: "number", minimum: 0, maximum: Number.MAX_SAFE_INTEGER },
            state: variant === "mixed" ? mixedState : headingState
          }
        } }
      }
    })) } }
  }
};

const kneeHandsSchema = { type: "array", enum: [["left"], ["right"], ["left", "right"]] };
const kneeEventIdentity = { type: "string", minLength: 1, maxLength: 280 };
const kneePlanSchema = {
  type: "object", additionalProperties: false, required: ["hands", "durations", "cues", "reservations"],
  properties: {
    hands: kneeHandsSchema,
    durations: { type: "object", additionalProperties: false, required: ["prepareMs", "holdMs", "descentMs", "recoveryMs"], properties: {
      prepareMs: { type: "number", exclusiveMinimum: 0 }, holdMs: { type: "number", exclusiveMinimum: 0 },
      descentMs: { type: "number", exclusiveMinimum: 0 }, recoveryMs: { type: "number", exclusiveMinimum: 0 }
    } },
    cues: { type: "array", maxItems: 4_096, items: {
      type: "object", additionalProperties: false, required: ["eventId", "sourceCandidateId", "hands", "endpointSide", "actionType", "placement", "phases"],
      properties: {
        eventId: kneeEventIdentity, sourceCandidateId: identity, hands: kneeHandsSchema,
        endpointSide: { enum: ["left", "right"] }, actionType: { enum: ["knee_drop_left", "knee_drop_right"] },
        placement: { type: "object", additionalProperties: false, required: ["kind", "side"], properties: { kind: { const: "calibrated_upper_reach" }, side: { enum: ["left", "right"] } } },
        phases: { type: "object", additionalProperties: false, required: ["prepareStartMs", "holdStartMs", "descentStartMs", "contactMs", "recoveryEndMs"], properties: {
          prepareStartMs: milliseconds, holdStartMs: milliseconds, descentStartMs: milliseconds, contactMs: milliseconds, recoveryEndMs: milliseconds
        } }
      }
    } },
    reservations: { type: "array", maxItems: 4_096, items: {
      type: "object", additionalProperties: false, required: ["eventId", "hands", "startMs", "endMs"],
      properties: { eventId: kneeEventIdentity, hands: kneeHandsSchema, startMs: milliseconds, endMs: milliseconds }
    } }
  }
};

/** Explicit v2 extension; the published v1 schema remains unchanged and independent. */
export const musicalVariantAnnotationsV2Schema = {
  ...structuredClone(musicalVariantAnnotationsSchema),
  required: [...musicalVariantAnnotationsSchema.required, "kneePlans"],
  properties: {
    ...structuredClone(musicalVariantAnnotationsSchema.properties),
    schemaVersion: { const: 2 }, plannerVersion: { const: "2.0.0" },
    kneePlans: { type: "array", minItems: 1, maxItems: 3, items: structuredClone(kneePlanSchema) }
  }
};

/** Explicit authored stance extension; v1 and v2 remain closed and unchanged. */
export const musicalVariantAnnotationsV3Schema = {
  ...structuredClone(musicalVariantAnnotationsSchema),
  required: [...musicalVariantAnnotationsSchema.required, "stanceActions"],
  properties: {
    ...structuredClone(musicalVariantAnnotationsSchema.properties),
    schemaVersion: { const: 3 }, plannerVersion: { const: "3.0.0" },
    plans: { ...structuredClone(musicalVariantAnnotationsSchema.properties.plans), items: { oneOf: musicalVariantAnnotationsSchema.properties.plans.items.oneOf.map((plan) => ({
      ...structuredClone(plan), properties: { ...structuredClone(plan.properties), cueDurationMs: milliseconds, transitions: {
        ...structuredClone(plan.properties.transitions), items: { ...structuredClone(plan.properties.transitions.items), properties: {
          ...structuredClone(plan.properties.transitions.items.properties), sourceCandidateKind: { enum: ["section", "drop", "authored"] }
        } }
      } }
    })) } },
    kneePlans: structuredClone(musicalVariantAnnotationsV2Schema.properties.kneePlans),
    stanceActions: { type: "array", maxItems: 4_096, items: {
      type: "object", additionalProperties: false,
      required: ["id", "actionType", "targetStance", "authoredBeat", "startTimeMs", "endTimeMs"],
      properties: { id: identity, actionType: { const: "stance_switch" }, targetStance: { enum: ["left-front", "right-front"] },
        authoredBeat: { type: "number", minimum: 0, maximum: Number.MAX_SAFE_INTEGER }, startTimeMs: milliseconds, endTimeMs: milliseconds }
    } }
  }
};

const v4MixedPlanSchema = {
  ...structuredClone(musicalVariantAnnotationsV3Schema.properties.plans.items.oneOf[0]),
  required: ["variant", "initialState", "transitions", "cueDurationMs"]
};
const v4LanePlanSchema = {
  ...structuredClone(musicalVariantAnnotationsSchema.properties.plans.items.oneOf[2]),
  properties: {
    ...structuredClone(musicalVariantAnnotationsSchema.properties.plans.items.oneOf[2].properties),
    variant: { const: "lane-turns" },
    transitions: structuredClone(musicalVariantAnnotationsV3Schema.properties.plans.items.oneOf[2].properties.transitions)
  }
};

/** Explicit opt-in mixed-angle route; legacy schemas and planner defaults stay exact. */
export const musicalVariantAnnotationsV4Schema = {
  ...structuredClone(musicalVariantAnnotationsV3Schema),
  properties: {
    ...structuredClone(musicalVariantAnnotationsV3Schema.properties),
    schemaVersion: { const: 4 }, plannerVersion: { const: "4.0.0" },
    policy: {
      type: "object", additionalProperties: false, required: policyKeys.filter((key) => key !== "cueLeadMs"),
      properties: { recoveryMs: { type: "number", minimum: 0 }, maximumShiftMs: { type: "number", minimum: 0 }, minimumSpacingMs: { type: "number", minimum: 0 }, beatStep: { type: "number", exclusiveMinimum: 0 } }
    },
    plans: { type: "array", oneOf: [
      { minItems: 1, maxItems: 1, prefixItems: [structuredClone(v4LanePlanSchema)], items: false },
      { minItems: 2, maxItems: 2, prefixItems: [structuredClone(v4MixedPlanSchema), structuredClone(v4LanePlanSchema)], items: false }
    ] }
  }
};

/** Alternating knees with either existing route contract, never a hybrid. */
export const musicalVariantAnnotationsV5Schema = {
  ...structuredClone(musicalVariantAnnotationsV3Schema),
  required: [...musicalVariantAnnotationsV3Schema.required, "kneePlans"],
  properties: {
    ...structuredClone(musicalVariantAnnotationsV3Schema.properties),
    schemaVersion: { const: 5 }, plannerVersion: { const: "5.0.0" },
    policy: true, plans: true
  },
  oneOf: [musicalVariantAnnotationsV3Schema, musicalVariantAnnotationsV4Schema].map(({ properties }) => ({
    properties: structuredClone({ policy: properties.policy, plans: properties.plans })
  }))
};

/**
 * Validate standalone sidecar data, never existing song-package fields.
 * Does not recompute canonical beat mapping, acoustic shift, or chart reservations:
 * their source inputs are intentionally absent from this sidecar.
 * @template T
 * @param {T} value
 * @returns {T} The same input reference, without mutation.
 * @throws {TypeError | RangeError}
 */
export function validateMusicalVariantAnnotations(value) {
  const versionDescriptor = value && typeof value === "object" ? Object.getOwnPropertyDescriptor(value, "schemaVersion") : undefined;
  const version = versionDescriptor && "value" in versionDescriptor ? versionDescriptor.value : undefined;
  const v5 = version === 5;
  const authoredVersion = version === 3 || version === 4 || v5;
  const hasKnees = version === 2 || v5 || (authoredVersion && Object.hasOwn(/** @type {object} */ (value), "kneePlans"));
  const keys = ["schema", "schemaVersion", "plannerVersion", "durationMs", "policy", "lateJudgementMs", "activityIntervalsMs", "chartBindings", "plans"];
  const root = object(value, [...keys, ...(hasKnees ? ["kneePlans"] : []), ...(authoredVersion ? ["stanceActions"] : [])]);
  if (root.schema !== "aerobeat.musical-variants" || ![1, 2, 3, 4, 5].includes(version) || root.schemaVersion !== version || root.plannerVersion !== `${version}.0.0`) throw new TypeError("Unsupported musical variant annotation version");
  const duration = number(root.durationMs);
  if (hasKnees) {
    let previousProfile = "";
    for (const plan of kneeArray(root.kneePlans, 3, 1)) {
      validateMusicalKneePlan(plan, duration, version);
      const profile = kneeHands(packageData(plan, "hands"));
      if (profile <= previousProfile) throw new TypeError("Knee plans must have unique ascending hand profiles");
      previousProfile = profile;
    }
  }
  number(root.lateJudgementMs);
  const routes = array(root.plans, version === 4 ? 2 : 3, 1);
  const laneTurns = version === 4 || (v5 && routes.some((entry) => packageData(entry, "variant") === "lane-turns"));
  const policy = object(root.policy, laneTurns ? policyKeys.filter((key) => key !== "cueLeadMs") : policyKeys);
  const cueLead = laneTurns ? 0 : number(policy.cueLeadMs, Number.MAX_VALUE), recovery = number(policy.recoveryMs, Number.MAX_VALUE), spacing = number(policy.minimumSpacingMs, Number.MAX_VALUE);
  number(policy.maximumShiftMs, Number.MAX_VALUE);
  const beatStep = number(policy.beatStep, Number.MAX_VALUE);
  if (beatStep === 0) throw new RangeError("beatStep must be positive");
  const activities = array(root.activityIntervalsMs, 65_536).map((entry) => {
    const interval = object(entry, ["startMs", "endMs"]);
    // Reservations may extend beyond the conservative shared plan endpoint.
    const start = number(interval.startMs), end = number(interval.endMs);
    if (end < start) throw new RangeError("Reversed activity interval");
    return { start, end };
  });
  let previousPackage = "";
  for (const entry of array(root.chartBindings, 4_096, 1)) {
    const binding = object(entry, ["packageId", "packageHash", "chartIds"]);
    const packageId = text(binding.packageId);
    if (packageId <= previousPackage) throw new TypeError("Bindings must have unique ascending package IDs");
    previousPackage = packageId;
    if (typeof binding.packageHash !== "string" || !/^sha256:[0-9a-f]{64}$/.test(binding.packageHash)) throw new TypeError("Invalid package hash");
    let previousChart = "";
    for (const chart of array(binding.chartIds, 4_096, 1)) {
      const chartId = text(chart);
      if (chartId <= previousChart) throw new TypeError("Chart IDs must be unique and ascending");
      previousChart = chartId;
    }
  }
  let previousVariant = -1;
  const ids = new Set();
  for (const entry of routes) {
    const hasCueDuration = authoredVersion && entry !== null && typeof entry === "object" && Object.hasOwn(entry, "cueDurationMs");
    const plan = object(entry, ["variant", "initialState", "transitions", ...(hasCueDuration ? ["cueDurationMs"] : [])]);
    const planCueLead = hasCueDuration ? number(plan.cueDurationMs) : cueLead;
    const variant = text(plan.variant), rank = (laneTurns ? ["mixed", "lane-turns"] : variants).indexOf(variant);
    if (laneTurns && ((variant === "mixed" && !hasCueDuration) || (variant === "lane-turns" && hasCueDuration))) throw new TypeError("V4 requires Mixed cueDurationMs and forbids lane-turns cueDurationMs");
    if (rank <= previousVariant || rank === -1) throw new TypeError("Variants must be unique in canonical order");
    previousVariant = rank;
    const transitions = array(plan.transitions, 4_096);
    state(plan.initialState, variant, 0, authoredVersion && transitions.length === 0);
    let previousCut = -Infinity, previousRecovery = -Infinity, previousBeat = -Infinity, previousHeading = 0;
    const candidates = new Set();
    for (let index = 0; index < transitions.length; index += 1) {
      const cut = object(transitions[index], ["id", "sourceCandidateId", "sourceCandidateKind", "cueTimeMs", "cutTimeMs", "authoredBeat", "state"]);
      const id = text(cut.id, 280), candidate = text(cut.sourceCandidateId);
      if (cut.sourceCandidateKind !== "section" && cut.sourceCandidateKind !== "drop" && !(authoredVersion && cut.sourceCandidateKind === "authored")) throw new TypeError("Invalid candidate kind");
      const candidateKey = `${cut.sourceCandidateKind}:${candidate}`;
      if (id !== `${variant}:${candidateKey}` || ids.has(id) || candidates.has(candidateKey)) throw new TypeError("Invalid or duplicate transition identity");
      ids.add(id); candidates.add(candidateKey);
      const cue = number(cut.cueTimeMs, duration), time = number(cut.cutTimeMs, duration), beat = number(cut.authoredBeat, Number.MAX_SAFE_INTEGER);
      if ((laneTurns ? cue >= time : cue > time) || (!(laneTurns && variant === "lane-turns") && cue !== time - planCueLead) || time + recovery > duration || cue <= previousRecovery || time - previousCut < spacing || beat <= previousBeat) throw new RangeError("Invalid transition timing/order");
      // Closed activity/preparation/recovery intervals must not touch.
      if (activities.some(({ start, end }) => start <= time + recovery && end >= cue)) throw new RangeError("Transition overlaps scheduled activity");
      state(cut.state, variant, index + 1, authoredVersion && cut.sourceCandidateKind === "authored");
      if (variant === "lane-turns") {
        const heading = /** @type {{headingDegrees:number}} */ (cut.state).headingDegrees;
        const angle = (heading - previousHeading + 540) % 360 - 180;
        if (![30, 60, 90].includes(Math.abs(angle))) throw new RangeError("Lane turn must be shortest signed30/60/90 degrees");
        previousHeading = heading;
      }
      previousCut = time; previousRecovery = time + recovery; previousBeat = beat;
    }
  }
  if (laneTurns && previousVariant !== 1) throw new TypeError("V4 requires exactly one lane-turns plan");
  if (authoredVersion) {
    const plans = /** @type {Record<string, unknown>[]} */ (root.plans);
    const mixed = plans.find((plan) => plan.variant === "mixed");
    const actions = kneeArray(root.stanceActions, 4_096);
    if (!mixed && actions.length) throw new TypeError("Stance actions require a Mixed plan");
    const blocked = activities.map(({ start, end }) => ({ start, end }));
    /** @type {{start:number,end:number}[]} */
    const globalWindows = [];
    for (const plan of plans) {
      const cuts = /** @type {{cueTimeMs:number,cutTimeMs:number,state:{clockPosition?:number,headingDegrees?:number}}[]} */ (plan.transitions);
      if (plan.variant !== "mixed" && cuts.length) {
        const last = cuts[cuts.length - 1];
        if (last.state.clockPosition !== 12 || last.state.headingDegrees !== 0 || last.cutTimeMs >= duration) throw new RangeError("Directional plan must finish at12 before end");
      }
      for (const cut of cuts) globalWindows.push({ start: cut.cueTimeMs, end: cut.cutTimeMs + recovery });
    }
    globalWindows.sort((a, b) => a.start - b.start);
    for (let index = 1; index < globalWindows.length; index++) {
      if (globalWindows[index].start <= globalWindows[index - 1].end) throw new RangeError("Concurrent global cue windows overlap");
    }
    blocked.push(...globalWindows);
    const kneeIds = new Set();
    if (hasKnees) for (const knee of /** @type {{cues:{eventId:string}[],reservations: {startMs: number,endMs: number}[]}[]} */ (root.kneePlans)) {
      for (const cue of knee.cues) kneeIds.add(cue.eventId);
      for (const span of knee.reservations) {
        if (globalWindows.some((window) => window.start <= span.endMs && window.end >= span.startMs)) throw new RangeError("Global cue overlaps knee reservation");
        blocked.push({ start: span.startMs, end: span.endMs });
      }
    }
    let previousEnd = -Infinity;
    const stanceIds = new Set();
    for (const action of actions) {
      const cue = object(action, ["id", "actionType", "targetStance", "authoredBeat", "startTimeMs", "endTimeMs"]);
      const id = text(cue.id);
      if (stanceIds.has(id) || ids.has(id) || kneeIds.has(id) || cue.actionType !== "stance_switch" || !["left-front", "right-front"].includes(/** @type {string} */ (cue.targetStance))) throw new TypeError("Invalid stance identity/action");
      stanceIds.add(id);
      number(cue.authoredBeat, Number.MAX_SAFE_INTEGER);
      const start = number(cue.startTimeMs, duration), end = number(cue.endTimeMs, duration);
      if (end !== start + 1000 || start <= previousEnd) throw new RangeError("Invalid stance span/order");
      let mode = /** @type {{mode:string}} */ (mixed?.initialState).mode;
      for (const cut of /** @type {{cutTimeMs:number,state:{mode:string}}[]} */ (mixed?.transitions ?? [])) {
        if (cut.cutTimeMs <= start) mode = cut.state.mode;
        else if (cut.cutTimeMs <= end) throw new RangeError("Stance crosses Mixed mode cut");
      }
      if (mode !== "boxing") throw new RangeError("Whole stance span must be Boxing");
      if (blocked.some((span) => span.start <= end && span.end >= start)) throw new RangeError("Stance overlaps scheduled activity");
      previousEnd = end;
    }
  }
  return value;
}

/**
 * Validate one closed upper-body knee phase plan, not its acoustic evidence or
 * caller-supplied full hand activity. Global cuts belong in that activity as both hands.
 * @template T
 * @param {T} value
 * @param {number} durationMs
 * @param {number} [schemaVersion] Default 2 preserves historical single-hand endpoints.
 * @returns {T} The same plan, without mutation or copying.
 */
export function validateMusicalKneePlan(value, durationMs, schemaVersion = 2) {
  if (![2, 3, 4, 5].includes(schemaVersion)) throw new TypeError("Unsupported knee schema version");
  number(durationMs);
  const plan = object(value, ["hands", "durations", "cues", "reservations"]);
  const profile = kneeHands(plan.hands);
  const durations = object(plan.durations, ["prepareMs", "holdMs", "descentMs", "recoveryMs"]);
  const prepare = number(durations.prepareMs, Number.MAX_VALUE), hold = number(durations.holdMs, Number.MAX_VALUE);
  const descent = number(durations.descentMs, Number.MAX_VALUE), recovery = number(durations.recoveryMs, Number.MAX_VALUE);
  if (prepare === 0 || hold === 0 || descent === 0 || recovery === 0 || !Number.isFinite(prepare + hold + descent + recovery)) throw new RangeError("Explicit finite positive knee durations required");
  const cues = kneeArray(plan.cues, 4_096), reservations = kneeArray(plan.reservations, 4_096);
  if (cues.length !== reservations.length) throw new TypeError("Knee reservations must match cues one-to-one");
  const ids = new Set();
  let previousContact = -Infinity, previousEnd = -Infinity;
  for (let index = 0; index < cues.length; index += 1) {
    const cue = object(cues[index], ["eventId", "sourceCandidateId", "hands", "endpointSide", "actionType", "placement", "phases"]);
    const candidate = text(cue.sourceCandidateId), eventId = text(cue.eventId, 280);
    if (eventId !== `knee:${profile}:drop:${candidate}` || ids.has(eventId) || kneeHands(cue.hands) !== profile) throw new TypeError("Invalid knee cue identity/hands");
    ids.add(eventId);
    const endpoint = schemaVersion === 5 || profile === "left+right" ? (index % 2 === 0 ? "left" : "right") : profile;
    const placement = object(cue.placement, ["kind", "side"]);
    if (cue.endpointSide !== endpoint || cue.actionType !== `knee_drop_${endpoint}` || placement.kind !== "calibrated_upper_reach" || placement.side !== endpoint) throw new TypeError("Invalid knee endpoint action/placement");
    const phases = object(cue.phases, ["prepareStartMs", "holdStartMs", "descentStartMs", "contactMs", "recoveryEndMs"]);
    const start = number(phases.prepareStartMs, durationMs), held = number(phases.holdStartMs, durationMs);
    const descending = number(phases.descentStartMs, durationMs), contact = number(phases.contactMs, durationMs), end = number(phases.recoveryEndMs, durationMs);
    // Use the planner's exact subtraction order rather than subtracting adjacent
    // phases back into durations, which loses precision for fractional milliseconds.
    if (descending !== contact - descent || held !== descending - hold || start !== held - prepare || end !== contact + recovery ||
        (schemaVersion === 5 && (start === held || held === descending || descending === contact || contact === end)) ||
        start > held || held > descending || descending > contact || contact > end || contact <= previousContact || start <= previousEnd) throw new RangeError("Invalid knee phase timing/order");
    const reservation = object(reservations[index], ["eventId", "hands", "startMs", "endMs"]);
    if (reservation.eventId !== eventId || kneeHands(reservation.hands) !== profile || reservation.startMs !== start || reservation.endMs !== end) throw new TypeError("Knee reservation must cover its complete cue window");
    previousContact = contact; previousEnd = end;
  }
  return value;
}

/** @param {unknown} value @returns {string} */
function kneeHands(value) {
  const hands = kneeArray(value, 2, 1);
  if (hands.length === 1 && (hands[0] === "left" || hands[0] === "right")) return hands[0];
  if (hands.length === 2 && hands[0] === "left" && hands[1] === "right") return "left+right";
  throw new TypeError("Expected canonical knee hands");
}

/** @param {unknown} value @param {number} maximum @param {number} [minimum] @returns {unknown[]} */
function kneeArray(value, maximum, minimum = 0) {
  const entries = array(value, maximum, minimum);
  if (Object.getPrototypeOf(entries) !== Array.prototype || Reflect.ownKeys(entries).length !== entries.length + 1) throw new TypeError("Unexpected knee array fields");
  return entries;
}

/**
 * Validate the closed sidecar and its exact binding to one actual v6 package.
 * Other bindings may describe the other difficulties in the same export bundle.
 * @template T
 * @param {T} value
 * @param {unknown} packageRecord
 * @param {unknown} packageHash
 * @returns {T} The same sidecar, without mutation.
 */
export function validateMusicalVariantPackageBinding(value, packageRecord, packageHash) {
  validateMusicalVariantAnnotations(value);
  const packageId = text(packageData(packageRecord, "packageId"));
  if (typeof packageHash !== "string" || !/^sha256:[0-9a-f]{64}$/.test(packageHash)) throw new TypeError("Invalid package hash");
  const chartIds = array(packageData(packageRecord, "charts"), 4_096, 1).map((chart) => text(packageData(chart, "chartId"))).sort();
  if (new Set(chartIds).size !== chartIds.length) throw new TypeError("Duplicate package chart IDs");
  const root = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (value));
  const binding = array(root.chartBindings, 4_096, 1).map((entry) => object(entry, ["packageId", "packageHash", "chartIds"])).find((entry) => entry.packageId === packageId);
  if (!binding || binding.packageHash !== packageHash) throw new TypeError("Musical variant package binding mismatch");
  const boundIds = array(binding.chartIds, 4_096, 1);
  if (boundIds.length !== chartIds.length || chartIds.some((id, index) => id !== boundIds[index])) throw new TypeError("Musical variant chart binding mismatch");
  if (root.schemaVersion === 3 || root.schemaVersion === 4 || root.schemaVersion === 5) {
    // Runtime snapshots use null-prototype data records; canonical timing accepts
    // ordinary records. Copy only already-checked exact data fields, not getters.
    const timing = object(packageData(packageData(packageRecord, "song"), "timing"), ["anchorMs", "tempoSegments", "stopSegments", "timeSignatureSegments"]);
    const map = createAuthoredBeatToTimelineMs({ ...timing,
      tempoSegments: array(timing.tempoSegments, 4096, 1).map((entry) => ({ ...object(entry, ["startBeat", "bpm"]) })),
      stopSegments: array(timing.stopSegments, 4096).map((entry) => ({ ...object(entry, ["startBeat", "durationMs"]) })),
      timeSignatureSegments: array(timing.timeSignatureSegments, 4096, 1).map((entry) => ({ ...object(entry, ["startBeat", "numerator", "denominator"]) }))
    });
    for (const action of /** @type {{authoredBeat:number,startTimeMs:number}[]} */ (root.stanceActions)) {
      if (map(action.authoredBeat) !== action.startTimeMs) throw new RangeError("Stance time differs from canonical authored beat");
    }
    for (const plan of /** @type {{transitions:{sourceCandidateKind:string,authoredBeat:number,cutTimeMs:number}[]}[]} */ (root.plans)) {
      for (const cut of plan.transitions) {
        if (cut.sourceCandidateKind === "authored" && map(cut.authoredBeat) !== cut.cutTimeMs) throw new RangeError("Authored cut differs from canonical authored beat");
      }
    }
  }
  return value;
}

/** @param {unknown} value @param {string} key @returns {unknown} */
function packageData(value, key) {
  if (typeof value !== "object" || value === null || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw new TypeError("Expected plain package data");
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) throw new TypeError("Expected own package data field");
  return descriptor.value;
}

/** @param {unknown} value @param {string[]} keys @returns {Record<string, unknown>} */
function object(value, keys) {
  if (typeof value !== "object" || value === null || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw new TypeError("Expected plain annotation object");
  const own = Reflect.ownKeys(value);
  if (own.length !== keys.length || own.some((key) => typeof key !== "string" || !keys.includes(key))) throw new TypeError("Unexpected or missing annotation fields");
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) throw new TypeError("Expected own enumerable data fields");
  }
  return /** @type {Record<string, unknown>} */ (value);
}
/** @param {unknown} value @param {number} maximum @param {number} [minimum] @returns {unknown[]} */
function array(value, maximum, minimum = 0) {
  if (!Array.isArray(value) || value.length < minimum || value.length > maximum || Object.keys(value).length !== value.length) throw new TypeError("Invalid annotation array");
  for (let index = 0; index < value.length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
    if (!descriptor || !("value" in descriptor)) throw new TypeError("Expected dense data array");
  }
  return value;
}
/** @param {unknown} value @param {number} [maximum] @returns {number} */
function number(value, maximum = maximumAuthoredTimelineMs) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > maximum) throw new RangeError("Invalid annotation number");
  return value;
}
/** @param {unknown} value @param {number} [maximum] @returns {string} */
function text(value, maximum = 256) {
  if (typeof value !== "string" || value.length === 0 || value.length > maximum) throw new TypeError("Invalid annotation identity");
  return value;
}
/** @param {unknown} value @param {string} variant @param {number} index @param {boolean} [authored] */
function state(value, variant, index, authored = false) {
  if (variant === "mixed") {
    const record = object(value, ["mode"]);
    if (authored && index === 0 && record.mode === "boxing") return;
    if (record.mode !== (index % 2 === 0 ? "flow" : "boxing")) throw new TypeError("Invalid alternating Mixed state");
  } else {
    const record = object(value, ["clockPosition", "headingDegrees"]);
    if (variant === "lane-turns") {
      const clock = number(record.clockPosition, 12), heading = number(record.headingDegrees, 330);
      if (!Number.isInteger(clock) || clock < 1 || heading !== (clock % 12) * 30 || (index === 0 && clock !== 12)) throw new TypeError("Invalid coherent lane heading state");
      return;
    }
    const offsets = [0, 1, 2, 1, 0, -1, -2, -1];
    const position = variant === "ninety" ? (authored ? (index % 2 === 0 ? 0 : 11) : (offsets[index % 8] + 12) % 12) : index % 12;
    if (record.clockPosition !== (position || 12) || record.headingDegrees !== position * 30) throw new TypeError("Invalid heading state sequence");
  }
}
