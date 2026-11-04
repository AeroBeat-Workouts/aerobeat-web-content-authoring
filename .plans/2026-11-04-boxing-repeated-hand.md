# Fix repeated Boxing punch hands

Status: correction implemented; validation complete with local-fixture gaps; parent review pending.
Owner: delegated coder. Bead: assembly `aerobeat-web-assembly-5fgy` (in progress for parent integration).
Parent: `../aerobeat-web-assembly/.plans/2026-11-04-playtest-bug-batch.md`.

## Decision

At100, consecutive emitted punches of one family must alternate hands. Preserve straight/hook/uppercut families, zero-setting identity, and all spacing/safety gates. Parent explicitly approved this bounded correction after reviewing the initial source-only interpretation. No explicit prior human decision requiring original-source-only comparison was found. Parent owns native setting propagation, signed acceptance and publication. Commit on current main; do not push before review.

## Diagnosis before source edit

- Exact observed failure: eight source-left punches produce `LRRRRRRR` at100 for straight(cell5), hook(cell1), uppercut(cell9), in both Boxing variants. Thus final same-family/same-hand repetitions remain.
- Expected: same-family hand switching at100 yields `LRLRLRLR`, not different punch families.
- Execution path: service validates/clones the percentage, worker protocol accepts it, converter defaults to0. Former `applyRepeatedBoxingCandidates` compared original source family/hand before optimizer selection, independently flipped each later source hand, then recorded the original hand for the next comparison. Emission used the flipped hand in beat type/target/trace. Cached reprocess retains omitted stored percentages.
- Root cause: comparison state did not follow assigned/emitted hands. `LLL -> LRR`; also optimizer drops could create unchecked emitted neighbors. The old test explicitly asserting independent third-source flipping codified this bug, not a prior human contract.
- Alternatives/unknowns: native UI/import setting loss may independently exist; parent checks actual propagation and the reported map. Repeating family alone is not the defect. No family redesign is authorized.
- Previous approach: initial commit527ad9e documented original-source behavior without changing it. Parent correctly rejected that interpretation; this correction supersedes its README and assertions. No earlier production fix was attempted.
- Minimal reproduction: three left notes of one family, widely spaced at120 BPM, switch chance100: formerly LRR, now LRL.
- Verification: assert final scored beat identities after optimizer selection/drops, not just switch trace counts. Cover all families/source hands,0/50/100, emitted/rejected guards, unchanged Flow/lineage and spacing.
- Smallest fix: move seeded hand-switch choice into chronological emission after selection. Compare with previous successfully emitted punch family/hand. Update state only when emitting; emitted guards/knees reset the run. Keep guard replacement as its existing pre-optimizer pass.

```text
Problem:100% switch leaves repeated Boxing hands.
Observed symptom:LLL -> LRR across all three families.
Root cause:Original-source comparison state plus pre-optimizer reassignment.
Evidence:Direct converter runs, old source/test, final scored beat assertions.
Failed approaches:Initial source-only interpretation; superseded by parent review.
Corrective action:Compare previous emitted family/hand at emission, preserve family.
Verification test:scripts/validate-boxing-repetition.js in normal unit gate.
Related components:converter.js, service.js, worker-protocol.js.
Remaining uncertainty:Native propagation and signed game acceptance belong to parent.
```

## Completed work

1. Reproduced and traced source setting/assigned hands; recorded corrected diagnosis before source edit.
2. Fixed emission decision and replaced old independent-source-flip assertion. This strengthens the intended final-output gate, not weakens it. Tests cover both Boxing variants and mirrored source hands; exact scored types/trace hands; hash determinism; Flow and lineage identity; family/guard boundaries; global/same-hand gaps.
3. Updated README. No UI, Assembly/index, collision, schema or broad-refactor change.
4. Ran checks below; commit without push for parent review. Bead remains in progress for parent integration.

## Case outputs and validation

For eight source-left notes with stable even source IDs0,2,...14, each family and both variants:0=`LLLLLLLL`;50=`LLLRLRLR`;100=`LRLRLRLR`. Mirrored source-right cases invert every hand. `LLL` and `LLR` both become `LRL` at100. Dense24-note mixed-hand fixtures force actual optimizer/spacing drops at same-hand gaps0/1000: every emitted adjacent pair remains alternating, global gap>=360ms and configured same-hand gap remain enforced. Rejected guard does not reset emitted state; emitted guard does.

- `npm run check`: PASS (all six checks).
- Focused repetition regression: PASS.
- `npm run test:unit`: NOT green. All commands through atomic batch service PASS, including repetition, cached reprocess and unchanged historical hashes. Collection reimport then fails on absent local `/tmp/aerobeat-54510-f5c04797fe0831741adec66ce5386971153919d4.zip`. Remaining four unit scripts run separately PASS.
- `npm run test:security`: PASS after source correction.
- `npm run test:browser`: PASS after source correction, real Chromium secure/insecure Window/module Worker conversion/persistence and DB8 callback bounds. Not native UI or signed game acceptance.
- Earlier `npm run test:real` passed real4858 Expert then failed absent3D44B archive. No archive substitution/download or gate weakening. Same fixture gap remains; no full-real-suite claim.

Resume: parent reviews commits and checks native import propagation, integrates corrected source, supplies missing fixtures if a fully green normal gate is required, then performs signed acceptance/publication. Existing stored bytes are not rewritten automatically; reimport/reprocess is required.
