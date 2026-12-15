// @ts-check
import { createAuthoredBeatToTimelineMs, maximumAuthoredTimelineMs } from "@aerobeat/web-contracts/authored-timing";
import { validateMusicalVariantAnnotations, validateMusicalKneePlan } from "./musical-variant-annotations.js";

/** @typedef {'mixed' | 'ninety' | 'full-circle'} MusicalVariant */
/** @typedef {{cueLeadMs: number, recoveryMs: number, maximumShiftMs: number, minimumSpacingMs: number, beatStep: number}} MusicalVariantPolicy */
/** @typedef {{startMs: number, endMs: number}} OccupiedInterval */
/** @typedef {{mode: 'flow' | 'boxing'} | {clockPosition: number, headingDegrees: number}} VariantState */
/** @typedef {{id: string, sourceCandidateId: string, sourceCandidateKind: 'section' | 'drop' | 'authored', cueTimeMs: number, cutTimeMs: number, authoredBeat: number, state: VariantState}} MusicalTransition */
/** @typedef {{id: string, kind: 'section' | 'drop', timeMs: number}} Candidate */

// Computation limits, not musical or athlete policy defaults. Excessively fine
// grids are rejected; a candidate with too many blocked grid points is omitted.
const maximumGridIndex = 1_000_000;
const maximumSearchSteps = 4_096;
const maximumCandidates = 4_096;
const maximumReservations = 65_536;

/**
 * Bake JSON-compatible generation data only. `analysis` is the musicalAnalysis
 * member of bsgen's audio manifest (null means no evidence), not the manifest.
 * Section starts and drops already contain chartSeconds including audio lead-in;
 * do not add that lead again. No raw chart gap becomes musical evidence.
 *
 * The caller must supply the union of FULL visible/active/late-judgement spans
 * from every relevant chart/difficulty/mode and other scheduled activities.
 * Intervals are closed: touching preparation/recovery is conservatively unsafe.
 * minimumSpacingMs is cut-to-cut; preparation/recovery must also be disjoint.
 * A shared timing/policy/reservation union produces one shared difficulty plan.
 *
 * @param {{analysis: unknown, timing: unknown, durationMs: number, occupiedIntervalsMs: readonly OccupiedInterval[], policy: MusicalVariantPolicy, variant: MusicalVariant}} input
 * @returns {{variant: MusicalVariant, initialState: VariantState, transitions: MusicalTransition[]}}
 */
