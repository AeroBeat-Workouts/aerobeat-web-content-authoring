// @ts-check

import assert from "node:assert/strict";
import { indexedDB } from "fake-indexeddb";
import {
  canonicalJson,
  convertDifficulty,
  createAeroWebContentAuthoringService,
  createBrowserAuthoringWorkerAdapter,
  createIndexedDbPersistenceAdapter,
  createMemoryPersistenceAdapter,
  deriveBeatSaberSpawnTiming,
  executeWorkerConversion,
  exportAuthoredPackage,
  inspectAuthoredPackageExport,
  prefixedSha256,
  prepareAllStandardSourceMaterials,
  prepareSourceMaterial,
  semanticParityHash,
  validateAuthoredPackage,
  workerCrashMessage,
  workerFailureCode,
  workerFailureMessage
} from "../src/index.js";
// Resolve sibling runtime at execution time while contracts and runtime types converge independently.
const { validateRuntimePackage } = await import(String(new URL("../../aerobeat-web-content/src/index.js", import.meta.url)));

const encoder = new TextEncoder();
class FakeWorker { constructor(){this.onmessage=null;this.onerror=null;this.terminated=false;} postMessage(){} terminate(){this.terminated=true;} emit(data){this.onmessage?.({data});} }
const empty = { colorNotes: [], bombNotes: [], obstacles: [], sliders: [], burstSliders: [] };
const auditHash=`sha256:${"0".repeat(64)}`;
/** @type {Parameters<typeof convertDifficulty>[1]} */
const conversionOptions = { difficulty: "Hard", songToken: "audit", songName: "Audit", bpm: 120,noteJumpMovementSpeed:10,noteJumpStartBeatOffset:1,spawnTiming:deriveBeatSaberSpawnTiming(120,10,1), sourceProvider: "synthetic", sourceId: "audit", sourceVersionHash: "v1",sourceInfoFormat:/** @type {const} */("v2"),sourceInfoVersion:"2.1.0",sourceInfoHash:auditHash, sourceDifficultyPath: "hard.dat",sourceBeatmapFormat:/** @type {const} */("v3"), sourceBeatmapVersion: "3.3.0",sourceDifficultyHash:auditHash,notePalette:null };

