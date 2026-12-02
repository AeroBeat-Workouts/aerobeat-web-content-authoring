// Spacing/density stats for the Boxing (no-knee, first boxing chart) output of a map.
// Usage: node scripts/measure-spacing.mjs <dir/ExpertStandard.dat>   (needs info.dat beside it)
import { readFileSync } from "node:fs";
import { parseBeatMapDifficulty } from "../src/beatmap.js";
import { convertDifficulty, deriveBeatSaberSpawnTiming } from "../src/index.js";
import { punchMinSpacingMs } from "../src/definitions.js";

const path = process.argv[2];
if (!path) { console.error("usage: node scripts/measure-spacing.mjs <ExpertStandard.dat>"); process.exit(2); }
const infoPath = path.replace(/ExpertStandard\.dat$/i, "info.dat");
const info = JSON.parse(readFileSync(infoPath, "utf8"));
const bpm = Number(info._beatsPerMinute ?? info._bpm);
const raw = readFileSync(path, "utf8");
const diff = JSON.parse(raw);
const ver = String(diff._version ?? diff.version ?? "2.0.0");
const fmt = ver.startsWith("4") ? "v4" : ver.startsWith("3") ? "v3" : "v2";
const parsed = JSON.parse(JSON.stringify(parseBeatMapDifficulty(raw, fmt)));
const H = `sha256:${"0".repeat(64)}`;
const result = await convertDifficulty(parsed, {
  difficulty: "Expert", songToken: "m", songName: "m", bpm,
  noteJumpMovementSpeed: 10, noteJumpStartBeatOffset: 0, spawnTiming: deriveBeatSaberSpawnTiming(bpm, 10, 0),
  sourceProvider: "beatsaver", sourceId: "measure", sourceVersionHash: "v",
  sourceInfoFormat: "v2", sourceInfoVersion: "2.0.0", sourceInfoHash: H,
  sourceDifficultyPath: "ExpertStandard.dat", sourceBeatmapFormat: fmt, sourceBeatmapVersion: ver,
  sourceDifficultyHash: H, notePalette: null, modifiers: ["any_punch"]
});
const boxing = result.charts.find((chart) => chart.mode === "boxing");
const ms = (b) => Number(b.start) * 60000 / bpm;
const obstacleTypes = new Set(["squat", "weave_left", "weave_right"]);
const events = boxing.beats.slice().sort((a, b) => Number(a.start) - Number(b.start));
const guards = events.filter((b) => b.type === "guard");
const punches = events.filter((b) => b.type !== "guard" && !obstacleTypes.has(b.type));
const hand = (b) => (/_left$/.test(b.type) ? "L" : /_right$/.test(b.type) ? "R" : "?");
const q = (arr, p) => { if (!arr.length) return NaN; const s = arr.slice().sort((a, b) => a - b); const i = (s.length - 1) * p; const lo = Math.floor(i), hi = Math.ceil(i); return s[lo] + (s[hi] - s[lo]) * (i - lo); };
const gaps = [], opp = [], same = [];
for (let i = 1; i < punches.length; i += 1) {
  const g = ms(punches[i]) - ms(punches[i - 1]);
  gaps.push(g);
  (hand(punches[i]) === hand(punches[i - 1]) ? same : opp).push(g);
}
// same-hand gap = time since that hand's previous punch (not just consecutive-pair same hand)
const lastByHand = {}, sameHandGaps = [];
for (const p of punches) { const h = hand(p); const t = ms(p); if (lastByHand[h] !== undefined) sameHandGaps.push(t - lastByHand[h]); lastByHand[h] = t; }
const durS = (ms(events.at(-1)) - ms(events[0])) / 1000;
const r = (x, d = 0) => Number(x.toFixed(d));
console.log(JSON.stringify({
  map: path.split("/").at(-2), fmt, bpm, sourceNotes: parsed.colorNotes.length, punchMinSpacingMs,
  punches: punches.length, guards: guards.length, guardPct: r(100 * guards.length / (punches.length + guards.length), 1),
  punchesPerMin: r(punches.length / (durS / 60), 1), durationS: r(durS, 1),
  gapMedianMs: r(q(gaps, 0.5)), gapP10Ms: r(q(gaps, 0.1)),
  oppPairs: opp.length, oppUnder250Pct: r(100 * opp.filter((g) => g < 250).length / opp.length, 1), oppUnder200Pct: r(100 * opp.filter((g) => g < 200).length / opp.length, 1),
  sameHandMedianMs: r(q(sameHandGaps, 0.5)), sameHandP5Ms: r(q(sameHandGaps, 0.05)),
  consecSamePairs: same.length,
  eventsPerSec: r(events.length / durS, 2)
}));
