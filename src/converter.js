// @ts-check

import { deriveObstacleGridMask, isObstacleGameplayGeometry, isObstacleSourceGeometry, maximumObstaclesPerChart } from "@aerobeat/web-contracts/obstacle-contracts";
import { canonicalJson, cloneData, deepFreeze, prefixedSha256 } from "./canonical.js";
import { normalizeConverterProfile } from "./converter-profile.js";
import { normalizeImportMusicalKnees } from "./import-musical-knees.js";
import { createAuthoredNotePalette, flowPaletteReference, verifySourceNotePalette } from "./note-palette.js";
import { verifyBeatSaberSpawnTiming } from "./spawn-timing.js";
import { authoredPackageSchemaId, authoredPackageSchemaVersion, authoredPackageVersion, flowChartSchemaId, flowChartSchemaVersion, flowCollidersRulesetId, flowContentIdentity, flowRulesetVariants } from "./flow-contract.js";
import {
  boxingPrototypeContractId,
  cutFamilyRecipeId,
  freshnessMs,
  guardPairs,
  colliderPunchMinGapMs,
  colliderSameHandPunchMinGapMs,
  colliderVrPunchMinGapMs,
  recipeDefinitions,
  recipeVersion,
  rowFamilyRecipeId,
  rulesetDefinitions,
  rulesetVersion,
  straightQualificationMs,
  supportedModifiers,
  timingWindowMs
} from "./definitions.js";

// z7nw — New imports emit exactly one Boxing variant: the collider ruleset
// (the sole newly-created Boxing option per the 2026-09-11 design doc §5/§6).
// It carries no conversion recipe identity; legacy stored Lanes/Grid matrices remain readable.
const colliderRulesetId = "boxing_collider_v1";
const kneeColliderRulesetId = "boxing_collider_knee_v1";
// 0.1.1 (m5ix.25): VR-controller chart, identical rules but a 200 ms event floor and no knees.
const vrColliderRulesetId = "boxing_collider_vr_v1";
/** @typedef {"standard" | "knee" | "vr"} BoxingVariant */
/** @type {Readonly<Record<BoxingVariant, {rulesetId:string, idSuffix:string, nameSuffix:string, eventMinGapMs:number, knees:boolean}>>} */
const boxingVariants = {
  standard: { rulesetId: colliderRulesetId, idSuffix: "", nameSuffix: "", eventMinGapMs: colliderPunchMinGapMs, knees: false },
  knee: { rulesetId: kneeColliderRulesetId, idSuffix: "-knee", nameSuffix: " Knee", eventMinGapMs: colliderPunchMinGapMs, knees: true },
  vr: { rulesetId: vrColliderRulesetId, idSuffix: "-vr", nameSuffix: " VR", eventMinGapMs: colliderVrPunchMinGapMs, knees: false }
};

/** @typedef {"Easy" | "Normal" | "Hard" | "Expert" | "ExpertPlus"} Difficulty */
/** @typedef {Record<string, unknown>} DataRecord */

/**
 * Convert one normalized difficulty into three collider Boxing charts (no-knee, knee, VR) plus Flow.
 *
 * @param {Readonly<Record<string, readonly Readonly<Record<string, unknown>>[]>>} sourceSummary
 * @param {{difficulty: Difficulty, songToken: string, songName: string, bpm: number, noteJumpMovementSpeed: number, noteJumpStartBeatOffset: number, spawnTiming: unknown, sourceProvider: string, sourceId: string, sourceVersionHash: string, sourceInfoFormat: "v2"|"v4", sourceInfoVersion: string|null, sourceInfoHash: string, sourceDifficultyPath: string, sourceBeatmapFormat: "v2"|"v3"|"v4", sourceBeatmapVersion: string|null, sourceDifficultyHash: string, notePalette: unknown, audioPath?: string, audioContentHash?: string, musicalKnees?: import("./import-musical-knees.js").ImportMusicalKnees, modifiers?: readonly string[], presentationSuggestion?: Readonly<Record<string, unknown>>, converterProfile?: Readonly<Record<string, unknown>>, converterSettings?: Readonly<Record<string, unknown>>}} options
 * @param {(progress: number, phase: string) => void} [onProgress]
 * @returns {Promise<Readonly<{package: DataRecord, packageHash: string, sourceHash: string, charts: DataRecord[], traces: DataRecord[], flowTrace: DataRecord}>>}
 */
export async function convertDifficulty(sourceSummary, options, onProgress = () => undefined) {
  if(!Number.isFinite(options.bpm)||options.bpm<=0)throw new Error("spawn_timing_bpm_invalid");
  const bpm = options.bpm;
  const difficulty = normalizeDifficulty(options.difficulty);
  const songToken = sanitizeToken(options.songToken || options.sourceId || "imported");
  const modifiers = normalizeModifiers(options.modifiers ?? []);
  const converterProfile = options.converterProfile ? await normalizeConverterProfile(options.converterProfile) : null;
  const sourceHash = await prefixedSha256(canonicalJson(sourceSummary));
  const sourceDifficultyHash = options.sourceDifficultyHash;
  const spawnTiming = verifyBeatSaberSpawnTiming(options.spawnTiming);
  if (spawnTiming.bpm !== bpm || spawnTiming.noteJumpMovementSpeed !== options.noteJumpMovementSpeed || spawnTiming.noteJumpStartBeatOffset !== options.noteJumpStartBeatOffset) throw new Error("spawn_timing_mismatch");
  const verifiedSourcePalette = verifySourceNotePalette(options.notePalette, { infoFormat: options.sourceInfoFormat, infoHash: options.sourceInfoHash, difficultyHash: sourceDifficultyHash });
  const notePalette = await createAuthoredNotePalette(verifiedSourcePalette);
  const charts = [];
  const traces = [];
  // z7nw — the collider variant is single-variant and reach mapping happens at render/judge
  // time, so its authored rows come from the row-family "Balanced Height" generation
  // (balance_generated_rows, the first frozen recipe definition). The cut-family call was dropped.
  const boxing = await reprocessBoxingChart(sourceSummary, options);
  charts.push(boxing.chart);
  traces.push(boxing.trace);
  const knee = await reprocessBoxingChart(sourceSummary, options, "knee");
  charts.push(knee.chart);
  traces.push(knee.trace);
  const vr = await reprocessBoxingChart(sourceSummary, options, "vr");
  charts.push(vr.chart);
  traces.push(vr.trace);

  onProgress(0.45, "converting");
  const flow = await convertFlowChart(sourceSummary, difficulty, songToken, notePalette);
  Object.assign(flow.trace, { sourceHash, sourceInfoFormat: options.sourceInfoFormat, sourceInfoVersion: options.sourceInfoVersion, sourceInfoHash: options.sourceInfoHash, sourceDifficultyPath: options.sourceDifficultyPath, sourceBeatmapFormat: options.sourceBeatmapFormat, sourceBeatmapVersion: options.sourceBeatmapVersion, sourceDifficultyHash, spawnTiming: cloneData(spawnTiming) });
  charts.push(flow.chart);
  const packageId = `ab-songpkg-${songToken}-${sanitizeToken(options.sourceVersionHash).slice(0, 12)}-${difficulty.toLowerCase()}`;
  const songId = `ab-song-${songToken}`;
  const sets = charts.map((chart) => ({ schemaId: "aerobeat.set.v1", schemaVersion: 1, recordVersion: 1, setId: `ab-set-${String(chart.chartId).replace(/^ab-chart-/u, "")}`, setName: `${titleize(songToken)} ${difficulty} ${titleize(String(chart.mode))}`, songId, chartId: chart.chartId }));
  const durationSec = estimateDuration(charts, bpm);
  const packageRecord = {
    schemaId: authoredPackageSchemaId,
    schemaVersion: authoredPackageSchemaVersion,
    packageVersion: authoredPackageVersion,
    packageId,
    songId,
    songName: options.songName || titleize(songToken),
    source: {
      provider: options.sourceProvider,
      sourceId: options.sourceId,
      sourceVersionHash: options.sourceVersionHash,
      difficulty,
      sourceInfoFormat: options.sourceInfoFormat,
      sourceInfoVersion: options.sourceInfoVersion,
      sourceInfoHash: options.sourceInfoHash,
      sourceDifficultyPath: options.sourceDifficultyPath,
      sourceBeatmapFormat: options.sourceBeatmapFormat,
      sourceBeatmapVersion: options.sourceBeatmapVersion,
      sourceDifficultyHash,
      sourceHash,
      spawnTiming: cloneData(spawnTiming),
      obstacleContract: "normalized_obstacle_v2",
      ...(converterProfile ? { converterProfile: cloneData(converterProfile) } : {})
    },
    notePalette,
    song: {
      schemaId: "aerobeat.song.v1",
      schemaVersion: 1,
      recordVersion: 1,
      songId,
      songName: options.songName || titleize(songToken),
      durationSec,
      ...(options.audioPath && options.audioContentHash ? { audio: { filePath: options.audioPath, contentHash: options.audioContentHash } } : {}),
      timing: { anchorMs: 0, tempoSegments: [{ startBeat: 0, bpm }], stopSegments: [], timeSignatureSegments: [{ startBeat: 0, numerator: 4, denominator: 4 }] }
    },
    charts,
    sets,
    recipeDefinitions: cloneData(recipeDefinitions),
    rulesetDefinitions: cloneData(rulesetDefinitions),
    conversionTrace: { notePalette: flowPaletteReference(notePalette), spawnTiming: cloneData(spawnTiming), boxing: traces, flow: [flow.trace], ...(converterProfile ? { converterProfile: cloneData(converterProfile) } : {}) },
    presentationSuggestion: options.presentationSuggestion ? cloneData(options.presentationSuggestion) : null
  };
  const packageHash = await prefixedSha256(canonicalJson(packageRecord));
  onProgress(0.8, "validating");
  return deepFreeze({ package: packageRecord, packageHash, sourceHash, charts, traces, flowTrace: flow.trace });
}

