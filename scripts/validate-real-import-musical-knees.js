// @ts-check
// Actual retained ZIP + original PCM analysis; no network or generated chart.
import assert from "node:assert/strict";
import { assertStraightHeightPreservation } from "./assert-straight-height-preservation.js";
import { readFileSync } from "node:fs";
import { createAeroBeatSaverVendorService } from "@aerobeat/web-vendor-beatsaver";
import { createAeroWebContentAuthoringService, createMemoryPersistenceAdapter, inspectAuthoredPackageExport } from "../src/index.js";
import { normalizeImportMusicalKnees, annotateImportedMusicalKnees } from "../src/import-musical-knees.js";
import { validateMusicalVariantPackageBinding } from "../src/musical-variant-annotations.js";
const data = "/home/derrick/.dsh/projects/aerobeat";
// Existing schema2/timed-action consumer, not an alternate engine or browser.
const contentPath = `${data}/.knee-real-store-content-c19/src/index.js`;
const { createAeroContentRuntime, composeKneeTimedActions } = await import(contentPath);
const archive = process.env.AEROBEAT_KNEE_REAL_ZIP ?? `${data}/.mixed-engine-authoring/.tmp/real-15e09-original.zip`;
const evidence = process.env.AEROBEAT_KNEE_REAL_ANALYSIS ?? `${data}/aerobeat-bsgen-service/.tmp/tc8x4-positive-15e09`;
const summary = JSON.parse(readFileSync(`${evidence}/summary.json`, "utf8"));
const analysis = JSON.parse(readFileSync(`${evidence}/original-analysis.json`, "utf8"));
const input = normalizeImportMusicalKnees({ audioContentHash: `sha256:${summary.input.originalAudioSha256}`, sourceVersionHash: summary.input.source.sourceVersionHash, analysis, durations: { prepareMs: 2000, holdMs: 600, descentMs: 600, recoveryMs: 800 }, lateJudgementMs: 1000 });
const vendor = createAeroBeatSaverVendorService();
const acquired = await vendor.importLocalArchive(new Uint8Array(readFileSync(archive)));
assert.equal(acquired.sourceHash, input.sourceVersionHash, "vendor computed source version must match retained analyzer provenance");
let writes = 0;
const memory = createMemoryPersistenceAdapter({ quotaBytes: 256 * 1024 * 1024 });
const persistence = { ...memory, async putCollection(batch, options) { writes++; return memory.putCollection(batch, options); } };
const service = createAeroWebContentAuthoringService({ persistence });
const options = { sourceProvider: "beatsaver", sourceId: "15e09", sourceVersionHash: acquired.sourceHash, includeAudio: true, cacheSourceEntries: true };
const baseline = await service.convertAllStandardAndPersist(acquired.source, options);
const baselinePackages = await Promise.all(baseline.packages.map((entry) => service.loadPackage(entry.handle)));
const result = await service.convertAllStandardAndPersist(acquired.source, { ...options, musicalKnees: input });
assert.equal(writes, 2, "each complete batch writes one atomic collection");
const diagnostic = [];
for (const [index, entry] of result.packages.entries()) {
  const loaded = await service.loadPackage(entry.handle);
  await assertStraightHeightPreservation(baselinePackages[index].package, loaded.package, `sha256:${baselinePackages[index].handle.packageHash.value}`, `sha256:${loaded.handle.packageHash.value}`);
  assert.ok(loaded.musicalVariants);
  validateMusicalVariantPackageBinding(loaded.musicalVariants, loaded.package, `sha256:${loaded.handle.packageHash.value}`);
  const plans = /** @type {{kneePlans:{hands:string[],cues:unknown[]}[]}} */ (loaded.musicalVariants);
  assert.equal(plans.kneePlans.length, 3);
  assert.ok(plans.kneePlans.every((plan) => plan.cues.length === 0), "owner-confirmed dense 15e09 must remain an honest zero: no note removal, weakened reservations or forced cues");
  const runtime = createAeroContentRuntime({ persistenceResolver: service });
  await runtime.loadPersistenceHandle(entry.handle);
  assert.deepEqual(JSON.parse(JSON.stringify(runtime.getMusicalVariants())), loaded.musicalVariants);
  for (const mode of ["flow", "boxing"]) {
    const variant = runtime.getSnapshot().variants.find((variant) => variant.mode === mode && variant.rulesetId === (mode === "flow" ? "flow_colliders_v1" : "boxing_collider_v1") && !variant.modifierIds.length);
    assert.ok(variant, `ordinary ${mode} must stay selectable`);
    await runtime.selectVariant(variant.variantId);
    const base = runtime.getSnapshot();
    const composed = await composeKneeTimedActions(base, plans.kneePlans[1].cues);
    assert.equal(composed.resolvedEvents.filter((event) => event.type === "knee_drop_left" || event.type === "knee_drop_right").length, plans.kneePlans[1].cues.length);
    assert.deepEqual(composed.resolvedEvents, base.resolvedEvents, "honest zero safe cues must preserve actual mode chart");
  }
  await runtime.reload();
  assert.deepEqual(JSON.parse(JSON.stringify(runtime.getMusicalVariants())), loaded.musicalVariants);
  runtime.destroy();
  const exported = await service.exportPackage(entry.handle);
  const inspected = await inspectAuthoredPackageExport(exported.bytes);
  assert.equal(inspected.packageId, entry.packageId);
  const reloader = createAeroWebContentAuthoringService();
  const reimport = await reloader.importPackage(exported.bytes);
  const reloaded = await reloader.loadPackage(reimport.defaultPackage.handle);
  assert.deepEqual(reloaded.musicalVariants, loaded.musicalVariants, "real annotations survive normal binary export/reimport");
  reloader.destroy();
  diagnostic.push({ difficulty: entry.difficultyId, packageHash: `sha256:${loaded.handle.packageHash.value}`, plans: plans.kneePlans.map((plan) => ({hands:plan.hands,cues:plan.cues.length})), diagnostics: entry.musicalKneeDiagnostics });
}
// A mismatched exact-audio identity must never persist a partially valid batch.
await assert.rejects(() => service.convertAllStandardAndPersist(acquired.source, { ...options, musicalKnees: { ...input, audioContentHash: `sha256:${"0".repeat(64)}` } }), /does not match acquired audio/);
assert.equal(writes, 2);
await assert.rejects(() => service.convertAllStandardAndPersist(acquired.source, { ...options, musicalKnees: { ...input, sourceVersionHash: "f".repeat(40) } }), /does not match acquired audio\/source/);
assert.equal(writes, 2);
let getters = 0;
const hostile = { ...input };
Object.defineProperty(hostile, "analysis", {enumerable:true,get(){getters++;return analysis;}});
assert.throws(() => normalizeImportMusicalKnees(hostile), /accessors/);
assert.equal(getters, 0);
assert.throws(() => normalizeImportMusicalKnees({ ...input, unexpected:true }), /fields/);
const shifted = structuredClone(input);
shifted.analysis.timing = { .../** @type {Record<string,unknown>} */ (shifted.analysis.timing), audioLeadInSeconds: 1 };
assert.throws(() => normalizeImportMusicalKnees(shifted), /aligned/);
// Deterministic module repeat uses the unchanged real package and real analysis.
const loaded = await service.loadPackage(result.defaultPackage.handle);
const repeated = annotateImportedMusicalKnees(loaded.package, `sha256:${loaded.handle.packageHash.value}`, input);
assert.ok(repeated);
assert.deepEqual(repeated.annotation, loaded.musicalVariants);
console.log(JSON.stringify({ evidence:"actual local BeatSaver ZIP -> normal batch conversion -> hash-bound schema2 persistence/export/reload; no browser acceptance", sourceVersion: acquired.sourceHash, audioContentHash:input.audioContentHash, drops:analysis.drops.map((drop)=>drop.chartSeconds), diagnostic }, null, 2));
console.log("PASS actual real-import musical knee seam, straight-height-only changes, validated hashes, roundtrip, exact-audio/version rollback and strict metadata");
service.destroy();
