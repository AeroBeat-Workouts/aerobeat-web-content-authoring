// @ts-check

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  canonicalConverterProfile,
  canonicalJson,
  convertDifficulty,
  createAeroWebContentAuthoringService,
  createInlineAuthoringWorkerAdapter,
  createMemoryPersistenceAdapter,
  deriveBeatSaberSpawnTiming,
  normalizeConverterProfile,
  prefixedSha256,
  prototypeReachConverterProfile,
  semanticParityHash,
  validateAuthoredPackage
} from "../src/index.js";

// Resolve the sibling implementation at runtime without making its in-flight type surface part of our check:types gate.
const { validateRuntimePackage } = await import(String(new URL("../../aerobeat-web-content/src/index.js", import.meta.url)));
const fixturePath = new URL("../fixtures/task11-source-matrix-v2.json", import.meta.url);
const fixture = JSON.parse(await readFile(fixturePath, "utf8"));
const { fixtureHash, ...fixtureBody } = fixture;
const syntheticHash=`sha256:${"0".repeat(64)}`;
assert.equal(fixture.schema, "aerobeat/task11_source_matrix");
assert.equal(fixture.version, 2);
assert.equal(fixture.fixtureId, "task11-source-matrix-v2");
assert.match(fixtureHash, /^sha256:[0-9a-f]{64}$/u);
assert.equal(await prefixedSha256(canonicalJson(fixtureBody)), fixtureHash, "fixture hash must exclude only fixtureHash");
assert.deepEqual(fixture.requestedModifierSets, [[], ["cross_body"], ["any_punch"], ["no_squats"], ["no_weaves"], ["any_punch", "cross_body", "no_squats", "no_weaves"]]);
const profiles = [];
for (const value of fixture.converterProfiles) profiles.push(await normalizeConverterProfile(value));
assert.deepEqual(profiles, [canonicalConverterProfile, prototypeReachConverterProfile]);

