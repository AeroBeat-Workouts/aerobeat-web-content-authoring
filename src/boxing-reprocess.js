// @ts-check

import { canonicalJson, cloneData, deepFreeze, isPlainRecord, prefixedSha256 } from "./canonical.js";
import { parseBeatMapDifficulty } from "./beatmap.js";
import { reprocessBoxingChart } from "./converter.js";
import { supportedModifiers } from "./definitions.js";
import { validateBoxingPreviewPackage } from "./validator.js";

/** Shared by the disposable Worker and the no-Worker adapter. No persistence or audio crosses this operation.
 * @param {{source: Parameters<typeof reprocessBoxingChart>[1] & {provider:string,sourceHash:string,spawnTiming:ReturnType<typeof import("./spawn-timing.js").verifyBeatSaberSpawnTiming>},songName:string,charts:{mode:string,chartId:string,prototype:{rulesetId:string,modifiers:string[]},presentationSuggestion?:Record<string,unknown>}[],conversionTrace:{boxing:{chartId:string,optimizer?:{kneeStrikeChancePercent?:number}}[]}}} existing
 * @param {string} packageHash
 * @param {Uint8Array | null} difficultyBytes
 * @param {Record<string, unknown>} settings
 */
export async function reprocessStoredBoxing(existing, packageHash, difficultyBytes, settings) {
  const validation = await validateBoxingPreviewPackage(existing);
  if (!validation.valid || validation.packageHash !== packageHash) throw reprocessError("package_invalid", "Stored package failed validation");
  const source = existing.source;
  if (!difficultyBytes) throw reprocessError("source_cache_unavailable", "Original difficulty is not cached; reimport this song to enable live lane changes");
  if (await prefixedSha256(difficultyBytes) !== source.sourceDifficultyHash) throw reprocessError("source_hash_mismatch", "Cached difficulty hash does not match package provenance");
  const summary = parseBeatMapDifficulty(difficultyBytes, source.sourceBeatmapFormat);
  if (await prefixedSha256(canonicalJson(summary)) !== source.sourceHash) throw reprocessError("source_hash_mismatch", "Cached difficulty does not match package source hash");
  const boxingBefore = existing.charts.filter((chart) => chart.mode === "boxing");
  const storedVariants = /** @type {const} */ (["standard", "knee", "vr"]).slice(0, boxingBefore.length);
  const variantRulesets = { standard: "boxing_collider_v1", knee: "boxing_collider_knee_v1", vr: "boxing_collider_vr_v1" };
  if (![1, 2, 3].includes(boxingBefore.length) || existing.conversionTrace.boxing.length !== boxingBefore.length || storedVariants.some((variant, index) => boxingBefore[index].prototype?.rulesetId !== variantRulesets[variant])) throw reprocessError("boxing_reprocess_unsupported", "Only current collider Boxing packages can be reprocessed");
  const oldChart = boxingBefore[0];
  const optimizer = existing.conversionTrace.boxing[0].optimizer;
  const reprocessSettings = { ...settings };
  for (const key of ["repeatedPunchSwitchChancePercent", "repeatedGuardReplaceChancePercent"]) {
    if (Object.hasOwn(reprocessSettings, key) || !isPlainRecord(optimizer) || !Object.hasOwn(optimizer, key)) continue;
    const value = Object.getOwnPropertyDescriptor(optimizer, key)?.value;
    if (!Number.isInteger(value) || value < 0 || value > 100) throw reprocessError("boxing_reprocess_unsupported", `Stored ${key} is invalid`);
    if (value > 0) Object.assign(reprocessSettings, { [key]: value });
  }
  if (boxingBefore.length >= 2) {
    const storedKneeChance = existing.conversionTrace.boxing[1].optimizer?.kneeStrikeChancePercent;
    if (storedKneeChance !== undefined && (!Number.isInteger(storedKneeChance) || storedKneeChance < 0 || storedKneeChance > 100)) throw reprocessError("boxing_reprocess_unsupported", "Stored knee chance is invalid");
    if (!Object.hasOwn(reprocessSettings, "kneeStrikeChancePercent") && storedKneeChance > 0) reprocessSettings.kneeStrikeChancePercent = storedKneeChance;
  }
  const suffix = `-boxing-collider-${source.difficulty.toLowerCase()}`;
  if (!oldChart.chartId.startsWith("ab-chart-") || !oldChart.chartId.endsWith(suffix)) throw reprocessError("boxing_reprocess_unsupported", "Stored Boxing chart identity is inconsistent");
  const songToken = oldChart.chartId.slice("ab-chart-".length, -suffix.length);
  const regenerate = async (/** @type {"standard"|"knee"|"vr"} */ variant) => reprocessBoxingChart(summary, {
    difficulty: source.difficulty, songToken, songName: existing.songName,
    bpm: source.spawnTiming.bpm, noteJumpMovementSpeed: source.spawnTiming.noteJumpMovementSpeed,
    noteJumpStartBeatOffset: source.spawnTiming.noteJumpStartBeatOffset, spawnTiming: source.spawnTiming,
    sourceProvider: source.provider, sourceId: source.sourceId, sourceVersionHash: source.sourceVersionHash,
    sourceInfoFormat: source.sourceInfoFormat, sourceInfoVersion: source.sourceInfoVersion,
    sourceInfoHash: source.sourceInfoHash, sourceDifficultyPath: source.sourceDifficultyPath,
    sourceBeatmapFormat: source.sourceBeatmapFormat, sourceBeatmapVersion: source.sourceBeatmapVersion,
    sourceDifficultyHash: source.sourceDifficultyHash, converterProfile: source.converterProfile,
    converterSettings: reprocessSettings,
    modifiers: oldChart.prototype.modifiers.filter((modifier) => supportedModifiers.includes(modifier)),
    presentationSuggestion: oldChart.presentationSuggestion
  }, variant);
  const regenerated = [];
  for (const variant of storedVariants) regenerated.push(await regenerate(variant));
  if (regenerated.some((result, index) => result.chart.chartId !== boxingBefore[index].chartId || result.trace.chartId !== existing.conversionTrace.boxing[index].chartId)) throw reprocessError("boxing_reprocess_unsupported", "Stored Boxing chart identity is inconsistent");
  const byId = new Map(regenerated.map((result) => [result.chart.chartId, result]));
  const updated = /** @type {{charts:Record<string,unknown>[],conversionTrace:{boxing:unknown[]}}} */ (cloneData(existing));
  updated.charts = updated.charts.map((chart) => chart.mode === "boxing" ? /** @type {Record<string,unknown>} */ (cloneData(byId.get(String(chart.chartId)).chart)) : chart);
  updated.conversionTrace.boxing = regenerated.map((result) => cloneData(result.trace));
  const verified = await validateBoxingPreviewPackage(updated);
  if (!verified.valid || !verified.packageHash) throw reprocessError("boxing_reprocess_invalid", "Regenerated Boxing chart failed package validation");
  return deepFreeze({ package: updated, packageHash: verified.packageHash });
}

/** @param {string} code @param {string} message */
function reprocessError(code, message) { return Object.assign(new Error(message), { name: "AeroAuthoringError", code }); }