export function bakeMusicalVariantPlan(input) {
  const { analysis, timing, durationMs, occupiedIntervalsMs, policy, variant } = input;
  if (!["mixed", "ninety", "full-circle"].includes(variant)) throw new TypeError("Unsupported musical variant");
  if (!finiteNonnegative(durationMs) || durationMs > maximumAuthoredTimelineMs) throw new RangeError("Invalid durationMs");
  if (!policy || ![policy.cueLeadMs, policy.recoveryMs, policy.maximumShiftMs, policy.minimumSpacingMs].every(finiteNonnegative) ||
      !Number.isFinite(policy.beatStep) || policy.beatStep <= 0) throw new TypeError("Explicit finite planner policy required");
  if (!Array.isArray(occupiedIntervalsMs) || occupiedIntervalsMs.length > maximumReservations) throw new RangeError("Invalid occupied intervals");
  for (const interval of occupiedIntervalsMs) {
    if (!interval || !finiteNonnegative(interval.startMs) || !finiteNonnegative(interval.endMs) || interval.endMs < interval.startMs) {
      throw new TypeError("Invalid occupied interval");
    }
  }
  const reservations = occupiedIntervalsMs.map((interval) => ({ ...interval })).sort((a, b) => a.startMs - b.startMs);
  /** @type {OccupiedInterval[]} */
  const merged = [];
  for (const interval of reservations) {
    const previous = merged[merged.length - 1];
    if (previous && interval.startMs <= previous.endMs) previous.endMs = Math.max(previous.endMs, interval.endMs);
    else merged.push(interval);
  }
  const candidates = readCandidates(analysis);
  const mapBeat = createAuthoredBeatToTimelineMs(timing);
  if (!Number.isFinite(maximumGridIndex * policy.beatStep) || maximumGridIndex * policy.beatStep > Number.MAX_SAFE_INTEGER) {
    throw new RangeError("Beat grid exceeds supported authored beats");
  }
  /** @param {number} index */
  const gridTime = (index) => {
    try { return mapBeat(index * policy.beatStep); }
    catch (error) {
      // Canonical mapper rejects beats beyond its 24-hour timeline. Such beats
      // are an upper search boundary, never emitted as timeline values.
      if (error instanceof RangeError) return Infinity;
      throw error;
    }
  };
  if (gridTime(maximumGridIndex) <= durationMs) throw new RangeError("Beat grid too fine for bounded planner");

  /** @type {MusicalTransition[]} */
  const transitions = [];
  let previousCut = -Infinity;
  let previousRecovery = -Infinity;
  for (const candidate of candidates) {
    const latest = Math.min(candidate.timeMs + policy.maximumShiftMs, durationMs - policy.recoveryMs);
    if (candidate.timeMs > latest) continue;
    // Lower bound over explicit grid indices, not continuous time interpolation.
    // A stop jumps the canonical map, so no imaginary beat can land in its gap.
    let low = 0;
    let high = maximumGridIndex;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (gridTime(middle) < candidate.timeMs) low = middle + 1;
      else high = middle;
    }
    for (let attempt = 0; attempt < maximumSearchSteps && low < maximumGridIndex; attempt += 1, low += 1) {
      const cutTimeMs = gridTime(low);
      if (cutTimeMs > latest || (variant !== "mixed" && cutTimeMs >= durationMs)) break;
      const cueTimeMs = cutTimeMs - policy.cueLeadMs;
      const recoveryEnd = cutTimeMs + policy.recoveryMs;
      if (cueTimeMs < 0 || cueTimeMs <= previousRecovery || cutTimeMs - previousCut < policy.minimumSpacingMs) continue;
      if (overlaps(merged, cueTimeMs, recoveryEnd)) continue;
      transitions.push({
        id: `${variant}:${candidate.kind}:${candidate.id}`,
        sourceCandidateId: candidate.id,
        sourceCandidateKind: candidate.kind,
        cueTimeMs, cutTimeMs, authoredBeat: low * policy.beatStep,
        state: stateAt(variant, transitions.length + 1)
      });
      previousCut = cutTimeMs;
      previousRecovery = recoveryEnd;
      break;
    }
  }
  return finishPlan(variant, transitions);
}

/**
 * Bake manual global cuts at exact canonical beats, without analysis or shifts.
 * Unsafe actions are omitted; no chart notes are removed. Policy/reservations
 * have the same meaning as the musical planner; maximumShiftMs is never used
 * to move a manual cut. Direction plans retain only complete forward excursions.
 * @param {{actions:readonly {id:string,authoredBeat:number}[],timing:unknown,durationMs:number,occupiedIntervalsMs:readonly OccupiedInterval[],policy:MusicalVariantPolicy,variant:MusicalVariant}} input
 * @returns {{variant:MusicalVariant,initialState:VariantState,transitions:MusicalTransition[],cueDurationMs:number}}
 */
