// @ts-check

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { isContentImportJobSnapshot } from "@aerobeat/web-contracts/beatsaver-contracts";
import { isPersistenceHandle } from "@aerobeat/web-contracts/content-contracts";
import {
  canonicalJson,
  convertDifficulty,
  createAeroWebContentAuthoringService,
  createMemoryPersistenceAdapter,
  deriveBeatSaberSpawnTiming,
  inspectAuthoredPackageExport,
  parseBeatMapDifficulty,
  prefixedSha256,
  semanticParityHash,
  validateAuthoredPackage
} from "../src/index.js";

const golden = JSON.parse(await readFile(new URL("../fixtures/boxing-prototype-golden-v1.json", import.meta.url), "utf8"));
const syntheticHash=`sha256:${"0".repeat(64)}`;
/** @type {Parameters<typeof convertDifficulty>[1]} */
const options = { difficulty: "Hard", songToken: golden.songToken, songName: "Sanitized Golden", bpm: golden.bpm, noteJumpMovementSpeed:10,noteJumpStartBeatOffset:1,spawnTiming:deriveBeatSaberSpawnTiming(golden.bpm,10,1), sourceProvider: "synthetic", sourceId: "golden", sourceVersionHash: "synthetic-v1", sourceInfoFormat: /** @type {const} */("v2"), sourceInfoVersion:"2.1.0", sourceInfoHash:syntheticHash, sourceDifficultyPath: "Hard.dat", sourceBeatmapFormat:/** @type {const} */("v3"), sourceBeatmapVersion: "3.0.0", sourceDifficultyHash:syntheticHash, notePalette:null };
const first = await convertDifficulty(golden.sourceSummary, options);
const second = await convertDifficulty(golden.sourceSummary, options);
assert.deepEqual(first.package, second.package, "double conversion must be byte-semantically deterministic");
// New imports emit no-knee and knee Boxing charts. The historical no-knee
// collider retains its row-family beats and hash identity.
const boxing = /** @type {{prototype: Record<string, unknown>, beats: Record<string, unknown>[]}[]} */ (first.charts.filter((chart) => chart.mode === "boxing"));
assert.equal(boxing.length, 3); // 0.1.1 m5ix.25: VR Boxing chart added
assert.equal(boxing[1].prototype.rulesetId, "boxing_collider_knee_v1");
assert.equal(boxing[2].prototype.rulesetId, "boxing_collider_vr_v1");
assert.equal((/** @type {{optimizer: Record<string, unknown>}} */ (first.traces[2])).optimizer.punchMinGapMs, 200, "the VR chart records its 200 ms event floor");
const collider = boxing[0];
// 0.1.1 m5ix.23: re-pinned for own-side hooks + density rules. The historical
// sanitized source's simultaneous both-hand pair (beat 4, reversed cells 6/5)
// is now ONE alternating punch, never a guard; the fixture's source input and
// historical Godot expectations stay frozen and are compared below.
assert.equal(collider.beats.some((beat) => beat.type === "guard"), false, "a both-hand source pair no longer produces a guard");
const goldenMerged = /** @type {Record<string, unknown>} */ (collider.beats.find((beat) => beat.start === 4));
assert.equal(goldenMerged.type, "straight_right", "the historical both-hand pair merges into one punch on the hand that keeps alternation");
assert.deepEqual(goldenMerged.sourceEventIds, ["note-003", "note-004"], "the merged punch keeps both source notes as lineage");
assert.equal(Object.hasOwn(goldenMerged, "modifier"), false);
const colliderTrace = /** @type {{events: Record<string, unknown>[], optimizer: Record<string, unknown>}} */ (first.traces[0]);
assert.ok(colliderTrace.events.some((entry) => entry.action === "emit" && entry.start === 4 && entry.merged === "both_hands_one_punch"), "the trace must record the both-hand merge");
const goldenHook = /** @type {Record<string, unknown>} */ (collider.beats.find((beat) => beat.type === "hook_left"));
assert.deepEqual(goldenHook.spatialTarget, { targetCell: 9, acceptedSubcells: [34, 35, 42, 43], sourceCell: -1, entryDirection: "right" }, "a left hook lands on its own side, inner column, with no start cell");
for (const removed of ["selectedStableIds", "priorityOrder"]) assert.equal(Object.hasOwn(colliderTrace.optimizer, removed), false, `the trace optimizer record no longer carries ${removed}`);
assert.deepEqual([colliderTrace.optimizer.punchMinGapMs, colliderTrace.optimizer.sameHandPunchMinGapMs, colliderTrace.optimizer.guardShareCap, colliderTrace.optimizer.simultaneousHands], [250, 400, 0.12, "one_punch"]);
// Guard geometry and lineage stay covered by a synthetic single-note guard: eight
// alternating straights (one every 250 ms, 500 ms per hand) satisfy the 12% guard
// share cap, then a single up-left note on the middle row (source cell 6) becomes
// a guard whose sourcePair repeats that cell and whose targets stay on their own sides.
const singleGuardSummary = { colorNotes: [...Array.from({ length: 8 }, (_, index) => ({ start: 1 + index * 0.5, cell: 5 + (index % 2), hand: index % 2 ? "right" : "left", direction: 1, sourceIndex: index })), { start: 5, cell: 6, hand: "left", direction: 4, sourceIndex: 8 }, { start: 5.2, cell: 5, hand: "left", direction: 1, sourceIndex: 9 }], bombNotes: [], obstacles: [], sliders: [], burstSliders: [] };
const singleGuard = await convertDifficulty(singleGuardSummary, { ...options, songToken: "single-guard" });
for (const chart of /** @type {{beats: Record<string, unknown>[]}[]} */ (singleGuard.charts.filter((chart) => chart.mode === "boxing"))) {
  const guards = chart.beats.filter((beat) => beat.type === "guard");
  assert.equal(guards.length, 1, "a single low-row up-diagonal note after enough emitted events produces a guard");
  const guardTarget = /** @type {{leftCell:number,rightCell:number,sourcePair:number[]}} */ (guards[0].guardTarget);
  assert.deepEqual(guardTarget.sourcePair, [6, 6], "a single-note guard binds its one source cell on both sides as neutral, hash-bound lineage");
  assert.deepEqual([guardTarget.leftCell, guardTarget.rightCell], [9, 10], "current authoring keeps guard targets on their own sides");
  assert.equal(Object.hasOwn(guardTarget, "crossed"), false);
  assert.equal(Object.hasOwn(guards[0], "modifier"), false);
}
assert.deepEqual(collider.prototype.modifiers, []);
assert.equal(collider.prototype.rulesetId, "boxing_collider_v1");
assert.equal(Object.hasOwn(collider.prototype, "recipeId"), false, "collider prototype carries no conversion recipe identity");
// 0.1.1 m5ix.23: re-pinned for own-side hooks + density rules. Only the historical
// guard slot (index 3) changes; every other row type and event ID still matches the
// frozen historical Godot reference.
const rowTypes = [...golden.godotExpected.rowTypes]; rowTypes[3] = "straight_right";
const rowEventIds = [...golden.godotExpected.rowEventIds]; rowEventIds[3] = "boxing-straight-right-75a4f53e3d46";
assert.deepEqual(collider.beats.map((beat) => beat.type), rowTypes);
assert.deepEqual(collider.beats.map((beat) => beat.eventId), rowEventIds);
assert.equal(golden.webSemanticParityHash,"sha256:8266e55e54f65dcb9d5949decfa993707581401869f15bc58cf4d134ad9d0daa","historical package-v3 semantic golden must remain frozen compatibility evidence");
const flowChart=/** @type {{schemaId:string,schemaVersion:number,mode:string,rulesetId:string,rulesetVariants:string[],notePalette:unknown,beats:unknown[],contentHash:string}|undefined} */ (/** @type {Record<string,unknown>[]} */ (first.package.charts).find((chart)=>chart.mode==="flow"));
assert.ok(flowChart,"v6 package must contain one Flow chart");
assert.deepEqual([first.package.schemaId,first.package.schemaVersion,first.package.packageVersion],["aerobeat.song-package.v6",6,"6.0.0"]);
assert.deepEqual([flowChart.schemaId,flowChart.schemaVersion],["aerobeat.chart.flow.v5",5]);
const packageCanonical=canonicalJson(first.package),flowCanonical=canonicalJson(flowChart);
assert.equal(canonicalJson(JSON.parse(packageCanonical)),packageCanonical,"canonical v6 package bytes must round-trip exactly");
assert.equal(canonicalJson(JSON.parse(flowCanonical)),flowCanonical,"canonical v5 Flow bytes must round-trip exactly");
assert.deepEqual(flowChart.rulesetVariants,["flow_colliders_v1"]);
assert.equal(flowChart.rulesetId,"flow_colliders_v1");
assert.equal(flowChart.contentHash,await prefixedSha256(canonicalJson({beats:flowChart.beats,rulesetId:flowChart.rulesetId,rulesetVariants:flowChart.rulesetVariants,notePalette:flowChart.notePalette})),"Flow content hash must recompute from exact shared beats/ruleset-variant/palette bytes");
const firstPackage=/** @type {Record<string,unknown>} */(first.package),firstSource=/** @type {Record<string,unknown>} */(firstPackage.source),firstTrace=/** @type {Record<string,unknown>} */(firstPackage.conversionTrace);
assert.deepEqual(firstSource.spawnTiming,deriveBeatSaberSpawnTiming(golden.bpm,10,1));
assert.equal(canonicalJson(firstTrace.spawnTiming),canonicalJson(firstSource.spawnTiming));
// 0.1.1 m5ix.23: re-pinned for own-side hooks + density rules (semantic 1ecb2a63…, package 6650490b…, Boxing content b16d70cb…).
// 0.1.1 m5ix.25: VR Boxing chart added (semantic f7401f5e…, package 382003ab…); the no-knee Boxing content hash is unchanged.
assert.equal(await semanticParityHash(first.package), "sha256:57f2a160ac992525ae2720c2dcbb1ac603c836bcd1bcce87c15ab9493b2599ee", "three-variant browser semantic hash must bind every Boxing variant, separate from historical Godot proof");
assert.equal(first.packageHash, "sha256:6cdfa72040a0a124531ba0341f5c979d85facb2ec72b00dc047a1f7ccb0933d6", "three-variant package hash must bind every Boxing chart");
assert.equal(collider.prototype.contentHash, "sha256:8c21a17ca3ed85d52045748273f549ece3f3d9adc2ad74b44567e747710f0ca2", "next-version Boxing hash must bind the merged punch and own-side hook geometry");
assert.notEqual(first.sourceHash, golden.godotExpected.sourceHash, "language-specific numeric JSON hash must not be presented as Godot hash parity");
assert.equal((await validateAuthoredPackage(first.package)).valid, true);
const guardReservationSummary = { colorNotes: [{ start: 1, cell: 5, hand: "left", direction: 8, sourceIndex: 0 }, { start: 1, cell: 6, hand: "right", direction: 8, sourceIndex: 1 }, { start: 1.2, cell: 5, hand: "left", direction: 8, sourceIndex: 2 }], bombNotes: [], obstacles: [], sliders: [], burstSliders: [] };
const guardReservation = await convertDifficulty(guardReservationSummary, { ...options, songToken: "guard-reservation" });
// 0.1.1 m5ix.23: the pre-optimizer guard reservation is gone. The pair merges into one
// punch, and the 250 ms event floor still drops a punch 100 ms after it.
assert.ok(guardReservation.traces.every((trace) => (/** @type {{events: Record<string, unknown>[]}} */ (trace)).events.some((entry) => entry.merged === "both_hands_one_punch" && entry.start === 1)));
assert.ok(guardReservation.traces.every((trace) => (/** @type {{events: Record<string, unknown>[]}} */ (trace)).events.some((entry) => entry.reason === "event_min_gap" && entry.start === 1.2)));
// A real guard keeps its window: the punch 100 ms after the synthetic guard drops on the event floor.
assert.ok(singleGuard.traces.every((trace) => (/** @type {{events: Record<string, unknown>[]}} */ (trace)).events.some((entry) => entry.reason === "event_min_gap" && entry.start === 5.2)), "no punch may crowd a guard inside the event floor");

