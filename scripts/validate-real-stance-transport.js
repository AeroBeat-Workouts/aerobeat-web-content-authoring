// @ts-check
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createAuthoredBeatToTimelineMs } from "@aerobeat/web-contracts/authored-timing";
import { createAeroWebContentAuthoringService, exportAuthoredPackage } from "../src/index.js";
import { readAuthoredPackageExport } from "../src/export.js";
import { bakeAuthoredVariantPlan, bakeAuthoredStanceActions } from "../src/musical-variant-planner.js";

// Genuine retained map, explicitly hand-authored actions. NOT the full five-event
// review: this real chart has insufficient empty space for that full sequence.
// Input is the unchanged, audio-attached real4858 Expert export from its existing
// hash-verified archive; no paid acquisition or synthetic chart/analysis fallback.
const [path, outputPath] = process.argv.slice(2);
if (!path) throw new TypeError("Supply the unchanged real4858 Expert AEROPKG1 path");
const source = await readAuthoredPackageExport(new Uint8Array(await readFile(path)));
const pkg = /** @type {{packageId:string,source:{provider:string,sourceId:string,sourceVersionHash:string,spawnTiming:{reactionTimeMs:number}},song:{timing:unknown,durationSec:number},charts:{chartId:string,beats:{start:number,end?:number}[]}[]}} */ (/** @type {unknown} */ (source.package));
assert.equal(pkg.source.provider, "beatsaver");
assert.equal(pkg.source.sourceId, "4858");
assert.equal(pkg.source.sourceVersionHash, "431ffaa53a1e45ffab6c81a895e456f6aad1e038");
assert.equal(source.packageHash, "sha256:7fd6272412234da16922728ebf7a6d5fbe366b8f6c708c7495869b21f1c9d854");
const map = createAuthoredBeatToTimelineMs(pkg.song.timing);
const lateJudgementMs = 1000;
const activityIntervalsMs = pkg.charts.flatMap((chart) => chart.beats.map((beat) => ({ startMs: Math.max(0, map(beat.start) - pkg.source.spawnTiming.reactionTimeMs), endMs: map(beat.end ?? beat.start) + lateJudgementMs })));
assert.equal(activityIntervalsMs.length, 1862);
const policy = { cueLeadMs: 1200, recoveryMs: 1200, maximumShiftMs: 0, minimumSpacingMs: 2401, beatStep: 0.25 };
const common = { timing: pkg.song.timing, durationMs: pkg.song.durationSec * 1000, occupiedIntervalsMs: activityIntervalsMs, policy };
const mixed = bakeAuthoredVariantPlan({ ...common, variant: "mixed", actions: [{ id: "manual-intro-boxing", authoredBeat: 3.25 }] });
assert.equal(mixed.transitions.length, 1);
assert.equal(mixed.transitions[0].sourceCandidateKind, "authored");
const stanceActions = bakeAuthoredStanceActions({ timing: common.timing, durationMs: common.durationMs, occupiedIntervalsMs: activityIntervalsMs, mixedPlan: mixed,
  transitionPlans: [{ plan: mixed, recoveryMs: policy.recoveryMs }], actions: [{ id: "manual-intro-right-front", authoredBeat: 6.5, targetStance: "right-front" }] });
assert.equal(stanceActions.length, 1);
assert.equal(stanceActions[0].endTimeMs - stanceActions[0].startTimeMs, 1000);
const musicalVariants = { schema: "aerobeat.musical-variants", schemaVersion: 3, plannerVersion: "3.0.0", durationMs: common.durationMs, policy, lateJudgementMs, activityIntervalsMs,
  chartBindings: [{ packageId: pkg.packageId, packageHash: source.packageHash, chartIds: pkg.charts.map((chart) => chart.chartId).sort() }], plans: [mixed], stanceActions };
const output = await exportAuthoredPackage({ package: source.package, packageHash: source.packageHash, assets: source.assets.map(({ path, bytes }) => ({ path, bytes })), musicalVariants });
const decoded = await readAuthoredPackageExport(output.bytes);
assert.deepEqual(decoded.package, source.package, "All1862 ordinary chart events retained exactly");
assert.deepEqual(decoded.assets, source.assets, "All genuine original audio bytes retained exactly");
assert.equal(decoded.packageHash, source.packageHash);
const service = createAeroWebContentAuthoringService();
const runtimeName = ["@aerobeat", "web-content"].join("/");
const { createAeroContentRuntime } = await import(runtimeName);
const runtime = createAeroContentRuntime({ persistenceResolver: service });
try {
  const imported = await service.importPackage(output.bytes);
  await runtime.loadPersistenceHandle(imported.defaultPackage.handle);
  assert.equal(runtime.getSnapshot().state, "ready");
  assert.deepEqual(JSON.parse(JSON.stringify(runtime.getMusicalVariants())), musicalVariants);
  assert.ok(Object.isFrozen(runtime.getMusicalVariants().stanceActions[0]));
  assert.deepEqual((await service.exportPackage(imported.defaultPackage.handle)).bytes, output.bytes);
  await runtime.reload();
  assert.deepEqual(JSON.parse(JSON.stringify(runtime.getMusicalVariants())), musicalVariants);
} finally { runtime.destroy(); service.destroy(); }
if (outputPath) await writeFile(outputPath, output.bytes);
console.log(JSON.stringify({ boundary: "real4858 unchanged package/audio -> authored mode+stance bake -> export bytes -> actual authoring import/store/export -> real content loader/getter/reload", authorship: "hand-authored; not generator or detector output", fullFiveEventReview: false, packageHash: source.packageHash, charts: pkg.charts.length, ordinaryEventsRetainedExactly: activityIntervalsMs.length, audioBytesRetainedExactly: source.assets.reduce((n, asset) => n + asset.bytes.byteLength, 0), stanceActions: stanceActions.length, outputSha256: createHash("sha256").update(output.bytes).digest("hex"), outputPath: outputPath ?? null, pass: true, installedAcceptance: false }));
