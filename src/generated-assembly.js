// @ts-check
// Browser assembly of a generated chart package.
//
// The generative map service stores charts only. Its zip carries
// `aerobeat-generation.json`, an audio manifest: where the original audio comes from,
// how to verify it, and the edits bsgen made before timing notes (lead-in silence and
// loudness gain). This module takes that zip plus the athlete's own copy of the audio
// and returns a complete, flat package ready for the normal importer.
//
// It is provider-neutral: the caller fetches the audio (BeatSaver archive, local
// upload, or audio the service sent once for YouTube) and hands over the bytes.
//
// Encoding is injected. Browsers decode audio natively but have no built-in Ogg Vorbis
// encoder, so `encodeVorbis` must be supplied (for example an ffmpeg.wasm or
// libvorbis.wasm wrapper). When the manifest has no edits and the source already is
// Ogg Vorbis, the original bytes are used as-is and no encoder is needed.

import { unzipSync, zipSync } from "fflate";
import { sha256Hex } from "@aerobeat/web-hash";
import { prefixedSha256 } from "./canonical.js";
import { validateAuthoredPackage } from "./validator.js";
import { exportAuthoredPackage } from "./export.js";
import { validateMusicalVariantAnnotations, validateMusicalVariantPackageBinding } from "./musical-variant-annotations.js";

export const generatedAudioManifestSchema = "aerobeat/generated-audio-manifest";
export const generatedAudioManifestEntry = "aerobeat-generation.json";

/**
 * @typedef {Readonly<{leadSeconds: number, gainDb: number}>} GeneratedAudioEdits
 * @typedef {Readonly<{kind: "sha256", sha256: string} | {kind: "duration", seconds: number, toleranceSeconds: number}>} GeneratedAudioVerify
 * @typedef {Readonly<{schema: string, version: number, source: Readonly<{provider: string, mapId: string, archiveSha256: string | null, entry: string | null, sourceVersionHash?: string, sourceDownloadUrl?: string, serverDelivered?: boolean}>, verify: GeneratedAudioVerify, edits: GeneratedAudioEdits, encode: Readonly<{codec: "vorbis", quality: number, container: "ogg"}>, songFilename: string, sourceDurationSeconds: number | null}>} GeneratedAudioManifest
 * @typedef {Readonly<{sampleRate: number, channels: Float32Array[]}>} PcmAudio
 * @typedef {(pcm: PcmAudio, options: {quality: number}) => Promise<Uint8Array>} VorbisEncoder
 * @typedef {(bytes: Uint8Array) => Promise<PcmAudio>} AudioDecoder
 */

export class GeneratedAssemblyError extends Error {
  /**
   * @param {"unsupported_format" | "invalid_request" | "audio_mismatch" | "encoder_required"} code
   * @param {string} message
   */
  constructor(code, message) {
    super(message);
    this.name = "GeneratedAssemblyError";
    this.code = code;
  }
}

/**
 * @param {unknown} value
 * @returns {GeneratedAudioManifest}
 */
export function validateGeneratedAudioManifest(value) {
  const m = /** @type {Record<string, unknown>} */ (value ?? {});
  if (m.schema !== generatedAudioManifestSchema || m.version !== 1) {
    throw new GeneratedAssemblyError("unsupported_format", "not a supported generated-audio manifest");
  }
  const song = m.songFilename;
  if (typeof song !== "string" || song.length === 0 || song.includes("/") || song.includes("\\")) {
    throw new GeneratedAssemblyError("invalid_request", "manifest songFilename is invalid");
  }
  const edits = /** @type {Record<string, unknown>} */ (m.edits ?? {});
  const lead = Number(edits.leadSeconds);
  const gain = Number(edits.gainDb);
  if (!(lead >= 0 && lead <= 10) || !(gain >= -30 && gain <= 30)) {
    throw new GeneratedAssemblyError("invalid_request", "manifest edits are out of range");
  }
  const source = /** @type {Record<string, unknown>} */ (m.source ?? {});
  if (source.provider === "beatsaver") {
    const verify = /** @type {Record<string, unknown>} */ (m.verify ?? {});
    const encode = /** @type {Record<string, unknown>} */ (m.encode ?? {});
    const entry = source.entry;
    let downloadUrl;
    try { downloadUrl = typeof source.sourceDownloadUrl === "string" ? new URL(source.sourceDownloadUrl) : null; } catch { downloadUrl = null; }
    if (typeof source.mapId !== "string" || !/^[0-9a-f]+$/u.test(source.mapId)
      || typeof source.archiveSha256 !== "string" || !/^[0-9a-f]{64}$/u.test(source.archiveSha256)
      || typeof source.sourceVersionHash !== "string" || !/^[0-9a-f]{40}$/u.test(source.sourceVersionHash)
      || !downloadUrl || downloadUrl.protocol !== "https:" || downloadUrl.username || downloadUrl.password || downloadUrl.hash
      || typeof entry !== "string" || !entry || entry.includes("\\") || entry.split("/").some((part) => !part || part === "." || part === "..")
      || source.serverDelivered !== false
      || verify.kind !== "sha256" || typeof verify.sha256 !== "string" || !/^[0-9a-f]{64}$/u.test(verify.sha256)
      || typeof edits.leadSeconds !== "number" || typeof edits.gainDb !== "number"
      || encode.codec !== "vorbis" || encode.quality !== 6 || encode.container !== "ogg") {
      throw new GeneratedAssemblyError("invalid_request", "BeatSaver requires an exact source archive/version/entry and SHA256 audio verification");
    }
  }
  return /** @type {GeneratedAudioManifest} */ (/** @type {unknown} */ (m));
}