const encoder = new TextEncoder();
const audioBytes = Uint8Array.from([65, 69, 82, 79, 66, 69, 65, 84, 11]);
const audioHash = await prefixedSha256(audioBytes);
const results = {};
// 0.1.1 m5ix.23: simultaneous both-hand notes (including the pinned v2 reversed-hand pair at beat 9) now merge into ONE punch,
// and guards come only from a single up-left/up-right (direction 4/5) note on the bottom or middle row. The pinned v2 input
// stays unchanged; each format's beatmap gets one supplementary synthetic guard note appended here instead. Its source cell
// (x=1,y=0 → top-left cell 9) sits 0/2 subcells from the fixed bottom-row guard pair [9,10], so radius 1 rejects and radius 2
// accepts it. The eight punches at beats 1-9 precede it, so the 12% guard share cap admits it, and the beat 9 punch is a straight,
// not an uppercut.
const supplementaryGuard = Object.freeze({ beat: 12, x: 1, y: 0, color: 0, direction: 4 });
for (const format of ["v2", "v3", "v4"]) {
  const formatFixture = fixture.formats[format];
  assert.match(formatFixture.sourceVersionHash, /^[0-9a-f]{40}$/u, "synthetic source version identity must retain BeatSaver SHA-1 shape");
  const difficultyBytes = encoder.encode(JSON.stringify(withSupplementaryGuard(format, formatFixture.beatmap)));
  const difficultyHash = await prefixedSha256(difficultyBytes);
  const expectedIds = [
    `ab-chart-task-11-${format}-boxing-collider-hard`,
    `ab-chart-task-11-${format}-boxing-collider-knee-hard`,
    `ab-chart-task-11-${format}-boxing-collider-vr-hard`, // 0.1.1 m5ix.25: VR Boxing chart added
    `ab-chart-task-11-${format}-flow-hard`
  ];
  const profileResults = {};
  let canonicalPackage = null;
  for (const converterProfile of profiles) {
    const semanticHashes = [];
    const packageHashes = [];
    for (const modifierSet of fixture.requestedModifierSets) {
      const source = sourceBundle(format, formatFixture.sourceBeatmapVersion, difficultyBytes, audioBytes);
      const persistence = createMemoryPersistenceAdapter({ quotaBytes: 64 * 1024 * 1024 });
      const service = createAeroWebContentAuthoringService({ persistence, now: () => 11 });
      const sourceId = `task11-same-side-v2-${format}`;
      const sourceVersionHash = formatFixture.sourceVersionHash;
      const authored = await service.convertAndPersist({ providerId: "synthetic", sourceHash: sourceVersionHash, source }, {
        difficulty: fixture.difficulty,
        sourceProvider: "synthetic",
        sourceId,
        sourceVersionHash,
        expectedAudioContentHash: audioHash,
        expectedDifficultyContentHashes: { "Hard.dat": difficultyHash },
        modifiers: modifierSet,
        converterProfile,
        includeAudio: true
      });
      const validation = await validateAuthoredPackage(authored.package);
      assert.equal(validation.valid, true, JSON.stringify(validation.issues));
      await assert.doesNotReject(() => validateRuntimePackage(authored.package, { declaredPackageHash: authored.handle.packageHash }), `${format} same-side guard package must pass the current sibling runtime`);
      const packageRecord = /** @type {{source: Record<string, unknown>, charts: {chartId:string,mode:string,prototype?:Record<string,unknown>,beats:Record<string,unknown>[]}[], conversionTrace:Record<string,unknown>}} */ (authored.package);
      assert.equal(packageRecord.charts.length, 4);
      assert.deepEqual(packageRecord.charts.map((chart) => chart.chartId), expectedIds);
      assert.equal(packageRecord.charts.filter((chart) => chart.mode === "boxing").length, 3);
      assert.equal(packageRecord.charts.filter((chart) => chart.mode === "flow").length, 1);
      assert.equal(packageRecord.source.sourceId, sourceId);
      assert.equal(packageRecord.source.sourceVersionHash, sourceVersionHash);
      assert.deepEqual(packageRecord.source.converterProfile, converterProfile);
      assert.deepEqual(packageRecord.conversionTrace.converterProfile, converterProfile);
      const boxingTrace = /** @type {Record<string,unknown>[]} */ (packageRecord.conversionTrace.boxing);
      assert.equal(boxingTrace.length, 3);
      assert.equal(Object.hasOwn(boxingTrace[0], "recipeId"), false, "collider conversion trace carries no conversion recipe identity");
      assert.equal(boxingTrace.every((trace) => canonicalJson(trace.converterProfile) === canonicalJson(converterProfile)), true);
      const flow = packageRecord.charts.find((chart) => chart.mode === "flow");
      const flowTypes = new Set(flow?.beats.map((beat) => beat.type));
      for (const type of ["note", "bomb", "obstacle", "arc"]) assert.equal(flowTypes.has(type), true, `${format} Flow must retain ${type}`);
      assert.equal(flowTypes.has("burst"), format !== "v2", `${format} burst support must be truthful`);
      for (const chart of packageRecord.charts.filter((entry) => entry.mode === "boxing")) {
        const prototype = /** @type {Record<string, unknown>} */ (chart.prototype);
        assert.equal(prototype.rulesetId, chart.chartId.includes("-boxing-collider-knee-") ? "boxing_collider_knee_v1" : chart.chartId.includes("-boxing-collider-vr-") ? "boxing_collider_vr_v1" : "boxing_collider_v1", "collider variants bind their distinct collider rulesets");
        assert.equal(Object.hasOwn(prototype, "recipeId"), false, "collider prototype carries no conversion recipe identity");
        assert.deepEqual(prototype.converterProfile, converterProfile);
        assert.equal(prototype.contentHash, `sha256:${(await prefixedSha256(canonicalJson({ beats: chart.beats, sourceHash: prototype.sourceHash, rulesetId: prototype.rulesetId, converterProfile }))).slice(7)}`, "collider content hash omits recipe identity and binds beats/source/ruleset/profile");
        assert.match(String(prototype.contentHash), /^sha256:[0-9a-f]{64}$/u);
        assert.match(String(prototype.recipeHash), /^sha256:[0-9a-f]{64}$/u);
        assert.match(String(prototype.rulesetHash), /^sha256:[0-9a-f]{64}$/u);
        const emitted = chart.beats.flatMap((beat) => typeof beat.modifier === "string" ? [beat.modifier] : []);
        const expectedModifiers = [...new Set([...modifierSet, ...emitted])].sort(compareCodePoints);
        assert.deepEqual(prototype.modifiers, expectedModifiers, "chart identity is requested + emitted modifier union");
        assertUniqueLineage(chart.beats);
        for (const guard of chart.beats.filter((beat) => beat.type === "guard")) {
          const target = /** @type {{leftCell:number,rightCell:number,sourcePair:number[]}} */ (guard.guardTarget);
          assert.ok(target.leftCell % 4 <= 2 && target.rightCell % 4 >= 2 && target.leftCell % 4 <= target.rightCell % 4, "every guard keeps its hand on its side");
          assert.equal(Object.hasOwn(target, "crossed"), false);
          assert.equal(Object.hasOwn(guard, "modifier"), false);
          assert.equal(guard.start, supplementaryGuard.beat, "only the single up-diagonal low-row note may become a guard");
          assert.deepEqual(target.sourcePair, [9, 9], "a single-note guard uses its one source cell for both sides of sourcePair");
        }
        // 0.1.1 m5ix.23: both-hand groups (beat 8 same-side, beat 9 reversed-hand) become one punch owning both source notes, never a guard or a crossed target.
        for (const pairBeat of [8, 9]) {
          const merged = chart.beats.filter((beat) => beat.start === pairBeat);
          assert.equal(merged.length, 1, `${format} both-hand group at beat ${pairBeat} must become exactly one Boxing event`);
          assert.match(String(merged[0].type), /^(straight|hook|uppercut)_(left|right)$/u, `${format} both-hand group at beat ${pairBeat} must be a punch`);
          assert.equal((/** @type {string[]} */ (merged[0].sourceEventIds)).length, 2, `${format} merged punch at beat ${pairBeat} must own both source notes`);
        }
        for (const hook of chart.beats.filter((beat) => String(beat.type).startsWith("hook_"))) {
          const spatial = /** @type {{targetCell:number,entryDirection:string,sourceCell:number}} */ (hook.spatialTarget);
          const left = hook.type === "hook_left";
          assert.equal(spatial.targetCell % 4, left ? 1 : 2, `${format} ${String(hook.type)} must target its own side's inner column`);
          assert.equal(spatial.entryDirection, left ? "right" : "left");
          assert.equal(spatial.sourceCell, -1);
        }
        const types = new Set(chart.beats.map((beat) => beat.type));
        for (const type of ["straight_left", "straight_right", "hook_left", "hook_right", "uppercut_left", "uppercut_right"]) assert.equal(types.has(type), true, `${format} must cover ${type}`);
        assert.equal(types.has("guard"), true, `${format} singleton guard uses paired canonical anchors under either unchanged profile`);
        // 2dh7 — the v2/v3/v4 source obstacles all normalize to a single-lane full-height
        // gameplay rect {x:0,y:0,w:1,h:3} (v2 `_width:2` remaps to canonical width 1),
        // gridMask [0,4,8] → weave_right with nine reachable safe cells, so the feasibility
        // gate does not fire and the weave is still emitted (unchanged from pre-gate).
        if (!modifierSet.includes("no_weaves")) assert.equal(types.has("weave_right"), true, `${format} source obstacle must still emit weave_right (feasibility unaffected for a single-lane full-height mask)`);
        else assert.equal(types.has("weave_right"), false, `${format} no_weaves must drop the source obstacle`);
      }
      const parity = await semanticParityHash(authored.package);
      semanticHashes.push(parity);
      packageHashes.push(authored.handle.packageHash.value);
      if (converterProfile.profileId === canonicalConverterProfile.profileId && modifierSet.length === 0) canonicalPackage = structuredClone(authored.package);
      if (converterProfile.profileId === prototypeReachConverterProfile.profileId && modifierSet.length === 0) {
        assert.notEqual(parity, profileResults[canonicalConverterProfile.profileId].semanticHashes[0], "converter profile hash/settings must participate in semantic identity");
        assert.notEqual(authored.handle.packageHash.value, profileResults[canonicalConverterProfile.profileId].packageHashes[0], "converter profile hash/settings must participate in package identity");
        const preserved=/** @type {{source:{converterProfile:{contentHash:string}}}|null} */(canonicalPackage);assert.equal(preserved?.source.converterProfile.contentHash, canonicalConverterProfile.contentHash, "profile selection alone must not rewrite existing package provenance");
      }
      const loaded = await service.loadPackage(authored.handle);
      assert.deepEqual(loaded.package, authored.package);
      assert.deepEqual(await service.readAsset(authored.handle, "song.ogg"), audioBytes);
      assert.equal(await service.deletePackage(authored.handle), true);
      assert.equal((await service.listPackages()).length, 0);
      service.destroy();
    }
    // Historical v1 fixture is retained unchanged; this v2 input has independent identity.
    profileResults[converterProfile.profileId] = { semanticHashes, packageHashes };
  }
  results[format] = profileResults;
}

