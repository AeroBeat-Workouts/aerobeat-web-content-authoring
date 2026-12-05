// @ts-check
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { bakeMusicalVariantPlan, canonicalJson, convertDifficulty, deriveBeatSaberSpawnTiming, exportAuthoredPackage, inspectAuthoredPackageExport, validateAuthoredPackage } from "@aerobeat/web-content-authoring";
import { validateMusicalVariantPackageBinding } from "@aerobeat/web-content-authoring/musical-variant-annotations";
import { exportConvertedPackages } from "../src/generated-assembly.js";
import { createAeroWebContentAuthoringService, createIndexedDbPersistenceAdapter, createMemoryPersistenceAdapter } from "../src/index.js";
import { indexedDB } from "fake-indexeddb";

// Use the real v6 conversion route, as in validate-flow-colliders-contract.js.
const sourceHash = `sha256:${"7".repeat(64)}`;
const source = {
  colorNotes: [{ start: 1, cell: 0, hand: "left", direction: 1, angleOffset: 0, sourceIndex: 0 }],
  bombNotes: [], obstacles: [], sliders: [], burstSliders: []
};
const packages = await Promise.all((/** @type {const} */ (["Hard", "Expert"])).map(async (difficulty) => {
  const result = await convertDifficulty(source, {
    difficulty, songToken: "musical-export", songName: "Musical Export", bpm: 120,
    noteJumpMovementSpeed: 10, noteJumpStartBeatOffset: 1, spawnTiming: deriveBeatSaberSpawnTiming(120, 10, 1),
    sourceProvider: "synthetic", sourceId: "musical-export", sourceVersionHash: "export-v1",
    sourceInfoFormat: "v2", sourceInfoVersion: "2.1.0", sourceInfoHash: sourceHash,
    sourceDifficultyPath: `${difficulty}.dat`, sourceBeatmapFormat: "v3", sourceBeatmapVersion: "3.3.0",
    sourceDifficultyHash: sourceHash, notePalette: null
  });
  const pkg = /** @type {Record<string, unknown>} */ (result.package);
  assert.equal(pkg.schemaId, "aerobeat.song-package.v6");
  assert.equal((await validateAuthoredPackage(pkg)).valid, true);
  return { difficulty, packageId: String(pkg.packageId), packageHash: result.packageHash, package: pkg };
}));
const policy = { cueLeadMs: 200, recoveryMs: 300, maximumShiftMs: 600, minimumSpacingMs: 1000, beatStep: 0.25 };
const timing = { anchorMs: 0, tempoSegments: [{ startBeat: 0, bpm: 120 }], stopSegments: [], timeSignatureSegments: [{ startBeat: 0, numerator: 4, denominator: 4 }] };
const musicalVariants = {
  schema: "aerobeat.musical-variants", schemaVersion: 1, plannerVersion: "1.0.0", durationMs: 60_000,
  policy, lateJudgementMs: 1000, activityIntervalsMs: [{ startMs: 0, endMs: 4000 }],
  chartBindings: packages.map((entry) => ({ packageId: entry.packageId, packageHash: entry.packageHash, chartIds: chartIds(entry.package) })).sort((a, b) => compare(a.packageId, b.packageId)),
  plans: (/** @type {const} */ (["mixed", "ninety", "full-circle"])).map((variant) => bakeMusicalVariantPlan({
    analysis: { schema: "bsgen.musical-analysis", schemaVersion: 1, sections: [], drops: Array.from({ length: 13 }, (_, index) => ({ id: `drop-${index}`, chartSeconds: 10 + index * 3, strength: 0.8, confidence: 0.7, reasons: ["sustained_energy_release"] })) },
    timing, durationMs: 60_000, occupiedIntervalsMs: [{ startMs: 0, endMs: 4000 }], policy, variant
  }))
};
assert.equal(musicalVariants.plans[0].transitions.length, 13, "Mixed keeps every safe musical cut");
for (const plan of musicalVariants.plans.slice(1)) {
  assert.equal(plan.transitions.length, 12, "directional bake omits the unfinished thirteenth turn");
  const last = plan.transitions[plan.transitions.length - 1];
  assert.deepEqual(last.state, { clockPosition: 12, headingDegrees: 0 });
  assert.ok(last.cutTimeMs < musicalVariants.durationMs, "return completes before song end");
}
const first = packages[0];
const assets = [{ path: "Z.bin", bytes: new Uint8Array([9, 8]) }, { path: "A.bin", bytes: new Uint8Array([1, 2, 3]) }];
const record = { package: first.package, packageHash: first.packageHash, assets };
const original = structuredClone({ packages, musicalVariants, assets });
for (const entry of packages) assert.equal(validateMusicalVariantPackageBinding(musicalVariants, entry.package, entry.packageHash), musicalVariants);

