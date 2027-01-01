// @ts-check
// ubkg8: original (mapper-made) v2/v3 charts keep their real BPM changes.
import assert from "node:assert/strict";
import { createAuthoredBeatToTimelineMs } from "@aerobeat/web-contracts/authored-timing";
import { originalDifficultyMetadata as metadata, parseBeatMapDifficulty, prepareAllStandardSourceMaterials, executeWorkerConversion, validateAuthoredPackage, convertDifficulty } from "../src/index.js";

const infoBpm = 120;
const row = { _difficulty: "Expert", _noteJumpMovementSpeed: 16 };
const noteBeats = [1, 2, 10, 20, 30];
/** @param {number[]} beats */
const v3Notes = beats => beats.map((b, index) => ({ b, x: index % 4, y: 0, c: index % 2, d: 1 }));
/** @param {number[]} beats */
const v2Notes = beats => beats.map((_time, index) => ({ _time, _lineIndex: index % 4, _lineLayer: 0, _type: index % 2, _cutDirection: 1 }));
/** @param {Record<string, unknown>} fields */
const v3 = fields => ({ version: "3.3.0", colorNotes: v3Notes(noteBeats), bombNotes: [], obstacles: [], sliders: [], burstSliders: [], ...fields });
/** @param {Record<string, unknown>} fields */
const v2 = fields => ({ _version: "2.6.0", _notes: v2Notes(noteBeats), _obstacles: [], _events: [], ...fields });

/** The game's BpmTimeProcessor: each event beat is counted at the tempo in force before it. @param {number} startBpm @param {{b:number,m:number}[]} events */
function gameSeconds(startBpm, events) {
  const segments = [{ startBeat: 0, startSeconds: 0, bpm: startBpm }];
  const rest = events[0]?.b === 0 ? (segments[0].bpm = events[0].m, events.slice(1)) : events;
  for (const event of rest) {
    const previous = segments[segments.length - 1];
    segments.push({ startBeat: event.b, startSeconds: previous.startSeconds + (event.b - previous.startBeat) * 60 / previous.bpm, bpm: event.m });
  }
  return (/** @type {number} */ beat) => {
    const segment = [...segments].reverse().find(entry => entry.startBeat < beat) ?? segments[0];
    return segment.startSeconds + (beat - segment.startBeat) * 60 / segment.bpm;
  };
}

/** Full original import, as validate-original-recovery.js does it. @param {Record<string, unknown>} chart */
async function importOriginal(chart) {
  const bytes = new TextEncoder().encode(JSON.stringify(chart));
  const fields = metadata(row, chart);
  const files = new Map([["Info.dat", new TextEncoder().encode(JSON.stringify(row))], ["Test.dat", bytes]]);
  const manifest = {
    schemaId: "aerobeat.beatsaver-source-manifest.v2", infoFormat: "v2", infoVersion: "2.0.0", infoPath: "Info.dat", songName: "Tempo", bpm: infoBpm, audioPath: "",
    infoFormatMajor: 2, hashInputPaths: [...files.keys()], songSubName: "", songAuthorName: "", levelAuthorName: "", coverPath: "",
    previewStartSeconds: 0, previewDurationSeconds: 0, entries: [], archiveBytes: 0, expandedBytes: bytes.length,
    difficulties: [{ ...fields, difficultyRank: 7, path: "Test.dat", characteristic: "Standard", notePalette: null, noteJumpStartBeatOffset: 0 }]
  };
  const source = { manifest, listEntryPaths: () => [...files.keys()], readEntry: (/** @type {string} */ path) => files.get(path) };
  const prepared = await prepareAllStandardSourceMaterials(source, { sourceProvider: "beatsaver", sourceId: "ubkg8", sourceVersionHash: "b".repeat(40) });
  const { requestManifest: m, difficultyBytes } = prepared.materials[0];
  const d = m.selectedDifficulty;
  /** @type {Parameters<typeof convertDifficulty>[1]} */
  const options = {
    difficulty: /** @type {"Expert"} */ (d.difficulty), songToken: m.songName, songName: m.songName, bpm: m.bpm,
    noteJumpMovementSpeed: d.noteJumpMovementSpeed, noteJumpStartBeatOffset: d.noteJumpStartBeatOffset, spawnTiming: d.spawnTiming,
    sourceProvider: m.sourceProvider, sourceId: m.sourceId, sourceVersionHash: m.sourceVersionHash,
    sourceInfoFormat: m.infoFormat, sourceInfoVersion: m.infoVersion, sourceInfoHash: m.infoHash,
    sourceDifficultyPath: d.path, sourceBeatmapFormat: d.beatMapFormat, sourceBeatmapVersion: d.beatMapVersion,
    sourceDifficultyHash: d.contentHash, notePalette: d.notePalette, audioPath: "", audioContentHash: "", modifiers: []
  };
  const request = { schema: "aerobeat/authoring_worker_request", version: 2, kind: "convert", jobId: "tempo", manifest: m, difficultyBytes, options };
  return { request, options, format: d.beatMapFormat, difficultyHash: d.contentHash };
}

