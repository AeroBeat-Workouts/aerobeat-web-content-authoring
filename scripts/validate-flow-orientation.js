// @ts-check

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { convertDifficulty, deriveBeatSaberSpawnTiming, parseBeatMapDifficulty, semanticParityHash } from "../src/index.js";

const options = {
  difficulty: /** @type {const} */ ("Easy"),
  songToken: "flow-orientation",
  songName: "Flow Orientation",
  bpm: 120,
  noteJumpMovementSpeed:10,noteJumpStartBeatOffset:1,spawnTiming:deriveBeatSaberSpawnTiming(120,10,1),
  sourceProvider: "synthetic",
  sourceId: "flow-orientation",
  sourceVersionHash: "0".repeat(40),
  sourceInfoFormat:/** @type {const} */("v2"),sourceInfoVersion:"2.1.0",sourceInfoHash:`sha256:${"0".repeat(64)}`,
  sourceDifficultyPath: "Easy.dat",sourceBeatmapFormat:/** @type {const} */("v3"),
  sourceBeatmapVersion: "3.3.0",sourceDifficultyHash:`sha256:${"0".repeat(64)}`,notePalette:null
};

for (const format of /** @type {const} */ (["v2", "v3", "v4"])) {
  const summary = parseBeatMapDifficulty(JSON.stringify(orientationBeatmap(format)), format);
  assert.deepEqual(summary.colorNotes.map((note) => note.cell), [0, 4, 8], `${format} normalization must retain bottom-left source cells`);
  assert.deepEqual(summary.colorNotes.map((note) => note.y), [0, 1, 2], `${format} normalization must retain source y`);
  const converted = await convertDifficulty(summary, { ...options, songToken: `flow-orientation-${format}`,sourceInfoFormat:format==="v4"?"v4":"v2",sourceInfoVersion:format==="v4"?"4.0.0":"2.1.0",sourceBeatmapFormat:format, sourceBeatmapVersion:format==="v2"?"2.6.0":format==="v3"?"3.3.0":"4.0.0" });
  const flow = /** @type {{beats:Record<string,unknown>[]}} */ (converted.charts.find((chart) => chart.mode === "flow"));
  assert.deepEqual(flow.beats.filter((beat) => beat.type === "note").map((beat) => beat.placement), [8, 4, 0], `${format} note y=0/1/2 must emit bottom/middle/top`);
  assert.deepEqual(flow.beats.filter((beat) => beat.type === "bomb").map((beat) => beat.placement), [9, 5, 1], `${format} bomb y=0/1/2 must emit bottom/middle/top`);
  // t7sv: legacy v2 END markers are skipped at parse time, so the paired
  // terminator no longer contributes a second obstacle. The START keeps its
  // classic full-height mapping and `_width:1` stays width-1 through the remap.
  const expectedObstacleCells = format === "v2" ? [[2, 6, 10]] : [[10], [6], [2]];
  const flowObstacles = flow.beats.filter((beat) => beat.type === "obstacle");
  assert.deepEqual(flowObstacles.map((beat) => beat.gridMask), expectedObstacleCells, `${format} obstacle mask must derive bounded source rows exactly once`);
  assert.equal(flowObstacles.every((beat) => Object.hasOwn(beat,"sourceGeometry")&&Object.hasOwn(beat,"gameplayGeometry")&&!Object.hasOwn(beat,"cells")),true);
  if(format==="v2"){assert.deepEqual(flowObstacles.map((beat)=>{const geometry=/** @type {Record<string,unknown>} */(beat.sourceGeometry);return[geometry.kind,geometry.x,geometry.width];}),[["v2_type_0",2,1]],"v2 START-only source evidence remains exact after END-marker skip");assert.deepEqual(flowObstacles.map((beat)=>{const geometry=/** @type {Record<string,unknown>} */(beat.gameplayGeometry);return[geometry.y,geometry.height];}),[[0,3]],"v2 START normalizes to the fixture-defined downward full-height occupancy");}
  const arc = flow.beats.find((beat) => beat.type === "arc");
  assert.deepEqual([arc?.startPlacement, arc?.endPlacement], [8, 0], `${format} arc head/tail must emit canonical cells exactly once`);
  assert.equal(typeof arc?.startNoteRef, "string", `${format} canonical arc placement must preserve raw-source note linking`);
  assert.equal(typeof arc?.endNoteRef, "string", `${format} canonical arc placement must preserve raw-source note linking`);
  const burst = flow.beats.find((beat) => beat.type === "burst");
  if (format === "v2") assert.equal(burst, undefined, "v2 has no native burst/chain record");
  else assert.deepEqual([burst?.placement, burst?.tailPlacement], [8, 0], `${format} burst/chain head/tail must emit canonical cells exactly once`);
}