/** Regenerate only the selected difficulty's Boxing chart and trace from normalized source. @param {BoxingVariant} [variantName] */
export async function reprocessBoxingChart(sourceSummary, options, variantName = "standard") {
  const variant = boxingVariants[variantName];
  if (!variant) throw new Error("boxing_variant_invalid");
  const difficulty = normalizeDifficulty(options.difficulty);
  const bpm = options.bpm;
  if (!Number.isFinite(bpm) || bpm <= 0) throw new Error("spawn_timing_bpm_invalid");
  const spawnTiming = verifyBeatSaberSpawnTiming(options.spawnTiming);
  if (spawnTiming.bpm !== bpm || spawnTiming.noteJumpMovementSpeed !== options.noteJumpMovementSpeed || spawnTiming.noteJumpStartBeatOffset !== options.noteJumpStartBeatOffset) throw new Error("spawn_timing_mismatch");
  const converterProfile = options.converterProfile ? await normalizeConverterProfile(options.converterProfile) : null;
  const profileSettings = converterProfile ? /** @type {{guardRelocationRadius:number,reachAllowanceSubcells:number,guardSpacing?:number,uppercutOppositeLane?:boolean,anyOppositeLane?:boolean}} */ (converterProfile.settings) : null;
  const settings = /** @type {{guardSpacing?:number,sameHandPunchMinGapMs?:number,repeatedPunchSwitchChancePercent?:number,repeatedGuardReplaceChancePercent?:number,kneeStrikeChancePercent?:number,uppercutOppositeLane?:boolean,anyOppositeLane?:boolean,maxObstacleDurationMs?:number,obstacleCooldownMs?:number}} */ (options.converterSettings ?? {});
  const converterSettings = /** @type {{uppercutOppositeLane:boolean,anyOppositeLane:boolean,guardSpacing:number,sameHandPunchMinGapMs:number,repeatedPunchSwitchChancePercent:number,repeatedGuardReplaceChancePercent:number,kneeStrikeChancePercent:number,maxObstacleDurationMs:number,obstacleCooldownMs:number,guardRelocationRadius:number,reachAllowanceSubcells:number,profileApplied:boolean}} */ ({
    uppercutOppositeLane: settings.uppercutOppositeLane ?? profileSettings?.uppercutOppositeLane ?? false,
    // 0.0.91 (F4): straight punches must land in the PUNCHING hand's own lane
    // (left hand → left lane columns 0-1, right hand → right lane columns 2-3).
    // The anyOppositeLane override exists to author crossed "any" straight
    // targets as an explicit operator choice — never as the default. The
    // previous ?? false default left the legacy opposite-lane behavior
    // reachable on reimport (the canonical converter profile carries
    // anyOppositeLane: true), which is why reimported songs rendered left
    // straights on the right side.
    anyOppositeLane: settings.anyOppositeLane ?? profileSettings?.anyOppositeLane ?? false,
    guardSpacing: settings.guardSpacing ?? profileSettings?.guardSpacing ?? 0.25,
    sameHandPunchMinGapMs: settings.sameHandPunchMinGapMs ?? 0,
    repeatedPunchSwitchChancePercent: settings.repeatedPunchSwitchChancePercent ?? 0,
    repeatedGuardReplaceChancePercent: settings.repeatedGuardReplaceChancePercent ?? 0,
    kneeStrikeChancePercent: settings.kneeStrikeChancePercent ?? 0,
    // 0.0.89 (Derrick): Boxing obstacle rules. Both bake at import time, so a change
    // needs a reimport. Surfaced in Game Setup for playtesting, locked in later.
    maxObstacleDurationMs: Number(settings.maxObstacleDurationMs ?? 3000),
    obstacleCooldownMs: Number(settings.obstacleCooldownMs ?? 4000),
    guardRelocationRadius: profileSettings?.guardRelocationRadius ?? 0,
    reachAllowanceSubcells: profileSettings?.reachAllowanceSubcells ?? 0,
    profileApplied: converterProfile !== null
  });
  const sourceHash = await prefixedSha256(canonicalJson(sourceSummary));
  const rowRecipe = /** @type {DataRecord} */ (recipeDefinitions.find((recipe) => String(recipe.recipeId) === rowFamilyRecipeId) ?? recipeDefinitions[0]);
  const modifiers = normalizeModifiers(options.modifiers ?? []);
  // Reuse original-analysis intake; bind before it can influence ordinary targets.
  const musical = options.musicalKnees ? normalizeImportMusicalKnees(options.musicalKnees) : null;
  if (musical && (musical.audioContentHash !== options.audioContentHash || musical.sourceVersionHash !== options.sourceVersionHash ||
      (musical.sourceBinding && musical.sourceBinding.sourceInfoHash !== options.sourceInfoHash))) throw new TypeError("Musical analysis does not match acquired audio/source: hash mismatch");
  const matched = musical && (!musical.sourceBinding || musical.sourceBinding.difficulty === difficulty);
  if (matched && musical.sourceBinding && musical.sourceBinding.sourceDifficultyHash !== options.sourceDifficultyHash) throw new TypeError("Musical analysis source difficulty hash mismatch");
  const generated = await generateEvents(sourceSummary, difficulty, bpm, rowRecipe, modifiers, converterSettings, variant.knees, variant.eventMinGapMs, matched ? musical.analysis : undefined);
  const rulesetId = variant.rulesetId;
  const chart = await colliderChartFor(generated, rowRecipe, difficulty, sanitizeToken(options.songToken || options.sourceId || "imported"), sourceHash, modifiers, options.presentationSuggestion, converterProfile, variant);
  const trace = {
    chartId: chart.chartId, difficulty, bpm, rulesetId, sourceHash,
    contentHash: chart.prototype.contentHash,
    sourceInfoFormat: options.sourceInfoFormat, sourceInfoVersion: options.sourceInfoVersion,
    sourceInfoHash: options.sourceInfoHash, sourceDifficultyPath: options.sourceDifficultyPath,
    sourceBeatmapFormat: options.sourceBeatmapFormat, sourceBeatmapVersion: options.sourceBeatmapVersion,
    sourceDifficultyHash: options.sourceDifficultyHash, spawnTiming: cloneData(spawnTiming),
    ...(converterProfile ? { converterProfile: cloneData(converterProfile) } : {}),
    optimizer: cloneData(generated.optimizer), events: cloneData(generated.trace)
  };
  return deepFreeze({ chart, trace, sourceHash });
}

/** @param {DataRecord} generated @param {DataRecord} recipe @param {Difficulty} difficulty @param {string} songToken @param {string} sourceHash @param {readonly string[]} modifiers @param {Readonly<Record<string, unknown>> | undefined} suggestion @param {Readonly<Record<string, unknown>> | null} converterProfile */
async function colliderChartFor(generated, recipe, difficulty, songToken, sourceHash, modifiers, suggestion, converterProfile, variant = boxingVariants.standard) {
  const rulesetId = variant.rulesetId;
  const beats = cloneData(generated.beats);
  // Provenance only: recipeHash identifies which generation produced the authored rows.
  // The single collider variant carries no conversion-recipe identity, so recipeId is absent from the prototype and its content hash.
  const recipeHash = await prefixedSha256(canonicalJson(recipe));
  const rulesetHash = await prefixedSha256(canonicalJson({ contractId: boxingPrototypeContractId, rulesetId, version: rulesetVersion }));
  const contentHash = await prefixedSha256(canonicalJson({ beats, sourceHash, rulesetId, ...(converterProfile ? { converterProfile } : {}) }));
  const allModifiers = [...modifiers];
  for (const beat of /** @type {DataRecord[]} */ (beats)) {
    if (typeof beat.modifier === "string" && !allModifiers.includes(beat.modifier)) allModifiers.push(beat.modifier);
  }
  allModifiers.sort();
  const chart = {
    schemaId: "aerobeat.chart.boxing.v1", schemaVersion: 1, recordVersion: 1,
    chartId: `ab-chart-${songToken}-boxing-collider${variant.idSuffix}-${difficulty.toLowerCase()}`,
    chartName: `${titleize(songToken)} ${difficulty} Boxing - Collider${variant.nameSuffix}`,
    mode: "boxing", difficulty,
    prototype: { contractId: boxingPrototypeContractId, recipeVersion, rulesetId, rulesetVersion, sourceHash, recipeHash, rulesetHash, contentHash, modifiers: allModifiers, ...(converterProfile ? { converterProfile: cloneData(converterProfile) } : {}), regenerationRequiredFor: ["punchMinGapMs", "sameHandPunchMinGapMs", "reachSubcellsPerBeat", "familyBalance", "guardRelocation"] },
    beats
  };
  if (suggestion) Object.assign(chart, { presentationSuggestion: cloneData(suggestion) });
  return chart;
}