await assertMaterialProfileDifference();
await assertGuardRadiusSubcellDifference();
await assertMalformedProfiles();
await assertWorkerProfileHashMismatch();
await assertPerTraceProfileTampering();
await assertFinalWorkerProfileBinding();
await assertStaleProfileResponse();
console.log(`Task 11 source matrix ${fixtureHash} passed: ${JSON.stringify(results)}`);

async function assertMalformedProfiles() {
  await assert.rejects(()=>normalizeConverterProfile({...prototypeReachConverterProfile,contentHash:"0".repeat(64)}),coded("converter_profile_hash_mismatch"));
  await assert.rejects(()=>normalizeConverterProfile({...prototypeReachConverterProfile,class:"live_visual"}),coded("converter_profile_invalid"));
  await assert.rejects(()=>normalizeConverterProfile({...prototypeReachConverterProfile,settings:{guardRelocationRadius:9,reachAllowanceSubcells:1}}),coded("converter_profile_settings_invalid"));
  await assert.rejects(()=>normalizeConverterProfile({...prototypeReachConverterProfile,settings:{...prototypeReachConverterProfile.settings,unexpected:1}}),coded("converter_profile_settings_invalid"));
}

async function assertWorkerProfileHashMismatch() {
  const formatFixture=fixture.formats.v3;const difficultyBytes=encoder.encode(JSON.stringify(formatFixture.beatmap));const difficultyHash=await prefixedSha256(difficultyBytes);const honest=createInlineAuthoringWorkerAdapter();
  const worker={kind:"inline",async convert(request,runtime={}){const changed=structuredClone(request);changed.options.converterProfile.contentHash="0".repeat(64);return honest.convert(changed,runtime);},destroy(){honest.destroy();}};
  const persistence=createMemoryPersistenceAdapter({quotaBytes:64*1024*1024});const service=createAeroWebContentAuthoringService({worker,persistence,now:()=>11});const source=sourceBundle("v3",formatFixture.sourceBeatmapVersion,difficultyBytes,audioBytes);
  await assert.rejects(()=>service.convertAndPersist({providerId:"synthetic",sourceHash:formatFixture.sourceVersionHash,source},{difficulty:fixture.difficulty,sourceProvider:"synthetic",sourceId:"task11-matrix-v3",sourceVersionHash:formatFixture.sourceVersionHash,expectedAudioContentHash:audioHash,expectedDifficultyContentHashes:{"Hard.dat":difficultyHash},converterProfile:prototypeReachConverterProfile,includeAudio:true}),coded("converter_profile_hash_mismatch"));
  assert.equal((await service.listPackages()).length,0,"Worker profile hash mismatch must not persist");service.destroy();
}

