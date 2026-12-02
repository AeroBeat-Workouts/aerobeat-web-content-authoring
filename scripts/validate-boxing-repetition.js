// @ts-check
import assert from "node:assert/strict";
import { convertDifficulty, deriveBeatSaberSpawnTiming, validateAuthoredPackage } from "../src/index.js";

const hash = `sha256:${"0".repeat(64)}`;
const options = { difficulty: /** @type {const} */ ("Hard"), songToken: "repetition", songName: "Repetition", bpm: 120, noteJumpMovementSpeed: 10, noteJumpStartBeatOffset: 1, spawnTiming: deriveBeatSaberSpawnTiming(120, 10, 1), sourceProvider: "synthetic", sourceId: "repetition", sourceVersionHash: "0".repeat(40), sourceInfoFormat: /** @type {const} */ ("v2"), sourceInfoVersion: "2.1.0", sourceInfoHash: hash, sourceDifficultyPath: "Hard.dat", sourceBeatmapFormat: /** @type {const} */ ("v3"), sourceBeatmapVersion: "3.3.0", sourceDifficultyHash: hash, notePalette: null };
// 0.1.1 m5ix.23: guards now come only from a single up-left/up-right (direction 4/5) note on the bottom or
// middle row, capped at 12% of emitted events. Nine opening punches (including the L-L-L run) let the first
// guard of the later guard run emit; every following guard candidate in that run is a repeated guard.
const notes = [
  [1, "left", 5, 8], [2, "left", 5, 8], [3, "left", 5, 8], [4, "right", 6, 8],
  [5, "left", 1, 8], [6, "right", 2, 8], [7, "left", 5, 8], [8, "right", 6, 8], [9, "left", 5, 8],
  [11, "left", 4, 4], [13, "right", 7, 5], [15, "left", 4, 4], [17, "right", 7, 5], [19, "left", 4, 4], [21, "right", 7, 5], [23, "left", 4, 4],
  [25, "right", 6, 8], [26, "left", 5, 8]
].map(([start, hand, cell, direction], sourceIndex) => ({ start, hand, cell, direction, sourceIndex }));
const source = { colorNotes: notes, bombNotes: [], obstacles: [], sliders: [], burstSliders: [] };
const baseline = await convertDifficulty(source, options);
const zero = await convertDifficulty(source, { ...options, converterSettings: { repeatedPunchSwitchChancePercent: 0, repeatedGuardReplaceChancePercent: 0 } });
assert.equal(zero.packageHash, baseline.packageHash, "both explicit zero percentages preserve full package hash");
assert.deepEqual(zero.package, baseline.package);
const hundred = await convertDifficulty(source, { ...options, converterSettings: { repeatedPunchSwitchChancePercent: 100, repeatedGuardReplaceChancePercent: 100, sameHandPunchMinGapMs: 1000 } });
assert.equal((await validateAuthoredPackage(hundred.package)).valid, true);
const repeat = await convertDifficulty(source, { ...options, converterSettings: { repeatedPunchSwitchChancePercent: 100, repeatedGuardReplaceChancePercent: 100, sameHandPunchMinGapMs: 1000 } });
assert.equal(repeat.packageHash, hundred.packageHash, "seeded conversion is reproducible");
const boxing = /** @type {Record<string,unknown>} */ (hundred.charts.find((chart) => chart.mode === "boxing"));
const beats = /** @type {Record<string,unknown>[]} */ (boxing.beats);
const emitted = /** @type {Record<string,unknown>[]} */ (hundred.traces[0].events).filter((event) => event.action === "emit" && event.kind === "punch");
const switched = emitted.filter((event) => /** @type {Record<string,unknown> | undefined} */ (event.repetition)?.kind === "repeated_punch_switched");
const replaced = emitted.filter((event) => /** @type {Record<string,unknown> | undefined} */ (event.repetition)?.kind === "repeated_guard_replaced");
assert.ok(switched.length >= 1, "100% switches a repeated same-family/same-hand punch");
assert.ok(replaced.length >= 3, "100% replaces repeated guards with one punch each");
assert.equal(beats.filter((beat) => beat.type === "guard").length, 1, "only the first guard of the source guard run stays a guard");
assert.deepEqual(replaced.map((event) => /** @type {string[]} */ (event.sourceEventIds)[0]), ["note-010", "note-011", "note-012", "note-013", "note-014", "note-015"], "every repeated guard candidate after the first is replaced");
assert.deepEqual(new Set(replaced.map((event) => event.family)), new Set(["straight", "hook", "uppercut"]), "seeded guard replacements cover each family");
for (const event of [...switched, ...replaced]) {
  const authored = beats.find((beat) => beat.eventId === event.eventId);
  assert.ok(authored, "emitted trace resolves to a scored beat");
  assert.equal(authored.type, `${event.family}_${event.hand}`);
  assert.deepEqual(authored.sourceEventIds, event.sourceEventIds, "lineage is unchanged source evidence");
  assert.ok(/** @type {number[]} */ (/** @type {Record<string,unknown>} */ (authored.spatialTarget).acceptedSubcells).length > 0);
}
assert.equal(switched[0].hand, "right");
const switchedIds = switched.map((event) => /** @type {string[]} */ (event.sourceEventIds)[0]);
assert.ok(switchedIds.includes("note-001"), "source left-left run flips the later emitted punch");
const switchedOrDropped = /** @type {Record<string,unknown>[]} */ (hundred.traces[0].events).filter((event) => /** @type {string[]} */ (event.sourceEventIds).includes("note-002"));
assert.equal(switchedOrDropped[0].hand, "left", "third source-left punch stays left after the emitted second punch switched right; LLL becomes LRL");
assert.equal(switchedOrDropped[0].repetition, undefined, "do not flip the third punch back into a repeated emitted right hand");
const ms = (beat) => Number(beat.start) * 500;
const punches = beats.filter((beat) => /^(straight|hook|uppercut)_(left|right)$/u.test(String(beat.type)));
for (let i = 1; i < beats.length; i += 1) assert.ok(ms(beats[i]) - ms(beats[i - 1]) >= 249.9999, "event floor between consecutive Boxing events remains");
for (const hand of ["left", "right"]) {
  const handPunches = punches.filter((beat) => String(beat.type).endsWith(`_${hand}`));
  for (let i = 1; i < handPunches.length; i += 1) assert.ok(ms(handPunches[i]) - ms(handPunches[i - 1]) >= 999.9999, "same-hand gap remains");
}
assert.deepEqual(hundred.charts.find((chart) => chart.mode === "flow"), baseline.charts.find((chart) => chart.mode === "flow"));
const onlySwitch = await convertDifficulty(source, { ...options, converterSettings: { repeatedPunchSwitchChancePercent: 100 } });
assert.equal(/** @type {Record<string,unknown>[]} */ (onlySwitch.traces[0].events).filter((event) => /** @type {Record<string,unknown> | undefined} */ (event.repetition)?.kind === "repeated_guard_replaced").length, 0, "guard percentage stays independent");
// Without replacement, repeated guard candidates past the 12% share stay punches (row-recipe family), not guards.
const capped = /** @type {Record<string,unknown>[]} */ (onlySwitch.traces[0].events).filter((event) => event.action === "emit" && event.guardRule === "guard_share_cap");
assert.ok(capped.length >= 1, "unreplaced repeated guards fall back to share-capped punches");
for (const event of capped) assert.equal(event.kind, "punch");
assert.equal(/** @type {Record<string,unknown>[]} */ (onlySwitch.charts.find((chart) => chart.mode === "boxing")?.beats).filter((beat) => beat.type === "guard").length, beats.filter((beat) => beat.type === "guard").length, "guard count is set by the share cap, not by replacement");
const onlyGuard = await convertDifficulty(source, { ...options, converterSettings: { repeatedGuardReplaceChancePercent: 100 } });
assert.equal(/** @type {Record<string,unknown>[]} */ (onlyGuard.traces[0].events).filter((event) => /** @type {Record<string,unknown> | undefined} */ (event.repetition)?.kind === "repeated_punch_switched").length, 0, "punch percentage stays independent");
const halfOptions = { ...options, converterSettings: { repeatedPunchSwitchChancePercent: 50, repeatedGuardReplaceChancePercent: 50 } };
assert.equal((await convertDifficulty(source, halfOptions)).packageHash, (await convertDifficulty(source, halfOptions)).packageHash, "intermediate seeded chance is repeatable");
/** @param {number[][]} cells @param {string[]} hands */
const makeSource = (cells, hands) => ({ colorNotes: cells.flatMap((group, index) => group.map((cell, offset) => ({ start: 1 + index * 2, hand: hands[index], cell, direction: 8, sourceIndex: index * 2 + offset }))), bombNotes: [], obstacles: [], sliders: [], burstSliders: [] });
/** @param {Awaited<ReturnType<typeof convertDifficulty>>} result */
const boxingCharts = (result) => result.charts.filter((chart) => chart.mode === "boxing").map((chart) => ({ beats: /** @type {Record<string, unknown>[]} */ (chart.beats) }));
for (const [family, cell] of /** @type {const} */ ([["straight", 5], ["hook", 1], ["uppercut", 9]])) {
  for (const sourceHand of ["left", "right"]) {
    const opposite = sourceHand === "left" ? "right" : "left";
    const runSource = makeSource(Array.from({ length: 8 }, () => [cell]), Array(8).fill(sourceHand));
    const untouched = await convertDifficulty(runSource, options);
    for (const chance of [0, 50, 100]) {
      const runOptions = { ...options, converterSettings: { repeatedPunchSwitchChancePercent: chance } };
      const result = await convertDifficulty(runSource, runOptions);
      assert.equal(result.packageHash, (await convertDifficulty(runSource, runOptions)).packageHash);
      if (chance === 0) assert.equal(result.packageHash, untouched.packageHash);
      // Stable source IDs are note-000, note-002, ...; 50% controls must include
      // both chosen and unchanged eligible candidates, not just repeat a hash.
      const expectedHands = chance === 0 ? Array(8).fill(sourceHand) : chance === 100 ? [sourceHand, opposite, sourceHand, opposite, sourceHand, opposite, sourceHand, opposite] : [sourceHand, sourceHand, sourceHand, opposite, sourceHand, opposite, sourceHand, opposite];
      assert.equal(boxingCharts(result).length, 3); // 0.1.1 m5ix.25: VR Boxing chart added
      for (const chart of boxingCharts(result)) {
        assert.deepEqual(chart.beats.map((beat) => beat.type), expectedHands.map((hand) => `${family}_${hand}`), `${family}/${sourceHand}/${chance}: actual scored identities, not family counts`);
        assert.deepEqual(chart.beats.map((beat) => beat.sourceEventIds), boxingCharts(untouched)[0].beats.map((beat) => beat.sourceEventIds));
      }
      for (const trace of result.traces.slice(0, 3)) {
        const events = /** @type {Record<string, unknown>[]} */ (trace.events);
        assert.equal(events.filter((event) => event.action === "emit").length, 8);
        for (const event of events.filter((event) => event.repetition)) {
          const repetition = /** @type {Record<string, unknown>} */ (event.repetition);
          assert.equal(repetition.sourceHand, sourceHand);
          assert.equal(repetition.hand, opposite);
          assert.equal(event.hand, opposite);
          assert.equal(event.family, family, "hand switch never becomes a family switch");
        }
      }
      assert.deepEqual(result.charts.find((chart) => chart.mode === "flow"), untouched.charts.find((chart) => chart.mode === "flow"));
    }
  }
}
// Assert the actual chronological emission output (event_min_gap / same-hand
// drops), not a pre-spacing alternation that could be broken by dropped candidates. Both spacing modes must retain the
// invariant, including repeats created by a previously switched source hand.
for (const [family, cell] of /** @type {const} */ ([["straight", 5], ["hook", 1], ["uppercut", 9]])) {
  for (const gap of [0, 1000]) {
    const dense = { ...source, colorNotes: Array.from({ length: 24 }, (_,sourceIndex) => ({ start: 1 + sourceIndex * 0.3, hand: sourceIndex % 3 === 2 ? "right" : "left", cell, direction: 8, sourceIndex })) };
    const result = await convertDifficulty(dense, { ...options, converterSettings: { repeatedPunchSwitchChancePercent: 100, sameHandPunchMinGapMs: gap } });
    assert.equal((await validateAuthoredPackage(result.package)).valid, true);
    for (const chart of boxingCharts(result)) {
      assert.ok(chart.beats.length >= 3 && chart.beats.length < dense.colorNotes.length, "exercise real optimizer/spacing drops");
      for (let index = 1; index < chart.beats.length; index++) {
        const previous = chart.beats[index - 1], current = chart.beats[index];
        assert.notEqual(current.type, previous.type, `${family}: final emitted same-family hands alternate despite drops`);
        assert.ok(Number(current.start) * 500 - Number(previous.start) * 500 >= 249.9999, "250 ms event floor");
      }
      for (const hand of ["left", "right"]) {
        const handBeats = chart.beats.filter((beat) => beat.type === `${family}_${hand}`);
        // gap 0 means the default 400 ms same-hand floor.
        for (let index = 1; index < handBeats.length; index++) assert.ok((Number(handBeats[index].start) - Number(handBeats[index - 1].start)) * 500 >= (gap || 400) - 0.0001);
      }
    }
  }
  const emergingRepeat = await convertDifficulty(makeSource([[cell], [cell], [cell]], ["left", "left", "right"]), { ...options, converterSettings: { repeatedPunchSwitchChancePercent: 100 } });
  for (const chart of boxingCharts(emergingRepeat)) assert.deepEqual(chart.beats.map((beat) => beat.type), [`${family}_left`, `${family}_right`, `${family}_left`], "a source-right successor must not repeat the newly emitted right hand");
}
// Guard boundaries: a guard is one direction-4 note on the middle row (source cell 5), and the
// 12% share cap needs eight emitted lead-in punches (alternating straights) before it.
const leadIn = Array.from({ length: 8 }, (_, index) => ({ start: 1 + index, hand: index % 2 ? "right" : "left", cell: index % 2 ? 6 : 5, direction: 8 }));
/** @param {[number, string, number, number?][]} items start, hand, source cell, cut direction */
const seqSource = (items) => ({ colorNotes: [...leadIn, ...items.map(([start, hand, cell, direction = 8]) => ({ start, hand, cell, direction }))].map((note, sourceIndex) => ({ ...note, sourceIndex })), bombNotes: [], obstacles: [], sliders: [], burstSliders: [] });
/** @param {{beats:Record<string, unknown>[]}} chart */
const afterLeadIn = (chart) => { assert.deepEqual(chart.beats.slice(0, 8).map((beat) => beat.type), leadIn.map((note) => `straight_${note.hand}`)); return chart.beats.slice(8).map((beat) => beat.type); };
// A guard 125 ms after a punch fails the 250 ms event floor. The next source-right punch must still
// see the emitted (switched) right punch, so it switches to left: the dropped guard did not reset it.
const droppedGuard = await convertDifficulty(seqSource([[10, "left", 5], [11, "left", 5], [11.25, "left", 5, 4], [12, "right", 6]]), { ...options, converterSettings: { repeatedPunchSwitchChancePercent: 100, sameHandPunchMinGapMs: 1000 } });
assert.ok(/** @type {Record<string,unknown>[]} */ (droppedGuard.traces[0].events).some((event) => event.action === "drop" && event.reason === "event_min_gap" && event.start === 11.25), "the guard candidate is really dropped by the event floor");
for (const chart of boxingCharts(droppedGuard)) assert.deepEqual(afterLeadIn(chart), ["straight_left", "straight_right", "straight_left"], "a rejected guard must not reset the previous emitted punch");
// Same-family opposite assigned hands are not repeats. A family change and an
// emitted guard reset eligibility; no guard replacement is enabled.
const boundaries = await convertDifficulty(seqSource([[10, "left", 5], [12, "right", 6], [14, "right", 2], [16, "left", 5, 4], [18, "left", 5], [20, "left", 5]]), { ...options, converterSettings: { repeatedPunchSwitchChancePercent: 100 } });
for (const chart of boxingCharts(boundaries)) assert.deepEqual(afterLeadIn(chart), ["straight_left", "straight_right", "hook_right", "guard", "straight_left", "straight_right"]);
const resetSource = seqSource([[10, "left", 5], [12, "left", 5, 4], [14, "left", 5]]);
for (const kneeStrikeChancePercent of [0, 100]) {
  const reset = await convertDifficulty(resetSource, { ...options, converterSettings: { repeatedPunchSwitchChancePercent: 100, kneeStrikeChancePercent } });
  const charts = boxingCharts(reset);
  assert.deepEqual(afterLeadIn(charts[0]), ["straight_left", "guard", "straight_left"], "emitted guard breaks an otherwise repeated same-family/hand run");
  assert.deepEqual(afterLeadIn(charts[1]), ["straight_left", kneeStrikeChancePercent ? "knee_left" : "guard", "straight_left"], "emitted knee also breaks the punch run");
}
console.log(`Boxing repetition zero identity, 100% ${switched.length} switches/${replaced.length} guard replacements, all-family/source-hand 0/50/100 controls, emitted/optimizer/guard/knee boundaries, determinism and spacing passed.`);