export function bakeAuthoredVariantPlan(input) {
  stanceObject(input, ["actions", "timing", "durationMs", "occupiedIntervalsMs", "policy", "variant"]);
  const { actions, timing, durationMs, occupiedIntervalsMs, policy, variant } = input;
  if (!["mixed", "ninety", "full-circle"].includes(variant)) throw new TypeError("Unsupported authored variant");
  if (!finiteNonnegative(durationMs) || durationMs > maximumAuthoredTimelineMs) throw new RangeError("Invalid authored duration");
  stanceObject(policy, ["cueLeadMs", "recoveryMs", "maximumShiftMs", "minimumSpacingMs", "beatStep"]);
  if (![policy.cueLeadMs, policy.recoveryMs, policy.maximumShiftMs, policy.minimumSpacingMs].every(finiteNonnegative) || !Number.isFinite(policy.beatStep) || policy.beatStep <= 0) throw new TypeError("Explicit finite authored policy required");
  stanceArray(actions, maximumCandidates);
  const ids = new Set();
  for (const action of actions) {
    stanceObject(action, ["id", "authoredBeat"]);
    if (typeof action.id !== "string" || !action.id.length || action.id.length > 256 || ids.has(action.id) || !finiteNonnegative(action.authoredBeat) || action.authoredBeat > Number.MAX_SAFE_INTEGER) throw new TypeError("Invalid authored global action");
    ids.add(action.id);
  }
  stanceArray(occupiedIntervalsMs, maximumReservations);
  for (const span of occupiedIntervalsMs) {
    stanceObject(span, ["startMs", "endMs"]);
    if (!finiteNonnegative(span.startMs) || !finiteNonnegative(span.endMs) || span.endMs < span.startMs || span.endMs > maximumAuthoredTimelineMs) throw new RangeError("Invalid authored activity span");
  }
  const mapBeat = createAuthoredBeatToTimelineMs(timing);
  /** @type {MusicalTransition[]} */
  const transitions = [];
  let previousEnd = -Infinity, previousCut = -Infinity, previousBeat = -Infinity;
  for (const action of [...actions].sort((a, b) => a.authoredBeat - b.authoredBeat || compare(a.id, b.id))) {
    let cutTimeMs;
    try { cutTimeMs = mapBeat(action.authoredBeat); } catch (error) { if (error instanceof RangeError) continue; throw error; }
    const cueTimeMs = cutTimeMs - policy.cueLeadMs, end = cutTimeMs + policy.recoveryMs;
    if (cueTimeMs < 0 || end > durationMs || (variant !== "mixed" && cutTimeMs >= durationMs) || cueTimeMs <= previousEnd || cutTimeMs - previousCut < policy.minimumSpacingMs || action.authoredBeat <= previousBeat ||
        occupiedIntervalsMs.some((span) => span.startMs <= end && span.endMs >= cueTimeMs)) continue;
    // The approved one-song manual review turns left once, then returns right.
    const state = variant === "ninety" ? { clockPosition: transitions.length % 2 === 0 ? 11 : 12, headingDegrees: transitions.length % 2 === 0 ? 330 : 0 } : stateAt(variant, transitions.length + 1);
    transitions.push({ id: `${variant}:authored:${action.id}`, sourceCandidateId: action.id, sourceCandidateKind: "authored", authoredBeat: action.authoredBeat, cueTimeMs, cutTimeMs, state });
    previousEnd = end; previousCut = cutTimeMs; previousBeat = action.authoredBeat;
  }
  if (variant === "ninety") {
    transitions.length -= transitions.length % 2;
    return { variant, initialState: stateAt(variant, 0), transitions, cueDurationMs: policy.cueLeadMs };
  }
  return { ...finishPlan(variant, transitions), cueDurationMs: policy.cueLeadMs };
}

/** @param {MusicalVariant} variant @param {MusicalTransition[]} transitions */
function finishPlan(variant, transitions) {
  // Shared by detected and manual plans: never manufacture a return cue.
  if (variant !== "mixed") transitions.length -= transitions.length % (variant === "ninety" ? 4 : 12);
  return { variant, initialState: stateAt(variant, 0), transitions };
}

/** @typedef {{id:string, authoredBeat:number, targetStance:'left-front'|'right-front'}} AuthoredStanceCandidate */
/** @typedef {{variant:string, initialState:unknown, transitions:MusicalTransition[]}} StanceTransitionPlan */
/**
 * Bake explicitly authored one-way 1000ms stance actions, never acoustic evidence.
 * Supply every global plan with its explicit recoveryMs, including mixedPlan
 * when it has cuts. Closed spans that touch any reservation are omitted.
 * Invalid input shapes throw before any candidates are selected.
 * @param {{timing:unknown,durationMs:number,actions:readonly AuthoredStanceCandidate[],mixedPlan:StanceTransitionPlan,occupiedIntervalsMs:readonly OccupiedInterval[],transitionPlans?:readonly {plan:StanceTransitionPlan,recoveryMs:number}[],kneePlans?:readonly unknown[]}} input
 * @returns {(AuthoredStanceCandidate & {actionType:'stance_switch',startTimeMs:number,endTimeMs:number})[]}
 */