// Final Godot safety fixes: no zero-time reach allowance and full inclusive guard reservations.
const unreachable = await convertDifficulty({ ...empty, colorNotes: [{ start: 0, cell: 0, hand: "left", direction: 2, sourceIndex: 0 }] }, conversionOptions);
// 0.0.89 (Derrick): subcell reachability was REMOVED, so a zero-time punch is no
// longer rejected as unreachable - it simply authors on its target cell. This
// security assertion covered the retired reach allowance; the guarantee it
// protected (no free subcell from a zero time budget) no longer applies.
assert.ok(Array.isArray(unreachable.charts), "zero-time punch still converts after reachability removal");
// 0.1.1 m5ix.23: the +180 ms guard reservation was retired with the 360 ms optimizer. The
// replacement safety floor is inclusive: two consecutive Boxing events exactly 250 ms apart
// are both kept, 249 ms apart the later one drops as event_min_gap. Hands alternate so the
// 400 ms same-hand floor is never the cause (bpm 120: 0.5 beat = 250 ms, 0.498 beat = 249 ms).
const eventFloor = await convertDifficulty({ ...empty, colorNotes: [
  { start: 1, cell: 5, hand: "left", direction: 8, sourceIndex: 0 }, { start: 1.5, cell: 6, hand: "right", direction: 8, sourceIndex: 1 },
  { start: 2, cell: 5, hand: "left", direction: 8, sourceIndex: 2 }, { start: 2.498, cell: 6, hand: "right", direction: 8, sourceIndex: 3 }
] }, conversionOptions);
// 0.1.1 m5ix.25: VR Boxing chart added. The two webcam charts keep the 250 ms floor; the VR chart's
// floor is 200 ms, so it keeps the 249 ms event and is checked against its own boundary below.
assert.equal(eventFloor.traces.length, 3, "all three collider rulesets traced");
/** @param {{traces: readonly Record<string, unknown>[]}} result */
const webcamTraces = (result) => result.traces.filter((trace) => trace.rulesetId !== "boxing_collider_vr_v1");
/** @param {{charts: readonly Record<string, unknown>[]}} result */
const webcamCharts = (result) => result.charts.filter((chart) => chart.mode === "boxing" && /** @type {Record<string, unknown>} */ (chart.prototype).rulesetId !== "boxing_collider_vr_v1");
for (const trace of webcamTraces(eventFloor)) {
  for (const id of ["note-000", "note-001", "note-002"]) assert.ok(traceEvents(trace).some((event) => eventHasSource(event, id) && event.action === "emit" && event.kind === "punch"), `exact 250ms event boundary must keep ${id}`);
  assert.ok(traceEvents(trace).some((event) => eventHasSource(event, "note-003") && event.action === "drop" && event.reason === "event_min_gap"), "249ms after an emitted event must drop as event_min_gap");
  assert.ok(!traceEvents(trace).some((event) => eventHasSource(event, "note-003") && event.action === "emit"), "an event inside the 250ms floor must never be emitted");
}
for (const chart of webcamCharts(eventFloor)) assert.equal(chartBeats(chart).length, 3, "boxing chart keeps only the floor-respecting punches");
const vrFloorTrace = /** @type {Record<string, unknown>} */ (eventFloor.traces[2]);
assert.equal(vrFloorTrace.rulesetId, "boxing_collider_vr_v1");
assert.ok(traceEvents(vrFloorTrace).some((event) => eventHasSource(event, "note-003") && event.action === "emit"), "the VR chart keeps an event 249ms after the previous one (200ms floor)");
const vrFloor = await convertDifficulty({ ...empty, colorNotes: [
  { start: 1, cell: 5, hand: "left", direction: 8, sourceIndex: 0 }, { start: 1.4, cell: 6, hand: "right", direction: 8, sourceIndex: 1 },
  { start: 2, cell: 5, hand: "left", direction: 8, sourceIndex: 2 }, { start: 2.398, cell: 6, hand: "right", direction: 8, sourceIndex: 3 }
] }, conversionOptions);
const vrTrace = /** @type {Record<string, unknown>} */ (vrFloor.traces[2]);
for (const id of ["note-000", "note-001", "note-002"]) assert.ok(traceEvents(vrTrace).some((event) => eventHasSource(event, id) && event.action === "emit" && event.kind === "punch"), `exact 200ms VR event boundary must keep ${id}`);
assert.ok(traceEvents(vrTrace).some((event) => eventHasSource(event, "note-003") && event.action === "drop" && event.reason === "event_min_gap"), "199ms after an emitted VR event must drop as event_min_gap");
// Guard-adjacent boundary: guards obey the same inclusive floor in both directions. Eight
// alternating straight punches 250 ms apart clear the 12% guard-share cap; the guard source is a
// single up-left (4) note on the middle row (cell 5) not preceded by an uppercut.
const guardLead = Array.from({ length: 8 }, (_, index) => ({ start: 1 + index * 0.5, cell: index % 2 ? 6 : 5, hand: index % 2 ? "right" : "left", direction: 8, sourceIndex: index }));
const guardNote = { start: 5, cell: 5, hand: "left", direction: 4, sourceIndex: 8 };
const guardKept = await convertDifficulty({ ...empty, colorNotes: [...guardLead, guardNote, { start: 5.5, cell: 6, hand: "right", direction: 8, sourceIndex: 9 }] }, conversionOptions);
const guardClipped = await convertDifficulty({ ...empty, colorNotes: [...guardLead, guardNote, { start: 5.498, cell: 6, hand: "right", direction: 8, sourceIndex: 9 }] }, conversionOptions);
const guardEarly = await convertDifficulty({ ...empty, colorNotes: [...guardLead, { ...guardNote, start: 4.998 }] }, conversionOptions);
for (const trace of webcamTraces(guardKept)) {
  assert.ok(traceEvents(trace).some((event) => eventHasSource(event, "note-008") && event.action === "emit" && event.kind === "guard"), "guard exactly 250ms after a punch must be kept");
  assert.ok(traceEvents(trace).some((event) => eventHasSource(event, "note-009") && event.action === "emit" && event.kind === "punch"), "punch exactly 250ms after a guard must be kept");
}
for (const trace of webcamTraces(guardClipped)) {
  assert.ok(traceEvents(trace).some((event) => eventHasSource(event, "note-008") && event.action === "emit" && event.kind === "guard"), "guard boundary fixture must still emit its guard");
  assert.ok(traceEvents(trace).some((event) => eventHasSource(event, "note-009") && event.action === "drop" && event.reason === "event_min_gap"), "punch 249ms after a guard must drop as event_min_gap");
}
for (const trace of webcamTraces(guardEarly)) assert.ok(traceEvents(trace).some((event) => eventHasSource(event, "note-008") && event.action === "drop" && event.reason === "event_min_gap"), "guard 249ms after a punch must drop as event_min_gap");
for (const result of [eventFloor, vrFloor, guardKept, guardClipped, guardEarly]) for (const chart of result.charts.filter((chart) => chart.mode === "boxing")) {
  const floorMs = /** @type {Record<string, unknown>} */ (chart.prototype).rulesetId === "boxing_collider_vr_v1" ? 200 : 250;
  const starts = chartBeats(chart).filter((beat) => beat.type !== "obstacle_checkpoint").map((beat) => Number(beat.start) * 500);
  assert.ok(starts.every((ms, index) => index === 0 || ms - starts[index - 1] + 0.0001 >= floorMs), `no two consecutive emitted Boxing events may be closer than ${floorMs}ms`);
}

