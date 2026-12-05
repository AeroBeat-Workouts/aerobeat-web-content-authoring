// @ts-check
// Actual 6b55 archive. No package replacement, fixed published version or globals.
import assert from "node:assert/strict";
import { assertStraightHeightPreservation } from "./assert-straight-height-preservation.js";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { createAeroBeatSaverVendorService } from "@aerobeat/web-vendor-beatsaver";
import { createAeroWebContentAuthoringService, createMemoryPersistenceAdapter } from "../src/index.js";
import { normalizeImportMusicalKnees } from "../src/import-musical-knees.js";
import { validateMusicalVariantPackageBinding } from "../src/musical-variant-annotations.js";
const root = "/home/derrick/.dsh/projects/aerobeat";
const dir = `${root}/aerobeat-bsgen-service/.tmp/typed-knee-priority-6b55-Hard`;
const zip = readFileSync(process.env.AEROBEAT_KNEE_POSITIVE_ZIP ?? `${root}/aerobeat-web-assembly/.tmp/6b55/m.zip`);
assert.equal(createHash("sha256").update(zip).digest("hex"), "f3bb30361fa03c4bd8ca5355b6c4522cb1e66fddd59d8d802cc85fdefce2a3fc");
const analysisBytes = readFileSync(`${dir}/original-analysis.json`);
assert.equal(createHash("sha256").update(analysisBytes).digest("hex"), "8f1b7cf15ea232713ef5c49264bbac9d4d12d5662d236ec020fd689c4693efbf");
const vendor = createAeroBeatSaverVendorService();
const acquired = await vendor.importLocalArchive(new Uint8Array(zip));
assert.notEqual(acquired.sourceHash, "f3bb30361fa03c4bd8ca5355b6c4522cb1e66fdd", "archive SHA prefix must never stand in for source version");
const input = normalizeImportMusicalKnees({
  audioContentHash: "sha256:beb038528522b98dd48b8d8db456c5258093ac7047dec69590ed2010cf8835af",
  sourceVersionHash: acquired.sourceHash,
  sourceBinding: { difficulty: "Hard", sourceInfoHash: "sha256:3a0bf0a007729fa0c593a553d552dd6e82ab9e146ed0db657ab2f5c7f473d8da", sourceDifficultyHash: "sha256:4d39c97f36da2064895870c19b88d51394ef15ebf3fb7298f5d6be6fc7a0ea90" },
  analysis: JSON.parse(analysisBytes.toString("utf8")), durations: { prepareMs: 2000, holdMs: 600, descentMs: 600, recoveryMs: 800 }, lateJudgementMs: 1000
});
const providerPath = `${root}/.vr-height-dec3/src/import-knee-analysis.js`;
const { importKneeAnalysis } = await import(providerPath);
const localMetadataFetch = /** @type {typeof globalThis.fetch} */ (async (url) => Response.json(JSON.parse(readFileSync(new URL(String(url)), "utf8"))));
const resolved = await importKneeAnalysis({ ...acquired, map: { mapId: "6b55" } }, { fetch: localMetadataFetch });
assert.deepEqual(normalizeImportMusicalKnees(resolved), input, "normal provider must retain original analysis, exact source binding and actual vendor-computed version");
await assert.rejects(() => importKneeAnalysis({ ...acquired, map: { mapId: "6b55" }, version: { hash: "f3bb30361fa03c4bd8ca5355b6c4522cb1e66fdd" } }, { fetch: localMetadataFetch }), /version mismatch/);
for (const path of [acquired.source.manifest.infoPath, acquired.source.manifest.difficulties.find((item) => item.difficulty === "Hard")?.path]) {
  const altered = { ...acquired.source, readEntry(entry) { const bytes = acquired.source.readEntry(entry); if (entry === path) bytes[0] ^= 1; return bytes; } };
  await assert.rejects(() => importKneeAnalysis({ ...acquired, source: altered, map: { mapId: "6b55" } }, { fetch: localMetadataFetch }), /Info\/difficulty mismatch/);
}
let writes = 0;
const memory = createMemoryPersistenceAdapter();
const service = createAeroWebContentAuthoringService({ persistence: { ...memory, async putCollection(batch, options) { writes++; return memory.putCollection(batch, options); } } });
const options = { sourceProvider: "beatsaver", sourceId: "6b55", sourceVersionHash: acquired.sourceHash, includeAudio: true, expectedAudioContentHash: input.audioContentHash };
const baseline = await service.convertAllStandardAndPersist(acquired.source, options);
const result = await service.convertAllStandardAndPersist(acquired.source, { ...options, musicalKnees: input });
assert.equal(writes, 2);
const entry = result.packages.find((entry) => entry.difficultyId === "Hard");
assert.ok(entry);
const hard = await service.loadPackage(entry.handle);
const packageHash = `sha256:${hard.handle.packageHash.value}`;
const annotations = /** @type {{durationMs:number,kneePlans:{hands:string[],cues:{sourceCandidateId:string,phases:{prepareStartMs:number,holdStartMs:number,descentStartMs:number,contactMs:number,recoveryEndMs:number}}[]}[]}} */ (hard.musicalVariants);
assert.ok(annotations);
assert.equal(annotations.durationMs, Math.min(Number(input.analysis.timing?.["durationSourceSeconds"]) * 1000, Number(hard.package.song?.["durationSec"]) * 1000));
assert.equal(annotations.kneePlans.length, 3);
for (const plan of annotations.kneePlans) {
  assert.equal(plan.cues.length, 1);
  assert.equal(plan.cues[0].sourceCandidateId, "drop-0001");
  assert.deepEqual(plan.cues[0].phases, { prepareStartMs: 64800, holdStartMs: 66800, descentStartMs: 67400, contactMs: 68000, recoveryEndMs: 68800 });
}
validateMusicalVariantPackageBinding(hard.musicalVariants, hard.package, packageHash);
assert.equal(hard.package.source?.["sourceVersionHash"], acquired.sourceHash);
for (const row of result.packages) {
  const original = baseline.packages.find((before) => before.difficultyId === row.difficultyId);
  assert.ok(original);
  const loaded = await service.loadPackage(row.handle);
  const before = await service.loadPackage(original.handle);
  await assertStraightHeightPreservation(before.package, loaded.package, `sha256:${original.handle.packageHash.value}`, `sha256:${row.handle.packageHash.value}`);
  assert.deepEqual(row.handle.packageHash, original.handle.packageHash, "unbound difficulties and actual Hard with zero straights keep identical roots");
  if (row.difficultyId !== "Hard") assert.equal(loaded.musicalVariants, undefined, "Hard metadata must not leak to another difficulty");
}
const contentPath = `${root}/.knee-real-store-content-c19/src/index.js`;
const { createAeroContentRuntime, composeKneeTimedActions } = await import(contentPath);
const runtime = createAeroContentRuntime({ persistenceResolver: service });
await runtime.loadPersistenceHandle(entry.handle);
assert.deepEqual(JSON.parse(JSON.stringify(runtime.getMusicalVariants())), hard.musicalVariants);
const modes = [];
for (const mode of ["flow", "boxing"]) {
  const variant = runtime.getSnapshot().variants.find((variant) => variant.mode === mode && variant.rulesetId === (mode === "flow" ? "flow_colliders_v1" : "boxing_collider_v1") && !variant.modifierIds.length);
  assert.ok(variant);
  await runtime.selectVariant(variant.variantId);
  const snapshot = runtime.getSnapshot();
  for (const plan of annotations.kneePlans) {
    const composed = await composeKneeTimedActions(snapshot, plan.cues);
    const knees = composed.resolvedEvents.filter((event) => event.type === "knee_drop_left" || event.type === "knee_drop_right");
    assert.equal(knees.length, 1);
    assert.equal(knees[0].centerTimestampMs, 68000);
    assert.equal(composed.resolvedEvents.length, snapshot.resolvedEvents.length + 1, "no ordinary events removed");
  }
  modes.push({ mode, variant: variant.variantId, ordinaryEvents: snapshot.resolvedEvents.length, kneeContactMs:68000 });
}
await runtime.reload();
assert.deepEqual(JSON.parse(JSON.stringify(runtime.getMusicalVariants())), hard.musicalVariants);
const exported = await service.exportPackage(entry.handle);
const reloader = createAeroWebContentAuthoringService();
const imported = await reloader.importPackage(exported.bytes);
assert.deepEqual((await reloader.loadPackage(imported.defaultPackage.handle)).musicalVariants, hard.musicalVariants);
for (const field of ["sourceInfoHash", "sourceDifficultyHash"]) {
  await assert.rejects(() => service.convertAllStandardAndPersist(acquired.source, { ...options, musicalKnees: { ...input, sourceBinding: { ...input.sourceBinding, [field]: `sha256:${"0".repeat(64)}` } } }), /hash mismatch/);
  assert.equal(writes, 2, "wrong actual root must fail before atomic store");
}
console.log(JSON.stringify({ evidence:"actual retained ZIP -> normal all-Standard authoring -> Hard strict schema2/atomic store -> native Flow+Boxing composition/export/reload; NOT browser scored acceptance", computedSourceHash:acquired.sourceHash, publishedVersionLookup:"not claimed by offline test; browser normal vendor acquisition must resolve it", rejectedArchivePrefix:"f3bb30361fa03c4bd8ca5355b6c4522cb1e66fdd", packageHash, ordinaryCharts:hard.package.charts?.["length"], planningBoundMs:annotations.durationMs, audioContentHash:input.audioContentHash, profiles:annotations.kneePlans.map((plan)=>({hands:plan.hands,cues:plan.cues.length,contactMs:plan.cues[0].phases.contactMs})), modes },null,2));
console.log("PASS actual positive6b55Hard normal import: unchanged roots, one exact68s knee per hand alternative in BOTH modes; wrong root rollback");
runtime.destroy(); service.destroy(); reloader.destroy();
