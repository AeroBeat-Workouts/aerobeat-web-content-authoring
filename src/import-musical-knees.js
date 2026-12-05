// @ts-check
import { createAuthoredBeatToTimelineMs, maximumAuthoredTimelineMs } from "@aerobeat/web-contracts/authored-timing";
import { canonicalJson, cloneData, isPlainRecord } from "./canonical.js";
import { bakeMusicalKneePlan } from "./musical-variant-planner.js";
import { validateMusicalVariantPackageBinding } from "./musical-variant-annotations.js";
import { verifyBeatSaberSpawnTiming } from "./spawn-timing.js";

/** @typedef {"left"|"right"} Hand */
/** @typedef {{prepareMs:number,holdMs:number,descentMs:number,recoveryMs:number}} Durations */
/** @typedef {{difficulty:string,sourceInfoHash:string,sourceDifficultyHash:string}} SourceBinding */
/** @typedef {{audioContentHash:string,sourceVersionHash:string,sourceBinding?:SourceBinding,analysis:Record<string,unknown>,durations:Durations,lateJudgementMs:number}} ImportMusicalKnees */
/** @typedef {{packageId:string,song:{durationSec:number,audio:{contentHash:string},timing:Record<string,unknown>},source:{sourceVersionHash:string,difficulty:string,sourceInfoHash:string,sourceDifficultyHash:string,spawnTiming:unknown},charts:{chartId:string,beats:{start:number,end?:number,hand?:string}[]}[]}} KneePackage */

/** Validate and copy optional metadata before any asynchronous work or getters.
 * @param {unknown} value @returns {ImportMusicalKnees}
 */
export function normalizeImportMusicalKnees(value) {
  const encoded = canonicalJson(value);
  if (new TextEncoder().encode(encoded).byteLength > 256 * 1024) throw new RangeError("Musical knee metadata exceeds limit");
  if (!isPlainRecord(value) || Object.keys(value).filter((key) => key !== "sourceBinding").sort().join() !== "analysis,audioContentHash,durations,lateJudgementMs,sourceVersionHash") throw new TypeError("Invalid musical knee metadata fields");
  const copy = /** @type {ImportMusicalKnees} */ (cloneData(value));
  if (copy.sourceBinding !== undefined) {
    const binding = copy.sourceBinding;
    if (!isPlainRecord(binding) || Object.keys(binding).sort().join() !== "difficulty,sourceDifficultyHash,sourceInfoHash" ||
        !["Easy", "Normal", "Hard", "Expert", "ExpertPlus"].includes(binding.difficulty) ||
        !/^sha256:[0-9a-f]{64}$/u.test(binding.sourceInfoHash) || !/^sha256:[0-9a-f]{64}$/u.test(binding.sourceDifficultyHash)) throw new TypeError("Invalid exact source binding");
  }
  if (!/^sha256:[0-9a-f]{64}$/u.test(copy.audioContentHash) || !/^[a-f0-9]{40}$/u.test(copy.sourceVersionHash)) throw new TypeError("Exact musical audio/source identities required");
  if (!Number.isFinite(copy.lateJudgementMs) || copy.lateJudgementMs < 0 || copy.lateJudgementMs > maximumAuthoredTimelineMs) throw new RangeError("Invalid musical late judgement");
  const analysis = copy.analysis;
  const timing = /** @type {Record<string,unknown>|undefined} */ (analysis?.timing);
  if (analysis?.schema !== "bsgen.musical-analysis" || analysis.schemaVersion !== 1 || analysis.algorithmVersion !== "1.0.0" ||
      timing?.audioLeadInSeconds !== 0 || typeof timing.durationSourceSeconds !== "number" || !Number.isFinite(timing.durationSourceSeconds) || timing.durationSourceSeconds <= 0 || timing.durationSourceSeconds * 1000 > maximumAuthoredTimelineMs) throw new TypeError("Original aligned bsgen analysis required");
  // This import seam accepts ORIGINAL unshifted audio only. Never infer beats or
  // silently retime a retained analysis to a different audio/chart clock.
  /** @param {unknown} item */
  function inspect(item) {
    if (!item || typeof item !== "object") return;
    const point = /** @type {Record<string,unknown>} */ (item);
    if (Object.hasOwn(point, "sourceSeconds") && (typeof point.sourceSeconds !== "number" || !Number.isFinite(point.sourceSeconds) || point.sourceSeconds < 0 || point.sourceSeconds > Number(timing?.durationSourceSeconds) || point.chartSeconds !== point.sourceSeconds || point.beat !== null)) throw new TypeError("Analysis source/chart alignment mismatch");
    for (const child of Object.values(point)) inspect(child);
  }
  inspect(analysis);
  // Reuse the existing closed candidate/duration validator, even with no chart.
  bakeMusicalKneePlan({ analysis, durationMs: Number(timing.durationSourceSeconds) * 1000, hands: ["left"], durations: copy.durations, handActivityIntervalsMs: [] });
  return copy;
}