// 0.1.1 m5ix.23: both-hand groups now merge into one punch, so the guard comes from a single
// up-left note authored on the opposite (right-hand) side, after the same eight-punch lead.
const crossed = await convertDifficulty({ ...empty, colorNotes: [...guardLead, { start: 5, cell: 6, hand: "left", direction: 4, sourceIndex: 8 }] }, { ...conversionOptions, modifiers: ["no_squats", "no_squats"] });
assert.ok(crossed.charts.filter((chart) => chart.mode === "boxing").every((chart) => chartBeats(chart).some((beat) => beat.type === "guard")), "crossed-source fixture must author a guard to tamper with");
for (const chart of crossed.charts.filter((chart) => chart.mode === "boxing")) assert.deepEqual((/** @type {Record<string, unknown>} */ (chart.prototype)).modifiers, ["no_squats"]);
const tamperedModifiers = structuredClone(crossed.package); tamperedModifiers.charts[0].prototype.modifiers = ["crossed_guard", "no_squats"];
assert.ok((await validateAuthoredPackage(tamperedModifiers)).issues.some((issue) => issue.code === "prototype_modifiers_invalid"), "retired modifier cannot enter a chart even with a valid hash");
// These attacker-authored charts carry no retired flag: only the target columns are wrong.
for (const [label, leftCell, rightCell] of [["left on right", 10, 10], ["right on left", 9, 9]]) {
  const tampered = structuredClone(crossed.package);
  const beat = tampered.charts[0].beats.find((entry) => entry.type === "guard");
  beat.guardTarget.leftCell = leftCell; beat.guardTarget.rightCell = rightCell;
  beat.guardTarget.spacing = 0;
  tampered.charts[0].prototype.contentHash = await prefixedSha256(canonicalJson({ beats: tampered.charts[0].beats, sourceHash: tampered.charts[0].prototype.sourceHash, rulesetId: "boxing_collider_v1" }));
  (/** @type {{boxing:{contentHash:string}[]}} */ (tampered.conversionTrace)).boxing[0].contentHash = tampered.charts[0].prototype.contentHash;
  const signedHash = await prefixedSha256(canonicalJson(tampered));
  assert.ok((await validateAuthoredPackage(tampered)).issues.some((issue) => issue.code === "guard_target_invalid"), `${label}: authoring must reject even a correctly rehashed chart`);
  await assert.rejects(() => validateRuntimePackage(tampered, { declaredPackageHash: signedHash }), hasCode("crossed_guard_reimport_required"), `${label}: content already rejects these signed wrong-side targets`);
}
const signedLegacyCross = structuredClone(crossed.package);
const legacyGuard = signedLegacyCross.charts[0].beats.find((beat) => beat.type === "guard");
legacyGuard.guardTarget.crossed = true; legacyGuard.modifier = "crossed_guard";
const formerLeft = legacyGuard.guardTarget.leftCell; legacyGuard.guardTarget.leftCell = legacyGuard.guardTarget.rightCell; legacyGuard.guardTarget.rightCell = formerLeft;
signedLegacyCross.charts[0].prototype.modifiers = ["crossed_guard", "no_squats"];
/** @type {{boxing:{events:Record<string,unknown>[]}[]}} */ (signedLegacyCross.conversionTrace).boxing[0].events.find((event) => event.kind === "guard").crossed = true;
signedLegacyCross.charts[0].prototype.contentHash = await prefixedSha256(canonicalJson({ beats: signedLegacyCross.charts[0].beats, sourceHash: signedLegacyCross.charts[0].prototype.sourceHash, rulesetId: "boxing_collider_v1" }));
(/** @type {{boxing:{contentHash:string}[]}} */ (signedLegacyCross.conversionTrace)).boxing[0].contentHash = signedLegacyCross.charts[0].prototype.contentHash;
const signedLegacyHash = await prefixedSha256(canonicalJson(signedLegacyCross));
assert.ok((await validateAuthoredPackage(signedLegacyCross)).issues.some((issue) => issue.code === "crossed_guard_reimport_required"), "correctly rehashed old crossings require reimport");
await assert.rejects(() => validateRuntimePackage(signedLegacyCross, { declaredPackageHash: signedLegacyHash }), hasCode("crossed_guard_reimport_required"), "the current sibling runtime refuses signed historical crossings");
const signedStore = createMemoryPersistenceAdapter();
await signedStore.put(stored("signed-old-cross", signedLegacyCross, signedLegacyHash, []));
assert.equal((await signedStore.list()).length, 1, "historical signed bytes remain listable");
await assert.rejects(() => signedStore.get("signed-old-cross"), hasCode("crossed_guard_reimport_required"));
const signedExportRecord = await signedStore.getForExport("signed-old-cross");
assert.deepEqual(signedExportRecord.package, signedLegacyCross, "management export preserves old bytes instead of rewriting guard evidence");
const signedExport = await exportAuthoredPackage({ package: signedExportRecord.package, packageHash: signedExportRecord.packageHash, assets: [] });
assert.equal((await inspectAuthoredPackageExport(signedExport.bytes)).packageHash, signedLegacyHash, "management export retains signed historical package identity");
signedStore.destroy();
let chartGetterCalls=0;const accessorPackage=structuredClone(crossed.package);Object.defineProperty(accessorPackage.charts,"0",{enumerable:true,get(){chartGetterCalls+=1;return crossed.package.charts[0];}});assert.equal((await validateAuthoredPackage(accessorPackage)).valid,false);assert.equal(chartGetterCalls,0,"package array accessors must not execute");