for (const format of /** @type {const} */ (["v2", "v3", "v4"])) {
  const fixture = syntheticDifficulty(format);
  const summary = parseBeatMapDifficulty(new TextEncoder().encode(JSON.stringify(fixture)), format);
  assert.equal(summary.colorNotes.length, 7, `${format} must normalize all notes`);
  assert.equal(summary.bombNotes.length, 1, `${format} must normalize its bomb`);
  assert.equal(summary.obstacles.length, 1, `${format} must normalize its obstacle`);
  assert.equal(summary.sliders.length, 1, `${format} must normalize its arc`);
  assert.equal(summary.burstSliders.length, format === "v2" ? 0 : 1, `${format} must normalize supported bursts`);
  const convertedFormat=await convertDifficulty(summary,{...options,songToken:`synthetic-${format}`,sourceInfoFormat:format==="v4"?"v4":"v2",sourceInfoVersion:format==="v4"?"4.0.0":"2.1.0",sourceBeatmapFormat:format,sourceBeatmapVersion:format==="v2"?"2.6.0":format==="v3"?"3.3.0":"4.0.0"});
  const flow=/** @type {{beats:Record<string,unknown>[]}} */(convertedFormat.charts.find((chart)=>chart.mode==="flow"));
  const flowTypes=flow.beats.map((beat)=>beat.type);for(const type of ["note","bomb","obstacle","arc"])assert.ok(flowTypes.includes(type),`${format} Flow must preserve ${type}`);if(format!=="v2")assert.ok(flowTypes.includes("burst"),`${format} Flow must preserve burst`);
}

