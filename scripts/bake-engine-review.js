// @ts-check
import assert from "node:assert/strict";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { createAuthoredBeatToTimelineMs } from "@aerobeat/web-contracts/authored-timing";
import { createAeroWebContentAuthoringService, exportAuthoredPackage } from "../src/index.js";
import { readAuthoredPackageExport } from "../src/export.js";
import { bakeAuthoredVariantPlan, bakeAuthoredStanceActions } from "../src/musical-variant-planner.js";
import { validateMusicalVariantPackageBinding } from "../src/musical-variant-annotations.js";

// Reproduce this one hand-authored review. No audio inference or note editing.
// Inputs are an existing genuine BeatSaver AEROPKG1 and explicit manual beat choices.
const [sourcePath, cuePath, outputPath] = process.argv.slice(2);
if (!sourcePath || !cuePath || !outputPath) throw new TypeError("Supply genuine package, manual cue JSON, output directory");
const sourceBytes = new Uint8Array(await readFile(sourcePath));
const source = await readAuthoredPackageExport(sourceBytes);
const pkg = /** @type {{packageId:string,source:{provider:string,sourceId:string,sourceVersionHash:string,spawnTiming:{reactionTimeMs:number}},song:{timing:unknown,durationSec:number},charts:{chartId:string,beats:{start:number,end?:number}[]}[]}} */ (/** @type {unknown} */ (source.package));
assert.equal(pkg.source.provider, "beatsaver", "Synthetic chart packages are not this review's source");
const manual = JSON.parse(await readFile(cuePath, "utf8"));
assert.equal(manual.authorship, "hand-authored engine review; not generator output or detector acceptance");
assert.equal(manual.sourcePackageHash, source.packageHash);
assert.equal(manual.sourceId, pkg.source.sourceId);
assert.equal(manual.sourceVersionHash, pkg.source.sourceVersionHash);
const durationMs = pkg.song.durationSec * 1000;
const map = createAuthoredBeatToTimelineMs(pkg.song.timing);
const lead = pkg.source.spawnTiming.reactionTimeMs;
const lateJudgementMs = manual.lateJudgementMs;
assert.ok(Number.isFinite(lateJudgementMs) && lateJudgementMs >= 0);
// Entire ordinary stream from EVERY bound chart, including holds/obstacles.
const activityIntervalsMs = pkg.charts.flatMap((chart) => chart.beats.map((beat) => ({ startMs: Math.max(0, map(beat.start) - lead), endMs: map(beat.end ?? beat.start) + lateJudgementMs })));
const common = { timing: pkg.song.timing, durationMs, occupiedIntervalsMs: activityIntervalsMs, policy: manual.policy };
const mixed = bakeAuthoredVariantPlan({ ...common, policy: { ...manual.policy, cueLeadMs: 2400 }, variant: "mixed", actions: manual.mixed });
const ninety = bakeAuthoredVariantPlan({ ...common, policy: { ...manual.policy, cueLeadMs: 600 }, variant: "ninety", actions: manual.ninety });
assert.equal(mixed.transitions.length, manual.mixed.length, "Every manual mode cue must be safe; no silent missing review event");
assert.equal(ninety.transitions.length, manual.ninety.length, "Every manual direction cue must be safe");
const stanceActions = bakeAuthoredStanceActions({ timing: common.timing, durationMs, occupiedIntervalsMs: activityIntervalsMs, actions: manual.stanceActions, mixedPlan: mixed,
  transitionPlans: [{ plan: mixed, recoveryMs: manual.policy.recoveryMs }, { plan: ninety, recoveryMs: manual.policy.recoveryMs }] });
assert.equal(stanceActions.length, manual.stanceActions.length, "Every manual stance must retain its complete Boxing-only window");
assert.ok(mixed.transitions.some((cut) => "mode" in cut.state && cut.state.mode === "boxing") && mixed.transitions.some((cut) => "mode" in cut.state && cut.state.mode === "flow"));
const headings = [ninety.initialState, ...ninety.transitions.map((cut) => cut.state)].map((state) => "headingDegrees" in state ? state.headingDegrees : NaN);
const turns = headings.slice(1).map((heading, index) => ((heading - headings[index] + 540) % 360) - 180);
assert.ok(turns.some((turn) => turn < 0) && turns.some((turn) => turn > 0), "Include genuine adjacent turns in both directions");
assert.deepEqual(ninety.transitions.at(-1)?.state, { clockPosition: 12, headingDegrees: 0 });
assert.ok(/** @type {number} */ (ninety.transitions.at(-1)?.cutTimeMs) < durationMs);
assert.ok(stanceActions.length > 0);
const musicalVariants = { schema: "aerobeat.musical-variants", schemaVersion: 3, plannerVersion: "3.0.0", durationMs, policy: manual.policy, lateJudgementMs, activityIntervalsMs,
  chartBindings: [{ packageId: pkg.packageId, packageHash: source.packageHash, chartIds: pkg.charts.map((chart) => chart.chartId).sort() }], plans: [mixed, ninety], stanceActions };
validateMusicalVariantPackageBinding(musicalVariants, pkg, source.packageHash);
const output = await exportAuthoredPackage({ package: source.package, packageHash: source.packageHash, assets: source.assets.map(({ path, bytes }) => ({ path, bytes })), musicalVariants });
const decoded = await readAuthoredPackageExport(output.bytes);
assert.deepEqual(decoded.package, source.package, "Sidecar attachment retains every ordinary chart/event and package hash");
assert.deepEqual(decoded.assets, source.assets, "Existing genuine audio remains exact");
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
const directory = resolve(outputPath);
await mkdir(directory, { recursive: true });
await writeFile(resolve(directory, "hand-authored-review.aeropkg"), output.bytes);
await writeFile(resolve(directory, "musical-variants.json"), JSON.stringify(musicalVariants, null, 2) + "\n");
const result = { authorship: manual.authorship, sourcePath: resolve(sourcePath), cuePath: resolve(cuePath), sourceId: pkg.source.sourceId, sourceVersionHash: pkg.source.sourceVersionHash,
  packageHash: source.packageHash, outputSha256: createHash("sha256").update(output.bytes).digest("hex"), outputBytes: output.byteLength,
  charts: pkg.charts.map((chart) => ({ chartId: chart.chartId, ordinaryEvents: chart.beats.length })), ordinaryRetention: "all exact", audioRetention: "all exact",
  modeCues: mixed.transitions.length, directionCues: ninety.transitions.length, stanceActions: stanceActions.length, finish: "12 before end", exportImportLoadGetterReload: "pass", installedAcceptance: false };
await writeFile(resolve(directory, "result.json"), JSON.stringify(result, null, 2) + "\n");
console.log(JSON.stringify(result));
