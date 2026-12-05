// @ts-check
// Actual retained archives -> cached regeneration -> the exact build-pinned SDK.
// No browser, synthetic analysis, network, alternate consumer or time controls.
import assert from "node:assert/strict";
import { assertStraightHeightPreservation } from "./assert-straight-height-preservation.js";
import { readFileSync } from "node:fs";
import { createAeroBeatSaverVendorService } from "@aerobeat/web-vendor-beatsaver";
import { createAeroWebContentAuthoringService, createMemoryPersistenceAdapter } from "../src/index.js";
import { normalizeImportMusicalKnees } from "../src/import-musical-knees.js";
import { validateMusicalVariantPackageBinding } from "../src/musical-variant-annotations.js";
const root = "/home/derrick/.dsh/projects/aerobeat";
// Build-helper snapshot and this usable Node alias are BOTH exact clean commit
// 29466239508c0d3cf668fc7769921908a31e0cb8 / tree2161e696cde98ceb4a387b94fb129fd352c53b0a.
// The build snapshot has no Node dependency links. This existing same-commit
// alias supplies them; main/other SDK versions are deliberately not used.
const contentPath = `${root}/.knee-real-store-content-c19/src/index.js`;
const { createAeroContentRuntime, composeKneeTimedActions } = await import(contentPath);
const metadataProviderPath = `${root}/.vr-height-dec3/src/import-knee-analysis.js`;
const { storedKneeAnalysis } = await import(metadataProviderPath);
// Transport only: serve the exact packaged metadata bytes locally, no network.
const metadataFetch = /** @type {typeof globalThis.fetch} */ (async (url) => new Response(new Uint8Array(readFileSync(new URL(String(url)))), { headers: { "content-type": "application/json" } }));
const vendor = createAeroBeatSaverVendorService();
const evidence = [];
for (const id of ["6b55", "15e09"]) {
  const archive = id === "6b55" ? `${root}/aerobeat-web-assembly/.tmp/6b55/m.zip` : `${root}/.mixed-engine-authoring/.tmp/real-15e09-original.zip`;
  const acquired = await vendor.importLocalArchive(new Uint8Array(readFileSync(archive)));
  const metadata = JSON.parse(readFileSync(`${root}/.vr-height-dec3/src/knee-analysis/${id}.json`, "utf8"));
  if (metadata.sourceVersionHash) assert.equal(metadata.sourceVersionHash, acquired.sourceHash);
  const input = normalizeImportMusicalKnees({ audioContentHash: metadata.audioContentHash, sourceVersionHash: acquired.sourceHash,
    ...(metadata.sourceBinding ? { sourceBinding: metadata.sourceBinding } : {}), analysis: metadata.analysis,
    durations: { prepareMs: 2000, holdMs: 600, descentMs: 600, recoveryMs: 800 }, lateJudgementMs: 1000 });
  let writes = 0;
  const memory = createMemoryPersistenceAdapter({ quotaBytes: 256 * 1024 * 1024 });
  const service = createAeroWebContentAuthoringService({ persistence: { ...memory, async putCollection(batch, options) { writes++; return memory.putCollection(batch, options); } } });
  const imported = await service.convertAllStandardAndPersist(acquired.source, { sourceProvider: "beatsaver", sourceId: id, sourceVersionHash: acquired.sourceHash,
    includeAudio: true, cacheSourceEntries: true, musicalKnees: input });
  assert.equal(writes, 1);
  const entries = id === "6b55" ? imported.packages.filter((row) => row.difficultyId === "Hard") : imported.packages;
  assert.equal(entries.length, id === "6b55" ? 1 : 5);
  for (const entry of entries) {
    const stored = await service.loadPackage(entry.handle);
    const originalHash = `sha256:${stored.handle.packageHash.value}`;
    const rehydrated = await storedKneeAnalysis(stored.package, { fetch: metadataFetch });
    assert.ok(rehydrated, "supported actual persisted source must reload original metadata without an acquired ZIP wrapper");
    assert.deepEqual(normalizeImportMusicalKnees(rehydrated), input, "rehydration must retain the actual original version/audio/source binding and unchanged analysis");
    const settings = { uppercutOppositeLane: true, anyOppositeLane: true, guardSpacing: 0.25 };
    // This old two-argument return reproduces the missing-handoff condition.
    const ordinary = await service.reprocessBoxing(entry.handle, settings);
    assert.deepEqual(Object.keys(ordinary).sort(), ["package", "packageHash"], "no metadata keeps the original ordinary contract");
    const fresh = await service.reprocessBoxing(entry.handle, settings, { musicalKnees: rehydrated });
    await assertStraightHeightPreservation(ordinary.package, fresh.package, ordinary.packageHash, fresh.packageHash);
    if (id === "6b55") assert.equal(fresh.packageHash, ordinary.packageHash, "actual Hard has no straight demands to reposition");
    assert.notEqual(fresh.packageHash, originalHash, "real changed settings must exercise a new package root");
    assert.deepEqual(fresh.package.song, stored.package.song, "verified audio/timing stay unchanged");
    const flow = (pkg) => pkg.charts.find((chart) => chart.mode === "flow");
    assert.deepEqual(flow(fresh.package), flow(stored.package));
    validateMusicalVariantPackageBinding(fresh.musicalVariants, fresh.package, fresh.packageHash);
    assert.ok(fresh.musicalVariants);
    const annotations = /** @type {{chartBindings:{packageHash:string}[],kneePlans:{hands:string[],cues:{eventId:string,phases:{contactMs:number}}[]}[]}} */ (fresh.musicalVariants);
    assert.equal(annotations.chartBindings[0].packageHash, fresh.packageHash);
    assert.notDeepEqual(fresh.musicalVariants, stored.musicalVariants, "fresh root must never inherit an old binding");
    const expected = id === "6b55" ? 1 : 0;
    assert.ok(annotations.kneePlans.every((plan) => plan.cues.length === expected));
    for (const rulesetId of ["flow_colliders_v1", "boxing_collider_vr_v1"]) {
      const runtime = createAeroContentRuntime({ persistenceResolver: service });
      await runtime.loadPersistenceHandle(entry.handle);
      const variant = runtime.getSnapshot().variants.find((variant) => variant.rulesetId === rulesetId && !variant.modifierIds.length);
      assert.ok(variant);
      await runtime.selectVariant(variant.variantId);
      await runtime.replaceBoxingPackage(ordinary);
      assert.equal(runtime.getMusicalVariants(), null, "actual SDK clears plans when replacement omits annotations");
      await runtime.replaceBoxingPackage(fresh);
      assert.deepEqual(JSON.parse(JSON.stringify(runtime.getMusicalVariants())), fresh.musicalVariants);
      const snapshot = runtime.getSnapshot();
      assert.equal(snapshot.selectedVariant.rulesetId, rulesetId);
      assert.equal(snapshot.packageHash.value, fresh.packageHash.slice(7));
      for (const plan of annotations.kneePlans) {
        const composed = await composeKneeTimedActions(snapshot, plan.cues);
        const ids = new Set(snapshot.resolvedEvents.map((event) => event.eventId));
        const added = composed.resolvedEvents.filter((event) => !ids.has(event.eventId));
        assert.equal(added.length, expected);
        if (expected) assert.equal(added[0].centerTimestampMs, 68000);
        assert.equal(composed.resolvedEvents.length, snapshot.resolvedEvents.length + expected, "no ordinary event culling");
        const payload = ({ variantId: _variant, ...event }) => event;
        assert.deepEqual(composed.resolvedEvents.filter((event) => ids.has(event.eventId)).map(payload), snapshot.resolvedEvents.map(payload));
      }
      await assert.rejects(() => runtime.replaceBoxingPackage({ ...fresh, musicalVariants: stored.musicalVariants }), /bind|hash|match/i);
      assert.equal(runtime.getMusicalVariants(), null, "rejected stale bindings retain existing clear control");
      await runtime.replaceBoxingPackage(fresh);
      runtime.destroy();
    }
    assert.deepEqual((await service.loadPackage(entry.handle)).musicalVariants, stored.musicalVariants, "preview must not mutate persisted plans");
    assert.deepEqual((await service.loadPackage(entry.handle)).package, stored.package);
    if (id === "6b55") {
      // Same real analysis/root, STRICTER reservations. Reusing compiled old cues
      // would incorrectly leave the positive cue here instead of a genuine zero.
      const conservative = await service.reprocessBoxing(entry.handle, settings, { musicalKnees: { ...rehydrated, lateJudgementMs: 60000 } });
      const plans = /** @type {{kneePlans:{cues:unknown[]}[]}} */ (conservative.musicalVariants);
      assert.ok(plans.kneePlans.every((plan) => plan.cues.length === 0), "unsafe full reservation must honestly suppress every cue");
      validateMusicalVariantPackageBinding(conservative.musicalVariants, conservative.package, conservative.packageHash);
      for (const replacement of [ { ...input, audioContentHash: `sha256:${"0".repeat(64)}` }, { ...input, sourceVersionHash: "f".repeat(40) },
        { ...input, sourceBinding: { ...input.sourceBinding, sourceDifficultyHash: `sha256:${"0".repeat(64)}` } } ]) {
        await assert.rejects(() => service.reprocessBoxing(entry.handle, settings, { musicalKnees: replacement }), /match|mismatch/i);
      }
      let getters = 0;
      await assert.rejects(() => service.reprocessBoxing(entry.handle, settings, Object.defineProperty({}, "musicalKnees", { enumerable: true, get() { getters++; return input; } })), /data/);
      assert.equal(getters, 0);
      await assert.rejects(() => service.reprocessBoxing(entry.handle, settings, /** @type {unknown} */ ({ extra: true })), /only accept/);
    }
    assert.equal(writes, 1, "all regenerated previews are ephemeral, never persisted");
    evidence.push({ song: id, difficulty: entry.difficultyId, sourceVersion: acquired.sourceHash, originalHash, regeneratedHash: fresh.packageHash, cuesPerHandAlternative: expected,
      modes: ["flow_colliders_v1", "boxing_collider_vr_v1"], nativeReplacement: "fresh sidecar survives; stale/missing clears", storedUnchanged: true });
  }
  service.destroy();
}
console.log(JSON.stringify({ evidence: "ACTUAL retained archives/cache -> reprocess -> actual build-pinned content replace -> Flow/Boxing VR composition; NOT browser acceptance", results: evidence }, null, 2));
console.log("PASS actual cached regeneration: 6b55 one68s cue; all15e09 difficulties zero; new root binding, full reservations and clear controls preserved");
