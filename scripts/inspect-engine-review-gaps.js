// @ts-check
import { readFile } from "node:fs/promises";
import { inspectAuthoredPackageExport } from "../src/export.js";
import { createAuthoredBeatToTimelineMs } from "@aerobeat/web-contracts/authored-timing";

// Inspect an existing genuine package; never generate analysis or remove notes.
// Usage: node scripts/inspect-engine-review-gaps.js package.aeropkg lateJudgementMs
const [path, lateText] = process.argv.slice(2);
if (!path || lateText === undefined) throw new TypeError("Supply genuine package path and explicit lateJudgementMs");
const lateJudgementMs = Number(lateText);
if (!Number.isFinite(lateJudgementMs) || lateJudgementMs < 0) throw new RangeError("Invalid lateJudgementMs");
const bytes = new Uint8Array(await readFile(path));
await inspectAuthoredPackageExport(bytes);
const metadataLength = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(8, true);
const metadata = JSON.parse(new TextDecoder().decode(bytes.subarray(12, 12 + metadataLength)));
const pkg = /** @type {{packageId:string,source:{providerId?:string,provider?:string,sourceId:string,sourceVersionHash:string,spawnTiming:{reactionTimeMs:number}},song:{timing:unknown,durationSec:number},charts:{chartId:string,beats:{start:number,end?:number}[]}[]}} */ (metadata.package);
const map = createAuthoredBeatToTimelineMs(pkg.song.timing);
const lead = pkg.source.spawnTiming.reactionTimeMs;
if (!Number.isFinite(lead) || lead < 0) throw new TypeError("Missing hash-bound spawn reaction time");
const intervals = pkg.charts.flatMap((chart) => chart.beats.map((beat) => ({ startMs: Math.max(0, map(beat.start) - lead), endMs: map(beat.end ?? beat.start) + lateJudgementMs })));
intervals.sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
/** @type {{startMs:number,endMs:number}[]} */
const union = [];
for (const interval of intervals) {
  const previous = union.at(-1);
  if (previous && interval.startMs <= previous.endMs) previous.endMs = Math.max(previous.endMs, interval.endMs);
  else union.push({ ...interval });
}
const durationMs = pkg.song.durationSec * 1000;
/** @type {{startMs:number,endMs:number,durationMs:number}[]} */
const gaps = [];
let cursor = 0;
for (const interval of union) {
  if (interval.startMs > cursor) gaps.push({ startMs: cursor, endMs: Math.min(durationMs, interval.startMs), durationMs: Math.min(durationMs, interval.startMs) - cursor });
  cursor = Math.max(cursor, interval.endMs);
}
if (cursor < durationMs) gaps.push({ startMs: cursor, endMs: durationMs, durationMs: durationMs - cursor });
console.log(JSON.stringify({ packageId: pkg.packageId, source: pkg.source, durationMs, lateJudgementMs, leadMs: lead, charts: pkg.charts.map((chart) => ({ chartId: chart.chartId, beats: chart.beats.length })), reservationCount: intervals.length, gaps: gaps.filter((gap) => gap.durationMs >= 600) }, null, 2));
