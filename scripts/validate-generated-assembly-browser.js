// @ts-check
// Browser assembly of a charts-only generated package, in real Chromium.
//
// Decoding uses the browser's own WebAudio (OfflineAudioContext.decodeAudioData).
// Browsers have no Vorbis encoder, so the test injects one that hands PCM back to
// Node ffmpeg: a stand-in for the ffmpeg.wasm/libvorbis.wasm encoder the product
// will ship. Everything else (manifest read, verification, edits, zip) runs in the
// page from src/generated-assembly.js.
//
// Inputs come from environment variables so the e2e repo can drive it with real data:
//   ASSEMBLY_CHARTS_ZIP   charts-only zip with aerobeat-generation.json
//   ASSEMBLY_AUDIO        the original audio
//   ASSEMBLY_OUT          where to write the assembled package
// Without them, a synthetic fixture is generated with ffmpeg.

import assert from "node:assert/strict";
import { createReadStream, readFileSync, statSync, writeFileSync, mkdtempSync, mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { zipSync } from "fflate";
import { chromium } from "playwright";

const root = normalize(new URL("..", import.meta.url).pathname);
const work = mkdtempSync(join(tmpdir(), "generated-assembly-"));

/** Build a synthetic charts zip + original audio (3 s tone, 1.5 s lead-in). */
function syntheticFixture() {
  const audio = join(work, "original.ogg");
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=3", "-c:a", "libvorbis", "-q:a", "6", audio]);
  const bytes = readFileSync(audio);
  const manifest = {
    schema: "aerobeat/generated-audio-manifest", version: 1,
    source: { provider: "upload", mapId: "synthetic", archiveSha256: null, entry: "original.ogg" },
    verify: { kind: "sha256", sha256: createHash("sha256").update(bytes).digest("hex") },
    edits: { leadSeconds: 1.5, gainDb: 0 },
    encode: { codec: "vorbis", quality: 6, container: "ogg" },
    songFilename: "song.egg", sourceDurationSeconds: 3,
  };
  const charts = zipSync({
    "Info.dat": new TextEncoder().encode(JSON.stringify({ _songFilename: "song.egg", _coverImageFilename: "cover.jpg" })),
    "ExpertStandard.dat": new TextEncoder().encode("{}"),
    "cover.jpg": new Uint8Array([1]),
    "aerobeat-generation.json": new TextEncoder().encode(JSON.stringify(manifest)),
  });
  const chartsPath = join(work, "charts.zip");
  writeFileSync(chartsPath, charts);
  return { chartsPath, audio, lead: 1.5, synthetic: true };
}

const fixture = process.env.ASSEMBLY_BUNDLE && process.env.ASSEMBLY_AUDIO
  ? { chartsPath: "", audio: process.env.ASSEMBLY_AUDIO, lead: null, synthetic: false }
  : process.env.ASSEMBLY_CHARTS_ZIP && process.env.ASSEMBLY_AUDIO
  ? { chartsPath: process.env.ASSEMBLY_CHARTS_ZIP, audio: process.env.ASSEMBLY_AUDIO, lead: null, synthetic: false }
  : syntheticFixture();
const outPath = process.env.ASSEMBLY_OUT ?? join(work, "assembled.zip");
// Converted bundle mode: ASSEMBLY_BUNDLE (JSON from the service) + ASSEMBLY_AUDIO ->
// AEROPKG1 files written to ASSEMBLY_OUT_DIR. This is the standard path.
const bundlePath = process.env.ASSEMBLY_BUNDLE ?? null;
// ASSEMBLY_ENCODER=wasm: encode in the page with ffmpeg.wasm (the shipping path).
// Default "node" hands PCM back to native ffmpeg (fast, for CI).
const encoderMode = process.env.ASSEMBLY_ENCODER === "wasm" ? "wasm" : "node";
const outDir = process.env.ASSEMBLY_OUT_DIR ?? join(work, "aeropkg");

/** @param {string} path */
const statSafe = (path) => { try { return statSync(path).isFile(); } catch { return false; } };
/** @param {string} path */
const contentType = (path) => ({ ".js": "text/javascript", ".mjs": "text/javascript", ".html": "text/html", ".wasm": "application/wasm" })[extname(path)] ?? "application/octet-stream";

const server = createServer((request, response) => {
  const pathname = new URL(request.url ?? "/", "http://127.0.0.1").pathname;
  if (pathname === "/") {
    response.writeHead(200, { "content-type": "text/html" });
    response.end(`<!doctype html><script type="importmap">{"imports":{"fflate":"/node_modules/fflate/esm/browser.js","@aerobeat/web-hash":"/node_modules/@aerobeat/web-hash/src/index.js","@aerobeat/web-contracts/obstacle-contracts":"/node_modules/@aerobeat/web-contracts/src/obstacle-contracts.js","@aerobeat/web-contracts/note-palette-contracts":"/node_modules/@aerobeat/web-contracts/src/note-palette-contracts.js","@ffmpeg/ffmpeg":"/node_modules/@ffmpeg/ffmpeg/dist/esm/index.js"}}</script><body>assembly</body>`);
    return;
  }
  if (pathname === "/fixture/bundle.json" && bundlePath) {
    response.writeHead(200, { "content-type": "application/json" });
    createReadStream(bundlePath).pipe(response);
    return;
  }
  if (pathname === "/fixture/charts.zip" || pathname === "/fixture/audio") {
    response.writeHead(200, { "content-type": "application/octet-stream" });
    createReadStream(pathname.endsWith("zip") ? fixture.chartsPath : fixture.audio).pipe(response);
    return;
  }
  if (pathname === "/encode" && request.method === "POST") {
    if (encoderMode === "wasm") { response.writeHead(500).end("node encoder must not be used in wasm mode"); return; }
    /** @type {Buffer[]} */
    const chunks = [];
    request.on("data", (c) => chunks.push(c));
    request.on("end", () => {
      const body = Buffer.concat(chunks);
      const rate = Number(request.headers["x-sample-rate"]);
      const channels = Number(request.headers["x-channels"]);
      const quality = Number(request.headers["x-quality"]);
      const raw = join(work, `pcm-${Date.now()}.f32`);
      writeFileSync(raw, body);
      const ogg = execFileSync("ffmpeg", ["-v", "error", "-f", "f32le", "-ar", String(rate), "-ac", String(channels), "-i", raw,
        "-c:a", "libvorbis", "-q:a", String(quality), "-f", "ogg", "-"], { maxBuffer: 1 << 28 });
      response.writeHead(200, { "content-type": "application/octet-stream" });
      response.end(ogg);
    });
    return;
  }
  const path = normalize(join(root, pathname.slice(1)));
  if (!path.startsWith(root) || !statSafe(path)) { response.writeHead(404).end(); return; }
  response.setHeader("Content-Type", contentType(path));
  createReadStream(path).pipe(response);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(undefined)));
const address = server.address();
assert.ok(address && typeof address !== "string");
const base = `http://127.0.0.1:${address.port}`;

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
/** @type {string[]} */
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.goto(base);

const result = bundlePath ? await page.evaluate(async (encoderMode) => {
  const modulePath = "/src/generated-assembly.js";
  const { renderGeneratedSong, exportConvertedPackages } = /** @type {typeof import("../src/generated-assembly.js")} */ (await import(modulePath));
  const bundle = await (await fetch("/fixture/bundle.json")).json();
  const audio = new Uint8Array(await (await fetch("/fixture/audio")).arrayBuffer());
  const decode = async (/** @type {Uint8Array} */ bytes) => {
    const ctx = new OfflineAudioContext(2, 1, 44100);
    const buf = await ctx.decodeAudioData(bytes.slice().buffer);
    const channels = [];
    for (let c = 0; c < buf.numberOfChannels; c += 1) channels.push(buf.getChannelData(c).slice());
    return { sampleRate: buf.sampleRate, channels };
  };
  const encodeVorbis = async (/** @type {{sampleRate: number, channels: Float32Array[]}} */ pcm, /** @type {{quality: number}} */ { quality }) => {
    const frames = pcm.channels[0].length;
    const interleaved = new Float32Array(frames * pcm.channels.length);
    for (let i = 0; i < frames; i += 1) for (let c = 0; c < pcm.channels.length; c += 1) interleaved[i * pcm.channels.length + c] = pcm.channels[c][i];
    const res = await fetch("/encode", { method: "POST", body: interleaved, headers: { "x-sample-rate": String(pcm.sampleRate), "x-channels": String(pcm.channels.length), "x-quality": String(quality) } });
    return new Uint8Array(await res.arrayBuffer());
  };
  /** @type {import("../src/generated-assembly.js").VorbisEncoder} */
  let encoder = encodeVorbis;
  if (encoderMode === "wasm") {
    const encPath = "/src/ffmpeg-wasm-encoder.js", ffPath = "@ffmpeg/ffmpeg";
    const { createFfmpegWasmVorbisEncoder } = /** @type {typeof import("../src/ffmpeg-wasm-encoder.js")} */ (await import(encPath));
    const { FFmpeg } = /** @type {{FFmpeg: new () => import("../src/ffmpeg-wasm-encoder.js").FFmpegLike}} */ (await import(ffPath));
    encoder = createFfmpegWasmVorbisEncoder({ createFFmpeg: () => new FFmpeg(),
      coreURL: "/node_modules/@ffmpeg/core/dist/esm/ffmpeg-core.js", wasmURL: "/node_modules/@ffmpeg/core/dist/esm/ffmpeg-core.wasm" });
  }
  const { song } = await renderGeneratedSong({ bundle, audio, decode, encodeVorbis: encoder });
  const files = await exportConvertedPackages({ bundle, song });
  const b64 = (/** @type {Uint8Array} */ u) => { let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
  return { aeropkgs: files.map((f) => ({ name: f.fileName, difficulty: f.difficulty, data: b64(f.bytes) })) };
}, encoderMode) : await page.evaluate(async (encoderMode) => {
  const modulePath = "/src/generated-assembly.js";
  const { assembleGeneratedPackage } = /** @type {typeof import("../src/generated-assembly.js")} */ (await import(modulePath));
  const fetchBytes = async (/** @type {string} */ url) => new Uint8Array(await (await fetch(url)).arrayBuffer());
  const chartsZip = await fetchBytes("/fixture/charts.zip");
  const audio = await fetchBytes("/fixture/audio");

  const decode = async (/** @type {Uint8Array} */ bytes) => {
    const ctx = new OfflineAudioContext(2, 1, 44100);
    const buf = await ctx.decodeAudioData(bytes.slice().buffer);
    const channels = [];
    for (let c = 0; c < buf.numberOfChannels; c += 1) channels.push(buf.getChannelData(c).slice());
    return { sampleRate: buf.sampleRate, channels };
  };
  const encodeVorbis = async (/** @type {{sampleRate: number, channels: Float32Array[]}} */ pcm, /** @type {{quality: number}} */ { quality }) => {
    const frames = pcm.channels[0].length;
    const interleaved = new Float32Array(frames * pcm.channels.length);
    for (let i = 0; i < frames; i += 1) for (let c = 0; c < pcm.channels.length; c += 1) interleaved[i * pcm.channels.length + c] = pcm.channels[c][i];
    const res = await fetch("/encode", { method: "POST", body: interleaved, headers: {
      "x-sample-rate": String(pcm.sampleRate), "x-channels": String(pcm.channels.length), "x-quality": String(quality) } });
    return new Uint8Array(await res.arrayBuffer());
  };

  /** @type {import("../src/generated-assembly.js").VorbisEncoder} */
  let encoder = encodeVorbis;
  if (encoderMode === "wasm") {
    const encPath = "/src/ffmpeg-wasm-encoder.js", ffPath = "@ffmpeg/ffmpeg";
    const { createFfmpegWasmVorbisEncoder } = /** @type {typeof import("../src/ffmpeg-wasm-encoder.js")} */ (await import(encPath));
    const { FFmpeg } = /** @type {{FFmpeg: new () => import("../src/ffmpeg-wasm-encoder.js").FFmpegLike}} */ (await import(ffPath));
    encoder = createFfmpegWasmVorbisEncoder({ createFFmpeg: () => new FFmpeg(),
      coreURL: "/node_modules/@ffmpeg/core/dist/esm/ffmpeg-core.js", wasmURL: "/node_modules/@ffmpeg/core/dist/esm/ffmpeg-core.wasm" });
  }
  const { packageZip, manifest } = await assembleGeneratedPackage({ chartsZip, audio, decode, encodeVorbis: encoder });
  let binary = "";
  for (let i = 0; i < packageZip.length; i += 0x8000) binary += String.fromCharCode(...packageZip.subarray(i, i + 0x8000));
  return { zip: btoa(binary), songFilename: manifest.songFilename };
}, encoderMode);
await browser.close();
server.close();
assert.deepEqual(errors, [], "page must not raise errors");
if (bundlePath) {
  const { mkdirSync: mk } = await import("node:fs");
  mk(outDir, { recursive: true });
  const r = /** @type {{aeropkgs: {name: string, difficulty: string, data: string}[]}} */ (/** @type {unknown} */ (result));
  for (const f of r.aeropkgs) writeFileSync(join(outDir, f.name), Buffer.from(f.data, "base64"));
  console.log(`Converted-bundle browser assembly passed (${r.aeropkgs.map((f) => f.difficulty).join(", ")}) -> ${outDir}`);
  process.exit(0);
}

const zipResult = /** @type {{zip: string, songFilename: string}} */ (/** @type {unknown} */ (result));
const zip = Buffer.from(zipResult.zip, "base64");
writeFileSync(outPath, zip);
const names = execFileSync("unzip", ["-Z1", outPath], { encoding: "utf8" }).trim().split("\n");
assert.ok(names.includes(zipResult.songFilename), "assembled package carries the song");
for (const name of names) assert.ok(!name.includes("/"), `${name} must be at the archive root`);

if (fixture.synthetic) {
  mkdirSync(join(work, "check"), { recursive: true });
  const song = join(work, "check", "song.ogg");
  writeFileSync(song, execFileSync("unzip", ["-p", outPath, zipResult.songFilename], { maxBuffer: 1 << 28 }));
  const dur = (/** @type {string} */ f) => Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f], { encoding: "utf8" }));
  const delta = dur(song) - dur(fixture.audio);
  assert.ok(Math.abs(delta - /** @type {number} */ (fixture.lead)) < 0.05, `browser lead-in must be ${fixture.lead}s, got ${delta.toFixed(3)}s`);
}
console.log(`Generated-package browser assembly passed (${names.length} entries${fixture.synthetic ? ", synthetic lead-in verified" : ""}) -> ${outPath}`);
