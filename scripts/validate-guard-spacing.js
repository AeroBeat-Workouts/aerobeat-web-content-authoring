// @ts-check

import assert from "node:assert/strict";
import { canonicalConverterProfile, canonicalJson, convertDifficulty, deriveBeatSaberSpawnTiming, normalizeConverterProfile, sha256Hex, validateAuthoredPackage } from "../src/index.js";

const sourceHash = `sha256:${"0".repeat(64)}`;
const options = { difficulty: /** @type {const} */ ("Hard"), songToken: "guard-spacing", songName: "Guard Spacing", bpm: 120, noteJumpMovementSpeed: 10, noteJumpStartBeatOffset: 1, spawnTiming: deriveBeatSaberSpawnTiming(120, 10, 1), sourceProvider: "synthetic", sourceId: "guard-spacing", sourceVersionHash: "0".repeat(40), sourceInfoFormat: /** @type {const} */ ("v2"), sourceInfoVersion: "2.1.0", sourceInfoHash: sourceHash, sourceDifficultyPath: "Hard.dat", sourceBeatmapFormat: /** @type {const} */ ("v3"), sourceBeatmapVersion: "3.3.0", sourceDifficultyHash: sourceHash, notePalette: null };
// 0.1.1 m5ix.23: guards come only from a SINGLE Beat Saber up-left (4) / up-right (5) note on the
// bottom or middle row, and only once guards stay within the 12% share cap of emitted events
// (guardsEmitted + 1 <= 0.12 * (emitted + 1)), so eight alternating straight punches (bpm 120,
// 0.5-beat = 250 ms event spacing, 500 ms per hand, middle-row cells 5/6, direction 8) lead into
// the guard under test. No uppercut precedes it, so "no_guard_after_uppercut" never applies.
const leadIn = Array.from({ length: 8 }, (_, index) => ({ start: 1 + index * 0.5, cell: index % 2 ? 6 : 5, hand: index % 2 ? "right" : "left", direction: 8, sourceIndex: index }));
/** @param {Record<string, unknown>[]} finalNotes @param {number} [leadCount] */
const withLeadIn = (finalNotes, leadCount = leadIn.length) => ({ colorNotes: [...leadIn.slice(0, leadCount), ...finalNotes.map((note, index) => ({ ...note, sourceIndex: leadCount + index }))], bombNotes: [], obstacles: [], sliders: [], burstSliders: [] });
// Single up-left note, bottom-row source cell 1 (top-left cell 9).
const summary = withLeadIn([{ start: 5, cell: 1, hand: "left", direction: 4 }]);
/** @param {{charts:Record<string, unknown>[]}} result */
const boxingBeats = (result) => /** @type {Record<string, unknown>[]} */ (result.charts.find((entry) => entry.mode === "boxing")?.beats ?? []);
/** @param {{charts:Record<string, unknown>[]}} result */
const guardsOf = (result) => boxingBeats(result).filter((beat) => beat.type === "guard");

/** @param {number} spacing */
async function profileFor(spacing) {
  const body = { schema: "aerobeat/prototype_profile", version: 1, profileId: `aero.converter.guard-spacing-${spacing}`, profileVersion: "1.0.0", class: "converter_regeneration", settings: { guardRelocationRadius: 8, reachAllowanceSubcells: 8, guardSpacing: spacing } };
  return normalizeConverterProfile({ ...body, label: `Guard spacing ${spacing}`, experimental: true, contentHash: await sha256Hex(canonicalJson(body)) });
}