// Source capability: normalized uniqueness, strict own data properties, bounds, copies and external integrity.
const bytes = encoder.encode(JSON.stringify({ version: "3.3.0", colorNotes: [], bombNotes: [], obstacles: [], sliders: [], burstSliders: [] }));
const audio = new Uint8Array([1, 2, 3]);
const difficultyHash = await prefixedSha256(bytes); const audioHash = await prefixedSha256(audio);
const source = sourceBundle(bytes, audio);
const material = await prepareSourceMaterial(source, { difficulty: "Hard", expectedDifficultyContentHashes: { "HARD.DAT": difficultyHash }, expectedAudioContentHash: audioHash });
bytes[0] ^= 255; audio[0] ^= 255;
assert.notEqual(material.difficultyBytes[0], bytes[0], "selected bytes must be copied out of source capability");
await assert.rejects(() => prepareSourceMaterial(sourceBundle(encoder.encode("{}"), new Uint8Array([1])), { difficulty: "Hard", expectedDifficultyContentHashes: { "hard.dat": difficultyHash } }), hasCode("difficulty_hash_mismatch"));
await assert.rejects(() => prepareSourceMaterial(sourceBundle(encoder.encode("{}"), new Uint8Array([1])), { difficulty: "Hard", expectedAudioContentHash: audioHash }), hasCode("audio_hash_mismatch"));
await assert.rejects(() => prepareSourceMaterial(sourceBundle(encoder.encode("{}"), new Uint8Array([1])), { difficulty: "Hard", expectedAudioContentHash: "" }), hasCode("source_hash_invalid"));
await assert.rejects(() => prepareSourceMaterial(sourceBundle(encoder.encode("{}"), new Uint8Array(), ["Hard.dat", "hard.DAT", "song.ogg"]), { difficulty: "Hard" }), hasCode("source_paths_duplicate"));
await assert.rejects(() => prepareSourceMaterial(sourceBundle(new Uint8Array(8), new Uint8Array(), undefined), { difficulty: "Hard", limits: { difficultyBytes: 4 } }), hasCode("source_entry_too_large"));
let accessorCalls = 0; const accessorSource = {}; Object.defineProperty(accessorSource, "manifest", { enumerable: true, get() { accessorCalls += 1; return {}; } });
await assert.rejects(() => prepareSourceMaterial(accessorSource, { difficulty: "Hard" }), hasCode("source_bundle_invalid")); assert.equal(accessorCalls, 0);
await assert.rejects(() => prepareSourceMaterial(Object.create({ manifest: {} }), { difficulty: "Hard" }), hasCode("source_invalid"));
let pathGetterCalls=0;const getterPaths=["Info.dat","Hard.dat","song.ogg"];Object.defineProperty(getterPaths,"1",{enumerable:true,get(){pathGetterCalls+=1;return"Hard.dat";}});
await assert.rejects(() => prepareSourceMaterial(sourceBundle(encoder.encode("{}"),new Uint8Array(),getterPaths),{difficulty:"Hard"}),hasCode("source_paths_invalid"));assert.equal(pathGetterCalls,0,"path array accessors must not execute");
await assert.rejects(() => prepareSourceMaterial(sourceBundle(encoder.encode("{}"),new Uint8Array()),/** @type {never} */({difficulty:"Hard",limits:{entryCount:2}})),hasCode("source_paths_invalid"));
let coercionCalls=0;await assert.rejects(() => prepareSourceMaterial(source,/** @type {never} */({difficulty:{toString(){coercionCalls+=1;return"Hard";}}})),hasCode("difficulty_invalid"));assert.equal(coercionCalls,0,"option coercion hooks must not execute");
let difficultyGetterCalls=0;const maliciousDifficulty={};Object.defineProperty(maliciousDifficulty,"characteristic",{enumerable:true,get(){difficultyGetterCalls+=1;return"Standard";}});const secureBatchSource={...source,manifest:{...source.manifest,difficulties:[maliciousDifficulty,...source.manifest.difficulties]}};await assert.rejects(()=>prepareAllStandardSourceMaterials(secureBatchSource,{}),hasCode("source_manifest_invalid"));assert.equal(difficultyGetterCalls,0,"batch manifest accessors must not execute");
let legacyWorkerCalls=0;const legacyWorker={kind:"inline",async convert(){legacyWorkerCalls+=1;throw new Error("legacy source reached Worker");},destroy(){}};const currentV2Source=sourceBundle(encoder.encode("{}"),new Uint8Array([1])),legacyV1Source={...currentV2Source,manifest:{schemaId:"aerobeat.beatsaver-source-manifest.v1",sourceFormatMajor:3,infoPath:"Info.dat",songName:"Legacy",songAuthorName:"",levelAuthorName:"",audioPath:"song.ogg",bpm:120,difficulties:[{characteristic:"Standard",difficulty:"Hard",path:"Hard.dat"}],entries:[]}};let legacyReads=0;const guardedLegacySource={...legacyV1Source,readEntry(path){legacyReads+=1;return legacyV1Source.readEntry(path);}};const legacyService=createAeroWebContentAuthoringService({worker:legacyWorker});await assert.rejects(()=>legacyService.convertAndPersist(guardedLegacySource,{difficulty:"Hard"}),hasCode("source_manifest_invalid"));assert.equal(legacyReads,0,"v1 source rejection must occur before reads");assert.equal(legacyWorkerCalls,0,"v1 source rejection must occur before Worker dispatch");assert.equal((await legacyService.listPackages()).length,0,"v1 source rejection must not persist output");legacyService.destroy();
const snapshotService=createAeroWebContentAuthoringService();await assert.rejects(()=>snapshotService.convertAndPersist(source,/** @type {never} */({difficulty:"Hard",sourceId:new Uint8Array([1])})),hasCode("request_invalid"));assert.equal(snapshotService.getSnapshot().state,"queued");assert.equal(JSON.stringify(snapshotService.getSnapshot()).includes("Uint8Array"),false);snapshotService.destroy();
const maliciousWorker={kind:"inline",async convert(workerValue,runtime){const result=/** @type {{package:Record<string,unknown>,packageHash:string}} */(structuredClone(await executeWorkerConversion(workerValue,runtime)));const resultSource=/** @type {Record<string,unknown>} */(result.package.source);resultSource.sourceId="substituted";result.packageHash=await prefixedSha256(canonicalJson(result.package));return result;},destroy(){}};const boundSource=sourceBundle(encoder.encode(JSON.stringify({version:"3.3.0",colorNotes:[],bombNotes:[],obstacles:[],sliders:[],burstSliders:[]})),new Uint8Array([1,2,3]));const boundService=createAeroWebContentAuthoringService({worker:maliciousWorker});await assert.rejects(()=>boundService.convertAndPersist(boundSource,{difficulty:"Hard",sourceId:"audit",sourceVersionHash:"v1",sourceProvider:"local",includeAudio:true}),hasCode("worker_result_invalid"));assert.equal((await boundService.listPackages()).length,0,"source-substituted Worker results must not persist");boundService.destroy();
const predecessorWorker={kind:"inline",async convert(workerValue,runtime){const result=/** @type {Record<string,unknown>} */(structuredClone(await executeWorkerConversion(workerValue,runtime))),pkg=/** @type {Record<string,unknown>} */(result.package),flow=/** @type {Record<string,unknown>[]} */(pkg.charts).find((chart)=>chart.mode==="flow"),trace=/** @type {Record<string,unknown>[]} */(/** @type {Record<string,unknown>} */(pkg.conversionTrace).flow)[0];pkg.schemaId="aerobeat.song-package.v5";pkg.schemaVersion=5;pkg.packageVersion="5.0.0";flow.schemaId="aerobeat.chart.flow.v4";flow.schemaVersion=4;delete flow.rulesetVariants;delete trace.rulesetVariants;flow.contentHash=await prefixedSha256(canonicalJson({beats:flow.beats,rulesetId:flow.rulesetId,notePalette:flow.notePalette}));trace.contentHash=flow.contentHash;result.packageHash=await prefixedSha256(canonicalJson(pkg));result.semanticParityHash=await semanticParityHash(pkg);return result;},destroy(){}};const predecessorService=createAeroWebContentAuthoringService({worker:predecessorWorker});await assert.rejects(()=>predecessorService.convertAndPersist(boundSource,{difficulty:"Hard",sourceId:"audit",sourceVersionHash:"v1",includeAudio:false}),hasCode("worker_result_invalid"),"main must reject a correctly rehashed v5 Worker result rather than silently promote it");assert.deepEqual(await predecessorService.listPackages(),[]);predecessorService.destroy();
const replacementService=createAeroWebContentAuthoringService();const replaced=replacementService.convertAndPersist(boundSource,{difficulty:"Hard",sourceId:"old",sourceVersionHash:"v1",includeAudio:false});const replacedAssertion=assert.rejects(()=>replaced,hasCode("operation_aborted"));const replacement=await replacementService.convertAndPersist(boundSource,{difficulty:"Hard",sourceId:"new",sourceVersionHash:"v1",includeAudio:false});await replacedAssertion;const replacementSource=/** @type {Record<string,unknown>} */(replacement.package.source);assert.equal(replacementSource.sourceId,"new");assert.equal((await replacementService.listPackages()).length,1,"replacement must leave only current durable output");replacementService.destroy();

