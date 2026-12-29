// @ts-check
import assert from "node:assert/strict";
import { originalDifficultyMetadata as metadata, parseBeatMapDifficulty, prepareAllStandardSourceMaterials, executeWorkerConversion, validateAuthoredPackage, prefixedSha256 } from "../src/index.js";

const row = { _difficulty: "Expert+", _noteJumpMovementSpeed: 0 };
for (const [label, speed] of Object.entries({ Easy: 10, Normal: 10, Hard: 10, Expert: 12, ExpertPlus: 16, "Expert+": 16 })) {
  for (const fields of [{}, { _noteJumpMovementSpeed: 0 }]) {
    assert.equal(metadata({ _difficulty: label, ...fields }, { _notes: [] }).noteJumpMovementSpeed, speed);
  }
}
for (const speed of [-1, null, "0", Infinity, NaN]) assert.throws(() => metadata({ ...row, _noteJumpMovementSpeed: speed }, { _notes: [] }));
for (const chart of [{}, { version: null, colorNotes: [] }, { version: "3" }, { version: "5.0.0" }, { version: "3.0.0", _version: "2.0.0" }]) assert.throws(() => metadata(row, chart));
assert.equal(metadata(row, { _obstacles: [] }).beatMapFormat, "v2");
assert.equal(metadata(row, { colorNotes: [], colorNotesData: [] }).beatMapFormat, "v4");
assert.equal(metadata({ difficulty: "Expert", noteJumpMovementSpeed: 13.5 }, { version: "4.0.0" }).noteJumpMovementSpeed, 13.5);
assert.equal(metadata(row, { version: "3.1.0", _version: "3.0.0" }).beatMapVersion, "3.1.0");

for (const entry of [{ b: 1 }, { b: 1, tb: "0" }, { tb: 1 }]) {
  assert.throws(() => parseBeatMapDifficulty(JSON.stringify({ sliders: [entry] }), "v3", false, true), /numeric endpoints/);
}
assert.equal(parseBeatMapDifficulty('{"_sliders":[{"_headTime":2,"_tailTime":1}]}', "v2", false, true).sliders.length, 0);
assert.equal(parseBeatMapDifficulty('{"chains":[{"hb":2,"tb":2}]}', "v4", false, true).burstSliders.length, 0);
const colorNotes = [1, 2, 3, 4].map(b => ({ b, x: 1, y: 1, c: 0, d: 8 }));
const spans = [0, -1, 1].map(delta => ({ ...colorNotes[0], tb: 1 + delta, tx: 1, ty: 1, tc: 8 }));
const chart = { colorNotes, sliders: spans, burstSliders: spans.map(s => ({ ...s, b: 3, tb: s.tb + 2, sc: 3, s: 1 })) };
const fields = metadata(row, chart);
assert.deepEqual(fields, { difficulty: "ExpertPlus", beatMapVersion: null, beatMapFormat: "v3", beatMapFormatMajor: 3, noteJumpMovementSpeed: 16 });
const bytes = new TextEncoder().encode(JSON.stringify(chart));
assert.equal(parseBeatMapDifficulty(bytes, "v3", true).sliders.length, 3);
const files = new Map([["Info.dat", new TextEncoder().encode(JSON.stringify(row))], ["Test.dat", bytes]]);
const manifest = {
  schemaId: "aerobeat.beatsaver-source-manifest.v2", infoFormat: "v2", infoVersion: "2.0.0", infoPath: "Info.dat", songName: "Recovery", bpm: 120, audioPath: "",
  infoFormatMajor: 2, hashInputPaths: [...files.keys()], songSubName: "", songAuthorName: "", levelAuthorName: "", coverPath: "",
  previewStartSeconds: 0, previewDurationSeconds: 0, entries: [], archiveBytes: 0, expandedBytes: bytes.length,
  difficulties: [{ ...fields, difficultyRank: 9, path: "Test.dat", characteristic: "Standard", notePalette: null, noteJumpStartBeatOffset: 0 }]
};
const source = { manifest, listEntryPaths: () => [...files.keys()], readEntry: (/** @type {string} */ path) => files.get(path) };
const prepared = await prepareAllStandardSourceMaterials(source, { sourceProvider: "beatsaver", sourceId: "6196", sourceVersionHash: "a".repeat(40) });
const { requestManifest: m, difficultyBytes } = prepared.materials[0];
const d = m.selectedDifficulty;
assert.equal(d.contentHash, await prefixedSha256(bytes));
async function run() {
  const result = await executeWorkerConversion({
    schema: "aerobeat/authoring_worker_request", version: 2, kind: "convert", jobId: "recovery", manifest: m, difficultyBytes,
    options: {
      difficulty: d.difficulty, songToken: m.songName, songName: m.songName, bpm: m.bpm,
      noteJumpMovementSpeed: d.noteJumpMovementSpeed, noteJumpStartBeatOffset: d.noteJumpStartBeatOffset, spawnTiming: d.spawnTiming,
      sourceProvider: m.sourceProvider, sourceId: m.sourceId, sourceVersionHash: m.sourceVersionHash,
      sourceInfoFormat: m.infoFormat, sourceInfoVersion: m.infoVersion, sourceInfoHash: m.infoHash,
      sourceDifficultyPath: d.path, sourceBeatmapFormat: d.beatMapFormat, sourceBeatmapVersion: d.beatMapVersion,
      sourceDifficultyHash: d.contentHash, notePalette: d.notePalette, audioPath: "", audioContentHash: "", modifiers: []
    }
  }, { original: true });
  const validation = await validateAuthoredPackage(result.package);
  assert.equal(validation.valid, true, JSON.stringify(validation.issues));
  const pkg = JSON.parse(JSON.stringify(result.package));
  const flow = pkg.charts.find((/** @type {{mode:string}} */ c) => c.mode === "flow");
  assert.equal(flow.difficulty, "ExpertPlus");
  assert.equal(pkg.source.spawnTiming.noteJumpMovementSpeed, 16);
  /** @param {string} type */
  const events = type => flow.beats.filter((/** @type {{type:string}} */ beat) => beat.type === type);
  assert.deepEqual(events("note").map((/** @type {{start:number}} */ note) => note.start), [1, 2, 3, 4]);
  for (const [type, start] of Object.entries({ arc: 1, burst: 3 })) {
    assert.equal(events(type).length, 1);
    assert.equal(events(type)[0].start, start);
    assert.equal(events(type)[0].end, start + 1);
  }
  return validation.packageHash;
}
const hash = await run();
assert.ok(hash);
assert.equal(await run(), hash);
console.log(`Original recovery: 4 notes, 1 arc, 1 burst and stable package ${hash}`);