/** @param {Record<string, unknown>} chart */
async function convertOriginal(chart) {
  const { request, difficultyHash } = await importOriginal(chart);
  const result = /** @type {{package: Record<string, unknown>, sourceHash: string}} */ (await executeWorkerConversion(request, { original: true }));
  const validation = await validateAuthoredPackage(result.package);
  assert.equal(validation.valid, true, JSON.stringify(validation.issues));
  return { pkg: JSON.parse(JSON.stringify(result.package)), packageHash: validation.packageHash, sourceHash: result.sourceHash, difficultyHash };
}

/** @param {Record<string, unknown>} pkg @param {{b:number,m:number}[]} events @param {number[]} checkBeats */
function assertGameTiming(pkg, events, checkBeats) {
  const toMs = createAuthoredBeatToTimelineMs(/** @type {{song:{timing:unknown}}} */ (pkg).song.timing);
  const game = gameSeconds(infoBpm, events);
  for (const beat of checkBeats) assert.ok(Math.abs(toMs(beat) - game(beat) * 1000) <= 1e-3, `beat ${beat}: ${toMs(beat)} ms vs game ${game(beat) * 1000} ms`);
}

// 1. v3 bpmEvents, v2 type 100 (_floatValue) and v2 type 100 (_value fallback), each with real changes.
const changes = [{ b: 8, m: 60 }, { b: 16, m: 180 }, { b: 24, m: 150.5 }];
const expectedSegments = [{ startBeat: 0, bpm: 120 }, { startBeat: 8, bpm: 60 }, { startBeat: 16, bpm: 180 }, { startBeat: 24, bpm: 150.5 }];
const checkBeats = [4, 8, 10, 12, 16, 20, 24, 30];
const realCharts = {
  v3: v3({ bpmEvents: changes.map(({ b, m }) => ({ b, m })) }),
  v2Float: v2({ _events: [{ _time: 3, _type: 1, _value: 5, _floatValue: 1 }, ...changes.map(({ b, m }) => ({ _time: b, _type: 100, _value: 0, _floatValue: m }))] }),
  v2Value: v2({ _version: "2.0.0", _events: changes.slice(0, 2).map(({ b, m }) => ({ _time: b, _type: 100, _value: m })) })
};
for (const [label, chart] of Object.entries(realCharts)) {
  const { pkg } = await convertOriginal(chart);
  const expected = label === "v2Value" ? expectedSegments.slice(0, 3) : expectedSegments;
  assert.deepEqual(pkg.song.timing.tempoSegments, expected, label);
  assertGameTiming(pkg, label === "v2Value" ? changes.slice(0, 2) : changes, checkBeats);
  const flow = pkg.charts.find((/** @type {{mode:string}} */ c) => c.mode === "flow");
  assert.deepEqual(flow.beats.filter((/** @type {{type:string}} */ b) => b.type === "note").map((/** @type {{start:number}} */ b) => b.start), noteBeats, `${label}: note beats are not rebased`);
  // Duration follows the tempo map: beat 30 is 4 + 8 + 2.667 + 2.392 s.
  assert.equal(pkg.song.durationSec, Math.ceil(gameSeconds(infoBpm, label === "v2Value" ? changes.slice(0, 2) : changes)(30)), label);
}