const source = syntheticSourceBundle("v3");
let time = 1000;
const persistence = createMemoryPersistenceAdapter({ quotaBytes: 32 * 1024 * 1024 });
const service = createAeroWebContentAuthoringService({ persistence, now: () => ++time });
const snapshots = [];
service.subscribe((snapshot) => { snapshots.push(snapshot); });
const authored = await service.convertAndPersist({ providerId: "synthetic", sourceHash: "synthetic-v1", source }, { difficulty: "Hard", sourceId: "synthetic-map", sourceVersionHash: "synthetic-v1", includeAudio: true, cacheSourceEntries: true });
assert.equal(isContentImportJobSnapshot(authored.job), true);
assert.equal(isPersistenceHandle(authored.handle), true);
assert.equal((/** @type {{charts: unknown[]}} */ (authored.package)).charts.length, 4); // 0.1.1 m5ix.25: VR Boxing chart added
assert.equal((await service.listPackages()).length, 1);
const loaded = await service.loadPackage(authored.handle);
assert.deepEqual(loaded.package, authored.package);
assert.deepEqual(await service.readAsset(authored.handle, "song.ogg"), new Uint8Array([1, 2, 3, 4]));
const exported = await service.exportPackage(authored.handle);
const inspected = await inspectAuthoredPackageExport(exported.bytes);
assert.equal(inspected.packageId, authored.handle.packageId);
assert.equal(inspected.assets.length, 1);
assert.equal(await service.deletePackage(authored.handle), true);
assert.equal((await service.listPackages()).length, 0);
assert.ok(snapshots.some((snapshot) => snapshot.state === "converting"));
assert.ok(snapshots.some((snapshot) => snapshot.state === "persisting"));
assert.equal(snapshots.some((entry)=>containsBinary(entry)),false,"public snapshots must never contain raw source or media bytes");assert.equal(containsBinary(authored.handle),false,"persistence handles must remain metadata-only");
service.destroy();

