// @ts-check

import { isObstacleGameplayGeometry, isObstacleGridMask, isObstacleSourceGeometry, maximumObstaclesPerChart } from "@aerobeat/web-contracts/obstacle-contracts";
import { isAuthoredNotePalette } from "@aerobeat/web-contracts/note-palette-contracts";
import { canonicalJson, canonicalJsonSteps, isPlainRecord, prefixedSha256 } from "./canonical.js";
import { runCooperatively } from "./cooperative.js";
import { normalizeConverterProfile } from "./converter-profile.js";
import { boxingPrototypeContractId, cutFamilyRecipeId, recipeDefinitions, recipeVersion, rowFamilyRecipeId, rulesetDefinitions, rulesetVersion, semanticTrackRulesetId, spatialGridRulesetId, supportedModifiers, timingWindowMs, freshnessMs } from "./definitions.js";

// z7nw — the sole newly-created Boxing ruleset for new imports (single variant, no conversion recipe).
const colliderRulesetId = "boxing_collider_v1";
const kneeColliderRulesetId = "boxing_collider_knee_v1";
const vrColliderRulesetId = "boxing_collider_vr_v1";
/** @param {Readonly<Record<string, unknown>>} prototype */
const isColliderPrototype = (prototype) => prototype.rulesetId === colliderRulesetId || prototype.rulesetId === kneeColliderRulesetId || prototype.rulesetId === vrColliderRulesetId;
const legacyMatrixIdentities = Object.freeze(["row_family_balanced_height_v1|boxing_semantic_track_v1", "row_family_balanced_height_v1|boxing_spatial_grid_v1", "cut_family_source_height_v1|boxing_semantic_track_v1", "cut_family_source_height_v1|boxing_spatial_grid_v1"]);
import { flowPaletteReference, verifyAuthoredNotePalette } from "./note-palette.js";
import { verifyBeatSaberSpawnTiming } from "./spawn-timing.js";
import { authoredPackageSchemaId, authoredPackageSchemaVersion, authoredPackageVersion, flowChartSchemaId, flowChartSchemaVersion, flowCollidersRulesetId, flowContentIdentity, flowRulesetVariants, hasExactFlowRulesetVariants } from "./flow-contract.js";

/**
 * Validate the canonical browser-authored package before persistence/export.
 *
 * @param {unknown} packageValue
 * @returns {Promise<Readonly<{valid: boolean, issues: readonly Readonly<{code: string, path: string, message: string}>[], packageHash: string | null}>>}
 */
export function validateAuthoredPackage(packageValue) {
  return validatePackage(packageValue, false);
}

/** @internal Only ephemeral previews yield; generic/write validation keeps its immediate boundaries.
 * @param {unknown} packageValue
 */