// 0.1.1 m5ix.23: re-pinned for own-side hooks + density rules. A simultaneous
// both-hand pair is now ONE punch, never a guard; guards come only from a single
// up-left/up-right (direction 4/5) note on the bottom or middle source row, after
// enough emitted events for the 12% guard share cap. `guardLeadIn` supplies eight
// alternating middle-row straights (250 ms apart, 500 ms per hand) before beat 5.
/** @param {number} first */
const guardLeadIn = (first) => Array.from({ length: 8 }, (_, index) => ({ start: first + index * 0.5, x: 1 + (index % 2), y: 1, cell: 5 + (index % 2), hand: index % 2 ? "right" : "left", direction: 1, sourceIndex: index }));
const pairSummary = {
  colorNotes: [
    { start: 1, x: 0, y: 0, cell: 0, hand: "left", direction: 8, sourceIndex: 0 },
    { start: 1, x: 3, y: 0, cell: 3, hand: "right", direction: 8, sourceIndex: 1 }
  ],
  bombNotes: [], obstacles: [], sliders: [], burstSliders: []
};
const pairConversion = await convertDifficulty(pairSummary, { ...options, songToken: "boxing-orientation-regression" });
for (const chart of /** @type {{mode:string,beats:Record<string,unknown>[]}[]} */ (pairConversion.charts).filter((entry) => entry.mode === "boxing")) {
  assert.deepEqual(chart.beats.map((beat) => beat.type), ["hook_left"], "a bottom-row both-hand pair becomes one bottom-row punch, not a guard");
  const target = /** @type {{targetCell:number,sourceCell:number,entryDirection:string}} */ (chart.beats[0].spatialTarget);
  // Source y=0 is the top-left bottom row, whose row recipe is the hook family; the
  // balanced-height recipe then picks the target row, and the hook stays on its own inner column.
  assert.deepEqual([target.targetCell % 4, target.sourceCell, target.entryDirection], [1, -1, "right"], "source bottom row must still transform to the top-left bottom row (own-side left hook)");
}
for (const rawTrace of /** @type {Record<string, unknown>[]} */ (pairConversion.traces)) assert.ok((/** @type {Record<string, unknown>[]} */ (rawTrace.events)).some((event) => event.merged === "both_hands_one_punch"), "the both-hand merge must be traced");

const guardSummary = {
  colorNotes: [...guardLeadIn(1), { start: 5, x: 0, y: 0, cell: 0, hand: "left", direction: 4, sourceIndex: 8 }],
  bombNotes: [], obstacles: [], sliders: [], burstSliders: []
};
const guardConversion = await convertDifficulty(guardSummary, { ...options, songToken: "boxing-orientation-guard" });
for (const chart of /** @type {{mode:string,beats:Record<string,unknown>[]}[]} */ (guardConversion.charts).filter((entry) => entry.mode === "boxing")) {
  const guard = /** @type {{guardTarget:{sourcePair:number[],leftCell:number,rightCell:number}}} */ (chart.beats.find((beat) => beat.type === "guard"));
  assert.deepEqual(guard.guardTarget.sourcePair, [8, 8], "Boxing must retain its existing single bottom-left to top-left transform");
  // z2tx: emitted guard target cells must never fall in columns 0 or 3 — the
  // center-only pair restriction is enforced across all Boxing charts.
  assert.equal(guard.guardTarget.leftCell % 4 === 0 || guard.guardTarget.leftCell % 4 === 3, false, "guard leftCell must be in a center column (1 or 2)");
  assert.equal(guard.guardTarget.rightCell % 4 === 0 || guard.guardTarget.rightCell % 4 === 3, false, "guard rightCell must be in a center column (1 or 2)");
}