/** @param {Readonly<Record<string, readonly Readonly<Record<string, unknown>>[]>>} sourceSummary @param {Difficulty} difficulty @param {number} bpm @param {DataRecord} recipe @param {readonly string[]} modifiers @param {{guardRelocationRadius:number,reachAllowanceSubcells:number,guardSpacing:number,sameHandPunchMinGapMs:number,repeatedPunchSwitchChancePercent:number,repeatedGuardReplaceChancePercent:number,kneeStrikeChancePercent?:number,profileApplied:boolean,uppercutOppositeLane?:boolean,anyOppositeLane?:boolean}} converterSettings */
async function generateEvents(sourceSummary, difficulty, bpm, recipe, modifiers, converterSettings, kneeEnabled = false, eventMinGapMs = colliderPunchMinGapMs, analysis = /** @type {DataRecord|undefined} */ (undefined)) {
  const trace = [];
  const obstacleWindows = obstaclesFor(sourceSummary.obstacles ?? [], bpm);
  const groups = noteGroups(sourceSummary.colorNotes ?? []);
  /** @type {DataRecord[]} */ const candidates = [];
  const rowCounts = [0, 0, 0];
  // 0.1.1 (m5ix.23, ShadowBoxr): every note group becomes at most one Boxing event.
  // - Both hands at once → ONE punch (its hand is picked at emission to keep alternation).
  // - A single up-left/up-right note on the bottom or middle row → guard (~10% of groups).
  // - Anything else → a punch whose family follows the row recipe (cut direction is ignored).
  for (const [start, rawGroup] of groups) {
    const group = collapseSameHand(rawGroup);
    const sourceEventIds = sourceIds(rawGroup, "note");
    const retainedIds = sourceIds(group, "note");
    for (const sourceId of sourceEventIds) if (!retainedIds.includes(sourceId)) trace.push({ sourceEventIds: [sourceId], start, action: "drop", reason: "same_hand_simultaneous_stable_tiebreak" });
    if (!group.length) continue;
    const stableId = sourceEventIds.join("+");
    if (!hasBothHands(group) && guardSourceNote(group[0])) { candidates.push({ kind: "guard", start, notes: group, sourceEventIds, stableId, guardRule: "single_up_diagonal_low_row" }); continue; }
    const note = hasBothHands(group) ? noteForHand(group, "left") : group[0]; const family = familyFor(note, String(recipe.recipeId));
    const targetRow = targetRowFor(note, family, String(recipe.recipeId), rowCounts);
    rowCounts[targetRow] += 1;
    candidates.push({ kind: "punch", start, note, family, targetRow, sourceEventIds, stableId, ...(hasBothHands(group) ? { bothHands: true, notes: group } : {}) });
  }
  candidates.sort(candidateOrder);
  if (converterSettings.repeatedGuardReplaceChancePercent > 0) await applyRepeatedGuardCandidates(candidates, String(recipe.recipeId), converterSettings);
  if (kneeEnabled && Number(converterSettings.kneeStrikeChancePercent ?? 0) > 0) await applyKneeCandidates(candidates, String(recipe.recipeId), Number(converterSettings.kneeStrikeChancePercent));
  // Chronological floors: any two consecutive Boxing events ≥ eventMinGapMs (250 ms webcam, 200 ms VR); two
  // punches of one hand (a guard uses both hands) ≥ the same-hand gap.
  const sameHandGapMs = converterSettings.sameHandPunchMinGapMs > 0 ? converterSettings.sameHandPunchMinGapMs : colliderSameHandPunchMinGapMs;
  const beats = [];
  let lastEventMs = -1e9; let previousHand = ""; let previousPunchFamily = ""; let nextKneeHand = "left"; let guardsEmitted = 0;
  const lastHandBeatMs = { left: -1e9, right: -1e9 };
  const wristSubcell = { left: seedSubcell(5), right: seedSubcell(6) }; const wristBeat = { left: 0, right: 0 };
  const familyCounts = { straight: 0, hook: 0, uppercut: 0 };
  // 0.0.89 (Derrick): resolve the obstacle set ONCE and use the SAME set for punch
  // blocking and obstacle emission, so every rule sees the final obstacles.
  const resolvedObstacleWindows = resolveBoxingObstacles(obstacleWindows, {
    maxObstacleDurationMs: Number(converterSettings["maxObstacleDurationMs"] ?? 3000),
    obstacleCooldownMs: Number(converterSettings["obstacleCooldownMs"] ?? 4000),
    msPerBeat: 60000 / bpm
  }, obstacleType);
  const obstacleWindowActive = (timeMs) => resolvedObstacleWindows.some((window) => timeMs >= window.startMs && timeMs <= window.endMs);
  const handGap = (/** @type {number} */ startMs, /** @type {string} */ hand) => startMs - lastHandBeatMs[/** @type {"left" | "right"} */ (hand)];
  for (const candidate of candidates) {
    const start = Number(candidate.start); const startMs = beatToMs(start, bpm);
    if (startMs - lastEventMs + 0.0001 < eventMinGapMs) { trace.push(dropTrace(candidate, "event_min_gap", { spacingMs: startMs - lastEventMs })); continue; }
    if (candidate.kind === "knee") {
      const sourceEventIds = cloneData(candidate.sourceEventIds);
      if (obstacleWindowActive(startMs)) { trace.push(dropTrace(candidate, "knee_obstacle_window_active")); continue; }
      const hand = nextKneeHand;
      const targetCell = hand === "left" ? 9 : 10;
      const accepted = acceptedSubcells(targetCell, "straight", hand).filter((cell) => !blockedSubcellsAt(startMs, resolvedObstacleWindows).has(cell));
      if (!accepted.length) { trace.push(dropTrace(candidate, "knee_spatial_target_blocked")); continue; }
      const generatedEventId = await eventId(String(recipe.recipeId), String(candidate.stableId), `knee_${hand}`);
      const beat = { start, type: `knee_${hand}`, eventId: generatedEventId, sourceEventIds, spatialTarget: { targetCell, acceptedSubcells: accepted }, timingWindowMs, evidenceFreshnessMs: freshnessMs };
      beats.push(beat); lastEventMs = startMs;
      previousPunchFamily = "";
      nextKneeHand = hand === "left" ? "right" : "left";
      trace.push({ sourceEventIds, eventId: generatedEventId, start, action: "emit", kind: "knee", hand, sourcePair: cloneData(candidate.kneeSourcePair), target: cloneData(beat.spatialTarget) });
      continue;
    }
    if (candidate.kind === "guard" && candidate.guardRule && previousPunchFamily === "uppercut") {
      // Never a guard straight after an uppercut: the note stays a punch.
      const note = /** @type {DataRecord} */ (/** @type {DataRecord[]} */ (candidate.notes)[0]);
      const family = familyFor(note, String(recipe.recipeId)); const targetRow = targetRowFor(note, family, String(recipe.recipeId), rowCounts); rowCounts[targetRow] += 1;
      Object.assign(candidate, { kind: "punch", note, family, targetRow, guardAfterUppercut: true });
    }
    if (candidate.kind === "guard") {
      // A guard returns both gloves to the face (the rest position): it needs only the event
      // floor, not the same-hand gap, and it does not delay the next punch of either hand.
      // Guards stay near ShadowBoxr's share: past guardShareCap of emitted events the note stays a punch.
      if (candidate.guardRule && guardsEmitted + 1 > guardShareCap * (beats.length + 1)) {
        const note = /** @type {DataRecord} */ (/** @type {DataRecord[]} */ (candidate.notes)[0]);
        const family = familyFor(note, String(recipe.recipeId)); const targetRow = targetRowFor(note, family, String(recipe.recipeId), rowCounts); rowCounts[targetRow] += 1;
        Object.assign(candidate, { kind: "punch", note, family, targetRow, guardShareCapped: true });
      }
    }
    if (candidate.kind === "guard") {
      const emitted = await emitGuard(candidate, wristSubcell, wristBeat, difficulty, String(recipe.recipeId), converterSettings);
      trace.push(emitted.trace);
      if (emitted.ok && emitted.beat) {
        beats.push(emitted.beat); guardsEmitted += 1; previousPunchFamily = ""; lastEventMs = startMs; const target = emitted.beat.guardTarget;
        wristSubcell.left = seedSubcell(Number(target.leftCell)); wristSubcell.right = seedSubcell(Number(target.rightCell)); wristBeat.left = start; wristBeat.right = start;
      }
      continue;
    }
    if (candidate.bothHands) {
      // Two simultaneous notes → one punch: the hand that keeps alternation, unless only the other hand is rested.
      const notes = /** @type {DataRecord[]} */ (candidate.notes);
      let hand = previousHand === "left" ? "right" : "left";
      const other = hand === "left" ? "right" : "left";
      if (handGap(startMs, hand) + 0.0001 < sameHandGapMs && handGap(startMs, other) + 0.0001 >= sameHandGapMs) hand = other;
      const note = noteForHand(notes, hand);
      Object.assign(candidate, { note, family: familyFor(note, String(recipe.recipeId)), bothHandsPick: hand });
    }
    const note = /** @type {DataRecord} */ (candidate.note); let hand = String(note.hand); const family = String(candidate.family);
    // Switch against successful emitted neighbors, not original source neighbors:
    // spacing drops must not create a new unchecked repeat.
    if (previousPunchFamily === family && previousHand === hand && await repetitionChosen(`${String(recipe.recipeId)}|punch-switch|${String(candidate.stableId)}`, converterSettings.repeatedPunchSwitchChancePercent)) {
      const sourceHand = hand;
      hand = hand === "left" ? "right" : "left";
      candidate.note = { ...note, hand };
      candidate.stableId = `${String(candidate.stableId)}|switch-${hand}`;
      candidate.repetition = { kind: "repeated_punch_switched", .../** @type {DataRecord} */ (candidate.repetition ?? {}), sourceHand, hand, family };
    }
    // 0.0.89 (Derrick) rule 1: no punch may be authored while a weave/squat is up.
    if (obstacleWindowActive(startMs)) { trace.push(dropTrace(candidate, "obstacle_window_active")); continue; }
    const reason = staticInfeasibility(candidate, bpm, obstacleWindows, difficulty, converterSettings);
    if (reason) { trace.push(dropTrace(candidate, reason, candidate.repetition ? { repetition: cloneData(candidate.repetition) } : {})); continue; }
    const spatial = spatialTarget(family, hand, Number(candidate.targetRow), { uppercutOppositeLane: converterSettings.uppercutOppositeLane, anyOppositeLane: converterSettings.anyOppositeLane, anyPunch: modifiers.includes("any_punch") }); const blocked = blockedSubcellsAt(startMs, resolvedObstacleWindows);
    const safe = /** @type {number[]} */ (spatial.acceptedSubcells).filter((subcell) => !blocked.has(subcell));
    if (!safe.length) { trace.push(dropTrace(candidate, "spatial_target_blocked")); continue; }
    spatial.acceptedSubcells = safe;
    if (handGap(startMs, hand) + 0.0001 < sameHandGapMs) { trace.push(dropTrace(candidate, "same_hand_beat_min_gap", { previousHand: hand, spacingMs: handGap(startMs, hand), ...(candidate.repetition ? { repetition: cloneData(candidate.repetition) } : {}) })); continue; }
    const type = `${family}_${hand}`; const generatedEventId = await eventId(String(recipe.recipeId), String(candidate.stableId), type);
    const beat = { start, type, eventId: generatedEventId, sourceEventIds: cloneData(candidate.sourceEventIds), spatialTarget: spatial, timingWindowMs, evidenceFreshnessMs: freshnessMs };
    if (modifiers.includes("any_punch")) Object.assign(beat, { modifier: "any_punch" }); else if (modifiers.includes("cross_body")) Object.assign(beat, { modifier: "cross_body" });
    beats.push(beat); lastEventMs = startMs; lastHandBeatMs[/** @type {"left" | "right"} */ (hand)] = startMs; previousHand = hand; previousPunchFamily = family; familyCounts[/** @type {"straight" | "hook" | "uppercut"} */ (family)] += 1; wristSubcell[/** @type {"left" | "right"} */ (hand)] = seedSubcell(spatial.targetCell); wristBeat[/** @type {"left" | "right"} */ (hand)] = start;
    trace.push({ sourceEventIds: beat.sourceEventIds, eventId: generatedEventId, start, action: "emit", kind: "punch", family, hand, sourceDirection: Number(note.direction ?? 8), generatedDirection: spatial.entryDirection ?? "semantic_straight", target: cloneData(spatial), ...(candidate.bothHands ? { merged: "both_hands_one_punch" } : {}), ...(candidate.guardAfterUppercut ? { guardRule: "no_guard_after_uppercut" } : candidate.guardShareCapped ? { guardRule: "guard_share_cap" } : {}), ...(candidate.repetition ? { repetition: cloneData(candidate.repetition) } : {}) });
  }
  for (const mergedWindow of resolvedObstacleWindows) {
    const window = /** @type {ObstacleWindow & {forcedType?:string}} */ (/** @type {unknown} */ (mergedWindow));
    const blockedCells = [...window.blockedCells]; const type = window.forcedType ?? obstacleType(blockedCells); const sourceId = `obstacle-${String(window.sourceIndex).padStart(3, "0")}`;
    if ((type === "squat" && modifiers.includes("no_squats")) || (type.startsWith("weave_") && modifiers.includes("no_weaves"))) { trace.push({ sourceEventIds: [sourceId], start: window.startBeat, action: "drop", reason: "disabled_by_modifier", type }); continue; }
    const safeCells = Array.from({ length: 12 }, (_, index) => index).filter((cell) => !blockedCells.includes(cell));
    // 2dh7 — feasibility gate: an obstacle with no reachable safe cell is undodgeable.
    // Drop it with a trace parallel to the punch drops (spatial_target_blocked /
    // unreachable_after_optimizer) instead of emitting an infeasible checkpoint.
    if (!safeCells.length) { trace.push({ sourceEventIds: [sourceId], start: window.startBeat, end: window.endBeat, action: "drop", reason: type === "squat" ? "squat_no_reachable_safe_cell" : "weave_no_reachable_safe_cell", type, gridMask: [...window.gridMask], blockedCells, noseSafeCells: [] }); continue; }
    const emitted = { start: window.startBeat, end: window.endBeat, type, eventId: await eventId(String(recipe.recipeId), sourceId, type), sourceEventIds: [sourceId], sourceGeometry: cloneData(window.sourceGeometry), gameplayGeometry: cloneData(window.gameplayGeometry), gridMask: [...window.gridMask], checkpoint: { kind: "instantaneous", freshnessMs, timingWindowMs, noseSafeCells: safeCells }, blockedCells };
    beats.push(emitted); trace.push({ sourceEventIds: [sourceId], start: window.startBeat, end: window.endBeat, action: "emit", kind: "obstacle_checkpoint", type, sourceGeometry: cloneData(window.sourceGeometry), gameplayGeometry: cloneData(window.gameplayGeometry), gridMask: [...window.gridMask], blockedCells, noseSafeCells: safeCells });
  }
  beats.sort((left, right) => Number(left.start) - Number(right.start) || String(left.eventId).localeCompare(String(right.eventId)));
  if (analysis) applyStraightHeights(beats, trace, bpm, analysis, (beat, row) => {
    const original = /** @type {DataRecord} */ (beat.spatialTarget);
    const cell = row * 4 + Number(original.targetCell) % 4;
    const hand = String(beat.type).endsWith("_left") ? "left" : "right";
    const blocked = blockedSubcellsAt(beatToMs(Number(beat.start), bpm), resolvedObstacleWindows);
    const safe = acceptedSubcells(cell, "straight", hand).filter((subcell) => !blocked.has(subcell));
    return safe.length ? { ...original, targetCell: cell, acceptedSubcells: safe } : null;
  });
  return { beats, trace, familyCounts, optimizer: { punchMinGapMs: eventMinGapMs, sameHandPunchMinGapMs: sameHandGapMs, guardRule: "single_up_diagonal_low_row_not_after_uppercut", guardShareCap, simultaneousHands: "one_punch", ...(converterSettings.repeatedPunchSwitchChancePercent > 0 ? { repeatedPunchSwitchChancePercent: converterSettings.repeatedPunchSwitchChancePercent } : {}), ...(converterSettings.repeatedGuardReplaceChancePercent > 0 ? { repeatedGuardReplaceChancePercent: converterSettings.repeatedGuardReplaceChancePercent } : {}), ...(kneeEnabled && Number(converterSettings.kneeStrikeChancePercent ?? 0) > 0 ? { kneeStrikeChancePercent: converterSettings.kneeStrikeChancePercent } : {}), ...(converterSettings.profileApplied ? { guardRelocationRadius: converterSettings.guardRelocationRadius, reachAllowanceSubcells: converterSettings.reachAllowanceSubcells } : {}) } };
}

