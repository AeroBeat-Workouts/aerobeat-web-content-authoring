// @ts-check
// Real cached-source conversion and ephemeral preview; no browser or alternate validator.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createAeroWebContentAuthoringService } from "../src/service.js";
import { createMemoryPersistenceAdapter } from "../src/persistence.js";
import { canonicalJson } from "../src/canonical.js";
import { validateAuthoredPackage, validateBoxingPreviewPackage } from "../src/validator.js";
import * as publicEntry from "../src/index.js";

/** @typedef {Record<string, unknown> & {charts: {mode: string, chartId: string, beats: {start: number}[], prototype: {contractId: string}}[], source: {sourceDifficultyHash: string, sourceDifficultyPath: string}, conversionTrace: {boxing: unknown[]}, sets: {chartId: string}[]}} PreviewPackage */
/** @typedef {import("../src/persistence.js").StoredPackageRecord & {package: PreviewPackage}} PreviewRecord */

const serviceLines = readFileSync(new URL("../src/service.js", import.meta.url), "utf8").split("\n");
const validatorLines = readFileSync(new URL("../src/validator.js", import.meta.url), "utf8").split("\n");
const canonicalLines = {
  full: validatorLines.findIndex((line) => line.includes("await previewCanonicalJson(packageValue)")) + 1,
  flow: validatorLines.findIndex((line) => line.includes("await previewCanonicalJson(flowIdentity)")) + 1,
  boxing: validatorLines.findIndex((line) => line.includes("if(!converterProfile){const contentIdentity=")) + 1
};
assert.ok(Object.values(canonicalLines).every((line) => line > 0));
const existingLine = serviceLines.findIndex((line) => line.includes("await validateBoxingPreviewPackage(existing)")) + 1;
const updatedLine = serviceLines.findIndex((line) => line.includes("await validateBoxingPreviewPackage(updated)")) + 1;
assert.ok(existingLine > 0 && updatedLine > existingLine);
assert.equal("validateBoxingPreviewPackage" in publicEntry, false, "preview helper stays private to source modules");

const difficultyBytes = new TextEncoder().encode(JSON.stringify({ version: "3.3.0", colorNotes:
  Array.from({ length: 1024 }, (_, i) => ({ b: 2 + i * 2, x: i % 2 ? 2 : 1, y: i % 2 ? 1 : 2, c: i % 2, d: 8 })),
  bombNotes: [], obstacles: [], sliders: [], burstSliders: [] }));
const entries = new Map([["info.dat", new TextEncoder().encode("{}")], ["hard.dat", difficultyBytes], ["song.ogg", new Uint8Array([1, 2, 3, 4])]]);
let sourceReads = 0;
const source = {
  manifest: { schemaId: "aerobeat.beatsaver-source-manifest.v2", infoFormatMajor: 2, infoFormat: "v2", infoVersion: "2.1.0", infoPath: "Info.dat", hashInputPaths: ["Hard.dat"], songName: "Cooperative preview", songSubName: "", songAuthorName: "AeroBeat", levelAuthorName: "AeroBeat", audioPath: "song.ogg", coverPath: "", bpm: 120, previewStartSeconds: 0, previewDurationSeconds: 0, difficulties: [{ characteristic: "Standard", difficulty: "Hard", difficultyRank: 5, path: "Hard.dat", beatMapFormatMajor: 3, beatMapFormat: "v3", beatMapVersion: "3.3.0", notePalette: null, noteJumpMovementSpeed: 10, noteJumpStartBeatOffset: 0 }], entries: [], archiveBytes: 0, expandedBytes: 0 },
  listEntryPaths() { sourceReads += 1; return ["Info.dat", "Hard.dat", "song.ogg"]; },
  readEntry(path) { sourceReads += 1; return Uint8Array.from(entries.get(path.toLowerCase())); }
};
const memory = createMemoryPersistenceAdapter();
let writes = 0;
const persistence = { ...memory, async put(record) { writes += 1; return memory.put(record); } };
const service = createAeroWebContentAuthoringService({ persistence });
const settings = { uppercutOppositeLane: false, anyOppositeLane: true };
const imported = await service.convertAndPersist({ source }, { difficulty: "Hard", sourceId: "cooperative-preview", sourceVersionHash: "abc", modifiers: ["any_punch"], includeAudio: true, cacheSourceEntries: true, converterSettings: settings });
const key = imported.handle.key;
const originalRecord = /** @type {PreviewRecord} */ (await memory.get(key));
assert.ok(originalRecord);
assert.ok(originalRecord.package.charts.every((chart) => chart.beats.length >= 1024), "fixture is a real large converted chart, not padding");
const snapshot = service.getSnapshot();
let publications = 0;
const unsubscribe = service.subscribe(() => { publications += 1; });
const initialPublications = publications;
const initialReads = sourceReads;
const initialWrites = writes;

