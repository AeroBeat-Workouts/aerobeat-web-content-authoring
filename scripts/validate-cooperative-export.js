// @ts-check
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { canonicalJson, convertDifficulty, deriveBeatSaberSpawnTiming, exportAuthoredPackage, inspectAuthoredPackageExport, prefixedSha256, createAeroWebContentAuthoringService, createMemoryPersistenceAdapter } from '../src/index.js';
import { canonicalJsonSteps, deepFreeze, snapshotCanonicalData } from '../src/canonical.js';
import { runCooperatively } from '../src/cooperative.js';
import { readAuthoredPackageExport } from '../src/export.js';

// A complete four-chart production conversion, including source/conversion trace,
// rather than a chart-only serializer fixture. Existing real-map suite covers ZIPs.
const hash=`sha256:${'7'.repeat(64)}`;
const converted=await convertDifficulty({colorNotes:Array.from({length:3000},(_,i)=>({start:1+i*.5,cell:i%12,hand:i%2?'right':'left',direction:i%9,angleOffset:0,sourceIndex:i})),bombNotes:[],obstacles:[],sliders:[],burstSliders:[]}, {
  difficulty:'Expert',songToken:'cooperative-export',songName:'Cooperative Export',bpm:120,noteJumpMovementSpeed:10,noteJumpStartBeatOffset:1,spawnTiming:deriveBeatSaberSpawnTiming(120,10,1),sourceProvider:'synthetic',sourceId:'cooperative-export',sourceVersionHash:'v1',sourceInfoFormat:'v2',sourceInfoVersion:'2.1.0',sourceInfoHash:hash,sourceDifficultyPath:'Expert.dat',sourceBeatmapFormat:'v3',sourceBeatmapVersion:'3.3.0',sourceDifficultyHash:hash,notePalette:null
});
assert.equal(/** @type {unknown[]} */(converted.package.charts).length,4);
const pkg=/** @type {Record<string,unknown>} */(converted.package), canonical=canonicalJson(pkg);
assert.ok(canonical.length>1_000_000,'exercise the entire large chart and trace tree');
assert.equal(await prefixedSha256(canonical),converted.packageHash);
const assetBytes=new Uint8Array(2*1024*1024);assetBytes.set([1,2,3,4]);
const record={package:pkg,packageHash:converted.packageHash,assets:[{path:'Z/audio.ogg',bytes:assetBytes},{path:'A/chart.dat',bytes:new Uint8Array([7,8,9])}]};
const expected=legacyBytes(record);