async function assertPerTraceProfileTampering() {
  // z7nw — the single collider trace is now traces[0]; a stray extra legacy trace must still fail closed.
  const cases=[
    {label:"sole trace stale profile",profile:prototypeReachConverterProfile,mutate:(packageRecord)=>{boxingTraces(packageRecord)[0].converterProfile=structuredClone(canonicalConverterProfile);},issue:"converter_profile_boxing_trace_mismatch"},
    {label:"missing Boxing trace profile",profile:prototypeReachConverterProfile,mutate:(packageRecord)=>{delete boxingTraces(packageRecord)[0].converterProfile;},issue:"converter_profile_boxing_trace_mismatch"},
    {label:"stray extra legacy Boxing trace",profile:prototypeReachConverterProfile,mutate:(packageRecord)=>{const boxings=/** @type {Record<string,unknown>[]} */(/** @type {Record<string,unknown>} */(packageRecord.conversionTrace).boxing);boxings.push(structuredClone(boxings[0]));},issue:"boxing_trace_count_invalid"},
    {label:"extra Flow trace profile",profile:prototypeReachConverterProfile,mutate:(packageRecord)=>{flowTraces(packageRecord)[0].converterProfile=structuredClone(prototypeReachConverterProfile);},issue:"converter_profile_flow_trace_forbidden"},
    {label:"unbound no-profile Boxing trace",profile:null,mutate:(packageRecord)=>{boxingTraces(packageRecord)[0].converterProfile=structuredClone(canonicalConverterProfile);},issue:"converter_profile_unbound"}
  ];
  for(const testCase of cases)await assertRejectedTraceTamper(testCase);
}