/**
 * @param {Uint8Array} chartsZip
 * @returns {GeneratedAudioManifest}
 */
export function readGeneratedAudioManifest(chartsZip) {
  const files = unzipSync(chartsZip, { filter: (file) => file.name === generatedAudioManifestEntry });
  const raw = files[generatedAudioManifestEntry];
  if (!raw) throw new GeneratedAssemblyError("unsupported_format", "zip has no generation manifest");
  return validateGeneratedAudioManifest(JSON.parse(new TextDecoder().decode(raw)));
}

/** @param {Uint8Array} bytes */
function isOggVorbis(bytes) {
  if (bytes.length < 64 || bytes[0] !== 0x4f || bytes[1] !== 0x67 || bytes[2] !== 0x67 || bytes[3] !== 0x53) return false;
  return new TextDecoder("latin1").decode(bytes.subarray(0, 64)).includes("vorbis");
}

/**
 * Replay stored edits once: rounded-millisecond lead, two-decimal dB gain, then
 * linked-channel look-ahead peak limiting only when gainDb is nonzero.
 * The limiter has a maximum 5 ms anticipatory linear gain ramp, 50 ms exponential
 * release, ceiling 0.891 and no auto-level. Processing looks forward in the complete
 * PCM instead of delaying it: no frames are inserted, dropped or appended by the
 * limiter. This is NOT FFmpeg alimiter's adaptive attack/release state machine;
 * transient envelopes/encoded bytes can differ, but the source timeline is retained.
 *
 * @param {PcmAudio} pcm
 * @param {GeneratedAudioEdits} edits
 * @returns {PcmAudio}
 */
export function applyGeneratedAudioEdits(pcm, edits) {
  const lead = Math.round(Math.round(edits.leadSeconds * 1000) * pcm.sampleRate / 1000);
  const gain = edits.gainDb ? 10 ** (Number(edits.gainDb.toFixed(2)) / 20) : 1;
  const channels = pcm.channels.map((source) => {
    const out = new Float32Array(lead + source.length);
    for (let i = 0; i < source.length; i += 1) out[lead + i] = source[i] * gain;
    return out;
  });
  if (edits.gainDb) {
    const ceiling = 0.891;
    const frames = channels[0]?.length ?? 0;
    const attackFrames = Math.max(1, Math.round(pcm.sampleRate * 0.005));
    const attackStep = 1 / attackFrames;
    const releaseStep = 1 - Math.exp(-1 / (pcm.sampleRate * 0.050));
    // One shared envelope retains stereo balance. A backward pass anticipates
    // peaks within at most attackFrames; the forward pass releases smoothly.
    // Scratch storage is one Float32 per frame, not one copy per channel.
    const envelope = new Float32Array(frames);
    let next = 1;
    for (let i = frames - 1; i >= 0; i -= 1) {
      let peak = 0;
      for (const channel of channels) peak = Math.max(peak, Math.abs(channel[i]));
      next = Math.min(1, peak > ceiling ? ceiling / peak : 1, next + attackStep);
      envelope[i] = next;
    }
    let previous = 1;
    for (let i = 0; i < frames; i += 1) {
      let peak = 0;
      for (const channel of channels) peak = Math.max(peak, Math.abs(channel[i]));
      // Recheck the instantaneous cap because Float32 envelope rounding must not
      // raise a peak above the ceiling. This is gain control, not sample clipping.
      previous = Math.min(envelope[i], previous + (1 - previous) * releaseStep, peak > ceiling ? ceiling / peak : 1);
      for (const channel of channels) channel[i] *= previous;
    }
  }
  return Object.freeze({ sampleRate: pcm.sampleRate, channels });
}