// Worked example: Info BPM 120, change to 60 BPM at beat 8, note at beat 10 → 6000 ms.
{
  const { pkg } = await convertOriginal(v2({ _events: [{ _time: 8, _type: 100, _value: 0, _floatValue: 60 }] }));
  assert.deepEqual(pkg.song.timing.tempoSegments, [{ startBeat: 0, bpm: 120 }, { startBeat: 8, bpm: 60 }]);
  assert.equal(createAuthoredBeatToTimelineMs(pkg.song.timing)(10), 6000);
  assert.equal(gameSeconds(120, [{ b: 8, m: 60 }])(10), 6);
}

// 2. Beat-0 event with a BPM different from Info: conversion uses it as the start tempo (no spawn_timing_mismatch),
//    but the import is rejected by spawn_timing_bpm_mismatch because spawn timing stays on the Info BPM (held; Bead zimkd).
{
  const chart = v3({ bpmEvents: [{ b: 0, m: 90 }, { b: 8, m: 180 }] });
  const { options, format, request } = await importOriginal(chart);
  const summary = parseBeatMapDifficulty(JSON.stringify(chart), format, false, true, infoBpm);
  const converted = await convertDifficulty(summary, options, undefined, false, true);
  const pkg = JSON.parse(JSON.stringify(converted.package));
  assert.deepEqual(pkg.song.timing.tempoSegments, [{ startBeat: 0, bpm: 90 }, { startBeat: 8, bpm: 180 }]);
  assertGameTiming(pkg, [{ b: 0, m: 90 }, { b: 8, m: 180 }], [0, 4, 8, 10]);
  // Spawn timing stays at the Info BPM, so the package validator's spawn-BPM binding rejects this package (see the ubkg8 report).
  assert.equal(pkg.source.spawnTiming.bpm, infoBpm);
  const validation = await validateAuthoredPackage(converted.package);
  assert.deepEqual(validation.issues.map(issue => issue.code), ["spawn_timing_bpm_mismatch"]);
  // The real import fails loudly and the chart stays held; relaxing the cross-repo equality is a separate Bead.
  await assert.rejects(executeWorkerConversion(request, { original: true }), (error) => /** @type {{code?:string}} */ (error).code === "package_validation_failed" && /** @type {Error} */ (error).message === "spawn_timing_bpm_mismatch");
}

// 3. Only no-op tempo events, or only _BPMChanges: one flat segment, same package as the chart with no tempo data.
{
  const baseline = await convertOriginal(v2({}));
  assert.deepEqual(baseline.pkg.song.timing.tempoSegments, [{ startBeat: 0, bpm: infoBpm }]);
  const baselineV3 = await convertOriginal(v3({}));
  const noOps = {
    v2NoOp: v2({ _events: [{ _time: 0, _type: 100, _value: 0, _floatValue: 120 }, { _time: 12, _type: 100, _value: 0, _floatValue: 120 }] }),
    v2BPMChanges: v2({ _customData: { _BPMChanges: [{ _time: 8, _BPM: 60, _beatsPerBar: 4, _metronomeOffset: 4 }], _bpmChanges: [{ _time: 16, _bpm: 200 }] } }),
    v3NoOp: v3({ bpmEvents: [{ b: 0, m: 120 }, { b: 4, m: 120 }] })
  };
  for (const [label, chart] of Object.entries(noOps)) {
    const expected = label.startsWith("v3") ? baselineV3 : baseline;
    const actual = await convertOriginal(chart);
    assert.deepEqual(actual.pkg.song.timing.tempoSegments, [{ startBeat: 0, bpm: infoBpm }], label);
    assert.equal(actual.sourceHash, expected.sourceHash, `${label}: normalized source is unchanged`);
    // The bytes differ, so only the recorded difficulty hash may differ; everything else is identical.
    const masked = JSON.stringify(actual.pkg).replaceAll(actual.difficultyHash, expected.difficultyHash);
    assert.equal(masked, JSON.stringify(expected.pkg), `${label}: package matches the chart with no tempo data`);
  }
  assert.equal((await convertOriginal(v2({}))).packageHash, baseline.packageHash, "flat original import is stable");
}