const deferred = createDeferred();
const slowWorker = {
  kind: "worker",
  async convert(_request, runtime = {}) { await deferred.promise; if (runtime.signal?.aborted) throw codedError("operation_aborted"); return first; },
  destroy() { deferred.resolve(); }
};
const cancellation = createAeroWebContentAuthoringService({ worker: slowWorker, persistence: createMemoryPersistenceAdapter() });
const pending = cancellation.convertAndPersist({ source }, { difficulty: "Hard", sourceId: "cancel", sourceVersionHash: "v1", includeAudio: false });
assert.equal(cancellation.cancel(), true);
deferred.resolve();
await assert.rejects(pending);
assert.equal((await cancellation.listPackages()).length, 0, "cancelled work must never persist a partial package");
cancellation.destroy();

for (const format of /** @type {const} */ (["v2", "v3", "v4"])) {
  const malformedPersistence = createMemoryPersistenceAdapter();
  const malformedService = createAeroWebContentAuthoringService({ persistence: malformedPersistence });
  await assert.rejects(
    () => malformedService.convertAndPersist({ source: malformedSourceBundle(format) }, { difficulty: "Hard", sourceId: `malformed-${format}`, sourceVersionHash: "invalid-container", includeAudio: false }),
    (error) => error instanceof Error && /** @type {Error & {code?: string}} */ (error).code === "obstacle_container_invalid",
    `${format} malformed obstacle container must reject through the service`
  );
  assert.equal(malformedService.getSnapshot().state, "failed");
  assert.equal(malformedService.getSnapshot().errorCode, "obstacle_container_invalid");
  assert.deepEqual(await malformedService.listPackages(), [], `${format} malformed source must create no memory package commit`);
  assert.deepEqual(await malformedService.listCollections(), [], `${format} malformed source must create no memory collection commit`);
  malformedService.destroy();
}