// Construct historical framing independently, not by calling the current exporter.
const legacyAssets = [
  { path: "a.bin", offset: 0, byteLength: 3, sha256: hex(assets[1].bytes) },
  { path: "z.bin", offset: 3, byteLength: 2, sha256: hex(assets[0].bytes) }
];
const legacyMetadata = { schema: "aerobeat/authored_package_export", version: 1, packageHash: first.packageHash, package: first.package, assets: legacyAssets };
const legacyBytes = frame(legacyMetadata, new Uint8Array([1, 2, 3, 9, 8]));
const plain = await exportAuthoredPackage(record);
assert.deepEqual(plain.bytes, legacyBytes, "no selection must preserve exact independent v1 bytes");
assert.equal((await inspectAuthoredPackageExport(plain.bytes)).version, 1);
const selected = await exportAuthoredPackage({ ...record, musicalVariants });
const selectedMetadata = metadata(selected.bytes);
assert.deepEqual(selectedMetadata, { ...legacyMetadata, version: 2, musicalVariants });
assert.deepEqual(Object.keys(selectedMetadata).sort(), ["schema", "version", "packageHash", "package", "assets", "musicalVariants"].sort());
assert.equal((await inspectAuthoredPackageExport(selected.bytes)).version, 2);
assert.deepEqual(selected.bytes, (await exportAuthoredPackage({ ...record, musicalVariants })).bytes);

// Opt-in v4 uses exactly the same export/inspection/storage boundaries.
const { cueLeadMs: omittedV4Lead, ...v4Policy } = policy;
const v4 = { ...musicalVariants, schemaVersion: 4, plannerVersion: "4.0.0", policy: v4Policy, stanceActions: [],
  plans: [{ variant: "lane-turns", initialState: { clockPosition: 12, headingDegrees: 0 }, transitions: [3, 12].map((clockPosition, index) => ({
    id: `lane-turns:authored:v4-${index}`, sourceCandidateId: `v4-${index}`, sourceCandidateKind: "authored", cueTimeMs: 10000 + index * 3000 - (index + 1) * 100,
    cutTimeMs: 10000 + index * 3000, authoredBeat: 20 + index * 6, state: { clockPosition, headingDegrees: clockPosition === 12 ? 0 : clockPosition * 30 }
  })) }] };
const v4Export = await exportAuthoredPackage({ ...record, musicalVariants: v4 });
assert.equal((await inspectAuthoredPackageExport(v4Export.bytes)).version, 2);
assert.deepEqual(metadata(v4Export.bytes).musicalVariants, v4);
assert.equal(metadata(v4Export.bytes).packageHash, metadata(plain.bytes).packageHash, "sidecar version does not change chart/package hash");
for (const kind of ["memory", "fake-indexeddb"]) {
  const databaseName = `mixed-angle-v4-${kind}-${Date.now()}`;
  const adapter = () => kind === "memory" ? createMemoryPersistenceAdapter() : createIndexedDbPersistenceAdapter({ indexedDB, databaseName });
  let service = createAeroWebContentAuthoringService({ persistence: adapter() });
  try {
    const imported = await service.importPackage(v4Export.bytes);
    const handle = imported.defaultPackage.handle;
    if (kind === "fake-indexeddb") {
      service.destroy();
      service = createAeroWebContentAuthoringService({ persistence: adapter() });
    }
    const loaded = await service.loadPackage(handle);
    assert.deepEqual(loaded.musicalVariants, v4, `${kind} retains exact v4 data after reopen`);
    assert.deepEqual((await service.exportPackage(handle)).bytes, v4Export.bytes);
  } finally { service.destroy(); }
}
for (const bad of [
  { ...v4, policy: { ...v4.policy, cueLeadMs: 100 } },
  { ...v4, schemaVersion: 3, plannerVersion: "3.0.0" },
  { ...v4, plans: [{ ...v4.plans[0], cueDurationMs: 100 }] }
]) {
  await assert.rejects(() => exportAuthoredPackage({ ...record, musicalVariants: bad }));
  await assert.rejects(() => inspectAuthoredPackageExport(frame({ ...selectedMetadata, musicalVariants: bad }, new Uint8Array([1, 2, 3, 9, 8]))));
}