// Worker exactness, message/job binding, observer isolation and destroy settlement.
const requestBytes = encoder.encode(JSON.stringify({ version: "3.3.0", colorNotes: [], bombNotes: [], obstacles: [], sliders: [], burstSliders: [] }));
const request = await workerRequest(requestBytes);
await assert.rejects(() => executeWorkerConversion({ ...request, unknown: true }), hasCode("worker_request_invalid"));
const v1Manifest={schemaId:"aerobeat.authoring-source.v1",sourceFormatMajor:3,infoPath:request.manifest.infoPath,songName:request.manifest.songName,songAuthorName:request.manifest.songAuthorName,levelAuthorName:request.manifest.levelAuthorName,bpm:request.manifest.bpm,audioPath:request.manifest.audioPath,audioContentHash:request.manifest.audioContentHash,selectedDifficulty:{difficulty:"Hard",path:"hard.dat",contentHash:request.manifest.selectedDifficulty.contentHash},sourceProvider:"synthetic",sourceId:"audit",sourceVersionHash:"v1"};
await assert.rejects(()=>executeWorkerConversion({...request,manifest:v1Manifest}),hasCode("worker_request_invalid"),"v2 envelope plus v1 manifest must reject");
await assert.rejects(()=>executeWorkerConversion({...request,version:1}),hasCode("worker_request_invalid"),"v1 envelope plus v2 manifest must reject");
await assert.rejects(()=>executeWorkerConversion({...request,manifest:{...request.manifest,sourceFormatMajor:3}}),hasCode("worker_request_invalid"),"stale sourceFormatMajor must reject instead of aliasing split format fields");
const nullBeatmapVersion=structuredClone(request);nullBeatmapVersion.manifest.selectedDifficulty.beatMapVersion=null;nullBeatmapVersion.options.sourceBeatmapVersion=null;await executeWorkerConversion(nullBeatmapVersion);
let formatCoercions=0;const hostileFormat={toString(){formatCoercions+=1;return"v3";}};await assert.rejects(()=>executeWorkerConversion({...request,manifest:{...request.manifest,selectedDifficulty:{...request.manifest.selectedDifficulty,beatMapFormat:hostileFormat}}}),hasCode("worker_request_invalid"));await assert.rejects(()=>executeWorkerConversion({...request,manifest:{...request.manifest,infoFormat:hostileFormat}}),hasCode("worker_request_invalid"));assert.equal(formatCoercions,0,"Worker format validation must never execute attacker-controlled coercion hooks");
let modifierGetterCalls=0;const accessorModifiers=[];Object.defineProperty(accessorModifiers,"0",{enumerable:true,get(){modifierGetterCalls+=1;return"no_squats";}});Object.defineProperty(accessorModifiers,"length",{value:1});
await assert.rejects(()=>executeWorkerConversion({...request,options:{...request.options,modifiers:accessorModifiers}}),hasCode("worker_request_invalid"));assert.equal(modifierGetterCalls,0,"Worker option accessors must not execute");
await executeWorkerConversion(request, { onProgress() { throw new Error("listener"); } });
const fakeOne = new FakeWorker(); const adapterOne = createBrowserAuthoringWorkerAdapter({ workerFactory: () => /** @type {Worker} */ (/** @type {unknown} */ (fakeOne)) });
const badMessage = adapterOne.convert(request); fakeOne.emit({ schema: "aerobeat/authoring_worker_message", version: 2, kind: "result", jobId: "wrong", result: {} });
await assert.rejects(() => badMessage, hasCode("worker_protocol_invalid"));
const honestResult=await executeWorkerConversion(request);
const fakeMixedResult=new FakeWorker(),adapterMixedResult=createBrowserAuthoringWorkerAdapter({workerFactory:()=>/** @type {Worker} */(/** @type {unknown} */(fakeMixedResult))});const mixedResultJob=adapterMixedResult.convert(request);fakeMixedResult.emit({schema:"aerobeat/authoring_worker_message",version:2,kind:"result",jobId:request.jobId,result:{...honestResult,version:1}});await assert.rejects(()=>mixedResultJob,hasCode("worker_protocol_invalid"),"v2 message plus v1 result must reject");
const fakeMixedMessage=new FakeWorker(),adapterMixedMessage=createBrowserAuthoringWorkerAdapter({workerFactory:()=>/** @type {Worker} */(/** @type {unknown} */(fakeMixedMessage))});const mixedMessageJob=adapterMixedMessage.convert(request);fakeMixedMessage.emit({schema:"aerobeat/authoring_worker_message",version:1,kind:"result",jobId:request.jobId,result:honestResult});await assert.rejects(()=>mixedMessageJob,hasCode("worker_protocol_invalid"),"v1 message plus v2 result must reject");
const fakeTwo = new FakeWorker(); const adapterTwo = createBrowserAuthoringWorkerAdapter({ workerFactory: () => /** @type {Worker} */ (/** @type {unknown} */ (fakeTwo)) });
const destroyedJob = adapterTwo.convert(request); adapterTwo.destroy(); await assert.rejects(() => destroyedJob, hasCode("worker_destroyed")); assert.equal(fakeTwo.terminated, true);
const fakeThree = new FakeWorker(); const adapterThree = createBrowserAuthoringWorkerAdapter({ workerFactory: () => /** @type {Worker} */ (/** @type {unknown} */ (fakeThree)) });
const controller = new AbortController(); const cancelledJob = adapterThree.convert(request, { signal: controller.signal }); controller.abort(); await assert.rejects(() => cancelledJob, hasCode("operation_aborted"));