// Force the existing 8ms budget deterministically. Observe actual descriptor visits
// and actual MessageChannel delivery, not an extra yield model or a mocked validator.
/** @template T @param {() => Promise<T> | T} operation @param {(() => void) | undefined} [onDelivery] */
async function observed(operation, onDelivery) {
  const OriginalChannel = globalThis.MessageChannel;
  const originalNow = Object.getOwnPropertyDescriptor(performance, "now");
  const originalDescriptor = Object.getOwnPropertyDescriptor;
  let clock = 0, channels = 0, delivered = 0;
  const inside = { existing: 0, updated: 0, direct: 0 };
  const stages = { existing: 0, updated: 0, direct: 0 };
  const kinds = { existing: new Set(), updated: new Set(), direct: new Set() };
  const traversals = new Map();
  Object.getOwnPropertyDescriptor = (value, property) => {
    const descriptor = originalDescriptor(value, property);
    if (Array.isArray(value) && value.length >= 1024 && typeof property === "string" && /^(0|[1-9][0-9]*)$/u.test(property)) {
      const first = originalDescriptor(value, "0")?.value;
      if (first && typeof first === "object" && originalDescriptor(first, "start")) {
        if (property === "0" || !traversals.has(value)) traversals.set(value, new Set());
        traversals.get(value).add(property);
      }
    }
    return descriptor;
  };
  globalThis.MessageChannel = class extends OriginalChannel {
    constructor() {
      super();
      channels += 1;
      const stack = new Error().stack ?? "";
      const stage = stack.includes(`/src/service.js:${existingLine}:`) ? "existing" : stack.includes(`/src/service.js:${updatedLine}:`) ? "updated" : "direct";
      const within = [...traversals].some(([array, visited]) => visited.size > 0 && visited.size < array.length);
      this.port1.addEventListener("message", () => {
        delivered += 1;
        stages[stage] += 1;
        if (within) {
          inside[stage] += 1;
          for (const [kind, line] of Object.entries(canonicalLines)) if (stack.includes(`/src/validator.js:${line}:`)) kinds[stage].add(kind);
        }
        onDelivery?.();
      });
    }
  };
  Object.defineProperty(performance, "now", { configurable: true, value: () => ++clock / 256 });
  try {
    const value = await operation();
    return { value, channels, delivered, inside, stages, kinds };
  } finally {
    globalThis.MessageChannel = OriginalChannel;
    Object.getOwnPropertyDescriptor = originalDescriptor;
    if (originalNow) Object.defineProperty(performance, "now", originalNow);
    else Reflect.deleteProperty(performance, "now");
  }
}

// Generic validation, synchronous canonical serialization and memory writes retain
// their original non-host-yield scheduling even when the fake budget would expire.
const generic = await observed(() => validateAuthoredPackage(originalRecord.package));
assert.ok(generic.value.valid);
assert.equal(generic.channels, 0);
const serial = await observed(() => canonicalJson(originalRecord.package));
assert.equal(serial.channels, 0);
const stored = await observed(() => memory.put(originalRecord));
assert.equal(stored.channels, 0);

const direct = await observed(() => validateBoxingPreviewPackage(originalRecord.package));
assert.deepEqual(direct.value, generic.value, "all valid result/hash/issues match the unchanged generic validator");
assert.ok(direct.channels > 0 && direct.delivered === direct.channels);
assert.ok(direct.inside.direct > 0, "actual host messages arrive within a large canonical beat-array traversal");

// These are input mutations only. Every expected result comes from the real generic
// validator; compare the whole ordered issues/hash/result, not a duplicate validator.
const clone = () => structuredClone(originalRecord.package);
/** @type {[string, () => unknown][]} */
const fixtures = [
  ["root", () => null],
  ["cycle", () => { const value = clone(); value.cycle = value; return value; }],
  ["accessor", () => { const value = clone(); Object.defineProperty(value, "danger", { enumerable: true, get() { throw new Error("accessor must never execute"); } }); return value; }],
  ["NaN", () => { const value = clone(); value.songName = NaN; return value; }],
  ["schema", () => ({ ...clone(), schemaVersion: 999 })],
  ["definitions", () => ({ ...clone(), recipeDefinitions: [], rulesetDefinitions: {} })],
  ["chart", () => { const value = clone(); value.charts[0].beats[0].start = -1; return value; }],
  ["prototype", () => { const value = clone(); value.charts[0].prototype.contractId = "wrong"; return value; }],
  ["sets", () => ({ ...clone(), sets: [] })],
  ["source", () => { const value = clone(); value.source.sourceDifficultyHash = "wrong"; return value; }],
  ["palette", () => ({ ...clone(), notePalette: { schema: "bad" } })],
  ["ordered multiple errors", () => { const value = clone(); value.schemaVersion = 999; value.recipeDefinitions = []; value.sets = []; value.source.sourceDifficultyHash = "wrong"; return value; }]
];
for (const [name, make] of fixtures) {
  const fixture = make();
  const expected = await observed(() => validateAuthoredPackage(fixture));
  assert.equal(expected.channels, 0, `${name}: generic validation must not schedule hosts`);
  const actual = await observed(() => validateBoxingPreviewPackage(fixture));
  assert.deepEqual(actual.value, expected.value, `${name}: complete result/hash/ordered issues parity`);
  assert.equal(actual.value.valid, false, `${name}: fixture must actually be rejected`);
}