/**
 * Verify the athlete's audio against the manifest.
 * @param {GeneratedAudioManifest} manifest
 * @param {Uint8Array} audio
 * @param {AudioDecoder | undefined} decode
 */
export async function verifyGeneratedAudio(manifest, audio, decode) {
  validateGeneratedAudioManifest(manifest);
  const v = manifest.verify;
  if (v.kind === "sha256") {
    if ((await sha256Hex(audio)) !== v.sha256) {
      throw new GeneratedAssemblyError("audio_mismatch", "audio does not match the file these charts were generated from");
    }
    return;
  }
  if (!decode) throw new GeneratedAssemblyError("invalid_request", "a decoder is needed to check audio length");
  const pcm = await decode(audio);
  const seconds = (pcm.channels[0]?.length ?? 0) / pcm.sampleRate;
  if (!(Math.abs(seconds - v.seconds) <= v.toleranceSeconds)) {
    throw new GeneratedAssemblyError("audio_mismatch", `audio length ${seconds.toFixed(2)} s differs from expected ${v.seconds.toFixed(2)} s`);
  }
}

/**
 * Build the importable package.
 *
 * @param {object} input
 * @param {Uint8Array} input.chartsZip     Zip from the service: charts + generation manifest.
 * @param {Uint8Array} input.audio         The athlete's copy of the original audio.
 * @param {AudioDecoder} [input.decode]    Needed when edits apply or verify is by duration.
 * @param {VorbisEncoder} [input.encodeVorbis] Needed when edits apply or the source is not Ogg Vorbis.
 * @returns {Promise<{packageZip: Uint8Array, manifest: GeneratedAudioManifest}>}
 */
export async function assembleGeneratedPackage({ chartsZip, audio, decode, encodeVorbis }) {
  const manifest = readGeneratedAudioManifest(chartsZip);
  await verifyGeneratedAudio(manifest, audio, decode);

  const noEdits = !manifest.edits.leadSeconds && !manifest.edits.gainDb;
  /** @type {Uint8Array} */
  let song;
  if (noEdits && isOggVorbis(audio)) {
    song = audio;
  } else {
    if (!decode || !encodeVorbis) {
      throw new GeneratedAssemblyError("encoder_required", "these charts need edited audio; supply decode and encodeVorbis");
    }
    const edited = applyGeneratedAudioEdits(await decode(audio), manifest.edits);
    song = await encodeVorbis(edited, { quality: manifest.encode.quality });
  }

  const entries = unzipSync(chartsZip);
  /** @type {Record<string, Uint8Array>} */
  const out = {};
  for (const [name, bytes] of Object.entries(entries)) {
    if (name.includes("/")) throw new GeneratedAssemblyError("invalid_request", `nested entry ${name} is not allowed`);
    out[name] = bytes;
  }
  out[manifest.songFilename] = song;
  return { packageZip: zipSync(out, { level: 6 }), manifest };
}

/**
 * @typedef {Readonly<{schema: string, version: number, songFilename: string, audioManifest: unknown, musicalVariants?: unknown, packages: ReadonlyArray<{difficulty: string, packageId: string, packageHash: string, package: Record<string, unknown>}>}>} ConvertedBundle
 */

/**
 * Verify original encoded audio without decoding or replaying edits. The caller
 * passes the immutable transform to public source load, not into package storage.
 * Gain is dB and lead is seconds, exactly as stored in the manifest.
 *
 * @param {{bundle: ConvertedBundle, audio: Uint8Array}} input
 * @returns {Promise<{song: Uint8Array, manifest: GeneratedAudioManifest, playbackTransform: GeneratedAudioEdits}>}
 */
export async function prepareGeneratedSong({ bundle, audio }) {
  const manifest = validateGeneratedAudioManifest(bundle.audioManifest);
  const { leadSeconds, gainDb } = manifest.edits;
  if (manifest.verify.kind !== "sha256" || !/^[0-9a-f]{64}$/u.test(manifest.verify.sha256)
    || typeof leadSeconds !== "number" || typeof gainDb !== "number"
    || !Number.isFinite(leadSeconds) || !Number.isFinite(gainDb)) {
    throw new GeneratedAssemblyError("invalid_request", "original audio preparation requires SHA256 verification and numeric seconds/dB edits");
  }
  const playbackTransform = Object.freeze({ leadSeconds, gainDb });
  await verifyGeneratedAudio(manifest, audio, undefined);
  return { song: audio, manifest, playbackTransform };
}

/**
 * Prepare the song for a converted bundle: verify the athlete's audio against the
 * manifest, then replay bsgen's edits. Shared by every difficulty in the bundle.
 *
 * @param {{bundle: ConvertedBundle, audio: Uint8Array, decode?: AudioDecoder, encodeVorbis?: VorbisEncoder}} input
 * @returns {Promise<{song: Uint8Array, manifest: GeneratedAudioManifest}>}
 */