/** Apply measured-energy placement AFTER ordinary family/hand/count selection.
 * Rows are existing authored tiers, not new world-space offsets or cue data.
 * @param {DataRecord[]} beats @param {DataRecord[]} trace @param {number} bpm
 * @param {DataRecord} analysis
 * @param {(beat:DataRecord,row:number)=>DataRecord|null} safeTarget
 */
function applyStraightHeights(beats, trace, bpm, analysis, safeTarget) {
  const energy = /** @type {{bins?:unknown}|undefined} */ (analysis.energy);
  if (energy === undefined) return; // Old analyses without summaries stay exact.
  if (!energy || !Array.isArray(energy.bins) || energy.bins.length > 128) throw new TypeError("Invalid musical energy bins");
  const bins = energy.bins.map((value) => {
    const bin = /** @type {{start?:{chartSeconds?:number},end?:{chartSeconds?:number},rmsRelative?:number,peakRelative?:number}} */ (value);
    const start = bin?.start?.chartSeconds, end = bin?.end?.chartSeconds, rms = bin?.rmsRelative, peak = bin?.peakRelative;
    if (typeof start !== "number" || !Number.isFinite(start) || typeof end !== "number" || !Number.isFinite(end) || end <= start ||
        typeof rms !== "number" || !Number.isFinite(rms) || rms < 0 || rms > 1 || typeof peak !== "number" || !Number.isFinite(peak) || peak < rms || peak > 1) throw new TypeError("Invalid musical energy bin");
    return { start, end, rms };
  });
  if (!bins.length) return;
  if (bins.some((bin, index) => index > 0 && bin.start < bins[index - 1].end)) throw new TypeError("Overlapping musical energy bins");
  const minimum = Math.min(...bins.map((bin) => bin.rms)), maximum = Math.max(...bins.map((bin) => bin.rms));
  const range = maximum - minimum;
  const sections = /** @type {{start:{chartSeconds:number},end:{chartSeconds:number},reasons:string[]}[]} */ (analysis.sections);
  let previous = 1, run = 0;
  /** @type {Record<string,number>} */
  const byHand = {};
  const emitted = new Map(trace.filter((entry) => entry.action === "emit" && entry.kind === "punch").map((entry) => [entry.eventId, entry]));
  const punches = beats.filter((beat) => /^(straight|hook|uppercut)_(left|right)$/u.test(String(beat.type)));
  /** @type {Map<DataRecord, DataRecord[]>} */
  const neighbors = new Map(punches.map((beat) => [beat, []]));
  // Check actual adjacent punch targets in BOTH directions, globally and per
  // hand. Fixed hooks/uppercuts cannot move later to bridge a changed straight.
  for (const sequence of [punches, punches.filter((beat) => String(beat.type).endsWith("_left")), punches.filter((beat) => String(beat.type).endsWith("_right"))]) {
    for (let index = 0; index < sequence.length; index++) {
      const adjacent = [sequence[index - 1], sequence[index + 1]].filter((beat) => beat && !String(beat.type).startsWith("straight_"));
      neighbors.get(sequence[index])?.push(...adjacent);
    }
  }
  for (const beat of beats) {
    if (beat.type !== "straight_left" && beat.type !== "straight_right") continue;
    const time = beatToMs(Number(beat.start), bpm) / 1000;
    const index = bins.findIndex((bin) => time >= bin.start && time < bin.end);
    const bin = bins[index];
    const supported = !!bin && range > 0.000001;
    const level = supported ? (bin.rms - minimum) / range : 0.5;
    const delta = supported && index > 0 && bins[index - 1].end === bin.start ? (bin.rms - bins[index - 1].rms) / range : 0;
    const section = sections.find((entry) => entry.start.chartSeconds <= time && entry.end.chartSeconds > time);
    // A spectral-only section never supplies an upward/downward vote.
    const sectionRise = section?.reasons.includes("sustained_rms_increase") && delta > 0;
    const sectionFall = section?.reasons.includes("sustained_rms_decrease") && delta < 0;
    const intensity = Math.max(0, Math.min(1, level + (delta > 0 ? 0.12 : delta < 0 ? -0.12 : 0) + (sectionRise ? 0.08 : sectionFall ? -0.08 : 0)));
    const desired = !supported ? 1 : intensity >= 2 / 3 ? 0 : intensity <= 1 / 3 ? 2 : 1;
    const hand = beat.type.endsWith("_left") ? "left" : "right";
    // Middle bridges extremes. Rank by measured level/trend, but at the cap
    // consider every safe tier before accepting a safety-forced longer run.
    const alternative = desired === 1 ? (delta > 0 || (delta === 0 && level >= 0.5) ? 0 : 2) : 1;
    const choices = [...new Set([desired, 1, alternative, ...(desired === 1 && supported ? [2 - alternative] : []), ...(supported && run >= 4 ? [0, 2] : [])])];
    const candidates = choices.filter((row) => Math.abs(row - previous) <= 1 && (byHand[hand] === undefined || Math.abs(row - byHand[hand]) <= 1) &&
      (neighbors.get(beat) ?? []).every((neighbor) => Math.abs(row - Math.floor(Number((/** @type {DataRecord} */ (neighbor.spatialTarget)).targetCell) / 4)) <= 1))
      .map((row) => ({ row, target: safeTarget(beat, row) })).filter((entry) => entry.target !== null);
    const capped = supported && run >= 4 ? candidates.filter((entry) => entry.row !== previous) : [];
    const chosen = capped[0] ?? candidates[0];
    if (chosen) {
      beat.spatialTarget = chosen.target;
      const entry = emitted.get(beat.eventId);
      if (entry) entry.target = cloneData(chosen.target);
    }
    const row = Math.floor(Number((/** @type {DataRecord} */ (beat.spatialTarget)).targetCell) / 4);
    run = row === previous ? run + 1 : 1;
    previous = row; byHand[hand] = row;
  }
}

