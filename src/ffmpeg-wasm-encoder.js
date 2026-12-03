// @ts-check
// Ogg Vorbis encoder for browser assembly, backed by ffmpeg.wasm.
//
// Browsers decode audio but have no Vorbis encoder. the ffmpeg.wasm core includes
// libvorbis (about 31 MB of wasm), so it is loaded lazily and only when the charts
// need edited audio. The host app passes the FFmpeg class and core URLs so this
// package carries no hard dependency on the large asset.
//
// Encoding matches bsgen: `-c:a libvorbis -q:a <quality>` from 32-bit float PCM.

import { runCooperatively } from "./cooperative.js";

/**
 * @typedef {{
 *   load: (o: {coreURL: string, wasmURL: string}) => Promise<unknown>,
 *   writeFile: (path: string, data: Uint8Array) => Promise<unknown>,
 *   readFile: (path: string) => Promise<Uint8Array | string>,
 *   exec: (args: string[]) => Promise<number>,
 *   deleteFile: (path: string) => Promise<unknown>,
 * }} FFmpegLike
 */

/**
 * @param {{createFFmpeg: () => FFmpegLike, coreURL: string, wasmURL: string}} options
 * @returns {(pcm: {sampleRate: number, channels: Float32Array[]}, o: {quality: number}) => Promise<Uint8Array>}
 */
export function createFfmpegWasmVorbisEncoder({ createFFmpeg, coreURL, wasmURL }) {
  /** @type {Promise<FFmpegLike> | null} */
  let ready = null;
  const instance = () => {
    if (!ready) {
      const ff = createFFmpeg();
      ready = ff.load({ coreURL, wasmURL }).then(() => ff);
    }
    return ready;
  };
  return async (pcm, { quality }) => {
    const ff = await instance();
    const channels = pcm.channels.length;
    const frames = pcm.channels[0]?.length ?? 0;
    const interleaved = new Float32Array(frames * channels);
    await runCooperatively(interleaveSteps(pcm.channels, frames, interleaved));
    await ff.writeFile("in.f32", new Uint8Array(interleaved.buffer));
    const code = await ff.exec(["-f", "f32le", "-ar", String(pcm.sampleRate), "-ac", String(channels), "-i", "in.f32",
      "-c:a", "libvorbis", "-q:a", String(quality), "-f", "ogg", "out.ogg"]);
    if (code !== 0) throw new Error(`ffmpeg.wasm exited ${code}`);
    const out = await ff.readFile("out.ogg");
    await ff.deleteFile("in.f32").catch(() => {});
    await ff.deleteFile("out.ogg").catch(() => {});
    if (typeof out === "string") throw new Error("ffmpeg.wasm returned text, expected bytes");
    return out;
  };
}

/** @param {Float32Array[]} planar @param {number} frames @param {Float32Array} interleaved */
function* interleaveSteps(planar, frames, interleaved) {
  const channels = planar.length;
  for (let start = 0; start < frames; start += 4096) {
    const end = Math.min(start + 4096, frames);
    for (let i = start; i < end; i += 1) for (let c = 0; c < channels; c += 1) interleaved[i * channels + c] = planar[c][i];
    yield;
  }
}