export function bakeAuthoredStanceActions(input) {
  const root = stanceObject(input, ["timing", "durationMs", "actions", "mixedPlan", "occupiedIntervalsMs"], ["transitionPlans", "kneePlans"]);
  const { timing, durationMs, actions, mixedPlan, occupiedIntervalsMs, transitionPlans = [], kneePlans } = input;
  if (!finiteNonnegative(durationMs) || durationMs > maximumAuthoredTimelineMs) throw new RangeError("Invalid stance duration");
  const mapBeat = createAuthoredBeatToTimelineMs(timing);
  stanceArray(actions, maximumCandidates);
  const ids = new Set();
  for (const action of actions) {
    stanceObject(action, ["id", "authoredBeat", "targetStance"]);
    if (typeof action.id !== "string" || !action.id.length || action.id.length > 256 || ids.has(action.id) ||
        !finiteNonnegative(action.authoredBeat) || action.authoredBeat > Number.MAX_SAFE_INTEGER ||
        !["left-front", "right-front"].includes(action.targetStance)) throw new TypeError("Invalid authored stance candidate");
    ids.add(action.id);
  }
  /** @type {OccupiedInterval[]} */
  const reservations = [];
  stanceArray(occupiedIntervalsMs, maximumReservations);
  for (const span of occupiedIntervalsMs) {
    stanceObject(span, ["startMs", "endMs"]);
    if (!finiteNonnegative(span.startMs) || !finiteNonnegative(span.endMs) || span.endMs < span.startMs || span.endMs > maximumAuthoredTimelineMs) throw new RangeError("Invalid stance reservation");
    reservations.push({ ...span });
  }
  /** @param {StanceTransitionPlan} plan @param {number} recoveryMs */
  const validatePlan = (plan, recoveryMs) => {
    if (!finiteNonnegative(recoveryMs)) throw new RangeError("Explicit finite transition recovery required");
    stanceObject(plan, ["variant", "initialState", "transitions"], ["cueDurationMs"]);
    stanceArray(plan.transitions, maximumCandidates);
    for (const cut of plan.transitions) stanceObject(cut, ["id", "sourceCandidateId", "sourceCandidateKind", "cueTimeMs", "cutTimeMs", "authoredBeat", "state"]);
    const first = plan.transitions[0];
    const cueLeadMs = first ? first.cutTimeMs - first.cueTimeMs : 0;
    validateMusicalVariantAnnotations({ schema: "aerobeat.musical-variants", schemaVersion: 3, plannerVersion: "3.0.0", durationMs, stanceActions: [],
      policy: { cueLeadMs, recoveryMs, maximumShiftMs: 0, minimumSpacingMs: 0, beatStep: 1 }, lateJudgementMs: 0,
      activityIntervalsMs: [], chartBindings: [{ packageId: "stance-validation", packageHash: `sha256:${"0".repeat(64)}`, chartIds: ["stance-validation"] }], plans: [plan] });
  };
  validatePlan(mixedPlan, 0);
  if (mixedPlan.variant !== "mixed") throw new TypeError("Mixed plan required for stance actions");
  stanceArray(transitionPlans, 3);
  const planVariants = new Set();
  let mixedReserved = mixedPlan.transitions.length === 0;
  for (const entry of transitionPlans) {
    stanceObject(entry, ["plan", "recoveryMs"]);
    validatePlan(entry.plan, entry.recoveryMs);
    if (planVariants.has(entry.plan.variant)) throw new TypeError("Duplicate transition plan");
    planVariants.add(entry.plan.variant);
    if (entry.plan.variant === "mixed") {
      // Structural equality of validated plain data, independent of key order.
      if (JSON.stringify(entry.plan.initialState) !== JSON.stringify(mixedPlan.initialState) ||
          entry.plan.transitions.length !== mixedPlan.transitions.length || entry.plan.transitions.some((cut, i) =>
        Object.keys(cut).some((key) => key === "state" ? JSON.stringify(cut.state) !== JSON.stringify(mixedPlan.transitions[i].state) : Reflect.get(cut, key) !== Reflect.get(mixedPlan.transitions[i], key)))) throw new TypeError("Mixed reservation plan mismatch");
      mixedReserved = true;
    }
    for (const cut of entry.plan.transitions) reservations.push({ startMs: cut.cueTimeMs, endMs: cut.cutTimeMs + entry.recoveryMs });
  }
  if (!mixedReserved) throw new TypeError("Mixed cuts require explicit recovery reservations");
  if (Object.hasOwn(root, "kneePlans")) {
    stanceArray(kneePlans, 3, 1);
    let previousProfile = "";
    for (const knee of /** @type {{hands:string[],reservations:OccupiedInterval[]}[]} */ (kneePlans)) {
      validateMusicalKneePlan(knee, durationMs);
      const profile = knee.hands.join("+");
      if (profile <= previousProfile) throw new TypeError("Knee plans require unique ascending profiles");
      previousProfile = profile;
      reservations.push(...knee.reservations);
    }
  }
  const transitionIds = new Set([...mixedPlan.transitions, ...transitionPlans.flatMap((entry) => entry.plan.transitions)].map((cut) => cut.id));
  if (actions.some((action) => transitionIds.has(action.id))) throw new TypeError("Stance IDs must not reuse transition IDs");
  reservations.sort((a, b) => a.startMs - b.startMs);
  /** @type {OccupiedInterval[]} */
  const merged = [];
  for (const span of reservations) {
    const previous = merged[merged.length - 1];
    if (previous && span.startMs <= previous.endMs) previous.endMs = Math.max(previous.endMs, span.endMs);
    else merged.push({ startMs: span.startMs, endMs: span.endMs });
  }
  /** @type {(AuthoredStanceCandidate & {actionType:'stance_switch',startTimeMs:number,endTimeMs:number})[]} */
  const accepted = [];
  for (const action of [...actions].sort((a, b) => a.authoredBeat - b.authoredBeat || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    let startTimeMs;
    try { startTimeMs = mapBeat(action.authoredBeat); } catch (error) { if (error instanceof RangeError) continue; throw error; }
    const endTimeMs = startTimeMs + 1000;
    if (endTimeMs > durationMs || overlaps(merged, startTimeMs, endTimeMs) || accepted.some((span) => span.endTimeMs >= startTimeMs)) continue;
    let mode = /** @type {{mode:string}} */ (mixedPlan.initialState).mode, crossesCut = false;
    for (const cut of mixedPlan.transitions) {
      if (cut.cutTimeMs <= startTimeMs) mode = /** @type {{mode:string}} */ (cut.state).mode;
      else if (cut.cutTimeMs <= endTimeMs) crossesCut = true;
    }
    if (mode !== "boxing" || crossesCut) continue;
    accepted.push({ ...action, actionType: "stance_switch", startTimeMs, endTimeMs });
  }
  return accepted;
}

/** @param {unknown} value @param {string[]} required @param {string[]} [optional] */
function stanceObject(value, required, optional = []) {
  if (!record(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw new TypeError("Expected plain stance data");
  if (Reflect.ownKeys(value).some((key) => typeof key !== "string" || ![...required, ...optional].includes(key))) throw new TypeError("Unexpected stance field");
  for (const key of [...required, ...optional.filter((key) => Object.hasOwn(value, key))]) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) throw new TypeError("Expected stance data field");
  }
  return value;
}
/** @param {unknown} value @param {number} maximum @param {number} [minimum] */
function stanceArray(value, maximum, minimum = 0) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype || value.length < minimum || value.length > maximum || Reflect.ownKeys(value).length !== value.length + 1) throw new TypeError("Invalid stance array");
  for (let i = 0; i < value.length; i++) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(i));
    if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) throw new TypeError("Expected dense stance data array");
  }
}