/** ShadowBoxr's guard share on Back 2 Back is 12%. */
const guardShareCap = 0.12;
/** A single Beat Saber up-left (4) or up-right (5) note on the bottom or middle row becomes a guard. @param {DataRecord} note */
function guardSourceNote(note) { const direction = Number(note.direction ?? 8); return (direction === 4 || direction === 5) && topLeftRow(Number(note.cell)) >= 1; }

/** Replace only guards left after B's candidate transformation. Legs alternate on emitted knee beats, not rejected random draws. @param {DataRecord[]} candidates @param {string} recipeIdValue @param {number} chance */
async function applyKneeCandidates(candidates, recipeIdValue, chance) {
  for (const candidate of candidates) {
    if (candidate.kind !== "guard" || !await repetitionChosen(`${recipeIdValue}|knee|${String(candidate.stableId)}`, chance)) continue;
    const notes = /** @type {DataRecord[]} */ (candidate.notes);
    const sourcePair = [topLeftCell(Number(guardNoteFor(notes, "left").cell)), topLeftCell(Number(guardNoteFor(notes, "right").cell))];
    candidate.kind = "knee";
    candidate.kneeSourcePair = sourcePair;
  }
}

/** Seed every choice from immutable source evidence, not the caller's runtime clock or candidate traversal count. @param {string} identity @param {number} chance */
async function repetitionChosen(identity, chance) {
  if (chance <= 0) return false;
  if (chance >= 100) return true;
  const digest = await prefixedSha256(identity);
  return Number.parseInt(digest.slice(7, 15), 16) / 0x100000000 < chance / 100;
}

/** Replace repeated source guards before the optimizer, preserving source notes and zero-percent paths. @param {DataRecord[]} candidates @param {string} recipeIdValue @param {{repeatedGuardReplaceChancePercent:number}} settings */
async function applyRepeatedGuardCandidates(candidates, recipeIdValue, settings) {
  let previousWasGuard = false;
  for (const candidate of candidates) {
    if (candidate.kind === "guard") {
      const repeated = previousWasGuard;
      previousWasGuard = true;
      if (!repeated || !await repetitionChosen(`${recipeIdValue}|guard|${String(candidate.stableId)}`, settings.repeatedGuardReplaceChancePercent)) continue;
      const notes = /** @type {DataRecord[]} */ (candidate.notes);
      const sourceLeft = guardNoteFor(notes, "left"), sourceRight = guardNoteFor(notes, "right");
      const sourcePair = [topLeftCell(Number(sourceLeft.cell)), topLeftCell(Number(sourceRight.cell))];
      const families = /** @type {const} */ (["straight", "hook", "uppercut"]);
      const seed = await prefixedSha256(`${recipeIdValue}|guard-punch|${String(candidate.stableId)}`);
      const familyIndex = Number.parseInt(seed.slice(7, 15), 16);
      const family = families[familyIndex % families.length];
      const hand = Number.parseInt(seed.slice(15, 23), 16) % 2 === 0 ? "left" : "right";
      const note = hand === "left" ? sourceLeft : sourceRight;
      candidate.kind = "punch"; candidate.note = { ...note, hand };
      candidate.family = family; candidate.targetRow = 1;
      candidate.stableId = `${String(candidate.stableId)}|guard-to-${family}-${hand}`;
      candidate.repetition = { kind: "repeated_guard_replaced", originalKind: "guard", sourcePair, family, hand };
      // The next source guard remains in the same guard run even after replacement.
      continue;
    }
    previousWasGuard = false;
  }
}


/** @param {DataRecord} candidate @param {number} bpm @param {ObstacleWindow[]} obstacles @param {Difficulty} difficulty @param {{guardRelocationRadius:number,reachAllowanceSubcells:number,guardSpacing:number,profileApplied:boolean,uppercutOppositeLane?:boolean,anyOppositeLane?:boolean}} converterSettings */
function staticInfeasibility(candidate, bpm, obstacles, difficulty, converterSettings) {
  const note = /** @type {DataRecord} */ (candidate.note); const hand = String(note.hand); const spatial = spatialTarget(String(candidate.family), hand, Number(candidate.targetRow), { uppercutOppositeLane: converterSettings.uppercutOppositeLane ?? false, anyOppositeLane: converterSettings.anyOppositeLane ?? false, anyPunch: false }); const blocked = blockedSubcellsAt(beatToMs(Number(candidate.start), bpm), obstacles);
  // 0.0.89 (Derrick): reachability removed. Only obstacle coverage matters now.
  for (const subcell of /** @type {number[]} */ (spatial.acceptedSubcells)) { if (!blocked.has(subcell)) return ""; }
  return "spatial_target_blocked_before_optimizer";
}