// 4. Invalid events fail with tempo_invalid; same-beat duplicates collapse (the last wins); unsorted input is sorted.
{
  const code = (/** @type {Record<string, unknown>} */ chart, /** @type {"v2"|"v3"} */ format) => { try { parseBeatMapDifficulty(JSON.stringify(chart), format, false, true, infoBpm); return null; } catch (error) { return /** @type {{code?:string}} */ (error).code ?? null; } };
  for (const event of [{ b: -1, m: 100 }, { b: 4, m: 0 }, { b: 4, m: -60 }, { b: "4", m: 100 }, { b: 4 }, { m: 100 }, { b: 4, m: "100" }]) assert.equal(code(v3({ bpmEvents: [event] }), "v3"), "tempo_invalid", JSON.stringify(event));
  assert.equal(code(v3({ bpmEvents: {} }), "v3"), "tempo_invalid");
  assert.equal(code(v3({ bpmEvents: [7] }), "v3"), "tempo_invalid");
  for (const event of [{ _time: -2, _type: 100, _floatValue: 90 }, { _time: 4, _type: 100, _floatValue: 0 }, { _time: 4, _type: 100, _value: 0 }, { _type: 100, _floatValue: 90 }, { _time: 4, _type: 100 }]) assert.equal(code(v2({ _events: [event] }), "v2"), "tempo_invalid", JSON.stringify(event));
  // JSON has no Infinity literal; an overflowing number parses to Infinity.
  assert.throws(() => parseBeatMapDifficulty('{"version":"3.3.0","bpmEvents":[{"b":1e999,"m":100}]}', "v3", false, true, infoBpm), (error) => /** @type {{code?:string}} */ (error).code === "tempo_invalid");
  assert.throws(() => parseBeatMapDifficulty('{"_version":"2.6.0","_events":[{"_time":2,"_type":100,"_floatValue":1e999}]}', "v2", false, true, infoBpm), (error) => /** @type {{code?:string}} */ (error).code === "tempo_invalid");

  const duplicates = v3({ bpmEvents: [{ b: 16, m: 200 }, { b: 8, m: 90 }, { b: 8, m: 60 }, { b: 16, m: 180 }, { b: 20, m: 180 }] });
  assert.deepEqual(parseBeatMapDifficulty(JSON.stringify(duplicates), "v3", false, true, infoBpm).bpmEvents, [{ startBeat: 8, bpm: 60 }, { startBeat: 16, bpm: 180 }]);
  const { pkg } = await convertOriginal(duplicates);
  assert.deepEqual(pkg.song.timing.tempoSegments, [{ startBeat: 0, bpm: 120 }, { startBeat: 8, bpm: 60 }, { startBeat: 16, bpm: 180 }]);
  const v2Duplicates = v2({ _events: [{ _time: 8, _type: 100, _floatValue: 70 }, { _time: 8, type: 100, _floatValue: 60 }] });
  assert.deepEqual(parseBeatMapDifficulty(JSON.stringify(v2Duplicates), "v2", false, true, infoBpm).bpmEvents, [{ startBeat: 8, bpm: 60 }]);
  // v2 field fallbacks: `b` for the beat, and `_value` when `_floatValue` is not a finite number.
  const v2Fallbacks = v2({ _events: [{ b: 4, _type: 100, _floatValue: "90", _value: 90 }, { _time: 6, _type: 100, _floatValue: null, _value: 100 }] });
  assert.deepEqual(parseBeatMapDifficulty(JSON.stringify(v2Fallbacks), "v2", false, true, infoBpm).bpmEvents, [{ startBeat: 4, bpm: 90 }, { startBeat: 6, bpm: 100 }]);
}