// 0.0.149 (Derrick): a BeatSaver import failed with the opaque "Worker conversion failed" text,
// and only worked after every song was deleted. A device that drops the conversion worker must
// not lose the import, and a crash must name itself instead of hiding behind a generic string.
class CrashOnceWorker extends FakeWorker {
  constructor() { super(); this.posted = 0; }
  postMessage() { this.posted += 1; setImmediate(() => this.onerror?.({ message: "", filename: "https://example.test/assets/conversion-worker.js", lineno: 12, colno: 4 })); }
}
const crashSequence = [];
const retryAdapter = createBrowserAuthoringWorkerAdapter({
  workerFactory: () => /** @type {Worker} */ (/** @type {unknown} */ ((() => {
    const worker = new FakeWorker();
    worker.postMessage = () => { setImmediate(() => worker.onmessage?.({ data: honestResultPosted })); };
    crashSequence.push(worker);
    return worker;
  })()))
});
const honesty = await executeWorkerConversion(request);
const honestResultPosted = { schema: "aerobeat/authoring_worker_message", version: 2, kind: "result", jobId: request.jobId, result: honesty };
const firstWorkerCrashes = [];
const retryFactory = createBrowserAuthoringWorkerAdapter({
  workerFactory: () => {
    const worker = new FakeWorker();
    const index = firstWorkerCrashes.push(worker) - 1;
    worker.postMessage = () => {
      if (index === 0) setImmediate(() => worker.onerror?.({ message: "", filename: "https://example.test/assets/conversion-worker.js", lineno: 12, colno: 4 }));
      else setImmediate(() => worker.onmessage?.({ data: honestResultPosted }));
    };
    return /** @type {Worker} */ (/** @type {unknown} */ (worker));
  }
});
const recovered = await retryFactory.convert(request);
assert.equal(recovered.packageHash, honesty.packageHash, "a worker crash must retry once and still import the song");
assert.equal(firstWorkerCrashes.length, 2, "the crashed worker must be replaced exactly once");
assert.equal(firstWorkerCrashes[0].terminated, true, "the crashed worker must be terminated before the retry");
const alwaysCrazy = [];
const doomedFactory = createBrowserAuthoringWorkerAdapter({
  workerFactory: () => {
    const worker = new FakeWorker();
    alwaysCrazy.push(worker);
    worker.postMessage = () => setImmediate(() => worker.onerror?.({ message: "", filename: "https://example.test/assets/conversion-worker.js", lineno: 99, colno: 2 }));
    return /** @type {Worker} */ (/** @type {unknown} */ (worker));
  }
});
const doomed = await doomedFactory.convert(request).catch((error) => error);
assert.equal(doomed.code, "worker_failed");
assert.equal(alwaysCrazy.length, 2, "a crash retries once and gives up instead of looping");
assert.match(String(doomed.message), /crashed without an error message.*conversion-worker\.js:99:2/u, "the failure must name the crash site instead of 'Worker conversion failed'");
assert.doesNotMatch(String(doomed.message), /^Worker conversion failed$/u);
const abortingFactory = createBrowserAuthoringWorkerAdapter({
  workerFactory: () => {
    const worker = new FakeWorker();
    worker.postMessage = () => setImmediate(() => worker.onerror?.({ message: "" }));
    return /** @type {Worker} */ (/** @type {unknown} */ (worker));
  }
});
const abortingController = new AbortController();
const abortingJob = abortingFactory.convert(request, { signal: abortingController.signal });
abortingController.abort();
await assert.rejects(() => abortingJob, hasCode("operation_aborted"), "cancelling must win over the retry");
// A DOMException keeps its real text: `message` lives on the prototype, which the old
// own-property read missed and replaced with the generic placeholder.
const quotaFailure = new DOMException("Quota exceeded while writing the converted package", "QuotaExceededError");
assert.equal(workerFailureMessage(quotaFailure), "Quota exceeded while writing the converted package");
assert.equal(workerFailureCode(/** @type {never} */ (/** @type {unknown} */ ({ code: "storage_quota_exceeded" }))), "storage_quota_exceeded");
assert.equal(workerFailureMessage(Object.freeze({})), "Worker conversion failed", "only a value with nothing readable keeps the placeholder");
assert.equal(workerCrashMessage({ message: "" }), "Conversion worker crashed without an error message");
assert.equal(workerCrashMessage({ filename: "worker.js", lineno: 3 }), "Conversion worker crashed without an error message in worker.js:3", "an empty crash message must still name the file and line");
let hostileMessageGetterThrew = false;
const hostileFailure = Object.defineProperty({}, "message", { get() { hostileMessageGetterThrew = true; throw new Error("hostile"); } });
assert.equal(typeof workerFailureMessage(hostileFailure), "string");
assert.equal(hostileMessageGetterThrew, true);