export function validateBoxingPreviewPackage(packageValue) { return validatePackage(packageValue, true); }
/** @param {unknown} value */
function previewCanonicalJson(value) { return runCooperatively(canonicalJsonSteps(value)); }
/** @param {unknown} packageValue @param {boolean} cooperative */
async function validatePackage(packageValue, cooperative) {
  const issues = [];
  const issue = (code, path, message) => issues.push(Object.freeze({ code, path, message }));
  if (!isPlainRecord(packageValue)) {
    issue("package_invalid", "", "Package must be a plain record");
    return Object.freeze({ valid: false, issues: Object.freeze(issues), packageHash: null });
  }
  let canonicalPackage;
  try { canonicalPackage=cooperative ? await previewCanonicalJson(packageValue) : canonicalJson(packageValue); if(new TextEncoder().encode(canonicalPackage).byteLength>64*1024*1024)throw new TypeError("Package exceeds the validation size limit"); }
  catch(cause){issue("package_serialization_invalid","",cause instanceof Error?cause.message:"Package cannot be serialized");return Object.freeze({valid:false,issues:Object.freeze(issues),packageHash:null});}
  if ([1,2,3,4].some((version)=>packageValue.schemaId===`aerobeat.song-package.v${version}`&&packageValue.schemaVersion===version)) issue("spawn_timing_reimport_required", "schemaId", "Prior package versions require reimport for source spawn timing");
  else if (packageValue.schemaId === "aerobeat.song-package.v5" && packageValue.schemaVersion === 5 && packageValue.packageVersion === "5.0.0") issue("flow_colliders_reimport_required", "schemaId", "Package predates explicit flow_colliders_v1 authoring and must be reimported");
  else if (packageValue.schemaId !== authoredPackageSchemaId || packageValue.schemaVersion !== authoredPackageSchemaVersion || packageValue.packageVersion !== authoredPackageVersion) issue("package_schema_invalid", "schemaId", `Package schema must be ${authoredPackageSchemaId} version ${authoredPackageSchemaVersion} / package ${authoredPackageVersion}`);
  if (packageValue.schemaId === authoredPackageSchemaId && packageValue.schemaVersion === authoredPackageSchemaVersion) {
    const keys = ["schemaId", "schemaVersion", "packageVersion", "packageId", "songId", "songName", "source", "notePalette", "song", "charts", "sets", "recipeDefinitions", "rulesetDefinitions", "conversionTrace", "presentationSuggestion"];
    if (Reflect.ownKeys(packageValue).length !== keys.length || keys.some((key) => !Object.hasOwn(packageValue, key))) issue("package_shape_invalid", "", "Successor package must contain only exact authored fields");
  }
  if (!nonEmpty(packageValue.packageId) || !nonEmpty(packageValue.songId)) issue("package_identity_invalid", "packageId", "Package and song identities are required");
  try {
    if (canonicalJson(packageValue.recipeDefinitions) !== canonicalJson(recipeDefinitions)) issue("recipe_definitions_invalid", "recipeDefinitions", "Recipe definitions must exactly match the frozen authoring contract");
    if (canonicalJson(packageValue.rulesetDefinitions) !== canonicalJson(rulesetDefinitions)) issue("ruleset_definitions_invalid", "rulesetDefinitions", "Ruleset definitions must exactly match the frozen authoring contract");
  } catch { issue("definitions_invalid", "recipeDefinitions", "Definitions must be canonical plain data"); }
  if (!isPlainRecord(packageValue.source) || packageValue.source.obstacleContract !== "normalized_obstacle_v2") issue("obstacle_contract_invalid", "source.obstacleContract", "Package source must bind normalized_obstacle_v2");
  const notePalette=packageValue.notePalette;
  if(notePalette!==null&&(!isAuthoredNotePalette(notePalette)||!await verifyAuthoredNotePalette(notePalette)))issue("note_palette_invalid","notePalette","Package notePalette must be null or an independently hash-verified authored song palette");
  let spawnTiming=null;
  if(isPlainRecord(packageValue.source)){
    try{spawnTiming=verifyBeatSaberSpawnTiming(packageValue.source.spawnTiming);}catch(cause){issue(errorCode(cause),"source.spawnTiming",cause instanceof Error?cause.message:"Spawn timing is invalid");}
    const infoFormatValid=["v2","v4"].includes(String(packageValue.source.sourceInfoFormat));
    const infoVersionValid=packageValue.source.sourceInfoVersion===null||(typeof packageValue.source.sourceInfoVersion==="string"&&/^\d+\.\d+\.\d+$/u.test(packageValue.source.sourceInfoVersion));
    const beatmapFormatValid=["v2","v3","v4"].includes(String(packageValue.source.sourceBeatmapFormat));
    const beatmapVersionValid=packageValue.source.sourceBeatmapVersion===null||(typeof packageValue.source.sourceBeatmapVersion==="string"&&/^\d+\.\d+\.\d+$/u.test(packageValue.source.sourceBeatmapVersion));
    const formatsCompatible=(packageValue.source.sourceInfoFormat==="v2"&&(packageValue.source.sourceBeatmapFormat==="v2"||packageValue.source.sourceBeatmapFormat==="v3"))||(packageValue.source.sourceInfoFormat==="v4"&&packageValue.source.sourceBeatmapFormat==="v4");
    if(!infoFormatValid||!infoVersionValid||!validHash(packageValue.source.sourceInfoHash)||!beatmapFormatValid||!beatmapVersionValid||!validHash(packageValue.source.sourceDifficultyHash)||!formatsCompatible)issue("source_format_provenance_invalid","source","Package source must retain compatible exact Info and beatmap format/hash provenance");
    if(isAuthoredNotePalette(notePalette)&&(notePalette.provenance.infoFormat!==packageValue.source.sourceInfoFormat||notePalette.provenance.infoHash!==packageValue.source.sourceInfoHash||notePalette.provenance.difficultyHash!==packageValue.source.sourceDifficultyHash))issue("note_palette_provenance_mismatch","notePalette.provenance","Package palette must bind exact source Info and difficulty hashes");
  }
  const sourceProfile=isPlainRecord(packageValue.source)?packageValue.source.converterProfile:undefined;const traceProfile=isPlainRecord(packageValue.conversionTrace)?packageValue.conversionTrace.converterProfile:undefined;
  /** @type {Readonly<Record<string,unknown>> | null} */ let converterProfile=null;
  if(sourceProfile!==undefined||traceProfile!==undefined){try{converterProfile=await normalizeConverterProfile(sourceProfile);if(canonicalJson(traceProfile)!==canonicalJson(converterProfile))issue("converter_profile_trace_mismatch","conversionTrace.converterProfile","Conversion trace profile must exactly match package source provenance");}catch(cause){issue("converter_profile_invalid","source.converterProfile",cause instanceof Error?cause.message:"Converter profile is invalid");}}
  const conversionTrace=isPlainRecord(packageValue.conversionTrace)?packageValue.conversionTrace:null;const boxingTraces=conversionTrace&&Array.isArray(conversionTrace.boxing)?conversionTrace.boxing:[];const flowTraces=conversionTrace&&Array.isArray(conversionTrace.flow)?conversionTrace.flow:[];if(![1,2,3,4].includes(boxingTraces.length))issue("boxing_trace_count_invalid","conversionTrace.boxing","Conversion trace must contain one legacy collider, two knee/no-knee colliders, three no-knee/knee/VR colliders, or four historical Boxing traces");if(flowTraces.length!==1)issue("flow_trace_count_invalid","conversionTrace.flow","Conversion trace must contain exactly one Flow trace");if(!spawnTiming||!conversionTrace||!canonicalEqual(conversionTrace.spawnTiming,spawnTiming))issue("spawn_timing_trace_mismatch","conversionTrace.spawnTiming","Conversion trace must bind exact source spawn timing");const songTiming=isPlainRecord(packageValue.song)&&isPlainRecord(packageValue.song.timing)&&Array.isArray(packageValue.song.timing.tempoSegments)&&isPlainRecord(packageValue.song.timing.tempoSegments[0])?packageValue.song.timing.tempoSegments[0]:null;if(spawnTiming&&(!songTiming||songTiming.bpm!==spawnTiming.bpm))issue("spawn_timing_bpm_mismatch","song.timing","Spawn timing BPM must match authored song timing");const expectedPaletteReference=flowPaletteReference(isAuthoredNotePalette(notePalette)?notePalette:null);
  if(!conversionTrace||!canonicalEqual(conversionTrace.notePalette,expectedPaletteReference))issue("note_palette_trace_mismatch","conversionTrace.notePalette","Top conversion trace must bind the package note palette reference");
  for(let index=0;index<boxingTraces.length;index+=1){
    const trace=boxingTraces[index],source=isPlainRecord(packageValue.source)?packageValue.source:null;
    const traceConverterProfile=isPlainRecord(trace)?trace.converterProfile:undefined;
    if(isPlainRecord(trace)&&(Object.hasOwn(trace,"notePalette")||Object.hasOwn(trace,"paletteHash")))issue("boxing_palette_trace_forbidden",`conversionTrace.boxing[${index}]`,"Palette presentation data is forbidden from Boxing traces");
    if(isPlainRecord(trace)&&Array.isArray(trace.events)&&trace.events.some((event)=>isPlainRecord(event)&&(Object.hasOwn(event,"crossed")||event.kind==="crossed_guard")))issue("crossed_guard_reimport_required",`conversionTrace.boxing[${index}].events`,"Previously signed crossing traces require reimport");
    if(!isPlainRecord(trace)||!source||trace.sourceHash!==source.sourceHash||trace.sourceInfoFormat!==source.sourceInfoFormat||trace.sourceInfoVersion!==source.sourceInfoVersion||trace.sourceInfoHash!==source.sourceInfoHash||trace.sourceDifficultyPath!==source.sourceDifficultyPath||trace.sourceBeatmapFormat!==source.sourceBeatmapFormat||trace.sourceBeatmapVersion!==source.sourceBeatmapVersion||trace.sourceDifficultyHash!==source.sourceDifficultyHash||!canonicalEqual(trace.spawnTiming,source.spawnTiming))issue("boxing_trace_invalid",`conversionTrace.boxing[${index}]`,"Every Boxing trace must bind exact package source provenance");
    if(converterProfile){try{if(canonicalJson(traceConverterProfile)!==canonicalJson(converterProfile))issue("converter_profile_boxing_trace_mismatch",`conversionTrace.boxing[${index}].converterProfile`,"Every Boxing trace converter profile must exactly match package source provenance");}catch{issue("converter_profile_boxing_trace_mismatch",`conversionTrace.boxing[${index}].converterProfile`,"Every Boxing trace converter profile must exactly match package source provenance");}}else if(traceConverterProfile!==undefined)issue("converter_profile_unbound",`conversionTrace.boxing[${index}].converterProfile`,"Boxing trace converter profile requires package source provenance");
  }
  for(let index=0;index<flowTraces.length;index+=1){const trace=flowTraces[index];if(isPlainRecord(trace)&&trace.converterProfile!==undefined)issue("converter_profile_flow_trace_forbidden",`conversionTrace.flow[${index}].converterProfile`,"Flow traces must not carry Boxing converter profile provenance");const legacyFlowTraceAccepted=isPlainRecord(trace)&&trace.rulesetId==="flow_grid_v2"&&Array.isArray(trace.rulesetVariants)&&trace.rulesetVariants.length===2&&trace.rulesetVariants[0]==="flow_grid_v2"&&trace.rulesetVariants[1]==="flow_colliders_v1";if(!isPlainRecord(trace)||trace.obstacleContract!=="normalized_obstacle_v2"||(!legacyFlowTraceAccepted&&trace.rulesetId!==flowCollidersRulesetId)||!hasExactFlowRulesetVariants(trace.rulesetVariants)||!isPlainRecord(packageValue.source)||trace.sourceHash!==packageValue.source.sourceHash||trace.sourceInfoFormat!==packageValue.source.sourceInfoFormat||trace.sourceInfoVersion!==packageValue.source.sourceInfoVersion||trace.sourceInfoHash!==packageValue.source.sourceInfoHash||trace.sourceDifficultyPath!==packageValue.source.sourceDifficultyPath||trace.sourceBeatmapFormat!==packageValue.source.sourceBeatmapFormat||trace.sourceBeatmapVersion!==packageValue.source.sourceBeatmapVersion||trace.sourceDifficultyHash!==packageValue.source.sourceDifficultyHash||!canonicalEqual(trace.spawnTiming,packageValue.source.spawnTiming)||!canonicalEqual(trace.notePalette,expectedPaletteReference))issue("flow_trace_invalid",`conversionTrace.flow[${index}]`,"Flow trace must bind the sole Flow (colliders) ruleset variant, normalized obstacles, source provenance and palette reference");}
  const charts = Array.isArray(packageValue.charts) ? packageValue.charts : [];
  if (![2, 3, 4, 5].includes(charts.length)) issue("chart_count_invalid", "charts", "One difficulty must contain Flow plus one historical collider, two knee/no-knee colliders, three no-knee/knee/VR colliders, or four historical Boxing charts");
  const chartIds = new Set(); const matrix = new Set(); let flowCount = 0;
  for (let index = 0; index < charts.length; index += 1) {
    const chart = charts[index]; const path = `charts[${index}]`;
    if (!isPlainRecord(chart)) { issue("chart_invalid", path, "Chart must be a plain record"); continue; }
    const chartId = String(chart.chartId ?? "");
    if (!chartId || chartIds.has(chartId)) issue("chart_identity_invalid", `${path}.chartId`, "Chart IDs must be non-empty and unique");
    chartIds.add(chartId);
    if (!Array.isArray(chart.beats)) { issue("chart_beats_invalid", `${path}.beats`, "Chart beats must be an array"); continue; }
    if (chart.mode === "flow") { flowCount += 1; const legacyFlowGridAccepted=chart.rulesetId==="flow_grid_v2"&&Array.isArray(chart.rulesetVariants)&&chart.rulesetVariants.length===2&&chart.rulesetVariants[0]==="flow_grid_v2"&&chart.rulesetVariants[1]==="flow_colliders_v1";if(chart.schemaId!==flowChartSchemaId||chart.schemaVersion!==flowChartSchemaVersion||(chart.rulesetId!==flowCollidersRulesetId&&!legacyFlowGridAccepted)||!hasExactFlowRulesetVariants(chart.rulesetVariants))issue("flow_chart_schema_invalid",path,"Flow chart must bind the sole Flow (colliders) ruleset variant; historical two-variant Flow Grid binds require reimport");if(!canonicalEqual(chart.notePalette,expectedPaletteReference))issue("flow_note_palette_mismatch",`${path}.notePalette`,"Flow chart must reference the package note palette exactly");const flowContentBindingMatches=chart.rulesetId===flowCollidersRulesetId&&canonicalEqual(chart.rulesetVariants,flowRulesetVariants);const expectedFlowContentHash=await prefixedSha256(cooperative ? await previewCanonicalJson(flowContentIdentity(chart.beats,expectedPaletteReference)) : canonicalJson(flowContentIdentity(chart.beats,expectedPaletteReference)));if(flowContentBindingMatches&&chart.contentHash!==expectedFlowContentHash)issue("flow_content_hash_mismatch",`${path}.contentHash`,"Flow content hash must bind beats, exact ruleset variants and palette reference");const flowTrace=flowTraces[0];if(isPlainRecord(flowTrace)&&traceBindingMatchesCurrent(flowTrace)&&flowTrace.contentHash!==expectedFlowContentHash)issue("flow_trace_content_hash_mismatch","conversionTrace.flow[0].contentHash","Flow trace content hash must bind the current Flow identity exactly"); const obstacleCount=chart.beats.filter((beat)=>isPlainRecord(beat)&&beat.type==="obstacle").length;if(obstacleCount>maximumObstaclesPerChart)issue("flow_obstacle_limit_exceeded",`${path}.beats`,`Flow chart exceeds the obstacle limit`);for (let beatIndex = 0; beatIndex < chart.beats.length; beatIndex += 1) validateFlowBeat(chart.beats[beatIndex], `${path}.beats[${beatIndex}]`, issue); continue; }
    if (chart.mode !== "boxing" || !isPlainRecord(chart.prototype)) { issue("boxing_chart_invalid", path, "Boxing chart prototype metadata is required"); continue; }
    if(Object.hasOwn(chart,"notePalette")||Object.hasOwn(chart,"paletteHash")||chart.beats.some((beat)=>isPlainRecord(beat)&&(Object.hasOwn(beat,"notePalette")||Object.hasOwn(beat,"paletteHash")||Object.hasOwn(beat,"appearanceColor"))))issue("boxing_palette_forbidden",path,"Palette presentation data is forbidden from Boxing charts and beats");
    const prototype = chart.prototype;
    const collider = isColliderPrototype(prototype);
    if (prototype.contractId !== boxingPrototypeContractId) issue("prototype_contract_invalid", `${path}.prototype.contractId`, "Prototype contract mismatch");
    if (collider) {
      // z7nw — single collider variant: no conversion recipe identity at all.
      if (Object.hasOwn(prototype, "recipeId")) issue("prototype_recipe_invalid", `${path}.prototype.recipeId`, "Collider chart prototype must carry no conversion recipe identity");
    } else {
      if (![rowFamilyRecipeId, cutFamilyRecipeId].includes(String(prototype.recipeId))) issue("prototype_recipe_invalid", `${path}.prototype.recipeId`, "Unknown recipe");
      if (![semanticTrackRulesetId, spatialGridRulesetId].includes(String(prototype.rulesetId))) issue("prototype_ruleset_invalid", `${path}.prototype.rulesetId`, "Unknown ruleset");
      matrix.add(`${String(prototype.recipeId)}|${String(prototype.rulesetId)}`);
    }
    if (prototype.recipeVersion !== recipeVersion || prototype.rulesetVersion !== rulesetVersion) issue("prototype_version_invalid", `${path}.prototype`, "Prototype recipe/ruleset versions must match frozen definitions");
    for (const hashName of ["sourceHash", "recipeHash", "rulesetHash", "contentHash"]) if (!validHash(prototype[hashName])) issue("prototype_hash_invalid", `${path}.prototype.${hashName}`, "Hash must be sha256 plus 64 lowercase hexadecimal digits");
    if(converterProfile){try{if(canonicalJson(prototype.converterProfile)!==canonicalJson(converterProfile))issue("converter_profile_chart_mismatch",`${path}.prototype.converterProfile`,"Chart converter profile must exactly match package provenance");const expectedContentHash=await prefixedSha256(cooperative ? await previewCanonicalJson(collider?{beats:chart.beats,sourceHash:prototype.sourceHash,rulesetId:prototype.rulesetId,converterProfile}:{beats:chart.beats,recipeId:prototype.recipeId,rulesetId:prototype.rulesetId,sourceHash:prototype.sourceHash,converterProfile}) : canonicalJson(collider?{beats:chart.beats,sourceHash:prototype.sourceHash,rulesetId:prototype.rulesetId,converterProfile}:{beats:chart.beats,recipeId:prototype.recipeId,rulesetId:prototype.rulesetId,sourceHash:prototype.sourceHash,converterProfile}));if(prototype.contentHash!==expectedContentHash)issue("converter_profile_content_hash_mismatch",`${path}.prototype.contentHash`,"Chart content hash must bind converter profile identity and generated beats");}catch{issue("converter_profile_chart_mismatch",`${path}.prototype.converterProfile`,"Chart converter profile is invalid");}}else if(prototype.converterProfile!==undefined)issue("converter_profile_unbound",`${path}.prototype.converterProfile`,"Chart converter profile requires package source provenance");
    if(!converterProfile){const expectedContentHash=await prefixedSha256(cooperative ? await previewCanonicalJson(collider?{beats:chart.beats,sourceHash:prototype.sourceHash,rulesetId:prototype.rulesetId}:{beats:chart.beats,recipeId:prototype.recipeId,rulesetId:prototype.rulesetId,sourceHash:prototype.sourceHash}) : canonicalJson(collider?{beats:chart.beats,sourceHash:prototype.sourceHash,rulesetId:prototype.rulesetId}:{beats:chart.beats,recipeId:prototype.recipeId,rulesetId:prototype.rulesetId,sourceHash:prototype.sourceHash}));if(prototype.contentHash!==expectedContentHash)issue("prototype_content_hash_mismatch",`${path}.prototype.contentHash`,"Chart content hash must bind the exact authored beat set and ruleset identity");}
    const modifiers = Array.isArray(prototype.modifiers) ? prototype.modifiers.map(String) : [];
    const normalizedModifiers = [...new Set(modifiers)].sort();
    const emittedModifiers = [...new Set(chart.beats.filter(isPlainRecord).map((beat) => beat.modifier).filter((value) => typeof value === "string"))];
    if (!Array.isArray(prototype.modifiers) || modifiers.some((modifier) => !supportedModifiers.includes(modifier)) || canonicalJson(modifiers) !== canonicalJson(normalizedModifiers) || emittedModifiers.some((modifier) => !modifiers.includes(modifier))) issue("prototype_modifiers_invalid", `${path}.prototype.modifiers`, "Prototype modifiers must be sorted unique recognized union including emitted modifiers");
    if (chart.beats.some((beat) => isPlainRecord(beat) && (beat.type === "crossed_guard" || beat.modifier === "crossed_guard" || (isPlainRecord(beat.guardTarget) && Object.hasOwn(beat.guardTarget, "crossed"))))) issue("crossed_guard_reimport_required", `${path}.beats`, "Previously signed crossed-guard charts require reimport; do not rewrite their hash-bound evidence");
    for (let beatIndex = 0; beatIndex < chart.beats.length; beatIndex += 1) validateBeat(chart.beats[beatIndex], `${path}.beats[${beatIndex}]`, issue);
  }
  const colliderChartCount = charts.filter((chart) => isPlainRecord(chart) && chart.mode === "boxing" && isPlainRecord(chart.prototype) && isColliderPrototype(chart.prototype)).length;
  const noKnee = charts.filter((chart) => isPlainRecord(chart) && isPlainRecord(chart.prototype) && chart.prototype.rulesetId === colliderRulesetId);
  const knee = charts.filter((chart) => isPlainRecord(chart) && isPlainRecord(chart.prototype) && chart.prototype.rulesetId === kneeColliderRulesetId);
  const vr = charts.filter((chart) => isPlainRecord(chart) && isPlainRecord(chart.prototype) && chart.prototype.rulesetId === vrColliderRulesetId);
  // One Boxing trace per Boxing chart in every accepted shape (1, 2, 3 colliders or the legacy 4-chart matrix).
  if (boxingTraces.length !== charts.filter((chart) => isPlainRecord(chart) && chart.mode === "boxing").length) issue("boxing_trace_count_invalid", "conversionTrace.boxing", "Conversion trace must contain exactly one Boxing trace per Boxing chart");
  const dual = colliderChartCount === 2 && boxingTraces.length === 2 && noKnee.length === 1 && knee.length === 1 && vr.length === 0 && matrix.size === 0;
  // 0.1.1 (m5ix.25): current shape — no-knee, knee and VR collider charts, traces bound in that order.
  const triple = colliderChartCount === 3 && boxingTraces.length === 3 && noKnee.length === 1 && knee.length === 1 && vr.length === 1 && matrix.size === 0;
  if (flowCount !== 1 || !((colliderChartCount === 1 && boxingTraces.length === 1 && noKnee.length === 1 && matrix.size === 0) || dual || triple || (colliderChartCount === 0 && boxingTraces.length === 4 && legacyMatrixIdentities.every((identity) => matrix.has(identity))))) issue("prototype_matrix_invalid", "charts", "Charts must contain Flow plus one legacy collider, two knee/no-knee colliders, three no-knee/knee/VR colliders, or four historical Boxing charts");
  if (dual || triple) {
    const noKneeChart = noKnee[0], kneeChart = knee[0];
    if (!String(noKneeChart.chartId).endsWith(`-boxing-collider-${String(noKneeChart.difficulty).toLowerCase()}`) || !String(kneeChart.chartId).endsWith(`-boxing-collider-knee-${String(kneeChart.difficulty).toLowerCase()}`) || noKneeChart.beats.some((beat) => isPlainRecord(beat) && /^knee_/u.test(String(beat.type))) || boxingTraces[0]?.chartId !== noKneeChart.chartId || boxingTraces[1]?.chartId !== kneeChart.chartId || boxingTraces[0]?.rulesetId !== colliderRulesetId || boxingTraces[1]?.rulesetId !== kneeColliderRulesetId) issue("boxing_knee_variants_invalid", "charts", "Knee and no-knee charts must bind distinct identities, traces and beat types");
  }
  if (triple) {
    const vrChart = vr[0];
    if (!String(vrChart.chartId).endsWith(`-boxing-collider-vr-${String(vrChart.difficulty).toLowerCase()}`) || vrChart.beats.some((beat) => isPlainRecord(beat) && /^knee_/u.test(String(beat.type))) || boxingTraces[2]?.chartId !== vrChart.chartId || boxingTraces[2]?.rulesetId !== vrColliderRulesetId) issue("boxing_vr_variant_invalid", "charts", "The VR chart must bind its own identity and third trace and carry no knee beats");
  }
  const sets = Array.isArray(packageValue.sets) ? packageValue.sets : [];
  if (sets.length !== charts.length || new Set(sets.filter(isPlainRecord).map((set) => set.setId)).size !== charts.length || sets.some((set) => !isPlainRecord(set) || !chartIds.has(String(set.chartId)) || set.songId !== packageValue.songId)) issue("set_identity_invalid", "sets", "Every chart requires a unique correctly-linked set");
  let packageHash = null;
  try { packageHash = await prefixedSha256(canonicalPackage); } catch (cause) { issue("package_serialization_invalid", "", cause instanceof Error ? cause.message : "Package cannot be serialized"); }
  return Object.freeze({ valid: issues.length === 0, issues: Object.freeze(issues), packageHash });
}