export async function renderGeneratedSong({ bundle, audio, decode, encodeVorbis }) {
  const manifest = validateGeneratedAudioManifest(bundle.audioManifest);
  await verifyGeneratedAudio(manifest, audio, decode);
  if (!manifest.edits.leadSeconds && !manifest.edits.gainDb && isOggVorbis(audio)) return { song: audio, manifest };
  if (!decode || !encodeVorbis) {
    throw new GeneratedAssemblyError("encoder_required", "these charts need edited audio; supply decode and encodeVorbis");
  }
  const edited = applyGeneratedAudioEdits(await decode(audio), manifest.edits);
  return { song: await encodeVorbis(edited, { quality: manifest.encode.quality }), manifest };
}

/**
 * Build AEROPKG1 packages (one per difficulty) from a server-converted bundle and the
 * original or offline-rendered song. Attaches `song.audio`, re-validates with AeroBeat's own
 * validator, and exports. No Beat Saber parsing and no conversion on the client.
 *
 * @param {{bundle: ConvertedBundle, song: Uint8Array}} input
 * @returns {Promise<Array<{difficulty: string, fileName: string, bytes: Uint8Array, packageHash: string}>>}
 */
export async function exportConvertedPackages({ bundle, song }) {
  if (!bundle || bundle.schema !== "aerobeat/generated-converted-charts" || bundle.version !== 1 || !Array.isArray(bundle.packages)) {
    throw new GeneratedAssemblyError("unsupported_format", "not a supported converted chart bundle");
  }
  const name = bundle.songFilename;
  if (typeof name !== "string" || !name || name.includes("/") || name.includes("\\")) {
    throw new GeneratedAssemblyError("invalid_request", "bundle songFilename is invalid");
  }
  const selected = Object.hasOwn(bundle, "musicalVariants");
  /** @type {{chartBindings: Array<{packageId: string, packageHash: string}>} | undefined} */
  let musicalVariants;
  if (selected) {
    const descriptor = Object.getOwnPropertyDescriptor(bundle, "musicalVariants");
    if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) throw new GeneratedAssemblyError("invalid_request", "musicalVariants must be an own data field");
    const annotations = validateMusicalVariantAnnotations(descriptor.value);
    const packageIds = new Set();
    for (const entry of bundle.packages) {
      const original = await validateAuthoredPackage(entry.package);
      if (!original.valid || original.packageHash !== entry.packageHash || entry.packageId !== entry.package.packageId || packageIds.has(entry.packageId)) {
        throw new GeneratedAssemblyError("invalid_request", "original converted package identity/hash is invalid");
      }
      packageIds.add(entry.packageId);
      validateMusicalVariantPackageBinding(annotations, entry.package, original.packageHash);
    }
    if (annotations.chartBindings.length !== packageIds.size) throw new GeneratedAssemblyError("invalid_request", "musicalVariants must bind exactly the bundle packages");
    // Copy only after validating every original binding; never repair stale input.
    musicalVariants = JSON.parse(JSON.stringify(annotations));
  }
  const contentHash = await prefixedSha256(song);
  const prepared = [];
  for (const entry of bundle.packages) {
    const pkg = /** @type {Record<string, unknown>} */ (JSON.parse(JSON.stringify(entry.package)));
    const songRecord = /** @type {Record<string, unknown>} */ (pkg.song);
    pkg.song = { ...songRecord, audio: { filePath: name, contentHash } };
    const validation = await validateAuthoredPackage(pkg);
    if (!validation.valid || !validation.packageHash) {
      throw new GeneratedAssemblyError("invalid_request", `converted ${entry.difficulty} failed validation: ${validation.issues.map((i) => i.code).join(", ")}`);
    }
    prepared.push({ difficulty: entry.difficulty, package: pkg, packageHash: validation.packageHash });
  }
  if (musicalVariants) {
    const hashes = new Map(prepared.map((entry) => [entry.package.packageId, entry.packageHash]));
    for (const binding of musicalVariants.chartBindings) binding.packageHash = /** @type {string} */ (hashes.get(binding.packageId));
  }
  const out = [];
  for (const entry of prepared) {
    const exported = await exportAuthoredPackage({ package: entry.package, packageHash: entry.packageHash, assets: [{ path: name, bytes: song }], ...(selected ? { musicalVariants } : {}) });
    out.push({ difficulty: entry.difficulty, fileName: exported.fileName, bytes: exported.bytes, packageHash: entry.packageHash });
  }
  return out;
}