// z2tx hostile fixture — guard sources on far-edge columns would force the
// old edge-pair fallback. With no obstacle blocking any of the three center pairs
// a legal center pair exists; we assert every emitted guard lands in a center
// column AND that the same input with the center pairs blocked still emits the
// bottom-row center pair rather than an edge-column pair.
{
  for (const edge of [{ x: 0, cell: 0, hand: "left", direction: 4, sourcePair: [8, 8] }, { x: 3, cell: 3, hand: "right", direction: 5, sourcePair: [11, 11] }]) {
    const hostileEdgeGuardSummary = {
      colorNotes: [...guardLeadIn(1), { start: 5, x: edge.x, y: 0, cell: edge.cell, hand: edge.hand, direction: edge.direction, sourceIndex: 8 }],
      bombNotes: [], obstacles: [], sliders: [], burstSliders: []
    };
    const hostileConversion = await convertDifficulty(hostileEdgeGuardSummary, { ...options, songToken: `z2tx-hostile-guard-${edge.x}` });
    const hostileBoxingCharts = /** @type {Record<string, unknown>[]} */ (hostileConversion.charts).filter((entry) => String(entry.mode) === "boxing");
    for (const rawChart of hostileBoxingCharts) {
      const beats = /** @type {Record<string, unknown>[]} */ (rawChart.beats);
      const guards = beats.filter((beat) => beat.type === "guard");
      assert.equal(guards.length, 1, "z2tx: the edge-column guard source must still emit a guard");
      for (const guard of guards) {
        const target = /** @type {{leftCell:number,rightCell:number,sourcePair:number[]}} */ (/** @type {unknown} */ (guard.guardTarget));
        assert.deepEqual(target.sourcePair, edge.sourcePair, "z2tx: the edge source cell is kept as lineage");
        assert.equal(Number(target.leftCell) % 4 === 0 || Number(target.leftCell) % 4 === 3, false, "z2tx: no emitted guard leftCell may sit in column 0 or 3");
        assert.equal(Number(target.rightCell) % 4 === 0 || Number(target.rightCell) % 4 === 3, false, "z2tx: no emitted guard rightCell may sit in column 0 or 3");
      }
    }
  }

  // Blocked-center variant: obstacles cover all center pairs, but guards are
  // special notes and must still target the bottom-row center pair.
  const blockCentersSummary = {
    colorNotes: [...guardLeadIn(0.5), { start: 5, x: 0, y: 0, cell: 0, hand: "left", direction: 4, sourceIndex: 8 }],
    bombNotes: [],
    obstacles: [
      { start: 4.9, duration: 0.2, sourceGeometry: { schema: "aerobeat/obstacle_source_geometry", version: 1, coordinateSpace: "beatsaber_v3_obstacle_rect", kind: "v3_rect", x: 1, y: 0, width: 2, height: 1 }, gameplayGeometry: { schema: "aerobeat/obstacle_gameplay_geometry", version: 1, coordinateSpace: "aerobeat_top_left_grid", x: 1, y: 0, width: 2, height: 1 }, sourceIndex: 0 },
      { start: 4.9, duration: 0.2, sourceGeometry: { schema: "aerobeat/obstacle_source_geometry", version: 1, coordinateSpace: "beatsaber_v3_obstacle_rect", kind: "v3_rect", x: 1, y: 1, width: 2, height: 1 }, gameplayGeometry: { schema: "aerobeat/obstacle_gameplay_geometry", version: 1, coordinateSpace: "aerobeat_top_left_grid", x: 1, y: 1, width: 2, height: 1 }, sourceIndex: 1 },
      { start: 4.9, duration: 0.2, sourceGeometry: { schema: "aerobeat/obstacle_source_geometry", version: 1, coordinateSpace: "beatsaber_v3_obstacle_rect", kind: "v3_rect", x: 1, y: 2, width: 2, height: 1 }, gameplayGeometry: { schema: "aerobeat/obstacle_gameplay_geometry", version: 1, coordinateSpace: "aerobeat_top_left_grid", x: 1, y: 2, width: 2, height: 1 }, sourceIndex: 2 }
    ],
    sliders: [], burstSliders: []
  };
  const blockedConversion = await convertDifficulty(blockCentersSummary, { ...options, songToken: "z2tx-blocked-centers" });
  for (const rawTrace of /** @type {Record<string, unknown>[]} */ (blockedConversion.traces)) {
    const events = /** @type {Record<string, unknown>[]} */ (rawTrace.events);
    assert.ok(events.some((event) => String(event.action) === "emit" && String(event.kind) === "guard" && JSON.stringify(event.generatedPair) === JSON.stringify([9, 10])), "z2tx: blocked center pairs must still emit a bottom-row guard");
  }
  const blockedBoxingCharts = /** @type {Record<string, unknown>[]} */ (blockedConversion.charts).filter((entry) => String(entry.mode) === "boxing");
  for (const rawChart of blockedBoxingCharts) {
    const beats = /** @type {Record<string, unknown>[]} */ (rawChart.beats);
    assert.equal(beats.filter((beat) => beat.type === "guard").length, 1, "z2tx: bottom-row guard must emit despite blocked center pair");
  }
}