console.log("Deterministic same-side browser hashes, historical Godot type/lineage reference, persistence, export, cancellation and malformed-source atomicity passed (no new Godot parity claim).");

/** @param {"v2" | "v3" | "v4"} format */
function syntheticDifficulty(format) {
  const notes = golden.sourceSummary.colorNotes;
  // t7sv: v2 fixtures must contain only legitimate `_type:0` START obstacles;
  // `_type:1` terminators are skipped at parse time. The classic `_width:2` →
  // ONE cell remap is exercised here (see the legacy synthetic matrix in
  // validate-flow-obstacles.js for the full 2→1 / 4→2 evidence).
  if (format === "v2") return { _version: "2.6.0", _notes: [...notes.map((note) => ({ _time: note.start, _lineIndex: note.cell % 4, _lineLayer: Math.floor(note.cell / 4), _type: note.hand === "left" ? 0 : 1, _cutDirection: note.direction })),{_time:7,_lineIndex:3,_lineLayer:1,_type:3,_cutDirection:8}], _obstacles: [{ _time: 6, _duration: 1, _lineIndex: 0, _type: 0, _width: 2 }],_sliders:[{_headTime:1,_tailTime:2,_headLineIndex:0,_headLineLayer:2,_tailLineIndex:1,_tailLineLayer:1,_colorType:0,_headCutDirection:1,_tailCutDirection:0,_headControlPointLengthMultiplier:1.2,_tailControlPointLengthMultiplier:0.8,_sliderMidAnchorMode:1}] };
  if (format === "v3") return { version: "3.3.0", colorNotes: notes.map((note) => ({ b: note.start, x: note.cell % 4, y: Math.floor(note.cell / 4), c: note.hand === "left" ? 0 : 1, d: note.direction })), bombNotes: [{b:7,x:3,y:1}], obstacles: [{ b: 6, d: 1, x: 0, y: 0, w: 1, h: 3 }], sliders: [{b:1,tb:2,x:0,y:2,tx:1,ty:1,c:0,d:1,tc:0,mu:1.2,tmu:0.8,m:1}], burstSliders: [{b:3,tb:3.5,x:2,y:0,tx:3,ty:1,c:0,d:2,sc:3,s:0.5}] };
  return { version: "4.0.0", colorNotesData: notes.map((note) => ({ x: note.cell % 4, y: Math.floor(note.cell / 4), c: note.hand === "left" ? 0 : 1, d: note.direction })), colorNotes: notes.map((note, i) => ({ b: note.start, i })), bombNotesData: [{x:3,y:1}], bombNotes: [{b:7,i:0}], obstaclesData: [{ d: 1, x: 0, y: 0, w: 1, h: 3 }], obstacles: [{ b: 6, i: 0 }], arcsData: [{m:1.2,tm:0.8,a:1}], arcs: [{hb:1,tb:2,hi:0,ti:1,ai:0}], chainsData: [{tx:3,ty:1,c:3,s:0.5}], chains: [{hb:3,tb:3.5,i:2,ci:0}] };
}

