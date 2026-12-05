// @ts-check
import assert from "node:assert/strict";
import { validateAuthoredPackage } from "../src/validator.js";

/** Energy may change only straight vertical placement and its derived hashes/traces.
 * @param {unknown} beforeValue @param {unknown} afterValue
 * @param {string} beforeHash @param {string} afterHash
 */
export async function assertStraightHeightPreservation(beforeValue, afterValue, beforeHash, afterHash) {
  const before = /** @type {{charts:Record<string,unknown>[],conversionTrace:unknown}} */ (beforeValue);
  const after = /** @type {{charts:Record<string,unknown>[],conversionTrace:unknown}} */ (afterValue);
  for (const [pkg, hash] of [[beforeValue, beforeHash], [afterValue, afterHash]]) {
    const verified = await validateAuthoredPackage(pkg);
    assert.equal(verified.valid, true, "actual package and every chart/trace hash must validate");
    assert.equal(verified.packageHash, hash, "package root must bind actual regenerated targets");
  }
  const { charts: _beforeCharts, conversionTrace: _beforeTrace, ...beforeRest } = before;
  const { charts: _afterCharts, conversionTrace: _afterTrace, ...afterRest } = after;
  assert.deepEqual(afterRest, beforeRest, "source, audio, timing, sets and all nonchart package fields stay identical");
  assert.equal(after.charts.length, before.charts.length);
  for (let index = 0; index < before.charts.length; index++) {
    const oldChart = before.charts[index], chart = after.charts[index];
    if (oldChart.mode !== "boxing") { assert.deepEqual(chart, oldChart, "Flow remains byte-identical"); continue; }
    const clean = (value) => {
      const { beats, contentHash, prototype, ...rest } = value;
      const { contentHash: _hash, ...identity } = prototype;
      return { ...rest, prototype: identity };
    };
    assert.deepEqual(clean(chart), clean(oldChart), "chart identity/settings remain unchanged");
    const oldBeats = /** @type {Record<string,unknown>[]} */ (oldChart.beats);
    const beats = /** @type {Record<string,unknown>[]} */ (chart.beats);
    assert.equal(beats.length, oldBeats.length, "no demands added or removed");
    for (let beatIndex = 0; beatIndex < oldBeats.length; beatIndex++) {
      const oldBeat = oldBeats[beatIndex], beat = beats[beatIndex];
      if (!/^straight_(left|right)$/u.test(String(oldBeat.type))) { assert.deepEqual(beat, oldBeat, "every nonstraight beat stays byte-identical"); continue; }
      const { spatialTarget: oldTargetValue, ...oldPayload } = oldBeat;
      const { spatialTarget: targetValue, ...payload } = beat;
      assert.deepEqual(payload, oldPayload, "straight hand/family/time/order/lineage and all nonspatial fields stay identical");
      const oldTarget = /** @type {Record<string,unknown>} */ (oldTargetValue), target = /** @type {Record<string,unknown>} */ (targetValue);
      assert.equal(Number(target.targetCell) % 4, Number(oldTarget.targetCell) % 4, "straight lateral lane cannot change");
      const { targetCell: _oldCell, acceptedSubcells: _oldAccepted, ...oldQualification } = oldTarget;
      const { targetCell: _cell, acceptedSubcells: _accepted, ...qualification } = target;
      assert.deepEqual(qualification, oldQualification, "straight source/qualification/contact semantics stay identical");
    }
  }
}