const evidence = JSON.parse(await readFile(new URL("../fixtures/flow-orientation-3c9d-easy-v1.json", import.meta.url), "utf8"));
assert.equal(evidence.schema, "aerobeat/flow_orientation_evidence");
assert.equal(evidence.source.mapId, "3C9D");
assert.equal(evidence.source.versionHash, "5662f64a12c76a3dd11a5f6ee22611608cd06760");
assert.equal(evidence.source.characteristic, "Standard");
assert.equal(evidence.source.difficulty, "Easy");
const evidenceSummary = {
  colorNotes: evidence.notes.map((note) => ({ sourceIndex: note.sourceIndex, start: note.beat, x: note.x, y: note.y, cell: note.cell, hand: note.hand, direction: note.direction, angleOffset: 0, hasAngleOffset: false })),
  bombNotes: [], obstacles: [], sliders: [], burstSliders: []
};
const evidenceConversion = await convertDifficulty(evidenceSummary, {
  ...options,
  songToken: "3c9d",
  sourceId: evidence.source.mapId,
  sourceVersionHash: evidence.source.versionHash,
  sourceDifficultyPath: evidence.source.difficultyPath
});
const evidenceFlow = /** @type {{schemaId:string,schemaVersion:number,rulesetId:string,rulesetVariants:string[],contentHash:string,beats:Record<string,unknown>[]}} */ (evidenceConversion.charts.find((chart) => chart.mode === "flow"));
assert.deepEqual([evidenceConversion.package.schemaId,evidenceConversion.package.schemaVersion,evidenceConversion.package.packageVersion],[evidence.successor.packageSchemaId,evidence.successor.packageSchemaVersion,evidence.successor.packageVersion]);
assert.deepEqual([evidenceFlow.schemaId,evidenceFlow.schemaVersion,evidenceFlow.rulesetId,evidenceFlow.rulesetVariants],[evidence.successor.flowChartSchemaId,evidence.successor.flowChartSchemaVersion,evidence.successor.rulesetId,evidence.successor.rulesetVariants]);
assert.equal(evidenceFlow.contentHash,evidence.successor.flowContentHash);
// 0.1.1 m5ix.23: re-pinned for own-side hooks + density rules. The 3C9D Boxing charts
// (all hooks) moved to their own-side inner column, so the package and semantic hashes
// that bind them changed (fixture packageHash 58e3c31b…, semanticParityHash 46fe6e52…).
// The Flow content hash above stays bound to the unchanged fixture value.
// 0.1.1 m5ix.25: VR Boxing chart added (package 7b0f8984…, semantic 5b0bc307…).
assert.equal(evidenceConversion.packageHash,"sha256:9b3ab613e5a7d6df4040c6cd068a1844eabb128e56986e48d4cb69e1abca11fe");
assert.equal(await semanticParityHash(evidenceConversion.package),"sha256:07b98a0413d2c8fc8eee8a5cbca57269e8f61a5156777042d7b516c224c3ac2d");
const actualPlacements = evidenceFlow.beats.map((beat) => beat.placement);
assert.deepEqual(actualPlacements, evidence.notes.map((note) => note.canonicalCell), "sanitized 3C9D first Easy notes must match canonical source-view row orientation");
assert.equal(evidenceFlow.beats.find((beat) => beat.start === 21)?.placement, 11, "3C9D Easy beat 21 x=3,y=0 must emit cell 11");
assert.notEqual(evidenceFlow.beats.find((beat) => beat.start === 21)?.placement, 3, "3C9D Easy beat 21 must not retain the raw bottom-origin cell");