/** @param {unknown} beat @param {string} path @param {(code: string, path: string, message: string) => void} issue */
function validateBeat(beat, path, issue) {
  if (!isPlainRecord(beat)) { issue("beat_invalid", path, "Beat must be a plain record"); return; }
  if (!Number.isFinite(beat.start) || Number(beat.start) < 0 || !nonEmpty(beat.type)) issue("beat_shape_invalid", path, "Beat start/type are invalid");
  if (!nonEmpty(beat.eventId) || !Array.isArray(beat.sourceEventIds) || beat.sourceEventIds.some((entry) => !nonEmpty(entry))) issue("beat_lineage_invalid", path, "Boxing beat event/source IDs are required");
  if (String(beat.type) === "guard") {
    if (beat.timingWindowMs !== timingWindowMs || beat.evidenceFreshnessMs !== freshnessMs) issue("beat_timing_invalid", path, "Guard timing/freshness must match the frozen contract");
    if (!isPlainRecord(beat.guardTarget) || !integerRange(beat.guardTarget.leftCell, 0, 11) || !integerRange(beat.guardTarget.rightCell, 0, 11) || Number(beat.guardTarget.leftCell) % 4 > 1 || Number(beat.guardTarget.rightCell) % 4 < 2 || (Object.hasOwn(beat.guardTarget, "spacing") && !numberRange(beat.guardTarget.spacing, 0, 2))) issue("guard_target_invalid", `${path}.guardTarget`, "Guards must stay in player-left/player-right columns in order with spacing 0..2");
    if (!isPlainRecord(beat.checkpoint) || beat.checkpoint.kind !== "instantaneous" || beat.checkpoint.timingWindowMs !== timingWindowMs || beat.checkpoint.freshnessMs !== freshnessMs) issue("guard_checkpoint_invalid", `${path}.checkpoint`, "Guard checkpoint must use frozen instantaneous timing");
  }
  if (/^knee_(left|right)$/u.test(String(beat.type))) {
    const target = beat.spatialTarget;
    if (beat.timingWindowMs !== timingWindowMs || beat.evidenceFreshnessMs !== freshnessMs || !isPlainRecord(target) || target.targetCell !== (beat.type === "knee_left" ? 9 : 10) || !Array.isArray(target.acceptedSubcells) || !target.acceptedSubcells.length || target.acceptedSubcells.some((cell) => !integerRange(cell, 0, 47))) issue("knee_target_invalid", `${path}.spatialTarget`, "Knee targets must stay in the matching lowest-row lane with valid timing and subcells");
  }
  if (/^(straight|hook|uppercut)_/u.test(String(beat.type))) {
    if (beat.timingWindowMs !== timingWindowMs || beat.evidenceFreshnessMs !== freshnessMs) issue("beat_timing_invalid", path, "Punch timing/freshness must match the frozen contract");
    if (!isPlainRecord(beat.spatialTarget) || !integerRange(beat.spatialTarget.targetCell, 0, 11) || !Array.isArray(beat.spatialTarget.acceptedSubcells) || beat.spatialTarget.acceptedSubcells.some((entry) => !integerRange(entry, 0, 47))) issue("spatial_target_invalid", `${path}.spatialTarget`, "Punch spatial target must use athlete grid/subgrid IDs");
  }
  if (/^(squat|weave_)/u.test(String(beat.type))) {
    const geometryValid = Number.isFinite(beat.end) && Number(beat.end) > Number(beat.start) && Number(beat.end) <= 144000 && isObstacleSourceGeometry(beat.sourceGeometry) && isObstacleGameplayGeometry(beat.gameplayGeometry) && isObstacleGridMask(beat.gridMask, /** @type {import("@aerobeat/web-contracts/obstacle-contracts").AeroObstacleGameplayGeometry} */ (beat.gameplayGeometry));
    if (!geometryValid) issue("boxing_obstacle_geometry_invalid", path, "Boxing obstacle source/gameplay geometry, interval, and derived grid mask must match exactly");
    const blockedCells = Array.isArray(beat.blockedCells) ? beat.blockedCells : [];
    if (!geometryValid || canonicalJson(blockedCells) !== canonicalJson(beat.gridMask) || obstacleActionForCells(blockedCells) !== String(beat.type)) issue("blocked_cells_invalid", `${path}.blockedCells`, "Obstacle action and blocked cells must exactly match the normalized derived grid mask");
    const expectedSafeCells = Array.from({ length: 12 }, (_, index) => index).filter((cell) => !blockedCells.includes(cell));
    if (!isPlainRecord(beat.checkpoint) || beat.checkpoint.kind !== "instantaneous" || beat.checkpoint.timingWindowMs !== timingWindowMs || beat.checkpoint.freshnessMs !== freshnessMs || canonicalJson(beat.checkpoint.noseSafeCells) !== canonicalJson(expectedSafeCells)) issue("obstacle_checkpoint_invalid", `${path}.checkpoint`, "Avoidance checkpoint requires frozen timing and the exact normalized safe-cell complement");
  }
}
/** @param {unknown} beat @param {string} path @param {(code: string, path: string, message: string) => void} issue */
function validateFlowBeat(beat,path,issue){
  if(isPlainRecord(beat)&&(Object.hasOwn(beat,"notePalette")||Object.hasOwn(beat,"paletteHash")||Object.hasOwn(beat,"appearanceColor")))issue("flow_beat_palette_forbidden",path,"Palette presentation data is forbidden from Flow beats");
  if(!isPlainRecord(beat)||!Number.isFinite(beat.start)||Number(beat.start)<0||!["note","bomb","obstacle","arc","burst"].includes(String(beat.type))){issue("flow_beat_invalid",path,"Flow beat shape/type is invalid");return;}
  if(["note","bomb"].includes(String(beat.type))&&!integerRange(beat.placement,0,11))issue("flow_placement_invalid",`${path}.placement`,"Flow placement must be 0..11");
  if(String(beat.type)==="obstacle"){
    const keys=["start","end","type","sourceGeometry","gameplayGeometry","gridMask"];
    if(Reflect.ownKeys(beat).length!==keys.length||!keys.every((key)=>Object.hasOwn(beat,key))||!Number.isFinite(beat.end)||Number(beat.end)<=Number(beat.start)||Number(beat.end)>144000||!isObstacleSourceGeometry(beat.sourceGeometry)||!isObstacleGameplayGeometry(beat.gameplayGeometry)||!isObstacleGridMask(beat.gridMask,/** @type {import("@aerobeat/web-contracts/obstacle-contracts").AeroObstacleGameplayGeometry} */(beat.gameplayGeometry)))issue("flow_obstacle_invalid",path,"Obstacle source evidence, normalized gameplay geometry, interval, and derived grid mask must match exactly");
  }
  if(String(beat.type)==="arc"&&(!Number.isFinite(beat.end)||!integerRange(beat.startPlacement,0,11)||!integerRange(beat.endPlacement,0,11)||!Number.isInteger(beat.startDirection)||!Number.isInteger(beat.endDirection)))issue("flow_arc_invalid",path,"Flow arc is invalid");
  if(String(beat.type)==="burst"&&(!Number.isFinite(beat.end)||!integerRange(beat.placement,0,11)||!integerRange(beat.tailPlacement,0,11)||!Number.isInteger(beat.checkpointCount)||Number(beat.checkpointCount)<1))issue("flow_burst_invalid",path,"Flow burst is invalid");
}
/** @param {readonly number[]} cells */
function obstacleActionForCells(cells) { let left=0,right=0; for(const cell of cells) cell%4<=1?left+=1:right+=1; return left>right?"weave_right":right>left?"weave_left":"squat"; }
/** @param {unknown} left @param {unknown} right */
function canonicalEqual(left,right){try{return canonicalJson(left)===canonicalJson(right);}catch{return false;}}
/** @param {Readonly<Record<string, unknown>> | undefined} trace */
function traceBindingMatchesCurrent(trace){return isPlainRecord(trace)&&trace.rulesetId===flowCollidersRulesetId&&canonicalEqual(trace.rulesetVariants,flowRulesetVariants);}
/** @param {unknown} value */
function errorCode(value){if(value&&typeof value==="object"){const descriptor=Object.getOwnPropertyDescriptor(value,"code");if(descriptor&&"value" in descriptor&&typeof descriptor.value==="string")return descriptor.value;}return"spawn_timing_invalid";}
/** @param {unknown} value */
function nonEmpty(value) { return typeof value === "string" && value.trim().length > 0; }
/** @param {unknown} value */
function validHash(value) { return typeof value === "string" && /^sha256:[0-9a-f]{64}$/u.test(value); }
/** @param {unknown} value @param {number} minimum @param {number} maximum */
function integerRange(value, minimum, maximum) { return Number.isInteger(value) && Number(value) >= minimum && Number(value) <= maximum; }
function numberRange(value, minimum, maximum) { return Number.isFinite(value) && Number(value) >= minimum && Number(value) <= maximum; }