/** @typedef {{startBeat:number,endBeat:number,startMs:number,endMs:number,sourceGeometry:import("@aerobeat/web-contracts/obstacle-contracts").AeroObstacleSourceGeometry,gameplayGeometry:import("@aerobeat/web-contracts/obstacle-contracts").AeroObstacleGameplayGeometry,gridMask:number[],blockedCells:number[],sourceIndex:number}} ObstacleWindow */
/** @param {readonly Readonly<Record<string, unknown>>[]} obstacles @param {number} bpm @returns {ObstacleWindow[]} */
function obstaclesFor(obstacles, bpm) {
  if (obstacles.length > maximumObstaclesPerChart) throw new Error("flow_obstacle_limit_exceeded");
  return obstacles.map((entry, index) => {
    const start = Number(entry.start);
    const duration = Number(entry.duration);
    const endBeat = start + duration;
    const resolvedEndMs = beatToMs(endBeat, bpm);
    if (!Number.isFinite(start) || start < 0 || !Number.isFinite(duration) || duration <= 0 || !Number.isFinite(endBeat) || resolvedEndMs > 86_400_000) throw new Error("flow_obstacle_interval_invalid");
    const geometry = normalizedGeometryForObstacle(entry);
    const gridMask = deriveObstacleGridMask(geometry.gameplayGeometry);
    return { startBeat: start, endBeat, startMs: beatToMs(start, bpm) - timingWindowMs, endMs: resolvedEndMs + timingWindowMs, sourceGeometry: geometry.sourceGeometry, gameplayGeometry: geometry.gameplayGeometry, gridMask: [...gridMask], blockedCells: [...gridMask], sourceIndex: Number(entry.sourceIndex ?? index) };
  });
}
/** @param {Readonly<Record<string, unknown>>} obstacle @returns {{sourceGeometry:import("@aerobeat/web-contracts/obstacle-contracts").AeroObstacleSourceGeometry,gameplayGeometry:import("@aerobeat/web-contracts/obstacle-contracts").AeroObstacleGameplayGeometry}} */
function normalizedGeometryForObstacle(obstacle) {
  const sourceGeometry = obstacle.sourceGeometry;
  const gameplayGeometry = obstacle.gameplayGeometry;
  if (!isObstacleSourceGeometry(sourceGeometry) || !isObstacleGameplayGeometry(gameplayGeometry)) throw new Error("obstacle_geometry_invalid");
  return { sourceGeometry: /** @type {import("@aerobeat/web-contracts/obstacle-contracts").AeroObstacleSourceGeometry} */ (cloneData(sourceGeometry)), gameplayGeometry: /** @type {import("@aerobeat/web-contracts/obstacle-contracts").AeroObstacleGameplayGeometry} */ (cloneData(gameplayGeometry)) };
}
/** @param {Readonly<Record<string, unknown>>} obstacle */
function gridMaskForObstacle(obstacle) {
  const { gameplayGeometry } = normalizedGeometryForObstacle(obstacle);
  return deriveObstacleGridMask(/** @type {import("@aerobeat/web-contracts/obstacle-contracts").AeroObstacleGameplayGeometry} */ (gameplayGeometry));
}
/** @param {number} timeMs @param {ObstacleWindow[]} windows */
function blockedSubcellsAt(timeMs, windows) { const blocked = new Set(); for (const window of windows) if (timeMs >= window.startMs && timeMs <= window.endMs) for (const cell of window.blockedCells) for (const subcell of acceptedSubcells(cell, "cell", "left")) blocked.add(subcell); return blocked; }
/** @param {number[]} cells */

/**
 * 0.0.88 (Derrick): a map that puts leans on BOTH sides at the same instant leaves
 * the player no safe lane — the two full-height walls together cover the whole
 * grid, which is the unavoidable "full screen" boxing obstacle. Those
 * simultaneous left+right pairs are therefore merged into ONE obstacle.
 *
 * To stop that being repetitive, the replacement cycles
 * squat -> weave_left -> weave_right -> squat ... in occurrence order within the
 * song, so consecutive both-sides moments differ.
 *
 * The merged obstacle does NOT union the two walls' blocked cells: that would
 * re-block the entire grid and reintroduce the undodgeable case. A squat extends
 * three rows above the grid and halfway into its second row; the shared mask
 * includes only its fully covered top row. A weave blocks its target two columns.
 */
// Rule 4 same-type advance order (Derrick): weave-left -> weave-right -> squat.
const simultaneousObstacleCycle = Object.freeze(["weave_left", "weave_right", "squat"]);
// A both-sides MERGE starts at a squat (duck under it) and then varies.
const mergedObstacleCycle = Object.freeze(["squat", "weave_left", "weave_right"]);
/**
 * Canonical gameplay geometry and blocked cells per obstacle TYPE (Derrick's
 * 4.5-row footprint): squat spans y=-3..1.5 while its derived mask covers the top row;
 * weave_left = the full right two columns, weave_right = the full left two columns.
 *
 * The variety cycle can relabel an obstacle into a type its authored shape does
 * not represent — cycling a one-cell weave into the opposite weave, or a squat
 * into a weave. Deriving the cells from the TARGET type (never from the kept
 * window's authored shape) is what keeps blockedCells, gridMask, and
 * gameplayGeometry mutually consistent, which is exactly what the package
 * validator checks: `obstacleActionForCells(gridMask)` must equal the beat type.
 * Deriving from the kept window instead left the 3D44B real map emitting a
 * `weave_right` beat whose cells still described a weave_left, and validation
 * rejected the package with `blocked_cells_invalid`.
 */
const canonicalObstacleShapes = Object.freeze({
  squat: Object.freeze({ x: 0, y: -3, width: 4, height: 4.5 }),
  weave_left: Object.freeze({ x: 2, y: 0, width: 2, height: 3 }),
  weave_right: Object.freeze({ x: 0, y: 0, width: 2, height: 3 })
});
/** @param {string} type @returns {{x:number,y:number,width:number,height:number}} */
function canonicalObstacleShape(type) {
  const shape = /** @type {Record<string, {x:number,y:number,width:number,height:number}|undefined>} */ (canonicalObstacleShapes)[type];
  if (!shape) throw new Error("obstacle_type_not_canonical");
  return shape;
}
/** @param {ReadonlyArray<ObstacleWindow>} windows @returns {DataRecord[]} */
/**
 * 0.0.89 (Derrick): the four Boxing obstacle rules in a FIXED order, because they
 * interact. Only ONE obstacle may exist at a time.
 *   1. clamp duration to the configured maximum
 *   2. collapse obstacles starting together into ONE (never squat + a weave)
 *   3. advance consecutive same-type obstacles through the variety cycle
 *   4. drop obstacles starting sooner than the cooldown after the previous ENDS
 *      (dropped, never shifted - shifting desyncs from the music)
 * The caller deletes punches inside surviving windows, last, on the final set.
 */
function resolveBoxingObstacles(windows, settings, classify) {
  const msPerBeat = Math.max(settings.msPerBeat, 0.0001);
  const maxBeats = Math.max(settings.maxObstacleDurationMs, 0) / msPerBeat;
  const cooldownBeats = Math.max(settings.obstacleCooldownMs, 0) / msPerBeat;

  // (1) Clamp duration.
  const clamped = windows.map((window) => {
    const endBeat = Math.min(window.endBeat, window.startBeat + maxBeats);
    return { ...window, endBeat, endMs: Math.min(window.endMs, endBeat * msPerBeat + timingWindowMs) };
  });

  // (2) One obstacle at a time.
  const groups = [];
  for (const window of [...clamped].sort((a, b) => a.startBeat - b.startBeat || a.sourceIndex - b.sourceIndex)) {
    const type = classify([...window.blockedCells]);
    const existing = groups.find((group) => group.startBeat === window.startBeat);
    if (existing) existing.entries.push({ window, type });
    else groups.push({ startBeat: window.startBeat, entries: [{ window, type }] });
  }

  // (3) Variety cycle.
  let previousType = null;
  let occurrence = 0;
  const cycled = groups.map((group) => {
    const first = group.entries[0];
    const base = first.window;
    let type = first.type;
    if (group.entries.length > 1) {
      // A both-sides merge takes the NEXT CYCLE SLOT outright (occurrence 0 is a
      // squat), rather than keeping whichever side happened to be authored first.
      type = mergedObstacleCycle[occurrence % mergedObstacleCycle.length];
      occurrence += 1;
    } else if (previousType !== null && type === previousType) {
      const index = simultaneousObstacleCycle.indexOf(type);
      type = simultaneousObstacleCycle[(index + 1) % simultaneousObstacleCycle.length];
    }
    previousType = type;
    const left = group.entries.find((entry) => entry.type === "weave_left");
    const right = group.entries.find((entry) => entry.type === "weave_right");
    // The kept window supplies the TIMING and the authored source evidence; the
    // blocked cells and gameplay geometry always come from the target type.
    const kept = type === "weave_left" && left ? left.window : type === "weave_right" && right ? right.window : base;
    const shape = canonicalObstacleShape(type);
    const gameplayGeometry = /** @type {import("@aerobeat/web-contracts/obstacle-contracts").AeroObstacleGameplayGeometry} */ ({ schema: "aerobeat/obstacle_gameplay_geometry", version: 1, coordinateSpace: "aerobeat_top_left_grid", x: shape.x, y: shape.y, width: shape.width, height: shape.height });
    const gridMask = [...deriveObstacleGridMask(gameplayGeometry)];
    return { ...kept, gameplayGeometry, blockedCells: [...gridMask], gridMask, forcedType: type };
  });

  // (4) Cooldown.
  const kept = [];
  let previousEnd = null;
  for (const window of [...cycled].sort((a, b) => a.startBeat - b.startBeat)) {
    if (previousEnd !== null && window.startBeat < previousEnd + cooldownBeats) continue;
    kept.push(window);
    previousEnd = window.endBeat;
  }
  return kept;
}

function obstacleType(cells) { let left = 0; let right = 0; for (const cell of cells) cell % 4 <= 1 ? left += 1 : right += 1; return left > right ? "weave_right" : right > left ? "weave_left" : "squat"; }

/** @param {DataRecord} candidate @param {{left:number,right:number}} wristSubcell @param {{left:number,right:number}} wristBeat @param {Difficulty} difficulty @param {string} recipeIdValue @param {{guardRelocationRadius:number,reachAllowanceSubcells:number,guardSpacing:number,profileApplied:boolean}} converterSettings */
async function emitGuard(candidate, wristSubcell, wristBeat, difficulty, recipeIdValue, converterSettings) {
  const notes = /** @type {DataRecord[]} */ (candidate.notes); const left = guardNoteFor(notes, "left"); const right = guardNoteFor(notes, "right"); const sourcePair = [topLeftCell(Number(left.cell)), topLeftCell(Number(right.cell))]; const start = Number(candidate.start);
  // A singleton is a semantic two-hand guard cue, not two authored wrist anchors.
  // Keep its original sourcePair as evidence; paired inputs retain their own anchors.
  const anchorPair = notes.length === 1 ? [9, 10] : sourcePair;
  const pair = chooseGuardPair(anchorPair, converterSettings);
  if (!pair.length) return { ok: false, trace: dropTrace(candidate, "guard_no_legal_pair") };
  const [leftCell, rightCell] = pair; const sourceEventIds = cloneData(candidate.sourceEventIds); const id = await eventId(recipeIdValue, String(candidate.stableId), "guard");
  const beat = { start, type: "guard", eventId: id, sourceEventIds, guardTarget: { leftCell, rightCell, sourcePair, spacing: converterSettings.guardSpacing }, checkpoint: { kind: "instantaneous", freshnessMs, timingWindowMs }, timingWindowMs, evidenceFreshnessMs: freshnessMs };
  return { ok: true, beat, trace: { sourceEventIds, eventId: id, start, action: "emit", kind: "guard", sourcePair, generatedPair: pair } };
}

