// @ts-check
import { createAuthoredBeatToTimelineMs, maximumAuthoredTimelineMs } from "@aerobeat/web-contracts/authored-timing";

/** @typedef {'mixed' | 'ninety' | 'full-circle'} MusicalVariant */
/** @typedef {{cueLeadMs: number, recoveryMs: number, maximumShiftMs: number, minimumSpacingMs: number, beatStep: number}} MusicalVariantPolicy */
/** @typedef {{startMs: number, endMs: number}} OccupiedInterval */
/** @typedef {{mode: 'flow' | 'boxing'} | {clockPosition: number, headingDegrees: number}} VariantState */
/** @typedef {{id: string, sourceCandidateId: string, sourceCandidateKind: 'section' | 'drop', cueTimeMs: number, cutTimeMs: number, authoredBeat: number, state: VariantState}} MusicalTransition */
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
      if (cutTimeMs > latest) break;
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
  return { variant, initialState: stateAt(variant, 0), transitions };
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