let tasks=0,closed=false;
const channel=new MessageChannel();
channel.port1.onmessage=()=>{tasks++;};channel.port2.postMessage(null);
try {
  let checkpoints=0;const before=tasks;
  assert.equal(await runCooperatively(canonicalJsonSteps(pkg),{beforeContentWork:()=>{checkpoints++;}}),canonical);
  assert.ok(checkpoints>1,'canonical generator itself checkpoints while draining large package');
  assert.ok(tasks>before,'real MessageChannel host tasks interleave within canonical traversal');
  const exported=await exportAuthoredPackage(record);
  assert.deepEqual(exported.bytes,expected,'full export is byte-for-byte old synchronous serializer/framing');
  assert.equal(hex(exported.bytes),hex(expected),'full export hash parity');
  assert.equal((await inspectAuthoredPackageExport(exported.bytes)).packageHash,converted.packageHash);
  assert.equal((await readAuthoredPackageExport(exported.bytes)).packageHash,converted.packageHash);
  const inspectedInput=exported.bytes.slice(),inspection=inspectAuthoredPackageExport(inspectedInput);inspectedInput.fill(0);
  assert.equal((await inspection).packageHash,converted.packageHash,'inspection captures caller bytes before its first await');
  const readInput=exported.bytes.slice(),reading=readAuthoredPackageExport(readInput);readInput.fill(0);
  assert.equal((await reading).packageHash,converted.packageHash,'read captures caller bytes before its first await');

  // Capture all mutable values, including assets, before first await/gate.
  const mutable=structuredClone(record),snapshot=legacyBytes(mutable);
  const pending=exportAuthoredPackage(mutable);
  mutable.package.packageId='mutated';mutable.assets[0].bytes.fill(99);mutable.assets[0].path='changed';
  assert.deepEqual((await pending).bytes,snapshot);
  const shallow=Object.freeze({nested:{value:1}}),captured=snapshotCanonicalData(shallow);
  shallow.nested.value=2;assert.equal(canonicalJson(captured),'{"nested":{"value":1}}');
  const owned=deepFreeze({nested:{value:1}});assert.equal(snapshotCanonicalData(owned),owned,'known deep-frozen data needs no redundant snapshot');

  let getterCalls=0;const bad={packageId:'bad'};
  Object.defineProperty(bad,'accessor',{enumerable:true,get(){getterCalls++;return 1;}});
  await assert.rejects(()=>exportAuthoredPackage({...record,package:bad}),{code:'export_record_invalid'});assert.equal(getterCalls,0);
  for(const invalid of [Object.assign([],{extra:1}),[undefined],new Date(),NaN,deepFreeze({bad:NaN})]) {
    await assert.rejects(()=>exportAuthoredPackage({...record,package:{invalid}}),{code:'export_record_invalid'});
  }
  const cycle=/** @type {Record<string,unknown>} */({});cycle.self=cycle;await assert.rejects(()=>exportAuthoredPackage({...record,package:cycle}),{code:'export_record_invalid'});

  // Pause before CPU work, abort inside a host task, and retry unchanged input.
  const abort=new AbortController();let gates=0;
  await assert.rejects(()=>exportAuthoredPackage(record,{signal:abort.signal,beforeContentWork:async signal=>{
    assert.equal(signal,abort.signal);if(++gates===2){await hostTask();abort.abort();}
  }}),{code:'operation_aborted'});
  assert.ok(gates>=2);assert.deepEqual((await exportAuthoredPackage(record)).bytes,expected);
  const already=new AbortController();already.abort();
  await assert.rejects(()=>inspectAuthoredPackageExport(expected,{signal:already.signal}),{code:'operation_aborted'});
  await assert.rejects(()=>readAuthoredPackageExport(expected,{signal:already.signal}),{code:'operation_aborted'});

  // Service forwards the same checkpoint/cancel contract through export reads.
  const persistence=createMemoryPersistenceAdapter();
  await assert.rejects(()=>persistence.put({key:'invalid',package:deepFreeze({bad:NaN}),packageHash:converted.packageHash,assets:[],sourceCache:[],createdAtMs:1,schemaVersion:1,writeToken:'invalid'}),{code:'storage_record_invalid'});
  assert.equal(await persistence.getForExport('invalid'),null,'invalid frozen tree never commits');
  await persistence.put({key:'cooperative',package:pkg,packageHash:converted.packageHash,assets:record.assets,sourceCache:[],createdAtMs:1,schemaVersion:1,writeToken:'cooperative'});
  const service=createAeroWebContentAuthoringService({persistence});
  let serviceGates=0;const a=new AbortController();
  await assert.rejects(()=>service.exportPackage('cooperative',{signal:a.signal,beforeContentWork:()=>{if(++serviceGates===3)a.abort();}}),{code:'operation_aborted'});
  assert.ok(serviceGates>=3);
  const serviceOutput=await service.exportPackage('cooperative');assert.deepEqual(serviceOutput.bytes,expected);
  serviceOutput.bytes.fill(0);assert.deepEqual((await service.exportPackage('cooperative')).bytes,expected,'returned bytes never alias persistence');
  service.destroy();persistence.destroy();
  console.log(JSON.stringify({pass:true,packageBytes:canonical.length,exportBytes:expected.length,canonicalCheckpoints:checkpoints,interleavedHostTasks:tasks,charts:4,limits:'Source only. Mutable input snapshot and native encode/parse/allocation/hash primitives are not preemptible;8ms is a traversal target, not a hard task bound.'}));
} finally {closed=true;channel.port1.close();channel.port2.close();}

/** @param {Uint8Array} bytes */
function hex(bytes){return createHash('sha256').update(bytes).digest('hex');}
/** @param {typeof record} input */
function legacyBytes(input){
  const sorted=input.assets.map(a=>({path:a.path.replaceAll('\\','/').normalize('NFC').toLowerCase(),bytes:Uint8Array.from(a.bytes)})).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
  let offset=0;const assets=sorted.map(a=>{const row={path:a.path,offset,byteLength:a.bytes.length,sha256:hex(a.bytes)};offset+=a.bytes.length;return row;});
  const metadata=new TextEncoder().encode(canonicalJson({schema:'aerobeat/authored_package_export',version:1,packageHash:input.packageHash,package:input.package,assets}));
  const bytes=new Uint8Array(12+metadata.length+offset);bytes.set(new TextEncoder().encode('AEROPKG1'));new DataView(bytes.buffer).setUint32(8,metadata.length,true);bytes.set(metadata,12);
  let cursor=12+metadata.length;for(const a of sorted){bytes.set(a.bytes,cursor);cursor+=a.bytes.length;}return bytes;
}
function hostTask(){return new Promise(resolve=>{const c=new MessageChannel();c.port1.onmessage=()=>{c.port1.close();c.port2.close();resolve(undefined);};c.port2.postMessage(null);});}