for (const spacing of [0, 0.5, 1, 2]) {
  const profile = await profileFor(spacing);
  const result = await convertDifficulty(summary, { ...options, converterProfile: profile });
  const chart = result.charts.find((entry) => entry.mode === "boxing");
  assert.ok(chart, "Boxing chart must be emitted");
  assert.equal(guardsOf(result).length, 1, `spacing ${spacing} must emit exactly the guard under test`);
  const guard = /** @type {{guardTarget:{leftCell:number,rightCell:number,spacing:number,sourcePair:number[]}}} */ (/** @type {unknown} */ (guardsOf(result)[0]));
  assert.ok(guard, `spacing ${spacing} must emit a guard`);
  assert.deepEqual(guard.guardTarget.sourcePair, [9, 9], "a single-note guard uses its one source cell for both sides of the lineage pair");
  assert.equal(guard.guardTarget.spacing, spacing);
  // Even a zero spacing request must leave each hand in its own column.
  assert.notEqual(guard.guardTarget.leftCell, guard.guardTarget.rightCell, "guard hands must never overlap on the opposite side");
  assert.ok([guard.guardTarget.leftCell, guard.guardTarget.rightCell].every((cell) => Number.isInteger(cell) && cell >= 0 && cell <= 11));
  // Linear spacing is clamped to each hand's own side; row 2 is always fixed.
  assert.deepEqual([guard.guardTarget.leftCell, guard.guardTarget.rightCell], spacing < 1.5 ? [9, 10] : [8, 11]);
  assert.equal((await validateAuthoredPackage(result.package)).valid, true, `spacing ${spacing} package must validate`);
  const rerun = await convertDifficulty(summary, { ...options, converterProfile: profile });
  assert.equal(result.packageHash, rerun.packageHash, `spacing ${spacing} must be deterministic`);
}
const overrideProfile = await profileFor(1);
for (const spacing of [0, 2]) {
  const overridden = await convertDifficulty(summary, { ...options, converterProfile: overrideProfile, converterSettings: { guardSpacing: spacing } });
  const boxing = overridden.charts.find((entry) => entry.mode === "boxing");
  assert.ok(boxing, "Boxing chart must be emitted");
  assert.equal(guardsOf(overridden).length, 1, `override ${spacing} must emit exactly the guard under test`);
  const guard = /** @type {{guardTarget:{spacing:number}}} */ (/** @type {unknown} */ (guardsOf(overridden)[0]));
  assert.equal(guard.guardTarget.spacing, spacing, "runtime spacing must override profile spacing");
  assert.equal(/** @type {{guardRelocationRadius:number}} */ (overridden.traces[0].optimizer).guardRelocationRadius, 8, "profile relocation must remain authoritative");
  assert.equal((await validateAuthoredPackage(overridden.package)).valid, true);
}
const noProfileOverride = await convertDifficulty(summary, { ...options, converterSettings: { guardSpacing: 2 } });
assert.equal(guardsOf(noProfileOverride).length, 1, "no-profile override must emit exactly the guard under test");
const noProfileGuard = /** @type {{guardTarget:{spacing:number}}} */ (/** @type {unknown} */ (guardsOf(noProfileOverride)[0]));
assert.equal(noProfileGuard.guardTarget.spacing, 2, "runtime settings apply without a converter profile");
// "Reversed source hands": a left-hand up-right note in the RIGHT inner column (source cell 2,
// top-left cell 10). Single-note lineage is [cell, cell]; target hands still never swap.
const reversedSource = withLeadIn([{ start: 5, cell: 2, hand: "left", direction: 5 }]);
const reversed = await convertDifficulty(reversedSource, options);
assert.equal(guardsOf(reversed).length, 1, "reversed source emits exactly one guard");
const reversedGuard = guardsOf(reversed)[0];
assert.ok(reversedGuard, "reversed source notes still author a guard");
const reversedTarget = /** @type {{leftCell:number,rightCell:number,sourcePair:number[]}} */ (reversedGuard.guardTarget);
assert.deepEqual(reversedTarget.sourcePair, [10, 10], "single-note guard lineage is the note's own cell on both sides, regardless of hand");
assert.deepEqual([reversedTarget.leftCell, reversedTarget.rightCell], [9, 10], "reversed source never swaps target hands");
assert.ok(reversedTarget.leftCell < reversedTarget.rightCell && Math.floor(reversedTarget.leftCell / 4) === Math.floor(reversedTarget.rightCell / 4), "guard targets stay same-row with left < right");
assert.equal(Object.hasOwn(reversedTarget, "crossed"), false);
assert.equal(Object.hasOwn(reversedGuard, "modifier"), false);
assert.equal(Object.hasOwn((/** @type {Record<string,unknown>[]} */ (reversed.traces[0].events)).find((event) => event.kind === "guard") ?? {}, "crossed"), false);
assert.deepEqual((/** @type {{modifiers:string[]}} */ (reversed.charts[0].prototype)).modifiers, []);
assert.equal((await validateAuthoredPackage(reversed.package)).valid, true, "reversed source must persist a valid same-side map");
const crossedTarget = structuredClone(reversed.package);
const invalidGuard = /** @type {Record<string,unknown>} */ ((/** @type {Record<string,unknown>[]} */ (crossedTarget.charts[0].beats)).find((beat) => beat.type === "guard"));
const invalidTarget = /** @type {Record<string,unknown>} */ (invalidGuard.guardTarget);
invalidTarget.leftCell = 10; invalidTarget.rightCell = 9;
assert.ok((await validateAuthoredPackage(crossedTarget)).issues.some((issue) => issue.code === "guard_target_invalid"), "validator rejects reversed target even when no crossing flag remains");
for (const invalid of [-1, 3, -0.5, "1", null]) {
  const body = { schema: "aerobeat/prototype_profile", version: 1, profileId: "aero.converter.guard-spacing-invalid", profileVersion: "1.0.0", class: "converter_regeneration", settings: { guardRelocationRadius: 8, reachAllowanceSubcells: 8, guardSpacing: invalid } };
  await assert.rejects(() => normalizeConverterProfile({ ...body, label: "Invalid guard spacing", experimental: true, contentHash: "0".repeat(64) }), /** @type {(error:unknown)=>boolean} */ ((error) => Boolean(error && typeof error === "object" && "code" in error && error.code === "converter_profile_settings_invalid")));
}
// Only single up-diagonal notes become guards: a simultaneous both-hand pair (even with up-left /
// up-right cuts on a guard-eligible row) is one punch, traced as merged both_hands_one_punch.
const bothHands = await convertDifficulty(withLeadIn([{ start: 5, cell: 1, hand: "left", direction: 4 }, { start: 5, cell: 2, hand: "right", direction: 5 }]), options);
assert.equal(guardsOf(bothHands).length, 0, "a both-hand simultaneous pair is never a guard");
const pairBeats = boxingBeats(bothHands).filter((beat) => Number(beat.start) === 5);
assert.equal(pairBeats.length, 1, "a both-hand pair emits exactly one Boxing event");
assert.match(String(pairBeats[0].type), /^(straight|hook|uppercut)_(left|right)$/u, "the both-hand pair becomes a punch");
assert.deepEqual(pairBeats[0].sourceEventIds, ["note-008", "note-009"], "the merged punch keeps both source notes as lineage");
const pairEmits = (/** @type {Record<string,unknown>[]} */ (bothHands.traces[0].events)).filter((event) => event.action === "emit" && Number(event.start) === 5);
assert.equal(pairEmits.length, 1);
assert.equal(pairEmits[0].kind, "punch");
assert.equal(pairEmits[0].merged, "both_hands_one_punch");
assert.equal(pairEmits[0].hand, "left", "the merged punch keeps alternation after the lead-in's right-hand punch");
assert.equal((await validateAuthoredPackage(bothHands.package)).valid, true);
// The lead-in length is load-bearing: with one fewer prior event the 12% guard share cap turns the
// same note into a punch (guardRule "guard_share_cap").
const capped = await convertDifficulty(withLeadIn([{ start: 5, cell: 1, hand: "left", direction: 4 }], leadIn.length - 1), options);
assert.equal(guardsOf(capped).length, 0, "guard share cap applies before enough prior events");
assert.equal((/** @type {Record<string,unknown>[]} */ (capped.traces[0].events)).find((event) => event.action === "emit" && Number(event.start) === 5)?.guardRule, "guard_share_cap");
// Regression: the canonical radius stays 1. A singleton cue supplies semantic paired
// anchors, independently of its original row/column/hand/direction. Source evidence stays raw.
assert.equal(canonicalConverterProfile.settings.guardRelocationRadius, 1);
assert.equal(canonicalConverterProfile.contentHash, "30428615e19b695e31b2b7ce931f692d541bfb5daf73c46c5db77ee9c76b4895");
for (const cell of [0, 1, 2, 3, 4, 5, 6, 7]) for (const hand of ["left", "right"]) for (const spacing of [0.25, 1]) {
  const direction = hand === "left" ? 4 : 5;
  const input = withLeadIn([{ start: 5, cell, hand, direction }]);
  const original = structuredClone(input);
  const result = await convertDifficulty(input, { ...options, converterProfile: canonicalConverterProfile, converterSettings: { guardSpacing: spacing } });
  assert.deepEqual(input, original, "mapping must not rewrite source notes");
  const sourceCell = (2 - Math.floor(cell / 4)) * 4 + cell % 4;
  for (const chart of result.charts.filter((chart) => chart.mode === "boxing")) {
    const beats = /** @type {Record<string, unknown>[]} */ (chart.beats);
    const guards = beats.filter((beat) => beat.type === "guard");
    assert.equal(guards.length, 1, `canonical singleton ${cell}/${hand}/${spacing} must emit in every Boxing variant`);
    const target = /** @type {{leftCell:number,rightCell:number,sourcePair:number[]}} */ (guards[0].guardTarget);
    assert.deepEqual([target.leftCell, target.rightCell], [9, 10]);
    assert.deepEqual(target.sourcePair, [sourceCell, sourceCell], "semantic anchors must not masquerade as authored source positions");
    assert.deepEqual(guards[0].sourceEventIds, ["note-008"]);
    assert.ok(guards.length <= 0.12 * beats.length, "guard cap remains active");
  }
  assert.equal((await validateAuthoredPackage(result.package)).valid, true);
  assert.equal(/** @type {{guardRelocationRadius:number}} */ (result.traces[0].optimizer).guardRelocationRadius, 1);
  const trace = /** @type {Record<string, unknown>[]} */ (result.traces[0].events);
  const emit = trace.find((event) => event.kind === "guard" && event.action === "emit");
  assert.deepEqual(emit?.sourcePair, [sourceCell, sourceCell]);
  assert.deepEqual(emit?.generatedPair, [9, 10]);
}
const canonicalOptions = { ...options, converterProfile: canonicalConverterProfile };
const canonical = await convertDifficulty(summary, canonicalOptions);
assert.equal(canonical.packageHash, (await convertDifficulty(summary, canonicalOptions)).packageHash, "canonical guard conversion stays deterministic");
const wide = await convertDifficulty(summary, { ...canonicalOptions, converterSettings: { guardSpacing: 2 } });
assert.equal(guardsOf(wide).length, 0, "radius1 must still reject moving each inner anchor two subcells to the outer pair");
assert.ok((/** @type {Record<string, unknown>[]} */ (wide.traces[0].events)).some((event) => event.reason === "guard_no_legal_pair"));
const canonicalCapped = await convertDifficulty(withLeadIn([{ start: 5, cell: 1, hand: "left", direction: 4 }], 7), canonicalOptions);
assert.equal(guardsOf(canonicalCapped).length, 0, "canonical mapping cannot bypass the share cap");
const tooSoon = await convertDifficulty(withLeadIn([{ start: 4.75, cell: 1, hand: "left", direction: 4 }]), canonicalOptions);
assert.equal(guardsOf(tooSoon).length, 0, "webcam guard must still wait 250ms after the previous event");
assert.ok((/** @type {Record<string, unknown>[]} */ (tooSoon.traces[0].events)).some((event) => event.reason === "event_min_gap"));
const afterUppercut = structuredClone(withLeadIn([{ start: 5, cell: 1, hand: "left", direction: 4 }]));
Object.assign(afterUppercut.colorNotes[7], { cell: 10 });
const uppercutResult = await convertDifficulty(afterUppercut, canonicalOptions);
assert.equal(guardsOf(uppercutResult).length, 0, "a guard immediately after an uppercut remains a punch");
assert.ok((/** @type {Record<string, unknown>[]} */ (uppercutResult.traces[0].events)).some((event) => event.guardRule === "no_guard_after_uppercut"));
const duplicateResult = await convertDifficulty(withLeadIn([{ start: 5, cell: 1, hand: "left", direction: 4 }, { start: 5, cell: 2, hand: "left", direction: 5 }]), canonicalOptions);
assert.equal(guardsOf(duplicateResult).length, 1, "same-hand duplicate collapse must still emit at most one guard");
assert.deepEqual(guardsOf(duplicateResult)[0].sourceEventIds, ["note-008", "note-009"]);
assert.ok((/** @type {Record<string, unknown>[]} */ (duplicateResult.traces[0].events)).some((event) => event.reason === "same_hand_simultaneous_stable_tiebreak"));
const canonicalPair = await convertDifficulty(withLeadIn([{ start: 5, cell: 1, hand: "left", direction: 4 }, { start: 5, cell: 2, hand: "right", direction: 5 }]), canonicalOptions);
assert.equal(guardsOf(canonicalPair).length, 0, "genuine paired source notes remain one punch, not semantic singleton anchors");
assert.equal(boxingBeats(canonicalPair).filter((beat) => beat.start === 5).length, 1);
console.log("Guard spacing, canonical singleton anchors, source evidence, radius rejection, timing/caps and dedup passed");