// 5. Non-original and generated paths are unchanged: no tempo read without original, and a generated beat-0 mismatch still throws.
{
  const chart = v3({ bpmEvents: [{ b: 0, m: 90 }, { b: 8, m: 60 }] });
  assert.equal(parseBeatMapDifficulty(JSON.stringify(chart), "v3").bpmEvents, undefined);
  assert.equal(parseBeatMapDifficulty(JSON.stringify(v2({ _events: [{ _time: 8, _type: 100, _floatValue: 60 }] })), "v2").bpmEvents, undefined);
  const generated = parseBeatMapDifficulty(JSON.stringify(chart), "v3", true);
  assert.deepEqual(generated.bpmEvents, [{ startBeat: 0, bpm: 90 }, { startBeat: 8, bpm: 60 }]);
  const { options } = await importOriginal(chart);
  await assert.rejects(convertDifficulty(generated, options, undefined, true), /spawn_timing_mismatch/);
  const v4 = { version: "4.0.0", colorNotes: [], colorNotesData: [], bombNotes: [], bombNotesData: [], obstacles: [], obstaclesData: [], arcs: [], arcsData: [], chains: [], chainsData: [] };
  assert.equal(parseBeatMapDifficulty(JSON.stringify(v4), "v4", false, true, infoBpm).bpmEvents, undefined);
}

console.log("Original tempo: v3 and v2 (_floatValue/_value) changes match the game formula, beat-0 start tempo, no-op/_BPMChanges stay flat, invalid rejected, generated path unchanged");
// Review follow-up: an original chart with tempo events must get the Info BPM (else no-ops could not be dropped).
assert.throws(() => parseBeatMapDifficulty('{"version":"3.3.0","bpmEvents":[{"b":4,"m":120}]}', "v3", false, true), (error) => /** @type {{code?:string}} */ (error).code === "tempo_invalid");
assert.equal(parseBeatMapDifficulty('{"version":"3.3.0","colorNotes":[]}', "v3", false, true).bpmEvents, undefined);
// A float32 copy of the Info BPM at beat 0 (as editors write it) is a no-op: one flat segment, no spawn mismatch.
{
  const f32 = parseBeatMapDifficulty('{"version":"3.3.0","bpmEvents":[{"b":0,"m":120.00000762939453}],"colorNotes":[]}', "v3", false, true, 120);
  assert.equal(f32.bpmEvents, undefined);
  const real = parseBeatMapDifficulty('{"version":"3.3.0","bpmEvents":[{"b":0,"m":120.01}],"colorNotes":[]}', "v3", false, true, 120);
  assert.deepEqual(real.bpmEvents, [{ startBeat: 0, bpm: 120.01 }]);
}
// Tiny steps cannot add up: each is compared with the last kept tempo, so the step past 1 ppm in total becomes a segment.
{
  const steps = [1, 2, 3, 4].map((b) => ({ b, m: 120 * (1 + 0.5e-6 * b) }));
  const kept = parseBeatMapDifficulty(JSON.stringify({ version: "3.3.0", bpmEvents: steps, colorNotes: [] }), "v3", false, true, 120).bpmEvents;
  assert.deepEqual(kept, [{ startBeat: 3, bpm: steps[2].m }]);
}