/** @param {{label:string,profile:Readonly<Record<string,unknown>>|null,mutate:(packageRecord:Record<string,unknown>)=>void,issue:string}} testCase */
async function assertRejectedTraceTamper(testCase){
  const formatFixture=fixture.formats.v3;const difficultyBytes=encoder.encode(JSON.stringify(formatFixture.beatmap));const difficultyHash=await prefixedSha256(difficultyBytes);const honest=createInlineAuthoringWorkerAdapter();let focusedIssueObserved=false;
  const worker={kind:"inline",async convert(request,runtime={}){const result=/** @type {Record<string,unknown>} */(structuredClone(await honest.convert(request,runtime)));const packageRecord=/** @type {Record<string,unknown>} */(result.package);testCase.mutate(packageRecord);const validation=await validateAuthoredPackage(packageRecord);focusedIssueObserved=validation.issues.some((entry)=>entry.code===testCase.issue);result.packageHash=await prefixedSha256(canonicalJson(packageRecord));result.semanticParityHash=await semanticParityHash(packageRecord);return result;},destroy(){honest.destroy();}};
  const persistence=createMemoryPersistenceAdapter({quotaBytes:64*1024*1024});const service=createAeroWebContentAuthoringService({worker,persistence,now:()=>11});const source=sourceBundle("v3",formatFixture.sourceBeatmapVersion,difficultyBytes,audioBytes);const requestOptions={difficulty:fixture.difficulty,sourceProvider:"synthetic",sourceId:"task11-matrix-v3",sourceVersionHash:formatFixture.sourceVersionHash,expectedAudioContentHash:audioHash,expectedDifficultyContentHashes:{"Hard.dat":difficultyHash},includeAudio:true,...(testCase.profile?{converterProfile:testCase.profile}:{})};
  await assert.rejects(()=>service.convertAndPersist({providerId:"synthetic",sourceHash:formatFixture.sourceVersionHash,source},requestOptions),coded("worker_result_invalid"),testCase.label);assert.equal(focusedIssueObserved,true,`${testCase.label} must emit ${testCase.issue}`);assert.equal((await service.listPackages()).length,0,`${testCase.label} must persist nothing`);service.destroy();
}

/** @param {Record<string,unknown>} packageRecord */
function boxingTraces(packageRecord){const trace=/** @type {Record<string,unknown>} */(packageRecord.conversionTrace);return/** @type {Record<string,unknown>[]} */(trace.boxing);}
/** @param {Record<string,unknown>} packageRecord */
function flowTraces(packageRecord){const trace=/** @type {Record<string,unknown>} */(packageRecord.conversionTrace);return/** @type {Record<string,unknown>[]} */(trace.flow);}

async function assertFinalWorkerProfileBinding() {
  const formatFixture=fixture.formats.v3;const difficultyBytes=encoder.encode(JSON.stringify(formatFixture.beatmap));const difficultyHash=await prefixedSha256(difficultyBytes);const honest=createInlineAuthoringWorkerAdapter();
  const worker={kind:"inline",async convert(request,runtime={}){const changed=structuredClone(request);changed.options.converterProfile=structuredClone(canonicalConverterProfile);return honest.convert(changed,runtime);},destroy(){honest.destroy();}};
  const persistence=createMemoryPersistenceAdapter({quotaBytes:64*1024*1024});const service=createAeroWebContentAuthoringService({worker,persistence,now:()=>11});const source=sourceBundle("v3",formatFixture.sourceBeatmapVersion,difficultyBytes,audioBytes);
  await assert.rejects(()=>service.convertAndPersist({providerId:"synthetic",sourceHash:formatFixture.sourceVersionHash,source},{difficulty:fixture.difficulty,sourceProvider:"synthetic",sourceId:"task11-matrix-v3",sourceVersionHash:formatFixture.sourceVersionHash,expectedAudioContentHash:audioHash,expectedDifficultyContentHashes:{"Hard.dat":difficultyHash},converterProfile:prototypeReachConverterProfile,includeAudio:true}),(error)=>Boolean(error&&typeof error==="object"&&"code" in error&&error.code==="worker_result_invalid"));
  assert.equal((await service.listPackages()).length,0,"profile-mismatched Worker result must not persist");service.destroy();
}