/** Build annotations only after ordinary conversion has passed package validation.
 * All charts in this package reserve their complete visible/active spans. Each
 * difficulty gets its own binding, so an unselected harder chart cannot reserve
 * the easier difficulty's hands. Ordinary charts and their hashes never change.
 * @param {unknown} packageValue @param {string} packageHash
 * @param {ImportMusicalKnees} input
 */
export function annotateImportedMusicalKnees(packageValue, packageHash, input) {
  const pkg = /** @type {KneePackage} */ (packageValue);
  if (pkg.song.audio?.contentHash !== input.audioContentHash || pkg.source.sourceVersionHash !== input.sourceVersionHash) throw new TypeError("Musical analysis does not match acquired audio/source");
  if (input.sourceBinding) {
    if (pkg.source.sourceInfoHash !== input.sourceBinding.sourceInfoHash) throw new TypeError("Musical analysis source Info hash mismatch");
    // Other Standard difficulties stay ordinary. Never reuse a Hard sidecar or
    // old package binding for a different chart selected from the same song.
    if (pkg.source.difficulty !== input.sourceBinding.difficulty) return null;
    if (pkg.source.sourceDifficultyHash !== input.sourceBinding.sourceDifficultyHash) throw new TypeError("Musical analysis source difficulty hash mismatch");
  }
  if (pkg.song.timing.anchorMs !== 0) throw new TypeError("Original analysis requires an unshifted authored clock");
  const timing = /** @type {{durationSourceSeconds:number}} */ (input.analysis.timing);
  const durationMs = Math.min(timing.durationSourceSeconds * 1000, pkg.song.durationSec * 1000);
  const mapBeat = createAuthoredBeatToTimelineMs(pkg.song.timing);
  const reactionMs = Number(verifyBeatSaberSpawnTiming(pkg.source.spawnTiming).reactionTimeMs);
  /** @type {{startMs:number,endMs:number,hands:Hand[],chartId:string}[]} */
  const activities = [];
  for (const chart of pkg.charts) for (const beat of chart.beats) {
    const startMs = Math.max(0, mapBeat(beat.start) - reactionMs);
    const endMs = mapBeat(beat.end ?? beat.start) + input.lateJudgementMs;
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs || endMs > maximumAuthoredTimelineMs) throw new RangeError("Invalid complete knee activity reservation");
    activities.push({ startMs, endMs, hands: beat.hand === "left" || beat.hand === "right" ? [beat.hand] : ["left", "right"], chartId: chart.chartId });
  }
  if (activities.length > 65_536) throw new RangeError("Too many knee activity reservations");
  /** @type {Hand[][]} */
  const profiles = [["left"], ["left", "right"], ["right"]];
  const kneePlans = profiles.map((hands) => bakeMusicalKneePlan({ analysis: input.analysis, durationMs, hands, durations: input.durations, handActivityIntervalsMs: activities.map(({startMs,endMs,hands}) => ({startMs,endMs,hands})) }));
  const annotation = {
    schema: "aerobeat.musical-variants", schemaVersion: 2, plannerVersion: "2.0.0", durationMs,
    // Schema2 requires a legacy plan; an inert mixed plan adds no mode switches.
    policy: { cueLeadMs: 0, recoveryMs: 0, maximumShiftMs: 0, minimumSpacingMs: 0, beatStep: 1 },
    lateJudgementMs: input.lateJudgementMs, activityIntervalsMs: [],
    chartBindings: [{ packageId: pkg.packageId, packageHash, chartIds: pkg.charts.map((chart) => chart.chartId).sort() }],
    plans: [{ variant: "mixed", initialState: { mode: "flow" }, transitions: [] }], kneePlans
  };
  validateMusicalVariantPackageBinding(annotation, packageValue, packageHash);
  const drops = /** @type {{id:string,chartSeconds:number}[]} */ (input.analysis.drops);
  const diagnostics = kneePlans.map((plan) => ({ hands: plan.hands, accepted: plan.cues.length,
    omitted: drops.filter((drop) => !plan.cues.some((cue) => cue.sourceCandidateId === drop.id)).map((drop) => {
      const startMs = drop.chartSeconds * 1000 - input.durations.prepareMs - input.durations.holdMs - input.durations.descentMs;
      const endMs = drop.chartSeconds * 1000 + input.durations.recoveryMs;
      const conflicts = activities.filter((entry) => entry.hands.some((hand) => plan.hands.includes(hand)) && entry.startMs <= endMs && entry.endMs >= startMs);
      return { sourceCandidateId: drop.id, contactMs: drop.chartSeconds * 1000, reason: startMs < 0 || endMs > durationMs ? "outside_song" : conflicts.length ? "ordinary_activity" : "planner_exclusion", conflictingActivities: conflicts.length, chartIds: [...new Set(conflicts.map((entry) => entry.chartId))].sort() };
    }) }));
  return { annotation, diagnostics };
}