/** @typedef {'left' | 'right'} KneeHand */
/** @typedef {{prepareMs: number, holdMs: number, descentMs: number, recoveryMs: number}} KneeDurations */
/** @typedef {{prepareStartMs: number, holdStartMs: number, descentStartMs: number, contactMs: number, recoveryEndMs: number}} KneePhases */
/** @typedef {{hands: readonly KneeHand[], startMs: number, endMs: number}} HandActivityInterval */
/** @typedef {{eventId: string, sourceCandidateId: string, actionType: 'knee_drop_left' | 'knee_drop_right', endpointSide: KneeHand, placement: {kind: 'calibrated_upper_reach', side: KneeHand}, hands: KneeHand[], phases: KneePhases}} MusicalKneeCue */
/** @typedef {{eventId: string, hands: KneeHand[], startMs: number, endMs: number}} MusicalKneeReservation */

/**
 * Plan upper-body knee cues from analyzed drops only, never old knee chart beats
 * or leg tracking. Contact is the EXACT analyzed chart time, already including
 * audio lead once. No beat snapping, shifting, or timing/device defaults apply.
 * Caller supplies all hand activity spans; touching closed intervals conflict.
 * Hands must be canonical: ['left'], ['right'], or ['left', 'right'].
 * This is planner data, not a new top-level annotation/transport format.
 *
 * @param {{analysis: unknown, durationMs: number, hands: readonly KneeHand[], durations: KneeDurations, handActivityIntervalsMs: readonly HandActivityInterval[]}} input
 * @returns {{hands: KneeHand[], durations: KneeDurations, cues: MusicalKneeCue[], reservations: MusicalKneeReservation[]}}
 */
