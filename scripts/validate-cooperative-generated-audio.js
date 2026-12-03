// @ts-check
// Actual module regressions for the pre-encoder PCM work; no browser/codec fixture.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { zipSync, unzipSync } from "fflate";
import { applyGeneratedAudioEdits, assembleGeneratedPackage, renderGeneratedSong, verifyGeneratedAudio } from "../src/generated-assembly.js";
import { createFfmpegWasmVorbisEncoder } from "../src/ffmpeg-wasm-encoder.js";

const frames = 262147;
const sampleRate = 48000;
const audio = new Uint8Array(80);
audio.set(new TextEncoder().encode("OggS"));
audio.set(new TextEncoder().encode("vorbis"), 28);
const originalAudio = audio.slice();
const encoded = new Uint8Array([9, 8, 7]);
const sources = [0, 1, 2].map((c) => Float32Array.from({ length: frames - c }, (_, i) =>
  i % 13 === 0 ? -0 : i % 11 === 0 ? 1.25 : i % 7 === 0 ? -1.5 : ((i + c) % 199 - 99) / 101));
const originals = sources.map((source) => source.slice());
/** @param {Float32Array} value */
const bytes = (value) => new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
/** @param {{leadSeconds: number, gainDb: number}} edits */
const manifestFor = (edits) => ({
  schema: "aerobeat/generated-audio-manifest", version: 1,
  source: { provider: "upload", mapId: "synthetic", archiveSha256: null, entry: "original.ogg" },
  verify: { kind: /** @type {const} */ ("sha256"), sha256: createHash("sha256").update(audio).digest("hex") },
  edits, encode: { codec: /** @type {const} */ ("vorbis"), quality: 6, container: /** @type {const} */ ("ogg") },
  songFilename: "song.egg", sourceDurationSeconds: null
});
/** @param {ReturnType<typeof manifestFor>} manifest */
const chartsFor = (manifest) => zipSync({
  "Info.dat": new TextEncoder().encode(JSON.stringify({ _songFilename: "song.egg" })),
  "ExpertStandard.dat": new TextEncoder().encode("{}"),
  "aerobeat-generation.json": new TextEncoder().encode(JSON.stringify(manifest))
});
/** @param {ReturnType<typeof manifestFor>} manifest */
const bundleFor = (manifest) => ({ schema: "aerobeat/generated-converted-charts", version: 1, songFilename: "song.egg", audioManifest: manifest, packages: [] });

// Independent, original synchronous arithmetic oracle, including the gain===1 bypass.
/** @param {{leadSeconds: number, gainDb: number}} edits */
function reference(edits) {
  const lead = Math.round(edits.leadSeconds * sampleRate);
  const gain = edits.gainDb ? 10 ** (edits.gainDb / 20) : 1;
  return sources.map((source) => {
    const out = new Float32Array(lead + source.length);
    for (let i = 0; i < source.length; i += 1) {
      const v = source[i] * gain;
      out[lead + i] = gain === 1 ? v : Math.max(-0.891, Math.min(0.891, v));
    }
    return out;
  });
}

// Track actual sample reads so a host task BEFORE decode or AFTER the loop cannot pass.
function trackedPcm(count = sources.length) {
  let reads = 0, middleTicks = 0, active = true;
  const selected = sources.slice(0, count);
  const total = selected.reduce((sum, source) => sum + source.length, 0);
  const channels = selected.map((source) => new Proxy(source, {
    get(target, key) {
      if (typeof key === "string" && /^\d+$/u.test(key)) reads += 1;
      return Reflect.get(target, key, target);
    }
  }));
  const tick = () => {
    if (!active) return;
    if (reads > 0 && reads < total) middleTicks += 1;
    setImmediate(tick);
  };
  setImmediate(tick);
  return { pcm: { sampleRate, channels }, progress: () => middleTicks, stop: () => { active = false; } };
}