/** @param {"v2" | "v3" | "v4"} format */
function malformedSourceBundle(format) {
  const field = format === "v2" ? "_obstacles" : "obstacles";
  const document = { [field]: { malformed: true }, ...(format === "v4" ? { obstaclesData: [] } : {}) };
  return sourceBundleForDocument(format, document);
}

/** @param {"v2" | "v3" | "v4"} format */
function syntheticSourceBundle(format) { return sourceBundleForDocument(format, syntheticDifficulty(format)); }

/** @param {"v2" | "v3" | "v4"} format @param {Record<string, unknown>} document */
function sourceBundleForDocument(format, document) {
  const path = "Hard.dat"; const info = new TextEncoder().encode("{}"); const map = new TextEncoder().encode(JSON.stringify(document)); const audio = new Uint8Array([1, 2, 3, 4]); const entries = new Map([["info.dat", info], [path.toLowerCase(), map], ["song.ogg", audio]]);
  return Object.freeze({
    manifest: Object.freeze({ schemaId: "aerobeat.beatsaver-source-manifest.v2", infoFormatMajor: format==="v4"?4:2, infoFormat:format==="v4"?"v4":"v2",infoVersion:format==="v4"?"4.0.0":"2.1.0", infoPath: "Info.dat",hashInputPaths:Object.freeze([path]), songName: "Synthetic Golden",songSubName:"", songAuthorName: "AeroBeat", levelAuthorName: "AeroBeat", audioPath: "song.ogg",coverPath:"", bpm: 120,previewStartSeconds:0,previewDurationSeconds:0, difficulties: Object.freeze([{ characteristic: "Standard", difficulty: "Hard",difficultyRank:5, path,beatMapFormatMajor:Number(format.slice(1)),beatMapFormat:format,beatMapVersion:format==="v2"?"2.6.0":format==="v3"?"3.3.0":"4.0.0",notePalette:null,noteJumpMovementSpeed:10,noteJumpStartBeatOffset:0 }]), entries: Object.freeze([]),archiveBytes:0,expandedBytes:0 }),
    listEntryPaths() { return Object.freeze(["Info.dat", path, "song.ogg"]); },
    readEntry(entryPath) { const bytes = entries.get(entryPath.toLowerCase()); if (!bytes) throw new Error("missing entry"); return Uint8Array.from(bytes); }
  });
}

function createDeferred() { let resolve = () => undefined; const promise = new Promise((done) => { resolve = () => done(undefined); }); return { promise, resolve }; }
/** @param {string} code */
function codedError(code) { const error = new Error(code); Object.assign(error, { code }); return error; }
/** @param {unknown} value @param {Set<object>} [seen] */
function containsBinary(value,seen=new Set()){if(value instanceof Uint8Array||value instanceof ArrayBuffer||typeof Blob!=="undefined"&&value instanceof Blob||typeof File!=="undefined"&&value instanceof File)return true;if(!value||typeof value!=="object"||seen.has(value))return false;seen.add(value);for(const key of Reflect.ownKeys(value)){const descriptor=Object.getOwnPropertyDescriptor(value,key);if(descriptor&&"value" in descriptor&&containsBinary(descriptor.value,seen))return true;}return false;}