export function bakeMusicalKneePlan(input) {
  const { analysis, durationMs, hands, durations, handActivityIntervalsMs } = input;
  if (!finiteNonnegative(durationMs)) throw new TypeError("Invalid knee durationMs");
  if (!isKneeHands(hands)) throw new TypeError("Canonical explicit knee hands required");
  if (!record(durations) || Object.keys(durations).length !== 4 ||
      ![durations.prepareMs, durations.holdMs, durations.descentMs, durations.recoveryMs].every((value) => finiteNonnegative(value) && value > 0)) {
    throw new TypeError("Explicit finite positive knee durations required");
  }
  if (!Number.isFinite(durations.prepareMs + durations.holdMs + durations.descentMs + durations.recoveryMs)) {
    throw new RangeError("Knee duration sum exceeds finite timeline");
  }
  if (!Array.isArray(handActivityIntervalsMs) || handActivityIntervalsMs.length > maximumReservations) {
    throw new RangeError("Invalid knee hand activity intervals");
  }
  /** @type {OccupiedInterval[]} */
  const involved = [];
  for (const interval of handActivityIntervalsMs) {
    if (!record(interval) || !isKneeHands(interval.hands) || !finiteNonnegative(interval.startMs) ||
        !finiteNonnegative(interval.endMs) || interval.endMs < interval.startMs) throw new TypeError("Invalid knee hand activity interval");
    if (interval.hands.some((hand) => hands.includes(hand))) involved.push({ startMs: interval.startMs, endMs: interval.endMs });
  }
  involved.sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
  /** @type {OccupiedInterval[]} */
  const merged = [];
  for (const interval of involved) {
    const previous = merged[merged.length - 1];
    if (previous && interval.startMs <= previous.endMs) previous.endMs = Math.max(previous.endMs, interval.endMs);
    else merged.push(interval);
  }
  /** @type {MusicalKneeCue[]} */
  const cues = [];
  /** @type {MusicalKneeReservation[]} */
  const reservations = [];
  let previousRecoveryEndMs = -Infinity;
  for (const candidate of readCandidates(analysis)) {
    if (candidate.kind !== "drop") continue;
    const contactMs = candidate.timeMs;
    const descentStartMs = contactMs - durations.descentMs;
    const holdStartMs = descentStartMs - durations.holdMs;
    const prepareStartMs = holdStartMs - durations.prepareMs;
    const recoveryEndMs = contactMs + durations.recoveryMs;
    if (prepareStartMs < 0 || !Number.isFinite(recoveryEndMs) || recoveryEndMs > durationMs ||
        prepareStartMs <= previousRecoveryEndMs || overlaps(merged, prepareStartMs, recoveryEndMs)) continue;
    const eventId = `knee:${hands.join('+')}:drop:${candidate.id}`;
    // A singleton follows its active hand; both-hand endpoints alternate only
    // when a cue is accepted, never when a conflicting candidate is omitted.
    const endpointSide = hands.length === 1 ? hands[0] : cues.length % 2 === 0 ? "left" : "right";
    cues.push({ eventId, sourceCandidateId: candidate.id, hands: [...hands], endpointSide,
      actionType: endpointSide === "left" ? "knee_drop_left" : "knee_drop_right",
      placement: { kind: "calibrated_upper_reach", side: endpointSide },
      phases: { prepareStartMs, holdStartMs, descentStartMs, contactMs, recoveryEndMs } });
    reservations.push({ eventId, hands: [...hands], startMs: prepareStartMs, endMs: recoveryEndMs });
    previousRecoveryEndMs = recoveryEndMs;
  }
  return { hands: [...hands], durations: { prepareMs: durations.prepareMs, holdMs: durations.holdMs,
    descentMs: durations.descentMs, recoveryMs: durations.recoveryMs }, cues, reservations };
}