/** @param {number[]} sourcePair @param {{guardRelocationRadius:number,guardSpacing:number,profileApplied:boolean}} converterSettings */
function chooseGuardPair(sourcePair, converterSettings) {
  const sourceSorted = [...sourcePair].sort((a, b) => a - b);
  const candidates = [];
  const spacing = converterSettings.guardSpacing;
  for (const rowPair of guardPairs) {
    // Keep the existing fixed bottom-row guard policy; candidate order is historical.
    const row = 2;
    // Zero requested spacing still cannot put the left guard on the right side.
    const leftColumn = Math.min(1, Math.round(1.5 - spacing * 0.75));
    const rightColumn = Math.max(2, Math.round(1.5 + spacing * 0.75));
    if (leftColumn < 0 || rightColumn > 3) continue;
    const pair = [row * 4 + leftColumn, row * 4 + rightColumn];
    if (converterSettings.profileApplied && Math.max(
      subcellManhattan(seedSubcell(sourcePair[0]), seedSubcell(pair[0])),
      subcellManhattan(seedSubcell(sourcePair[1]), seedSubcell(pair[1]))
    ) > converterSettings.guardRelocationRadius) continue;
    const sourceRow = Math.floor(sourceSorted[0] / 4) === Math.floor(sourceSorted[1] / 4) ? Math.floor(sourceSorted[0] / 4) : 1;
    const pairMid = (pair[0] + pair[1]) / 2;
    candidates.push({ pair, row: Math.abs(row - sourceRow), mid: Math.abs(pairMid - (sourceSorted[0] + sourceSorted[1]) / 2), center: Math.abs(pairMid - 5.5), id: pair[0] });
  }
  candidates.sort((a, b) => a.row - b.row || a.mid - b.mid || a.center - b.center || a.id - b.id);
  return candidates[0]?.pair ?? [];
}

/** @param {string} family @param {string} hand @param {number} row */
function spatialTarget(family, hand, row, settings = { uppercutOppositeLane: false, anyOppositeLane: false, anyPunch: false }) { let column = hand === "left" ? 1 : 2; let targetRow = family === "straight" ? 0 : clamp(row,0,2); let direction=""; let sourceCell=-1; if (family === "hook") { /* 0.1.1 (m5ix.23, ShadowBoxr): own side, inner column; judged by inward swing direction only, no start cell */ direction=hand==="left"?"right":"left"; } else if (family === "uppercut") { targetRow=Math.min(targetRow,1); direction="up"; if (settings.uppercutOppositeLane) column=hand==="left"?2:1; sourceCell=(targetRow+1)*4+column; } else if (family === "straight" && settings.anyOppositeLane) { column=hand==="left"?2:1; } const targetCell=targetRow*4+column; const result={targetCell,acceptedSubcells:acceptedSubcells(targetCell,family,hand),sourceCell}; if(direction) Object.assign(result,{entryDirection:direction}); if(family==="straight") Object.assign(result,{qualificationMs:straightQualificationMs,semanticQualification:"straight"}); return result; }
/** @param {number} cell @param {string} family @param {string} hand */
function acceptedSubcells(cell,family,hand){const row=Math.floor(cell/4),column=cell%4,result=[];for(const subRow of [row*2,row*2+1]){result.push(subRow*8+column*2,subRow*8+column*2+1);if(family==="straight"){const margin=hand==="left"?column*2+2:column*2-1;if(margin>=0&&margin<8)result.push(subRow*8+margin);}}return result.sort((a,b)=>a-b);}
/** @param {number} start @param {number} target @param {number} deltaBeats @param {number} rate @param {Set<number>} blocked */

/** @param {Readonly<Record<string, readonly Readonly<Record<string, unknown>>[]>>} summary @param {Difficulty} difficulty @param {string} songToken */
export function buildFlowIntervalOracle(summary,difficulty,songToken){const beats=[];const events=[];const lookup=buildFlowNoteLookup(summary.colorNotes??[]);for(const note of summary.colorNotes??[]){const emitted=emitFlowNote(note);beats.push(emitted);events.push({start:Number(note.start??0),sourceFamily:"note",result:{action:"emit",beat:cloneData(emitted),noteRef:flowNoteRef(note)},note:cloneData(note)});}for(const bomb of summary.bombNotes??[]){const emitted={start:Number(bomb.start??0),type:"bomb",placement:topLeftCell(Number(bomb.cell??0))};beats.push(emitted);events.push({start:emitted.start,sourceFamily:"bomb",result:{action:"emit",beat:cloneData(emitted)},bomb:cloneData(bomb)});}for(const obstacle of summary.obstacles??[]){const start=Number(obstacle.start??0);const end=start+Number(obstacle.duration??0);if(!(end>start))continue;const emitted={start,end,type:"obstacle",...normalizedGeometryForObstacle(obstacle),gridMask:gridMaskForObstacle(obstacle)};beats.push(emitted);events.push({start:emitted.start,sourceFamily:"obstacle",result:{action:"emit",beat:cloneData(emitted)},obstacle:cloneData(obstacle)});}for(const slider of summary.sliders??[]){const start=Number(slider.start??0);const end=Number(slider.end??slider.start??0);if(!(end>start))continue;const emitted=emitFlowArc(slider,lookup);beats.push(emitted);events.push({start,sourceFamily:"slider",result:{action:"emit",beat:cloneData(emitted)},slider:cloneData(slider)});}for(const burst of summary.burstSliders??[]){const burstStart=Number(burst.start??0);const burstEnd=Number(burst.end??burst.start??0);if(!(burstEnd>burstStart))continue;/* B1.6: drop genuinely zero/negative-length bursts — they fail the flow-interval positive-duration gate ("start at center") */const emitted={start:burstStart,end:burstEnd,type:"burst",hand:String(burst.hand??"left"),placement:topLeftCell(Number(burst.cell??0)),direction:Number(burst.direction??8),tailPlacement:topLeftCell(Number(burst.tailCell??burst.cell??0)),checkpointCount:Math.max(Number(burst.sliceCount??1),1)};if(Object.hasOwn(burst,"spacingBias"))Object.assign(emitted,{spacingBias:Number(burst.spacingBias)});beats.push(emitted);events.push({start:emitted.start,sourceFamily:"burstSlider",result:{action:"emit",beat:cloneData(emitted)},source:cloneData(burst)});}swapCrossedFlowNotes(beats,events);const order={note:0,bomb:1,obstacle:2,arc:3,burst:4};beats.sort((a,b)=>Number(a.start)-Number(b.start)||(order[/** @type {keyof typeof order} */(a.type)]??99)-(order[/** @type {keyof typeof order} */(b.type)]??99)||JSON.stringify(a).localeCompare(JSON.stringify(b)));return{chart:{schemaId:"aerobeat.chart.flow.v4",schemaVersion:4,recordVersion:2,rulesetId:flowCollidersRulesetId,chartId:`ab-chart-${songToken}-flow-${difficulty.toLowerCase()}`,chartName:`${titleize(songToken)} ${difficulty} Flow`,mode:"flow",difficulty,beats},trace:{difficulty,obstacleContract:"normalized_obstacle_v2",events}};}
/**
 * Flip simultaneous crossed exterior or center Flow notes before chart and trace identities are frozen.
 * Exact start equality is the Flow same-beat timing window; adjacent beats stay independent.
 * @param {DataRecord[]} beats
 * @param {DataRecord[]} events
 */