// Reject invalid sidecars through both production entry points, not just the helper.
/** @param {(sidecar: typeof musicalVariants) => void} mutate */
async function rejectSidecar(mutate) {
  const bad = structuredClone(musicalVariants);
  mutate(bad);
  assert.throws(() => validateMusicalVariantPackageBinding(bad, first.package, first.packageHash));
  await assert.rejects(() => exportAuthoredPackage({ ...record, musicalVariants: bad }));
  await assert.rejects(() => inspectAuthoredPackageExport(frame({ ...selectedMetadata, musicalVariants: bad }, new Uint8Array([1, 2, 3, 9, 8]))));
}
/** @param {typeof musicalVariants} value */
function firstBinding(value) { return value.chartBindings.find((binding) => binding.packageId === first.packageId) ?? assert.fail("missing fixture binding"); }
await rejectSidecar((value) => { Object.assign(value, { extra: true }); });
await rejectSidecar((value) => { Object.assign(value.policy, { extra: true }); });
await rejectSidecar((value) => { value.schemaVersion = 2; });
await rejectSidecar((value) => { firstBinding(value).packageHash = `sha256:${"0".repeat(64)}`; });
await rejectSidecar((value) => { value.chartBindings = value.chartBindings.filter((binding) => binding.packageId !== first.packageId); });
await rejectSidecar((value) => { firstBinding(value).chartIds = ["wrong-chart"]; });
await rejectSidecar((value) => { firstBinding(value).chartIds.pop(); });
await rejectSidecar((value) => { firstBinding(value).chartIds.push("zz-extra-chart"); });
assert.throws(() => validateMusicalVariantPackageBinding(musicalVariants, { ...first.package, packageId: "wrong-package" }, first.packageHash));
const wrongCharts = { ...first.package, charts: [{ chartId: "wrong-chart" }] };
assert.throws(() => validateMusicalVariantPackageBinding(musicalVariants, wrongCharts, first.packageHash));
await assert.rejects(() => exportAuthoredPackage(Object.assign({}, record, { extra: true })));
for (const invalid of [undefined, null, {}, { ...musicalVariants, plans: [] }]) {
  await assert.rejects(() => exportAuthoredPackage({ ...record, musicalVariants: invalid }));
  if (invalid !== undefined) await assert.rejects(() => inspectAuthoredPackageExport(frame({ ...selectedMetadata, musicalVariants: invalid }, new Uint8Array([1, 2, 3, 9, 8]))));
}
for (const invalid of [
  { ...selectedMetadata, extra: true },
  { ...selectedMetadata, version: 1 },
  { ...legacyMetadata, version: 2 },
  { ...selectedMetadata, version: 3 }
]) await assert.rejects(() => inspectAuthoredPackageExport(frame(invalid, new Uint8Array([1, 2, 3, 9, 8]))));