/** @param {unknown} value @returns {value is readonly KneeHand[]} */
function isKneeHands(value) {
  return Array.isArray(value) && ((value.length === 1 && (value[0] === "left" || value[0] === "right")) ||
    (value.length === 2 && value[0] === "left" && value[1] === "right"));
}

/** @param {MusicalVariant} variant @param {number} index @returns {VariantState} */
function stateAt(variant, index) {
  if (variant === "mixed") return { mode: index % 2 === 0 ? "flow" : "boxing" };
  // 12,1,2,1,12,11,10,11,12 ... (bounce, never teleport).
  const ninetyOffsets = [0, 1, 2, 1, 0, -1, -2, -1];
  const position = variant === "ninety" ? (ninetyOffsets[index % 8] + 12) % 12 : index % 12;
  return { clockPosition: position === 0 ? 12 : position, headingDegrees: position * 30 };
}

/** @param {unknown} value @returns {value is number} */
function finiteNonnegative(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function record(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** @param {unknown} analysis @returns {Candidate[]} */
function readCandidates(analysis) {
  if (analysis === null) return [];
  if (!record(analysis) || analysis.schema !== "bsgen.musical-analysis" || analysis.schemaVersion !== 1) {
    throw new TypeError("Unsupported musical analysis schema/version");
  }
  if (!Array.isArray(analysis.sections) || !Array.isArray(analysis.drops) ||
      analysis.sections.length + analysis.drops.length > maximumCandidates) throw new RangeError("Invalid musical candidate arrays");
  /** @type {Candidate[]} */
  const candidates = [];
  const ids = new Set();
  /** @type {('section' | 'drop')[]} */
  const kinds = ["section", "drop"];
  for (const kind of kinds) {
    const entries = kind === "section" ? analysis.sections : analysis.drops;
    for (const entry of entries) {
      if (!record(entry) || typeof entry.id !== "string" || entry.id.length === 0 || entry.id.length > 256 ||
          !finiteNonnegative(entry.strength) || entry.strength > 1 || !finiteNonnegative(entry.confidence) || entry.confidence > 1 ||
          !Array.isArray(entry.reasons) || !entry.reasons.every((reason) => typeof reason === "string")) {
        throw new TypeError("Invalid musical candidate");
      }
      const point = kind === "section" ? entry.start : entry;
      if (!record(point) || !finiteNonnegative(point.chartSeconds) || !Number.isFinite(point.chartSeconds * 1_000)) {
        throw new TypeError("Invalid candidate chart time");
      }
      const key = `${kind}:${entry.id}`;
      if (ids.has(key)) throw new TypeError("Duplicate musical candidate ID");
      ids.add(key);
      if (entry.reasons.includes("source_start") || entry.strength === 0 || entry.confidence === 0) continue;
      candidates.push({ id: entry.id, kind, timeMs: point.chartSeconds * 1_000 });
    }
  }
  // One acoustic time is one opportunity even when both detectors describe it.
  // Code-point ordering is locale-independent; drop wins an exact section tie.
  const ordered = candidates.sort((a, b) => a.timeMs - b.timeMs || compare(a.kind, b.kind) || compare(a.id, b.id));
  return ordered.filter((candidate, index) => index === 0 || candidate.timeMs !== ordered[index - 1].timeMs);
}

/** @param {readonly OccupiedInterval[]} intervals @param {number} start @param {number} end */
function overlaps(intervals, start, end) {
  let low = 0;
  let high = intervals.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (intervals[middle].endMs < start) low = middle + 1;
    else high = middle;
  }
  return low < intervals.length && intervals[low].startMs <= end;
}

/** @param {string} a @param {string} b */
function compare(a, b) { return a < b ? -1 : a > b ? 1 : 0; }
