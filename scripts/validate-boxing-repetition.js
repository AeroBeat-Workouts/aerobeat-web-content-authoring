// @ts-check
import assert from "node:assert/strict";
import { convertDifficulty, deriveBeatSaberSpawnTiming, validateAuthoredPackage } from "../src/index.js";

const hash = `sha256:${"0".repeat(64)}`;
const options = { difficulty: /** @type {const} */ ("Hard"), songToken: "repetition", songName: "Repetition", bpm: 120, noteJumpMovementSpeed: 10, noteJumpStartBeatOffset: 1, spawnTiming: deriveBeatSaberSpawnTiming(120, 10, 1), sourceProvider: "synthetic", sourceId: "repetition", sourceVersionHash: "0".repeat(40), sourceInfoFormat: /** @type {const} */ ("v2"), sourceInfoVersion: "2.1.0", sourceInfoHash: hash, sourceDifficultyPath: "Hard.dat", sourceBeatmapFormat: /** @type {const} */ ("v3"), sourceBeatmapVersion: "3.3.0", sourceDifficultyHash: hash, notePalette: null };
const notes = [
  [1, "left", 5], [2, "left", 5], [3, "left", 5], [4, "right", 6],
  [6, "left", 9], [7, "right", 10], [9, "left", 5], [9, "right", 6],
  [11, "left", 1], [11, "right", 2], [13, "left", 9], [13, "right", 10],
  [15, "left", 5], [15, "right", 6], [17, "left", 1], [17, "right", 2],
  [19, "left", 9], [19, "right", 10], [21, "left", 5], [21, "right", 6],
  [23, "left", 1], [23, "right", 2]
].map(([start, hand, cell], sourceIndex) => ({ start, hand, cell, direction: 8, sourceIndex }));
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
for (let i = 1; i < punches.length; i += 1) assert.ok(ms(punches[i]) - ms(punches[i - 1]) >= 359.9999, "global punch gap remains");
for (const hand of ["left", "right"]) {
  const handPunches = punches.filter((beat) => String(beat.type).endsWith(`_${hand}`));
  for (let i = 1; i < handPunches.length; i += 1) assert.ok(ms(handPunches[i]) - ms(handPunches[i - 1]) >= 999.9999, "same-hand gap remains");
}
assert.deepEqual(hundred.charts.find((chart) => chart.mode === "flow"), baseline.charts.find((chart) => chart.mode === "flow"));
const onlySwitch = await convertDifficulty(source, { ...options, converterSettings: { repeatedPunchSwitchChancePercent: 100 } });
assert.equal(/** @type {Record<string,unknown>[]} */ (onlySwitch.traces[0].events).filter((event) => /** @type {Record<string,unknown> | undefined} */ (event.repetition)?.kind === "repeated_guard_replaced").length, 0, "guard percentage stays independent");
const onlyGuard = await convertDifficulty(source, { ...options, converterSettings: { repeatedGuardReplaceChancePercent: 100 } });
assert.equal(/** @type {Record<string,unknown>[]} */ (onlyGuard.traces[0].events).filter((event) => /** @type {Record<string,unknown> | undefined} */ (event.repetition)?.kind === "repeated_punch_switched").length, 0, "punch percentage stays independent");
const halfOptions = { ...options, converterSettings: { repeatedPunchSwitchChancePercent: 50, repeatedGuardReplaceChancePercent: 50 } };
assert.equal((await convertDifficulty(source, halfOptions)).packageHash, (await convertDifficulty(source, halfOptions)).packageHash, "intermediate seeded chance is repeatable");
/** @param {number[][]} cells @param {string[]} hands */
const makeSource = (cells, hands) => ({ colorNotes: cells.flatMap((group, index) => group.map((cell, offset) => ({ start: 1 + index * 2, hand: hands[index] === "guard" ? (offset === 0 ? "left" : "right") : hands[index], cell, direction: 8, sourceIndex: index * 2 + offset }))), bombNotes: [], obstacles: [], sliders: [], burstSliders: [] });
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
      assert.equal(boxingCharts(result).length, 2);
      for (const chart of boxingCharts(result)) {
        assert.deepEqual(chart.beats.map((beat) => beat.type), expectedHands.map((hand) => `${family}_${hand}`), `${family}/${sourceHand}/${chance}: actual scored identities, not family counts`);
        assert.deepEqual(chart.beats.map((beat) => beat.sourceEventIds), boxingCharts(untouched)[0].beats.map((beat) => beat.sourceEventIds));
      }
      for (const trace of result.traces.slice(0, 2)) {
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
// Assert the actual optimizer output, not a pre-optimizer alternation that
// could be broken by dropped candidates. Both spacing modes must retain the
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
        assert.ok(Number(current.start) * 500 - Number(previous.start) * 500 >= 359.9999);
      }
      for (const hand of ["left", "right"]) {
        const handBeats = chart.beats.filter((beat) => beat.type === `${family}_${hand}`);
        for (let index = 1; index < handBeats.length; index++) assert.ok((Number(handBeats[index].start) - Number(handBeats[index - 1].start)) * 500 >= gap - 0.0001);
      }
    }
  }
  const emergingRepeat = await convertDifficulty(makeSource([[cell], [cell], [cell]], ["left", "left", "right"]), { ...options, converterSettings: { repeatedPunchSwitchChancePercent: 100 } });
  for (const chart of boxingCharts(emergingRepeat)) assert.deepEqual(chart.beats.map((beat) => beat.type), [`${family}_left`, `${family}_right`, `${family}_left`], "a source-right successor must not repeat the newly emitted right hand");
}
const droppedGuardSource = makeSource([[5], [5], [5, 6], [5]], ["left", "left", "guard", "left"]);
droppedGuardSource.colorNotes.forEach((note) => { note.start = [1, 2, 2.5, 3][Math.floor(note.sourceIndex / 2)]; });
const droppedGuard = await convertDifficulty(droppedGuardSource, { ...options, converterSettings: { repeatedPunchSwitchChancePercent: 100, sameHandPunchMinGapMs: 1000 } });
for (const chart of boxingCharts(droppedGuard)) assert.deepEqual(chart.beats.map((beat) => beat.type), ["straight_left", "straight_right", "straight_left"], "a rejected guard must not reset the previous emitted punch");
// Same-family opposite assigned hands are not repeats. A family change and an
// emitted guard reset eligibility; no guard replacement is enabled.
const boundaries = await convertDifficulty(makeSource([[5], [6], [2], [5, 6], [5], [5]], ["left", "right", "right", "guard", "left", "left"]), { ...options, converterSettings: { repeatedPunchSwitchChancePercent: 100 } });
for (const chart of boxingCharts(boundaries)) assert.deepEqual(chart.beats.map((beat) => beat.type), ["straight_left", "straight_right", "hook_right", "guard", "straight_left", "straight_right"]);
const resetSource = makeSource([[5], [5, 6], [5]], ["left", "guard", "left"]);
for (const kneeStrikeChancePercent of [0, 100]) {
  const reset = await convertDifficulty(resetSource, { ...options, converterSettings: { repeatedPunchSwitchChancePercent: 100, kneeStrikeChancePercent } });
  const charts = boxingCharts(reset);
  assert.deepEqual(charts[0].beats.map((beat) => beat.type), ["straight_left", "guard", "straight_left"], "emitted guard breaks an otherwise repeated same-family/hand run");
  assert.deepEqual(charts[1].beats.map((beat) => beat.type), ["straight_left", kneeStrikeChancePercent ? "knee_left" : "guard", "straight_left"], "emitted knee also breaks the punch run");
}
console.log(`Boxing repetition zero identity, 100% ${switched.length} switches/${replaced.length} guard replacements, all-family/source-hand 0/50/100 controls, emitted/optimizer/guard/knee boundaries, determinism and spacing passed.`);