async function assertStaleProfileResponse() {
  const formatFixture=fixture.formats.v3;const difficultyBytes=encoder.encode(JSON.stringify(formatFixture.beatmap));const difficultyHash=await prefixedSha256(difficultyBytes);const honest=createInlineAuthoringWorkerAdapter();const arrivals=[deferred(),deferred()];const pending=[];
  const worker={kind:"inline",convert(request){const index=pending.length;return new Promise((resolve,reject)=>{pending.push({request:structuredClone(request),resolve,reject});arrivals[index].resolve();});},destroy(){honest.destroy();}};
  const persistence=createMemoryPersistenceAdapter({quotaBytes:64*1024*1024});const service=createAeroWebContentAuthoringService({worker,persistence,now:()=>11});const options={difficulty:fixture.difficulty,sourceProvider:"synthetic",sourceId:"task11-matrix-v3",sourceVersionHash:formatFixture.sourceVersionHash,expectedAudioContentHash:audioHash,expectedDifficultyContentHashes:{"Hard.dat":difficultyHash},includeAudio:true};
  const first=service.convertAndPersist({providerId:"synthetic",sourceHash:formatFixture.sourceVersionHash,source:sourceBundle("v3",formatFixture.sourceBeatmapVersion,difficultyBytes,audioBytes)},{...options,converterProfile:canonicalConverterProfile});const firstRejected=assert.rejects(first,coded("operation_aborted"));await arrivals[0].promise;
  const second=service.convertAndPersist({providerId:"synthetic",sourceHash:formatFixture.sourceVersionHash,source:sourceBundle("v3",formatFixture.sourceBeatmapVersion,difficultyBytes,audioBytes)},{...options,converterProfile:prototypeReachConverterProfile});await arrivals[1].promise;
  pending[1].resolve(await honest.convert(pending[1].request));const completed=await second;
  pending[0].resolve(await honest.convert(pending[0].request));await firstRejected;
  const records=await service.listPackages();assert.equal(records.length,1,"stale profile response must never persist");const loaded=await service.loadPackage(completed.handle);assert.equal((/** @type {{source:{converterProfile:{contentHash:string}}}} */(loaded.package)).source.converterProfile.contentHash,prototypeReachConverterProfile.contentHash,"newest regenerated profile provenance must win");service.destroy();
}

async function assertGuardRadiusSubcellDifference() {
  // 0.1.1 m5ix.23: a both-hand pair is now one punch, so the guard comes from one up-left (direction 4) note. Eight alternating
  // middle-row straights (250 ms apart, 500 ms per hand) precede it so the 12% guard share cap admits it; the obstacle still coincides.
  /** @param {number} guardCell */
  const summaryFor=(guardCell)=>({colorNotes:[...Array.from({length:8},(_,index)=>({start:1+index*0.5,cell:index%2===0?5:6,hand:index%2===0?"left":"right",direction:8,sourceIndex:index})),{start:5,cell:guardCell,hand:"left",direction:4,sourceIndex:8}],bombNotes:[],obstacles:[{start:5,duration:0.5,sourceGeometry:{schema:"aerobeat/obstacle_source_geometry",version:1,coordinateSpace:"beatsaber_v3_obstacle_rect",kind:"v3_rect",x:0,y:1,width:1,height:1},gameplayGeometry:{schema:"aerobeat/obstacle_gameplay_geometry",version:1,coordinateSpace:"aerobeat_top_left_grid",x:0,y:1,width:1,height:1},sourceIndex:0}],sliders:[],burstSliders:[]});
  const summary=summaryFor(5);
  const base={difficulty:/** @type {const} */("Hard"),songToken:"profile-guard-radius",songName:"Profile Guard Radius",bpm:120,noteJumpMovementSpeed:10,noteJumpStartBeatOffset:1,spawnTiming:deriveBeatSaberSpawnTiming(120,10,1),sourceProvider:"synthetic",sourceId:"profile-guard-radius",sourceVersionHash:"0".repeat(40),sourceInfoFormat:/** @type {const} */("v2"),sourceInfoVersion:"2.1.0",sourceInfoHash:syntheticHash,sourceDifficultyPath:"Hard.dat",sourceBeatmapFormat:/** @type {const} */("v3"),sourceBeatmapVersion:"3.3.0",sourceDifficultyHash:syntheticHash,notePalette:null};
  const legacy=await convertDifficulty(summary,base);const canonical=await convertDifficulty(summary,{...base,converterProfile:canonicalConverterProfile});const reach=await convertDifficulty(summary,{...base,converterProfile:prototypeReachConverterProfile});
  // Compare the unchanged no-knee collider without double-counting the second chart.
  const guards=(result)=>result.charts.filter((chart)=>chart.mode==="boxing" && chart.prototype.rulesetId==="boxing_collider_v1").reduce((count,chart)=>count+(/** @type {Record<string,unknown>[]} */(chart.beats)).filter((beat)=>beat.type==="guard").length,0);
  assert.equal(guards(legacy),1,"no-profile conversion must preserve unrestricted legacy guard relocation");
  assert.equal(guards(canonical),1,"singleton middle-row semantic cue must supply canonical paired anchors under radius1");
  assert.equal(guards(reach),1,"singleton semantic cue must also emit under the unchanged radius2 profile");
  const bottom=summaryFor(1);
  assert.equal(guards(await convertDifficulty(bottom,{...base,converterProfile:canonicalConverterProfile})),1,"singleton bottom-row cue must emit under radius1");
  // Spacing2 moves each canonical inner anchor two subcells outward: retain the radius gate.
  assert.equal(guards(await convertDifficulty(bottom,{...base,converterProfile:canonicalConverterProfile,converterSettings:{guardSpacing:2}})),0,"radius1 must reject two-subcell relocation from semantic anchors");
  assert.equal(guards(await convertDifficulty(bottom,{...base,converterProfile:prototypeReachConverterProfile,converterSettings:{guardSpacing:2}})),1,"radius2 must accept exactly two-subcell relocation from semantic anchors");
}