let asyncEditCases = 0;
for (const edits of [
  { leadSeconds: 0.00313, gainDb: 6 },
  { leadSeconds: 0, gainDb: -6 },
  { leadSeconds: 0.001, gainDb: 0 },
  { leadSeconds: 0, gainDb: 0 }
]) {
  const expected = reference(edits);
  const sync = applyGeneratedAudioEdits({ sampleRate, channels: sources }, edits);
  assert.equal("then" in sync, false);
  assert.ok(Object.isFrozen(sync));
  sync.channels.forEach((channel, c) => {
    assert.deepEqual(bytes(channel), bytes(expected[c]));
    assert.notEqual(channel.buffer, sources[c].buffer);
  });
  const manifest = manifestFor(edits);
  // Non-Ogg source forces edits even for the zero-edit case.
  const input = edits.leadSeconds || edits.gainDb ? audio : new Uint8Array([1, 2, 3]);
  manifest.verify.sha256 = createHash("sha256").update(input).digest("hex");
  for (const caller of ["assemble", "render"]) {
    const tracked = trackedPcm();
    let calls = 0;
    try {
      const encodeVorbis = async (/** @type {import("../src/generated-assembly.js").PcmAudio} */ pcm, /** @type {{quality: number}} */ options) => {
        calls += 1;
        assert.equal(options.quality, 6);
        assert.ok(Object.isFrozen(pcm));
        assert.ok(tracked.progress() > 0, `${caller}: host must progress DURING sample reads`);
        pcm.channels.forEach((channel, c) => {
          assert.deepEqual(bytes(channel), bytes(expected[c]));
          assert.deepEqual(bytes(channel), bytes(sync.channels[c]));
          assert.notEqual(channel.buffer, sources[c].buffer);
        });
        return encoded;
      };
      const decode = async (/** @type {Uint8Array} */ data) => { assert.equal(data, input); return tracked.pcm; };
      if (caller === "assemble") {
        const result = await assembleGeneratedPackage({ chartsZip: chartsFor(manifest), audio: input, decode, encodeVorbis });
        assert.deepEqual(unzipSync(result.packageZip)[manifest.songFilename], encoded);
      } else {
        const result = await renderGeneratedSong({ bundle: bundleFor(manifest), audio: input, decode, encodeVorbis });
        assert.equal(result.song, encoded);
      }
      assert.equal(calls, 1);
      asyncEditCases += 1;
    } finally { tracked.stop(); }
  }
}

// Sparse and unequal channel arrays retain their array shape; sync has no host scheduling.
const sparse = [sources[0], , new Float32Array(0)];
let scheduled = false;
const SavedChannel = globalThis.MessageChannel;
globalThis.MessageChannel = class extends SavedChannel { constructor() { super(); scheduled = true; } };
try {
  const result = applyGeneratedAudioEdits({ sampleRate, channels: /** @type {Float32Array[]} */ (sparse) }, { leadSeconds: 0, gainDb: 0 });
  assert.equal(result.channels.length, 3);
  assert.equal(1 in result.channels, false);
  assert.equal(result.channels[2].length, 0);
  assert.equal(scheduled, false);
} finally { globalThis.MessageChannel = SavedChannel; }

// Verification, exact Ogg bypass ownership, encoder-required and decoder/encoder errors.
const plain = manifestFor({ leadSeconds: 0, gainDb: 0 });
const never = async () => { throw new Error("must bypass codec"); };
assert.equal((await renderGeneratedSong({ bundle: bundleFor(plain), audio, decode: never, encodeVorbis: never })).song, audio);
assert.deepEqual(unzipSync((await assembleGeneratedPackage({ chartsZip: chartsFor(plain), audio, decode: never, encodeVorbis: never })).packageZip)[plain.songFilename], audio);
const changed = manifestFor({ leadSeconds: 0.001, gainDb: 1 });
for (const caller of ["assemble", "render"]) {
  const invoke = (/** @type {Partial<Parameters<typeof renderGeneratedSong>[0]>} */ extra = {}) => caller === "render"
    ? renderGeneratedSong({ bundle: bundleFor(changed), audio, ...extra })
    : assembleGeneratedPackage({ chartsZip: chartsFor(changed), audio, ...extra });
  await assert.rejects(invoke(), { code: "encoder_required" });
  await assert.rejects(invoke({ audio: new Uint8Array([0]), decode: never, encodeVorbis: never }), { code: "audio_mismatch" });
  const failure = new Error("codec sentinel");
  await assert.rejects(invoke({ decode: async () => ({ sampleRate, channels: [new Float32Array(1)] }), encodeVorbis: async () => { throw failure; } }), (error) => error === failure);
  await assert.rejects(invoke({ decode: async () => { throw failure; }, encodeVorbis: never }), (error) => error === failure);
}
await verifyGeneratedAudio({ ...plain, verify: { kind: "duration", seconds: frames / sampleRate, toleranceSeconds: 0 } }, audio, async () => ({ sampleRate, channels: sources }));
await assert.rejects(verifyGeneratedAudio({ ...plain, verify: { kind: "duration", seconds: 99, toleranceSeconds: 0 } }, audio, async () => ({ sampleRate, channels: sources })), { code: "audio_mismatch" });
await assert.rejects(verifyGeneratedAudio({ ...plain, verify: { kind: "duration", seconds: 99, toleranceSeconds: 0 } }, audio, undefined), { code: "invalid_request" });