console.log("Flow orientation validation passed for v2/v3/v4 notes, bombs, arcs, bursts/chains, obstacles, Boxing non-regression, and sanitized 3C9D Standard Easy evidence.");

/** @param {"v2"|"v3"|"v4"} format */
function orientationBeatmap(format) {
  if (format === "v2") return {
    _version: "2.6.0",
    _notes: [
      { _time: 1, _lineIndex: 0, _lineLayer: 0, _type: 0, _cutDirection: 1 },
      { _time: 2, _lineIndex: 0, _lineLayer: 1, _type: 0, _cutDirection: 1 },
      { _time: 3, _lineIndex: 0, _lineLayer: 2, _type: 0, _cutDirection: 1 },
      { _time: 4, _lineIndex: 1, _lineLayer: 0, _type: 3, _cutDirection: 8 },
      { _time: 5, _lineIndex: 1, _lineLayer: 1, _type: 3, _cutDirection: 8 },
      { _time: 6, _lineIndex: 1, _lineLayer: 2, _type: 3, _cutDirection: 8 }
    ],
    // t7sv: legacy v2 obstacle STARTs only; `_type:1` END markers are skipped at
    // parse time so the paired terminator at beat 8 produces no obstacle.
    _obstacles: [
      { _time: 7, _duration: 1, _lineIndex: 2, _type: 0, _width: 1 },
      { _time: 8, _duration: 1, _lineIndex: 2, _type: 1, _width: 1 }
    ],
    _sliders: [{ _headTime: 1, _tailTime: 3, _headLineIndex: 0, _headLineLayer: 0, _tailLineIndex: 0, _tailLineLayer: 2, _colorType: 0, _headCutDirection: 1, _tailCutDirection: 1 }]
  };
  if (format === "v3") return {
    version: "3.3.0",
    colorNotes: [0, 1, 2].map((y, index) => ({ b: index + 1, x: 0, y, c: 0, d: 1 })),
    bombNotes: [0, 1, 2].map((y, index) => ({ b: index + 4, x: 1, y })),
    obstacles: [0, 1, 2].map((y, index) => ({ b: index + 7, d: 1, x: 2, y, w: 1, h: 1 })),
    sliders: [{ b: 1, tb: 3, x: 0, y: 0, tx: 0, ty: 2, c: 0, d: 1, tc: 1 }],
    burstSliders: [{ b: 1, tb: 3, x: 0, y: 0, tx: 0, ty: 2, c: 0, d: 1, sc: 3 }]
  };
  return {
    version: "4.0.0",
    colorNotesData: [0, 1, 2].map((y) => ({ x: 0, y, c: 0, d: 1 })),
    colorNotes: [0, 1, 2].map((_, index) => ({ b: index + 1, i: index })),
    bombNotesData: [0, 1, 2].map((y) => ({ x: 1, y })),
    bombNotes: [0, 1, 2].map((_, index) => ({ b: index + 4, i: index })),
    obstaclesData: [0, 1, 2].map((y) => ({ d: 1, x: 2, y, w: 1, h: 1 })),
    obstacles: [0, 1, 2].map((_, index) => ({ b: index + 7, i: index })),
    arcsData: [{ m: 1, tm: 1, a: 0 }],
    arcs: [{ hb: 1, tb: 3, hi: 0, ti: 2, ai: 0 }],
    chainsData: [{ tx: 0, ty: 2, c: 3 }],
    chains: [{ hb: 1, tb: 3, i: 0, ci: 0 }]
  };
}