const bundle = { schema: "aerobeat/generated-converted-charts", version: 1, songFilename: "song.ogg", audioManifest: null, packages, musicalVariants };
const song = new Uint8Array([79, 103, 103, 83, 1, 2, 3]);
const bundleBefore = structuredClone(bundle), songBefore = song.slice();
const output = await exportConvertedPackages({ bundle, song });
assert.equal(output.length, 2);
const finalMetadata = output.map((entry) => metadata(entry.bytes));
const expectedSidecar = structuredClone(musicalVariants);
for (const binding of expectedSidecar.chartBindings) {
  const result = output.find((entry) => metadata(entry.bytes).package.packageId === binding.packageId) ?? assert.fail("missing output");
  assert.notEqual(result.packageHash, binding.packageHash, "audio attachment must change package hash");
  binding.packageHash = result.packageHash;
}
for (let i = 0; i < output.length; i += 1) {
  const exported = output[i], data = finalMetadata[i];
  assert.equal(exported.difficulty, packages[i].difficulty);
  assert.deepEqual(data.musicalVariants, expectedSidecar, "every difficulty must carry the same all-package sidecar");
  assert.deepEqual(data.package, { ...packages[i].package, song: { .../** @type {Record<string, unknown>} */ (packages[i].package.song), audio: { filePath: "song.ogg", contentHash: `sha256:${hex(song)}` } } });
  const validation = await validateAuthoredPackage(data.package);
  assert.equal(validation.valid, true);
  assert.equal(data.packageHash, validation.packageHash);
  assert.equal(data.packageHash, exported.packageHash);
  assert.equal((await inspectAuthoredPackageExport(exported.bytes)).version, 2);
}
assert.deepEqual(finalMetadata[0].musicalVariants, finalMetadata[1].musicalVariants);
const { musicalVariants: omitted, ...plainBundle } = bundle;
assert.equal(omitted, musicalVariants);
for (const entry of await exportConvertedPackages({ bundle: plainBundle, song })) {
  const data = metadata(entry.bytes);
  assert.equal(data.version, 1);
  assert.equal(Object.hasOwn(data, "musicalVariants"), false);
}

/** @param {(value: typeof bundle) => void} mutate */
async function rejectBundle(mutate) {
  const bad = structuredClone(bundle);
  mutate(bad);
  const before = structuredClone(bad);
  await assert.rejects(() => exportConvertedPackages({ bundle: bad, song }));
  assert.deepEqual(bad, before, "rejected bundle must remain unchanged");
}
// Matching forged declarations must not bypass recomputation of ORIGINAL package hashes.
await rejectBundle((value) => {
  value.packages[0].packageHash = `sha256:${"0".repeat(64)}`;
  firstBinding(value.musicalVariants).packageHash = value.packages[0].packageHash;
});
await rejectBundle((value) => { value.packages[0].packageHash = `sha256:${"0".repeat(64)}`; });
await rejectBundle((value) => { value.musicalVariants.chartBindings.pop(); });
await rejectBundle((value) => {
  value.musicalVariants.chartBindings.push({ packageId: "zz-unlisted-package", packageHash: sourceHash, chartIds: ["chart"] });
});
await rejectBundle((value) => { firstBinding(value.musicalVariants).chartIds = ["wrong-chart"]; });
await rejectBundle((value) => {
  const second = value.musicalVariants.chartBindings.find((binding) => binding.packageId === packages[1].packageId) ?? assert.fail("missing second fixture binding");
  second.chartIds = ["wrong-second-difficulty-chart"];
});
await rejectBundle((value) => { Object.assign(value.packages[1].package.song, { name: "tampered-original-song" }); });
assert.deepEqual(bundle, bundleBefore);
assert.deepEqual(song, songBefore);
assert.deepEqual({ packages, musicalVariants, assets }, original, "successful exports must not mutate callers");
process.stdout.write("musical variant export: v1 byte identity, strict v2, binding and two-difficulty rebinding assertions passed\n");

/** @param {string} a @param {string} b */
function compare(a, b) { return a < b ? -1 : a > b ? 1 : 0; }
/** @param {Record<string, unknown>} pkg */
function chartIds(pkg) { return (/** @type {{chartId: string}[]} */ (pkg.charts)).map((chart) => chart.chartId).sort(compare); }
/** @param {Uint8Array} bytes */
function hex(bytes) { return createHash("sha256").update(bytes).digest("hex"); }
/** @param {unknown} value @param {Uint8Array} payload */
function frame(value, payload) {
  const json = new TextEncoder().encode(canonicalJson(value));
  const bytes = new Uint8Array(12 + json.byteLength + payload.byteLength);
  bytes.set(new TextEncoder().encode("AEROPKG1"));
  new DataView(bytes.buffer).setUint32(8, json.byteLength, true);
  bytes.set(json, 12); bytes.set(payload, 12 + json.byteLength);
  return bytes;
}
/** @param {Uint8Array} bytes @returns {{version: number, packageHash: string, package: Record<string, unknown>, musicalVariants?: typeof musicalVariants}} */
function metadata(bytes) {
  return JSON.parse(new TextDecoder().decode(bytes.subarray(12, 12 + new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(8, true))));
}