// Persistence: quota, shared ownership, migration and failed structured-clone write is atomic.
const quota = createMemoryPersistenceAdapter({ quotaBytes: 4 });
await assert.rejects(() => quota.put(stored("large", crossed.package, "sha256:" + "0".repeat(64), [{ path: "a", bytes: new Uint8Array(8) }])), hasCode("quota_exceeded"));
const shared = createMemoryPersistenceAdapter(); const firstService = createAeroWebContentAuthoringService({ persistence: shared }); const secondService = createAeroWebContentAuthoringService({ persistence: shared }); firstService.destroy(); assert.equal((await secondService.listPackages()).length, 0); secondService.destroy();
const oldName = `audit-migration-${Date.now()}`; await createVersionOne(oldName);
const migrated = createIndexedDbPersistenceAdapter({ indexedDB, databaseName: oldName }); await assert.rejects(() => migrated.get("old"), hasCode("flow_obstacle_reimport_required"), "legacy packages must be retained but blocked from loading because source obstacle geometry is unavailable"); assert.equal((await migrated.list()).length, 1); migrated.destroy();
const atomicName = `audit-atomic-${Date.now()}`; const atomic = createIndexedDbPersistenceAdapter({ indexedDB, databaseName: atomicName });
const invalidRecord = stored("bad", crossed.package, "sha256:" + "0".repeat(64), []); invalidRecord.package.bad = () => undefined;
await assert.rejects(() => atomic.put(invalidRecord)); assert.equal(await atomic.get("bad"), null, "failed IDB clone must not partially write"); atomic.destroy();
let recordGetterCalls=0;const accessorRecord=stored("getter",crossed.package,"sha256:"+"0".repeat(64),[]);Object.defineProperty(accessorRecord,"package",{enumerable:true,get(){recordGetterCalls+=1;return crossed.package;}});const guardedMemory=createMemoryPersistenceAdapter();await assert.rejects(()=>guardedMemory.put(/** @type {never} */(accessorRecord)),hasCode("storage_record_invalid"));assert.equal(recordGetterCalls,0,"persistence record accessors must not execute");guardedMemory.destroy();

// Export: package integrity, normalized unique paths, contiguous ranges, hashes, trailing data.
const valid = await validateAuthoredPackage(crossed.package); assert.equal(valid.valid, true);
const exportRecord = { package: crossed.package, packageHash: valid.packageHash, assets: [{ path: "media/audio/song.ogg", bytes: new Uint8Array([9, 8, 7]) }] };
const exported = await exportAuthoredPackage(exportRecord); const inspected = await inspectAuthoredPackageExport(exported.bytes); assert.equal(inspected.assets.length, 1);
const ordered=await inspectAuthoredPackageExport((await exportAuthoredPackage({...exportRecord,assets:[{path:"z.bin",bytes:new Uint8Array()},{path:"A.bin",bytes:new Uint8Array()}]})).bytes);assert.deepEqual(ordered.assets.map((entry)=>entry.path),["a.bin","z.bin"],"export asset order must be code-point deterministic");
await assert.rejects(() => exportAuthoredPackage({ ...exportRecord, packageHash: "sha256:" + "0".repeat(64) }), hasCode("export_package_hash_mismatch"));
let exportGetterCalls=0;const accessorExport={packageHash:valid.packageHash,assets:[]};Object.defineProperty(accessorExport,"package",{enumerable:true,get(){exportGetterCalls+=1;return crossed.package;}});await assert.rejects(()=>exportAuthoredPackage(/** @type {never} */(accessorExport)),hasCode("export_record_invalid"));assert.equal(exportGetterCalls,0,"export record accessors must not execute");
await assert.rejects(() => exportAuthoredPackage({ ...exportRecord, assets: [{ path: "A/B", bytes: new Uint8Array() }, { path: "a\\b", bytes: new Uint8Array() }] }), hasCode("export_asset_duplicate"));
const corrupted = Uint8Array.from(exported.bytes); corrupted[corrupted.length - 1] ^= 255; await assert.rejects(() => inspectAuthoredPackageExport(corrupted), hasCode("export_asset_hash_mismatch"));
const trailing = new Uint8Array(exported.bytes.length + 1); trailing.set(exported.bytes); await assert.rejects(() => inspectAuthoredPackageExport(trailing), hasCode("export_asset_table_invalid"));
assert.equal(new TextDecoder().decode(exported.bytes).includes("createdAt"), false, "deterministic export must contain no timestamp");

