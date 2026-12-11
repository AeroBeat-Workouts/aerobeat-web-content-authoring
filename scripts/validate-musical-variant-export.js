// @ts-check
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { bakeMusicalVariantPlan, canonicalJson, convertDifficulty, deriveBeatSaberSpawnTiming, exportAuthoredPackage, inspectAuthoredPackageExport, prepareGeneratedSong, validateAuthoredPackage } from "@aerobeat/web-content-authoring";
import { validateMusicalVariantPackageBinding } from "@aerobeat/web-content-authoring/musical-variant-annotations";
import { exportConvertedPackages, renderGeneratedSong, validateGeneratedAudioManifest, verifyGeneratedAudio, applyGeneratedAudioEdits } from "../src/generated-assembly.js";

// Use the real v6 conversion route, as in validate-flow-colliders-contract.js.
const sourceHash = `sha256:${"7".repeat(64)}`;
const source = {
  colorNotes: [{ start: 1, cell: 0, hand: "left", direction: 1, angleOffset: 0, sourceIndex: 0 }],
  bombNotes: [], obstacles: [], sliders: [], burstSliders: []
};
const packages = await Promise.all((/** @type {const} */ (["Easy", "Normal", "Hard", "Expert", "ExpertPlus"])).map(async (difficulty) => {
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

// Actual local codec chain: source WAV -> decode -> SDK edits -> Vorbis -> native export.
// Browser codec integration belongs to Root; this test launches no browser or provider.
const audio = new Uint8Array(execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=8000:duration=1", "-f", "wav", "pipe:1"]));
const audioManifest = {
  schema: "aerobeat/generated-audio-manifest", version: 1,
  source: { provider: "beatsaver", mapId: "5e", archiveSha256: "a".repeat(64), sourceVersionHash: "b".repeat(40), sourceDownloadUrl: `https://cdn.beatsaver.com/${"b".repeat(40)}.zip`, entry: "original/audio.wav", serverDelivered: false },
  verify: { kind: "sha256", sha256: hex(audio) }, edits: { leadSeconds: 0.25, gainDb: 6 },
  encode: { codec: "vorbis", quality: 6, container: "ogg" }, songFilename: "song.ogg", sourceDurationSeconds: 1
};
assert.equal(validateGeneratedAudioManifest(audioManifest), audioManifest);
// Pin latency-compensated look-ahead limiting, not FFmpeg waveform equivalence.
const peakPcm = { sampleRate: 8, channels: [new Float32Array([0.25, 1, -1])] };
assert.deepEqual(Array.from(applyGeneratedAudioEdits(peakPcm, { leadSeconds: 0.25, gainDb: 6 }).channels[0]), [0, 0, Math.fround(0.25 * 10 ** (6 / 20)), Math.fround(0.891), Math.fround(-0.891)]);
assert.deepEqual(Array.from(applyGeneratedAudioEdits(peakPcm, { leadSeconds: 0, gainDb: 0 }).channels[0]), [0.25, 1, -1], "no gain does not apply a second limiter");
assert.deepEqual(Array.from(peakPcm.channels[0]), [0.25, 1, -1], "DSP does not mutate source PCM");
const transientLeft = new Float32Array(200).fill(0.2), transientRight = new Float32Array(200).fill(0.1);
transientLeft[20] = 1; transientRight[20] = 0.5;
transientLeft[199] = -1; transientRight[199] = -0.5;
const transientBefore = transientLeft.slice();
const limited = applyGeneratedAudioEdits({ sampleRate: 1000, channels: [transientLeft, transientRight] }, { leadSeconds: 0, gainDb: 6 });
const gain6 = 10 ** (6 / 20), gainedBase = Math.fround(0.2 * gain6);
assert.equal(limited.channels[0].length, 200, "lookahead adds no latency or tail frames");
assert.equal(limited.channels[0][10], gainedBase, "no attenuation outside the lookahead window");
assert.ok(limited.channels[0][19] < gainedBase, "gain falls before the future transient; not hard clipping");
assert.ok(Math.abs(limited.channels[0][20] - 0.891) < 1e-7);
assert.ok(Math.abs(limited.channels[0][199] + 0.891) < 1e-7, "last transient stays in its original frame");
assert.ok(limited.channels[0].every((v) => Math.abs(v) <= 0.891 + 1e-7));
for (let i = 0; i < 200; i += 1) assert.ok(Math.abs(limited.channels[1][i] - limited.channels[0][i] / 2) < 1e-7, "linked channels preserve stereo balance");
const peakGain = 0.891 / Math.fround(gain6);
const releaseAt50ms = 1 - (1 - peakGain) * Math.exp(-1);
assert.ok(Math.abs(limited.channels[0][70] / gainedBase - releaseAt50ms) < 1e-6, "50ms exponential release time constant");
assert.deepEqual(transientLeft, transientBefore);
assert.equal(applyGeneratedAudioEdits({ sampleRate: 44100, channels: [new Float32Array([1])] }, { leadSeconds: 0.00149, gainDb: 0 }).channels[0].length, 45, "lead rounds to milliseconds before samples");
assert.equal(applyGeneratedAudioEdits({ sampleRate: 1000, channels: [new Float32Array([0.1])] }, { leadSeconds: 0, gainDb: 1.234 }).channels[0][0], Math.fround(Math.fround(0.1) * 10 ** (1.23 / 20)), "stored gain rounds to two decimals without new loudness analysis");
// Compare against the actual producer filter, documenting a real envelope delta.
const transientRaw = Buffer.alloc(transientLeft.length * 4);
transientLeft.forEach((v, i) => transientRaw.writeFloatLE(v, i * 4));
const ffmpegLimited = execFileSync("ffmpeg", ["-v", "error", "-f", "f32le", "-ar", "1000", "-ac", "1", "-i", "pipe:0", "-af", "volume=6.00dB,alimiter=limit=0.891:level=disabled:latency=1", "-f", "f32le", "pipe:1"], { input: transientRaw });
assert.equal(ffmpegLimited.length / 4, 200, "producer latency compensation also keeps frame count");
const limiterDelta = Math.max(...limited.channels[0].map((v, i) => Math.abs(v - ffmpegLimited.readFloatLE(i * 4))));
assert.ok(limiterDelta > 1e-4, "browser linear attack/exponential release is explicitly not FFmpeg's adaptive envelope");
process.stdout.write(`lookahead limiter: unchanged200frames, linked stereo, peak0.891, anticipatory5ms/release50ms; measured maximum FFmpeg PCM delta=${limiterDelta.toFixed(6)} (not waveform-equivalent)\n`);
for (const patch of [
  { mapId: "5E" }, { archiveSha256: "a".repeat(40) }, { sourceVersionHash: "b".repeat(64) },
  { sourceDownloadUrl: "http://cdn.beatsaver.com/song.zip" }, { entry: "../audio.wav" },
  { entry: "/audio.wav" }, { entry: "original\\\\audio.wav" }, { serverDelivered: true },
  { sourceVersionHash: undefined }, { archiveSha256: null }, { sourceDownloadUrl: undefined }, { entry: null }
]) assert.throws(() => validateGeneratedAudioManifest({ ...audioManifest, source: { ...audioManifest.source, ...patch } }));
for (const verify of [{ kind: "duration", seconds: 1, toleranceSeconds: 1 }, { kind: "sha256", sha256: "bad" }]) {
  assert.throws(() => validateGeneratedAudioManifest({ ...audioManifest, verify }));
}
// Legacy private-provider behavior is intentionally unchanged.
assert.doesNotThrow(() => validateGeneratedAudioManifest({ ...audioManifest, source: { provider: "upload" }, verify: { kind: "duration", seconds: 1, toleranceSeconds: 0.1 } }));
await assert.rejects(() => verifyGeneratedAudio(validateGeneratedAudioManifest(audioManifest), new Uint8Array([1]), undefined), { code: "audio_mismatch" });
let decodes = 0, encodes = 0;
/** @param {Uint8Array} bytes */
async function decode(bytes) {
  decodes += 1;
  const raw = execFileSync("ffmpeg", ["-v", "error", "-i", "pipe:0", "-f", "f32le", "-ar", "8000", "-ac", "1", "pipe:1"], { input: bytes });
  const samples = new Float32Array(raw.length / 4);
  for (let i = 0; i < samples.length; i += 1) samples[i] = raw.readFloatLE(i * 4);
  return { sampleRate: 8000, channels: [samples] };
}
/** @type {import("../src/generated-assembly.js").VorbisEncoder} */
const encodeVorbis = async (pcm, { quality }) => {
  encodes += 1;
  assert.equal(quality, 6);
  assert.equal(pcm.channels[0].length, 10000, "lead prepended exactly once");
  assert.ok(pcm.channels[0].slice(0, 2000).every((v) => v === 0));
  const originalPcm = await decode(audio);
  const expected = applyGeneratedAudioEdits(originalPcm, audioManifest.edits);
  assert.deepEqual(pcm, expected);
  const sample = originalPcm.channels[0].findIndex((v) => Math.abs(v) > 0.1);
  assert.ok(sample >= 0);
  assert.equal(pcm.channels[0][2000 + sample], Math.fround(originalPcm.channels[0][sample] * 10 ** (6 / 20)), "gain applied exactly once");
  const raw = Buffer.alloc(pcm.channels[0].length * 4);
  pcm.channels[0].forEach((v, i) => raw.writeFloatLE(v, i * 4));
  return new Uint8Array(execFileSync("ffmpeg", ["-v", "error", "-f", "f32le", "-ar", "8000", "-ac", "1", "-i", "pipe:0", "-c:a", "libvorbis", "-q:a", String(quality), "-f", "ogg", "pipe:1"], { input: raw }));
};
const bundle = { schema: "aerobeat/generated-converted-charts", version: 1, songFilename: "song.ogg", audioManifest, packages, musicalVariants };
// Consumer path: public preparation/export keeps original bytes, no codecs.
const originalAudio = audio.slice(), originalBundle = structuredClone(bundle);
const prepared = await prepareGeneratedSong({ bundle, audio });
assert.equal(prepared.song, audio, "preparation returns the exact original encoded bytes");
assert.equal(prepared.manifest, audioManifest);
assert.deepEqual(prepared.playbackTransform, { leadSeconds: 0.25, gainDb: 6 });
assert.ok(Object.isFrozen(prepared.playbackTransform));
assert.equal(Reflect.set(prepared.playbackTransform, "gainDb", 0), false, "transform cannot be changed");
assert.equal(decodes, 0); assert.equal(encodes, 0);
const precise = await prepareGeneratedSong({ bundle: { ...bundle, audioManifest: { ...audioManifest, edits: { leadSeconds: 0.00149, gainDb: -1.234 } } }, audio });
assert.deepEqual(precise.playbackTransform, { leadSeconds: 0.00149, gainDb: -1.234 }, "live seconds/dB are not offline-rounded or converted to linear gain");
await assert.rejects(() => prepareGeneratedSong({ bundle, audio: new Uint8Array([1]) }), { code: "audio_mismatch" });
for (const edits of [{ leadSeconds: 11, gainDb: 0 }, { leadSeconds: 0, gainDb: 31 }, { leadSeconds: 0, gainDb: NaN }, { leadSeconds: "0", gainDb: 6 }]) {
  await assert.rejects(() => prepareGeneratedSong({ bundle: { ...bundle, audioManifest: { ...audioManifest, edits } }, audio }), { code: "invalid_request" });
}
await assert.rejects(() => prepareGeneratedSong({ bundle: { ...bundle, audioManifest: { ...audioManifest, source: { provider: "upload" }, verify: { kind: "duration", seconds: 1, toleranceSeconds: 0.1 } } }, audio }), { code: "invalid_request" });
const originalOutput = await exportConvertedPackages({ bundle, song: prepared.song });
assert.equal(originalOutput.length, 5);
for (let i = 0; i < originalOutput.length; i += 1) {
  const entry = originalOutput[i], data = metadata(entry.bytes);
  assert.equal(entry.difficulty, packages[i].difficulty);
  assert.deepEqual(data.package, { ...packages[i].package, song: { .../** @type {Record<string, unknown>} */ (packages[i].package.song), audio: { filePath: "song.ogg", contentHash: `sha256:${hex(audio)}` } } });
  assert.deepEqual(entry.bytes.subarray(12 + new DataView(entry.bytes.buffer, entry.bytes.byteOffset, entry.bytes.byteLength).getUint32(8, true)), audio, "native export payload remains original encoded bytes");
  assert.equal(data.packageHash, (await validateAuthoredPackage(data.package)).packageHash);
  assert.equal(data.packageHash, entry.packageHash);
  assert.notEqual(entry.packageHash, packages[i].packageHash);
  assert.equal(data.musicalVariants?.chartBindings.length, 5);
  for (let j = 0; j < originalOutput.length; j += 1) {
    const final = metadata(originalOutput[j].bytes);
    assert.equal(validateMusicalVariantPackageBinding(data.musicalVariants, final.package, final.packageHash), data.musicalVariants, "every export binds all five final packages and exact chart sets");
  }
  assert.equal((await inspectAuthoredPackageExport(entry.bytes)).version, 2);
  assert.equal(Object.hasOwn(data, "playbackTransform"), false, "transform is live load input, not container metadata");
}
assert.deepEqual(audio, originalAudio); assert.deepEqual(bundle, originalBundle);
assert.equal(decodes, 0); assert.equal(encodes, 0);
const { song } = await renderGeneratedSong({ bundle, audio, decode, encodeVorbis });
assert.equal(decodes, 2, "one production decode plus independent test reference decode");
assert.equal(encodes, 1);
const renderedPcm = await decode(song);
assert.equal(renderedPcm.channels[0].length, 10000, "real Ogg preserves source plus lead timeline");
assert.notEqual(hex(song), hex(audio));
const noEditBundle = { ...bundle, audioManifest: { ...audioManifest, verify: { kind: "sha256", sha256: hex(song) }, edits: { leadSeconds: 0, gainDb: 0 } } };
assert.equal((await renderGeneratedSong({ bundle: noEditBundle, audio: song })).song, song, "verified no-edits Vorbis keeps exact bytes without codec");
await assert.rejects(() => renderGeneratedSong({ bundle, audio }), { code: "encoder_required" });
const callsBeforeWrongAudio = decodes;
await assert.rejects(() => renderGeneratedSong({ bundle, audio: new Uint8Array([1]), decode, encodeVorbis }), { code: "audio_mismatch" });
assert.equal(decodes, callsBeforeWrongAudio, "wrong audio fails before decode/render");
const bundleBefore = structuredClone(bundle), songBefore = song.slice();
const output = await exportConvertedPackages({ bundle, song });
assert.equal(output.length, 5);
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
process.stdout.write("musical variant export: strict BeatSaver source, real FFmpeg decode/render/Vorbis, once-only lead/gain, v1 identity, original binding rejection and all-five original-byte/live-transform plus rendered-hash rebinding passed (local library, not browser/installed)\n");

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
