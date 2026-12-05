// @ts-check
import assert from 'node:assert/strict';
import { musicalVariantAnnotationsV4Schema, validateMusicalVariantAnnotations } from '../src/index.js';
import { validateMusicalVariantPackageBinding } from '../src/musical-variant-annotations.js';

// Codec fixture only. Warning/grace policy belongs to the selected producer;
// this closed decoder does not authorize shorter real choreography warnings.
function fixture() {
  return { schema: 'aerobeat.musical-variants', schemaVersion: 4, plannerVersion: '4.0.0', durationMs: 60000,
    policy: { recoveryMs: 2500, maximumShiftMs: 2000, minimumSpacingMs: 8000, beatStep: 0.25 },
    lateJudgementMs: 1000, activityIntervalsMs: [], stanceActions: [], chartBindings: [{ packageId: 'p', packageHash: `sha256:${'a'.repeat(64)}`, chartIds: ['f'] }],
    plans: [{ variant: 'lane-turns', initialState: { clockPosition: 12, headingDegrees: 0 }, transitions: [1, 3, 6, 3, 1, 12].map((clockPosition, index) => ({
      id: `lane-turns:authored:c${index}`, sourceCandidateId: `c${index}`, sourceCandidateKind: 'authored',
      cueTimeMs: (index + 1) * 8000 - 4500, cutTimeMs: (index + 1) * 8000, authoredBeat: (index + 1) * 16,
      state: { clockPosition, headingDegrees: clockPosition === 12 ? 0 : clockPosition * 30 },
    })) }],
  };
}
const valid = fixture(), before = JSON.stringify(valid);
assert.equal(musicalVariantAnnotationsV4Schema.properties.plannerVersion.const, '4.0.0');
assert.equal(validateMusicalVariantAnnotations(valid), valid); assert.equal(JSON.stringify(valid), before);
const timing = { anchorMs: 0, tempoSegments: [{ startBeat: 0, bpm: 120 }], stopSegments: [], timeSignatureSegments: [{ startBeat: 0, numerator: 4, denominator: 4 }] };
const pkg = { packageId: 'p', charts: [{ chartId: 'f' }], song: { timing } };
validateMusicalVariantPackageBinding(valid, pkg, valid.chartBindings[0].packageHash);
const empty = fixture(); empty.plans[0].transitions = []; validateMusicalVariantAnnotations(empty);
let negatives = 0;
/** @param {(value:ReturnType<typeof fixture>)=>void} mutate */
function reject(mutate) { const bad = fixture(); mutate(bad); assert.throws(() => validateMusicalVariantAnnotations(bad)); negatives++; }
reject(v => { Object.assign(v.policy, { cueLeadMs: 4500 }); });
reject(v => { Object.assign(v.plans[0], { cueDurationMs: 4500 }); });
reject(v => { v.schemaVersion = 3; v.plannerVersion = '3.0.0'; });
reject(v => { v.schemaVersion = 5; });
reject(v => { v.plannerVersion = '3.0.0'; });
reject(v => { v.plans = []; });
reject(v => { v.plans.push(v.plans[0]); });
reject(v => { v.plans[0].transitions[0].state = { clockPosition: 4, headingDegrees: 120 }; });
reject(v => { v.plans[0].transitions[0].state = { clockPosition: 12, headingDegrees: 0 }; });
reject(v => { v.plans[0].transitions[0].state.headingDegrees = 60; });
reject(v => { v.plans[0].transitions[0].cueTimeMs = 8000; });
reject(v => { v.plans[0].transitions[1].cutTimeMs = 8000; });
reject(v => { v.plans[0].transitions.pop(); });
reject(v => { v.durationMs = 48000; });
for (const pick of [v => v, v => v.policy, v => v.plans[0], v => v.plans[0].transitions[0], v => v.plans[0].transitions[0].state, v => v.chartBindings[0]]) reject(v => { Object.assign(pick(v), { extra: true }); });
const wrongBeat = fixture(); wrongBeat.plans[0].transitions[0].authoredBeat++;
assert.throws(() => validateMusicalVariantPackageBinding(wrongBeat, pkg, valid.chartBindings[0].packageHash));
const mixed = { variant: 'mixed', cueDurationMs: 2400, initialState: { mode: 'flow' }, transitions: [] };
const combined = { ...fixture(), plans: [mixed, fixture().plans[0]] }; validateMusicalVariantAnnotations(combined);
const { cueDurationMs: removed, ...missingScalar } = mixed;
assert.throws(() => validateMusicalVariantAnnotations({ ...combined, plans: [missingScalar, combined.plans[1]] }));
assert.throws(() => validateMusicalVariantAnnotations({ ...combined, plans: [mixed] }));
// Existing v3 accepts the inert, explicitly UNSELECTED knee-only carrier.
const carrier = { ...valid, schemaVersion: 3, plannerVersion: '3.0.0', policy: { ...valid.policy, cueLeadMs: 2400 },
  plans: [{ variant: 'full-circle', cueDurationMs: 600, initialState: { clockPosition: 12, headingDegrees: 0 }, transitions: [] }],
  kneePlans: [{ hands: ['left'], durations: { prepareMs: 2000, holdMs: 600, descentMs: 600, recoveryMs: 800 }, cues: [], reservations: [] }] };
validateMusicalVariantAnnotations(carrier);
for (const version of [1, 2, 3]) {
  const { stanceActions: removedStances, ...base } = carrier;
  const legacy = { ...base, schemaVersion: version, plannerVersion: `${version}.0.0`, ...(version === 3 ? { stanceActions: [] } : {}),
    plans: [{ variant: 'ninety', initialState: { clockPosition: 12, headingDegrees: 0 }, transitions: [] }] };
  if (version === 1) Reflect.deleteProperty(legacy, 'kneePlans');
  validateMusicalVariantAnnotations(legacy);
  assert.throws(() => validateMusicalVariantAnnotations({ ...legacy, plans: [{ ...legacy.plans[0], transitions: [{ ...valid.plans[0].transitions[0], id: 'ninety:drop:big', sourceCandidateId: 'big', sourceCandidateKind: 'drop', cueTimeMs: 5600, state: { clockPosition: 3, headingDegrees: 90 } }] }] }));
}
console.log(`selected-v1 normal codec: closed v4, canonical binding, ${negatives + 6} negatives, legacy90 rejection and inert v3 knee carrier passed (source-only)`);