async function assertMaterialProfileDifference() {
  // Compare the no-knee chart to avoid double-counting identical zero-chance variants.
  // reachAllowanceSubcells must still move reachable punches under each profile.
  const summaries = [
    { label: "single-late-left-hook", notes: [{ start: 0.6, cell: 1, hand: "left", direction: 2, sourceIndex: 0 }] },
    { label: "chained-left-hooks", notes: [
      { start: 0.6, cell: 1, hand: "left", direction: 2, sourceIndex: 0 },
      { start: 1.4, cell: 1, hand: "left", direction: 2, sourceIndex: 1 },
      { start: 2.2, cell: 1, hand: "left", direction: 2, sourceIndex: 2 },
      { start: 3.0, cell: 1, hand: "left", direction: 2, sourceIndex: 3 }
    ] }
  ];
  const base = { difficulty: /** @type {const} */ ("Hard"), songToken: "profile-materiality", songName: "Profile Materiality", bpm: 120, noteJumpMovementSpeed:10,noteJumpStartBeatOffset:1,spawnTiming:deriveBeatSaberSpawnTiming(120,10,1), sourceProvider: "synthetic", sourceId: "profile-materiality", sourceVersionHash: "0".repeat(40), sourceInfoFormat:/** @type {const} */("v2"),sourceInfoVersion:"2.1.0",sourceInfoHash:syntheticHash,sourceDifficultyPath: "Hard.dat",sourceBeatmapFormat:/** @type {const} */("v3"), sourceBeatmapVersion: "3.3.0",sourceDifficultyHash:syntheticHash,notePalette:null };
  let legacyTotal = 0; let reachTotal = 0;
  for (const entry of summaries) {
    const summary = { colorNotes: entry.notes, bombNotes: [], obstacles: [], sliders: [], burstSliders: [] };
    const legacy = await convertDifficulty(summary, { ...base, songToken: `profile-materiality-${entry.label}` });
    const reach = await convertDifficulty(summary, { ...base, songToken: `profile-materiality-${entry.label}`, converterProfile: prototypeReachConverterProfile });
    legacyTotal += legacy.charts.filter((chart) => chart.mode === "boxing" && (/** @type {Record<string,unknown>} */ (chart.prototype)).rulesetId === "boxing_collider_v1").reduce((count, chart) => count + (/** @type {Record<string,unknown>[]} */ (chart.beats)).filter((beat) => String(beat.type).startsWith("hook_")).length, 0);
    reachTotal += reach.charts.filter((chart) => chart.mode === "boxing" && (/** @type {Record<string,unknown>} */ (chart.prototype)).rulesetId === "boxing_collider_v1").reduce((count, chart) => count + (/** @type {Record<string,unknown>[]} */ (chart.beats)).filter((beat) => String(beat.type).startsWith("hook_")).length, 0);
  }
  // 0.0.89 (Derrick): subcell reachability was REMOVED, so reachAllowanceSubcells no
  // longer influences emitted notes. The reach profile must now be behaviourally
  // identical to legacy rather than materially different. Asserting the old
  // "must increase" property would test a feature that no longer exists.
  assert.equal(reachTotal, legacyTotal, `reachAllowanceSubcells no longer gates emission (${legacyTotal} legacy vs ${reachTotal} reach)`);
}