export function swapCrossedFlowNotes(beats, events = []) {
  /** @type {Map<number, DataRecord[]>} */ const byStart = new Map();
  for (const beat of beats) {
    if (beat.type !== "note") continue;
    const start = Number(beat.start);
    if (!byStart.has(start)) byStart.set(start, []);
    byStart.get(start).push(beat);
  }
  // Note trace events are emitted in note order and retain a separate snapshot.
  const noteEvents = events.filter((event) => event.sourceFamily === "note");
  const noteBeats = beats.filter((beat) => beat.type === "note");
  const traceFor = new Map(noteBeats.map((beat, index) => {
    const result = /** @type {DataRecord | undefined} */ (noteEvents[index]?.result);
    return [beat, result?.beat];
  }));
  for (const group of byStart.values()) {
    // Pair in source order within each family. Keeping families separate prevents
    // an exterior chord from consuming a center partner (or the reverse).
    for (const [leftCells, rightCells] of [
      [[3, 7, 11], [0, 4, 8]],
      [[2, 10], [1, 9]]
    ]) {
      const leftOnRight = group.filter((beat) => beat.hand === "left" && leftCells.includes(Number(beat.placement)));
      const rightOnLeft = group.filter((beat) => beat.hand === "right" && rightCells.includes(Number(beat.placement)));
      const count = Math.min(leftOnRight.length, rightOnLeft.length);
      for (let index = 0; index < count; index += 1) {
        const left = leftOnRight[index];
        const right = rightOnLeft[index];
        // Same-cell collision (degenerate): do NOT throw — skip the swap so the
        // song stays playable. The notes keep their original hands (the X remains
        // unreachable, but the chart is valid). This is the heuristic fallback.
        if (left.placement === right.placement) continue;
        left.hand = "right";
        right.hand = "left";
        const leftTrace = /** @type {DataRecord | undefined} */ (traceFor.get(left));
        const rightTrace = /** @type {DataRecord | undefined} */ (traceFor.get(right));
        if (leftTrace) leftTrace.hand = "right";
        if (rightTrace) rightTrace.hand = "left";
      }
    }
  }
}
/** @param {Readonly<Record<string, readonly Readonly<Record<string, unknown>>[]>>} summary @param {Difficulty} difficulty @param {string} songToken @param {import("@aerobeat/web-contracts/note-palette-contracts").AeroAuthoredNotePalette|null} notePalette */
async function convertFlowChart(summary,difficulty,songToken,notePalette){
  const base=buildFlowIntervalOracle(summary,difficulty,songToken);
  const palette=flowPaletteReference(notePalette);
  const chart=/** @type {DataRecord} */({...base.chart,schemaId:flowChartSchemaId,schemaVersion:flowChartSchemaVersion,rulesetId:flowCollidersRulesetId,rulesetVariants:[...flowRulesetVariants],notePalette:palette});
  chart.contentHash=await prefixedSha256(canonicalJson(flowContentIdentity(chart.beats,palette)));
  const trace={...base.trace,rulesetId:flowCollidersRulesetId,rulesetVariants:[...flowRulesetVariants],notePalette:palette,contentHash:chart.contentHash};
  return {chart,trace};
}
/** @param {Readonly<Record<string, unknown>>} note */
function emitFlowNote(note){const direction=Number(note.direction??8);const beat={start:Number(note.start??0),type:"note",hand:String(note.hand??"left"),placement:topLeftCell(Number(note.cell??0)),requiresDirection:direction!==8,angleOffset:Number(note.angleOffset??0)};if(direction!==8)Object.assign(beat,{direction});return beat;}
/** @param {Readonly<Record<string, unknown>>} slider @param {Map<string,string>} lookup */
function emitFlowArc(slider,lookup){const sourceStartPlacement=Number(slider.cell??0),sourceEndPlacement=Number(slider.tailCell??slider.cell??0);const arc={start:Number(slider.start??0),end:Number(slider.end??slider.start??0),type:"arc",hand:String(slider.hand??"left"),startPlacement:topLeftCell(sourceStartPlacement),endPlacement:topLeftCell(sourceEndPlacement),startDirection:Number(slider.direction??8),endDirection:Number(slider.tailDirection??slider.direction??8),headCurveMultiplier:Number(slider.headCurveMultiplier??1),tailCurveMultiplier:Number(slider.tailCurveMultiplier??1),midAnchorMode:Number(slider.midAnchorMode??0)};const start=lookup.get(flowNoteKey(arc.start,arc.hand,sourceStartPlacement));const end=lookup.get(flowNoteKey(arc.end,arc.hand,sourceEndPlacement));if(start)Object.assign(arc,{startNoteRef:start});if(end)Object.assign(arc,{endNoteRef:end});return arc;}
/** @param {readonly Readonly<Record<string, unknown>>[]} notes */
function buildFlowNoteLookup(notes){const result=new Map();for(const note of notes){const key=flowNoteKey(Number(note.start??0),String(note.hand??"left"),Number(note.cell??0));if(!result.has(key))result.set(key,flowNoteRef(note));}return result;}
/** @param {number} start @param {string} hand @param {number} cell */
function flowNoteKey(start,hand,cell){return `${hand}|${start.toFixed(3)}|${cell}`;}
/** @param {Readonly<Record<string, unknown>>} note */
function flowNoteRef(note){return `flow-note-${String(Number(note.sourceIndex??0)).padStart(3,"0")}-${String(note.hand??"left")}-${Number(note.cell??0)}-${Number(note.start??0).toFixed(3)}`;}

/** @param {readonly Readonly<Record<string, unknown>>[]} notes @returns {[number, DataRecord[]][]} */
function noteGroups(notes){/** @type {Map<number, DataRecord[]>} */ const result=new Map();for(const value of notes){const start=Math.round(Number(value.start??0)*1000)/1000;if(!result.has(start))result.set(start,[]);result.get(start).push(cloneData(value));}return [...result.entries()].sort((a,b)=>a[0]-b[0]);}
/** @param {DataRecord[]} notes @returns {DataRecord[]} */
function collapseSameHand(notes){/** @type {DataRecord[]} */ const result=[];for(const hand of ["left","right"]){const entries=notes.filter((note)=>String(note.hand)===hand).sort((a,b)=>Number(a.cell)-Number(b.cell)||Number(a.sourceIndex)-Number(b.sourceIndex));if(entries[0])result.push(/** @type {DataRecord} */ (cloneData(entries[0])));}return result;}
/** @param {DataRecord[]} notes @param {string} prefix */
function sourceIds(notes,prefix){return notes.map((note)=>`${prefix}-${String(Number(note.sourceIndex??0)).padStart(3,"0")}`).sort();}
/** @param {DataRecord[]} notes */
function hasBothHands(notes){return notes.some((note)=>note.hand==="left")&&notes.some((note)=>note.hand==="right");}
/** @param {DataRecord[]} notes @param {string} hand */
function noteForHand(notes,hand){return notes.find((note)=>note.hand===hand)??{};}
/** Guard source note per hand; a single-note guard uses its one note for both. @param {DataRecord[]} notes @param {string} hand */
function guardNoteFor(notes,hand){return notes.find((note)=>note.hand===hand)??notes[0]??{};}
/** @param {DataRecord} note @param {string} recipeIdValue */
function familyFor(note,recipeIdValue){if(recipeIdValue===rowFamilyRecipeId){const row=topLeftRow(Number(note.cell));return row===0?"uppercut":row===1?"straight":"hook";}const direction=Number(note.direction??8);return direction===0?"uppercut":direction===2||direction===3?"hook":"straight";}
/** @param {DataRecord} note @param {string} family @param {string} recipeIdValue @param {number[]} counts */
function targetRowFor(note,family,recipeIdValue,counts){const source=topLeftRow(Number(note.cell));if(recipeIdValue===cutFamilyRecipeId)return family==="uppercut"&&source===2?1:source;const allowed=family==="uppercut"?[0,1]:[0,1,2];return allowed.sort((a,b)=>counts[a]-counts[b]||a-b)[0];}
/** @param {DataRecord} left @param {DataRecord} right */
function candidateOrder(left,right){return Number(left.start)-Number(right.start)||String(left.stableId).localeCompare(String(right.stableId));}
/** @param {DataRecord} candidate @param {string} reason @param {DataRecord} [extra] */
function dropTrace(candidate,reason,extra={}){return{sourceEventIds:cloneData(candidate.sourceEventIds),start:Number(candidate.start),action:"drop",reason,...extra};}
/** @param {string} recipeIdValue @param {string} sourceId @param {string} kind */
async function eventId(recipeIdValue,sourceId,kind){const digest=await prefixedSha256(`${recipeIdValue}|${sourceId}|${kind}`);return`boxing-${kind.replaceAll("_","-")}-${digest.slice(7,19)}`;}
/** @param {number} cell */
function topLeftRow(cell){return 2-clamp(Math.floor(cell/4),0,2);}
/** @param {number} cell */
function topLeftCell(cell){return topLeftRow(cell)*4+clamp(cell%4,0,3);}
/** @param {number} cell */
function seedSubcell(cell){const row=clamp(Math.floor(cell/4),0,2),column=clamp(cell%4,0,3);return(row*2+1)*8+column*2+1;}
/** @param {number} left @param {number} right */
function subcellManhattan(left,right){return Math.abs(Math.floor(left/8)-Math.floor(right/8))+Math.abs(left%8-right%8);}
/** @param {number} beat @param {number} bpm */
function beatToMs(beat,bpm){return beat*60000/Math.max(bpm,1);}
/** @param {number} value @param {number} minimum @param {number} maximum */
function clamp(value,minimum,maximum){return Math.max(minimum,Math.min(maximum,Math.trunc(value)));}
/** @param {unknown} value @returns {Difficulty} */
function normalizeDifficulty(value){const compact=String(value).toLowerCase().replace(/[^a-z]/gu,"");/** @type {Record<string, Difficulty>} */ const names={easy:"Easy",normal:"Normal",hard:"Hard",expert:"Expert",expertplus:"ExpertPlus"};const result=names[compact];if(!result)throw new Error("Unsupported difficulty");return result;}
/** @param {readonly string[]} values */
function normalizeModifiers(values){const result=[...new Set(values.filter((value)=>supportedModifiers.includes(value)))];result.sort();return result;}
/** @param {string} value */
function sanitizeToken(value){return value.toLowerCase().replace(/[^a-z0-9]+/gu,"-").replace(/^-+|-+$/gu,"")||"imported";}
/** @param {string} value */
function titleize(value){return value.replaceAll("_","-").split("-").filter(Boolean).map((word)=>word[0]?.toUpperCase()+word.slice(1)).join(" ");}
/** @param {DataRecord[]} charts @param {number} bpm */
function estimateDuration(charts,bpm){let maxBeat=0;for(const chart of charts)for(const beat of /** @type {DataRecord[]} */(chart.beats??[]))maxBeat=Math.max(maxBeat,Number(beat.end??beat.start??0));return Math.ceil(maxBeat*60/Math.max(bpm,1));}