console.log("Parity/security adversarial validation passed.");

/** @param {Uint8Array} difficulty @param {Uint8Array} audioBytes @param {string[]} [listedOverride] */
function sourceBundle(difficulty, audioBytes, listedOverride) { const entries = new Map([["hard.dat", difficulty], ["song.ogg", audioBytes], ["info.dat", encoder.encode("{}")]]); return Object.freeze({ manifest: Object.freeze({schemaId:"aerobeat.beatsaver-source-manifest.v2",infoFormatMajor:2,infoFormat:"v2",infoVersion:"2.1.0", infoPath: "Info.dat",hashInputPaths:Object.freeze(["Hard.dat"]), songName: "Audit",songSubName:"",songAuthorName:"",levelAuthorName:"", bpm: 120, audioPath: "song.ogg",coverPath:"",previewStartSeconds:0,previewDurationSeconds:0, difficulties: Object.freeze([{ characteristic: "Standard", difficulty: "Hard",difficultyRank:5, path: "Hard.dat",beatMapFormatMajor:3,beatMapFormat:"v3",beatMapVersion:"3.3.0",notePalette:null,noteJumpMovementSpeed:10,noteJumpStartBeatOffset:0 }]),entries:Object.freeze([]),archiveBytes:0,expandedBytes:0 }), listEntryPaths() { return listedOverride ?? ["Info.dat", "Hard.dat", "song.ogg"]; }, readEntry(path) { const value=entries.get(path.toLowerCase()); if(!value)throw new Error("missing"); return value; } }); }
/** @param {Uint8Array} difficultyBytes */
async function workerRequest(difficultyBytes){const hash=await prefixedSha256(difficultyBytes),infoHash=await prefixedSha256(encoder.encode("{}"));return{schema:"aerobeat/authoring_worker_request",version:2,kind:"convert",jobId:"audit-job",manifest:{schemaId:"aerobeat.authoring-source.v2",infoFormat:"v2",infoVersion:"2.1.0",infoPath:"info.dat",infoHash,songName:"Audit",songAuthorName:"",levelAuthorName:"",bpm:120,audioPath:"",audioContentHash:"",selectedDifficulty:{difficulty:"Hard",path:"hard.dat",beatMapFormat:"v3",beatMapVersion:"3.3.0",contentHash:hash,notePalette:null,noteJumpMovementSpeed:10,noteJumpStartBeatOffset:0,spawnTiming:deriveBeatSaberSpawnTiming(120,10,0)},sourceProvider:"synthetic",sourceId:"audit",sourceVersionHash:"v1"},difficultyBytes,options:{...conversionOptions,noteJumpMovementSpeed:10,noteJumpStartBeatOffset:0,spawnTiming:deriveBeatSaberSpawnTiming(120,10,0),sourceInfoHash:infoHash,sourceDifficultyHash:hash,notePalette:null,audioPath:"",audioContentHash:"",modifiers:[]}};}
/** @param {Record<string, unknown>} event @param {string} sourceId */
function eventHasSource(event,sourceId){return Array.isArray(event.sourceEventIds)&&event.sourceEventIds.includes(sourceId);}
/** @param {Record<string, unknown>} trace */
function traceEvents(trace){return /** @type {Record<string, unknown>[]} */ (trace.events);}
/** @param {{beats?: unknown}} chart */
function chartBeats(chart){return /** @type {Record<string, unknown>[]} */ (chart.beats);}
/** @param {string} code */
function hasCode(code){return(error)=>Boolean(error&&typeof error==="object"&&error.code===code);}
/** @param {string} key @param {Record<string, unknown>} packageValue @param {string} packageHash @param {{path:string,bytes:Uint8Array}[]} assets */
function stored(key,packageValue,packageHash,assets){return{key,package:structuredClone(packageValue),packageHash,assets,sourceCache:[],createdAtMs:1,schemaVersion:2,writeToken:"audit"};}
/** @param {string} name */
function createVersionOne(name){return new Promise((resolve,reject)=>{const request=indexedDB.open(name,1);request.onupgradeneeded=()=>{request.result.createObjectStore("packages",{keyPath:"key"}).put({key:"old",package:{packageId:"old"},packageHash:"sha256:"+"0".repeat(64),assets:[],createdAtMs:1,schemaVersion:1});};request.onerror=()=>reject(request.error);request.onsuccess=()=>{request.result.close();resolve(undefined);};});}