/** Append the supplementary single-note guard source in the format's own encoding without mutating the pinned fixture. @param {string} format @param {Record<string, unknown>} beatmap */
function withSupplementaryGuard(format, beatmap) {
  const copy = /** @type {Record<string, Record<string, unknown>[]>} */ (structuredClone(beatmap)); const { beat, x, y, color, direction } = supplementaryGuard;
  if (format === "v2") copy._notes.push({ _time: beat, _lineIndex: x, _lineLayer: y, _type: color, _cutDirection: direction });
  else if (format === "v3") copy.colorNotes.push({ b: beat, x, y, c: color, d: direction });
  else { copy.colorNotes.push({ b: beat, i: copy.colorNotesData.length }); copy.colorNotesData.push({ x, y, c: color, d: direction }); }
  return copy;
}

/** @param {string} format @param {string} version @param {Uint8Array} difficultyBytes @param {Uint8Array} audio */
function sourceBundle(format, version, difficultyBytes, audio) {
  const major = Number(format.slice(1));
  const entries = new Map([["Info.dat",encoder.encode("{}")],["Hard.dat", Uint8Array.from(difficultyBytes)], ["song.ogg", Uint8Array.from(audio)]]);
  return Object.freeze({
    manifest: Object.freeze({ schemaId: "aerobeat.beatsaver-source-manifest.v2",infoFormatMajor:major===4?4:2,infoFormat:major===4?"v4":"v2",infoVersion:major===4?"4.0.0":"2.1.0", infoPath: "Info.dat",hashInputPaths:Object.freeze(["Hard.dat"]), songName: `Task 11 ${format}`,songSubName:"", songAuthorName: "AeroBeat", levelAuthorName: "AeroBeat", bpm: 120, audioPath: "song.ogg",coverPath:"",previewStartSeconds:0,previewDurationSeconds:0, difficulties: Object.freeze([Object.freeze({ characteristic: "Standard", difficulty: "Hard",difficultyRank:5, path: "Hard.dat",beatMapFormatMajor:major,beatMapFormat:format,beatMapVersion:version,notePalette:null,noteJumpMovementSpeed:10,noteJumpStartBeatOffset:0 })]),entries:Object.freeze([]),archiveBytes:0,expandedBytes:0 }),
    listEntryPaths() { return Object.freeze(["Info.dat","Hard.dat", "song.ogg"]); },
    readEntry(path) { const bytes = entries.get(path); if (!bytes) throw new Error("missing synthetic entry"); return Uint8Array.from(bytes); }
  });
}

/** @param {Record<string, unknown>[]} beats */
function assertUniqueLineage(beats) {
  const eventIds = new Set();
  const sourceOwners = new Map();
  for (const beat of beats) {
    assert.equal(typeof beat.eventId, "string");
    assert.equal(eventIds.has(beat.eventId), false, "event IDs must be unique");
    eventIds.add(beat.eventId);
    assert.ok(Array.isArray(beat.sourceEventIds) && beat.sourceEventIds.length > 0);
    for (const sourceEventId of beat.sourceEventIds) {
      assert.equal(typeof sourceEventId, "string");
      const owner = sourceOwners.get(sourceEventId);
      assert.ok(owner === undefined || owner === beat.eventId, "source lineage cannot be ambiguously owned");
      sourceOwners.set(sourceEventId, beat.eventId);
    }
  }
}

/** @param {string} code */
function coded(code){return(error)=>Boolean(error&&typeof error==="object"&&"code" in error&&error.code===code);}
function deferred(){let resolve=()=>undefined;const promise=new Promise((done)=>{resolve=()=>done(undefined);});return{promise,resolve};}
/** @param {string} left @param {string} right */
function compareCodePoints(left, right) { return left < right ? -1 : left > right ? 1 : 0; }