/** @param {unknown} value */
function assertFrozen(value) {
  if (!value || typeof value !== "object" || ArrayBuffer.isView(value)) return;
  assert.ok(Object.isFrozen(value));
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor && "value" in descriptor) assertFrozen(descriptor.value);
  }
}

let serviceCases = 0;
for (const count of [1, 2, 3]) {
  const record = structuredClone(originalRecord);
  const boxing = record.package.charts.filter((chart) => chart.mode === "boxing").slice(0, count);
  record.package.charts = [...boxing, ...record.package.charts.filter((chart) => chart.mode === "flow")];
  record.package.conversionTrace.boxing = record.package.conversionTrace.boxing.slice(0, count);
  const ids = new Set(record.package.charts.map((chart) => chart.chartId));
  record.package.sets = record.package.sets.filter((set) => ids.has(set.chartId));
  const valid = await validateAuthoredPackage(record.package);
  assert.ok(valid.valid, `trimmed ${count}-variant fixture validates`);
  record.packageHash = valid.packageHash;
  await memory.put(record);
  const before = /** @type {PreviewRecord} */ (await memory.get(key));
  for (const changed of [false, true]) {
    const options = changed ? { uppercutOppositeLane: true, anyOppositeLane: false } : settings;
    const result = await observed(() => service.reprocessBoxing(imported.handle, options));
    assert.ok(result.inside.existing > 0, `${count} variants: existing validation yields DURING canonical traversal`);
    assert.ok(result.inside.updated > 0, `${count} variants: updated validation yields DURING canonical traversal`);
    for (const stage of ["existing", "updated"]) assert.deepEqual([...result.kinds[stage]].sort(), ["boxing", "flow", "full"], `${stage}: full-package, Flow and Boxing canonical traversals each yield inside beat arrays`);
    assert.equal(result.delivered, result.channels, "real host delivery settled before preview result");
    assertFrozen(result.value);
    const previewValidation = await validateAuthoredPackage(result.value.package);
    assert.equal(previewValidation.valid, true, "the full public validator accepts the returned package");
    // Service inference names only its updated fields; use the validated full fixture shape.
    const preview = /** @type {PreviewPackage} */ (/** @type {unknown} */ (result.value.package));
    assert.notEqual(result.value.package, before.package);
    assert.notEqual(preview.charts[0].beats, before.package.charts[0].beats);
    assert.equal(preview.charts.filter((chart) => chart.mode === "boxing").length, count);
    assert.deepEqual(preview.charts.find((chart) => chart.mode === "flow"), before.package.charts.find((chart) => chart.mode === "flow"));
    assert.deepEqual(preview.song, before.package.song);
    assert.deepEqual(preview.source, before.package.source);
    assert.equal(previewValidation.packageHash, result.value.packageHash);
    if (!changed) assert.equal(result.value.packageHash, record.packageHash, "unchanged settings retain exact package hash");
    else assert.notEqual(result.value.packageHash, record.packageHash, "lane change actually changes authored chart identity");
    assert.deepEqual(await memory.get(key), before, "preview leaves every stored package/cache/audio byte unchanged");
    assert.equal(service.getSnapshot(), snapshot, "preview cannot replace the public snapshot");
    assert.equal(publications, initialPublications, "preview publishes no snapshots");
    assert.equal(writes, initialWrites, "preview writes nothing");
    assert.equal(sourceReads, initialReads, "preview never revisits the provider source");
    serviceCases += 1;
  }
}

/** @type {[string, (record: PreviewRecord) => void][]} */
const failureCases = [
  ["package_invalid", (record) => { record.packageHash = `sha256:${"0".repeat(64)}`; }],
  ["source_cache_unavailable", (record) => { record.sourceCache = []; }],
  ["source_hash_mismatch", (record) => { record.sourceCache.find((entry) => entry.path === record.package.source.sourceDifficultyPath).bytes = new Uint8Array([0]); }]
];
for (const [code, mutate] of failureCases) {
  const record = structuredClone(originalRecord);
  mutate(record);
  await memory.put(record);
  await assert.rejects(() => service.reprocessBoxing(imported.handle, settings), { code });
}
assert.equal(service.getSnapshot(), snapshot, "rejected previews also preserve the public snapshot");
assert.equal(publications, initialPublications, "rejected previews publish nothing");
assert.equal(writes, initialWrites);
assert.equal(sourceReads, initialReads);
await memory.put(originalRecord);
let destroyed = false;
await assert.rejects(() => observed(() => service.reprocessBoxing(imported.handle, settings), () => {
  if (!destroyed) { destroyed = true; service.destroy(); }
}), { code: "service_destroyed" });
assert.ok(destroyed, "destruction happened at a real yielded host task");
assert.deepEqual(await memory.get(key), originalRecord, "destroyed injected service still does not mutate its caller-owned persistence");
unsubscribe();
memory.destroy();
console.log(`Cooperative Boxing preview PASS: ${fixtures.length + 1} complete generic/preview result parity cases, ${serviceCases} real previews across 1/2/3 stored variants, both validations yield within canonical traversal, zero generic/canonical/memory-write host yields, ephemeral ownership/state/bytes and exact errors preserved.`);