// Real encoder module, injected existing FFmpeg boundary: exact interleave and call/error behavior.
for (const count of [1, 2, 3]) {
  const tracked = trackedPcm(count);
  // Unequal source lengths also retain the original missing-sample NaN behavior.
  const planar = tracked.pcm.channels;
  const expected = new Float32Array(frames * count);
  for (let i = 0; i < frames; i += 1) for (let c = 0; c < count; c += 1) expected[i * count + c] = sources[c][i];
  const calls = [];
  let loads = 0;
  const ff = {
    load: async (options) => { loads += 1; assert.deepEqual(options, { coreURL: "core", wasmURL: "wasm" }); },
    writeFile: async (path, data) => {
      assert.equal(path, "in.f32");
      assert.ok(tracked.progress() > 0, "host progresses DURING interleave reads");
      assert.deepEqual(data, bytes(expected));
      assert.notEqual(data.buffer, sources[0].buffer);
      calls.push("write");
    },
    exec: async (args) => { assert.deepEqual(args, ["-f", "f32le", "-ar", "48000", "-ac", String(count), "-i", "in.f32", "-c:a", "libvorbis", "-q:a", "6", "-f", "ogg", "out.ogg"]); calls.push("exec"); return 0; },
    readFile: async (path) => { assert.equal(path, "out.ogg"); calls.push("read"); return encoded; },
    deleteFile: async (path) => { calls.push(path); throw new Error("cleanup ignored"); }
  };
  try {
    const encode = createFfmpegWasmVorbisEncoder({ createFFmpeg: () => ff, coreURL: "core", wasmURL: "wasm" });
    assert.equal(await encode({ sampleRate, channels: planar }, { quality: 6 }), encoded);
    assert.equal(await encode({ sampleRate, channels: planar }, { quality: 6 }), encoded);
    assert.equal(loads, 1);
    assert.deepEqual(calls, ["write", "exec", "read", "in.f32", "out.ogg", "write", "exec", "read", "in.f32", "out.ogg"]);
  } finally { tracked.stop(); }
}
for (const mode of ["load", "write", "exec", "exit", "read", "text"]) {
  const calls = [];
  const sentinel = new Error(mode);
  const ff = {
    load: async () => { calls.push("load"); if (mode === "load") throw sentinel; },
    writeFile: async () => { calls.push("write"); if (mode === "write") throw sentinel; },
    exec: async () => { calls.push("exec"); if (mode === "exec") throw sentinel; return mode === "exit" ? 7 : 0; },
    readFile: async () => { calls.push("read"); if (mode === "read") throw sentinel; return mode === "text" ? "text" : encoded; },
    deleteFile: async (path) => { calls.push(path); }
  };
  const encode = createFfmpegWasmVorbisEncoder({ createFFmpeg: () => ff, coreURL: "core", wasmURL: "wasm" });
  await assert.rejects(encode({ sampleRate, channels: [new Float32Array(0)] }, { quality: 6 }), (error) =>
    mode === "exit" ? error instanceof Error && error.message === "ffmpeg.wasm exited 7"
      : mode === "text" ? error instanceof Error && error.message === "ffmpeg.wasm returned text, expected bytes" : error === sentinel);
  const expected = mode === "load" ? ["load"] : mode === "write" ? ["load", "write"] : mode === "exec" || mode === "exit" ? ["load", "write", "exec"] : mode === "read" ? ["load", "write", "exec", "read"] : ["load", "write", "exec", "read", "in.f32", "out.ogg"];
  assert.deepEqual(calls, expected);
}
sources.forEach((source, c) => assert.deepEqual(bytes(source), bytes(originals[c])));
assert.deepEqual(audio, originalAudio);
console.log(`cooperative generated audio PASS: ${asyncEditCases} async edit cases, exact sync/float bytes, 1/2/3-channel interleave, within-loop host progress, verification/bypass/ownership/errors/cleanup`);
