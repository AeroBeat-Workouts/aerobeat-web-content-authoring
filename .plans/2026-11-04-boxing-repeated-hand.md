# Boxing repeated-punch hand investigation

Status: approved bounded investigation; source behavior unchanged pending parent review.
Owner: delegated coder. Bead: assembly `aerobeat-web-assembly-5fgy` (claimed).
Parent: `../aerobeat-web-assembly/.plans/2026-11-04-playtest-bug-batch.md`.

## Decision and next check

Do not redesign hand switching into family switching or emitted-hand alternation. The existing converter and regression explicitly use consecutive **source** family/hand identities. Add normal regression coverage for all families and controls, run normal suites, and commit without pushing. Parent owns native setting propagation, signed acceptance and publication.

## Diagnosis before edits

- Observed report: at 100%, straight/hook/uppercut types still repeat. Direct converter reproduction also emits repeated hands in long source runs: eight source-left punches yield `L,R,R,R,R,R,R,R` in both Boxing variants for each family.
- Expected contract: README says repeated same-family/same-hand punches are deterministically reassigned. Existing test explicitly requires the third source-left candidate to receive its own independent flip. This is source-repeat conversion, not a guarantee that emitted hands alternate or families differ.
- Execution path: service `normalizeRequestOptions` validates the integer percentage; worker protocol accepts/preserves it; converter defaults it to zero, then `generateEvents` calls `applyRepeatedBoxingCandidates` before spacing selection. That function compares original adjacent source family/hand, flips the later source hand, and updates its comparison state from the original hand. Emission uses the changed note hand in beat type, target, event ID and trace. Cached reprocess retains the stored percentage when omitted.
- Most likely explanation: repeating family alone is expected; repeated emitted hands in a long source run are also an explicit consequence of independent source-hand flips. At 100%, `LL` becomes `LR`, but `LLL` becomes `LRR`. No setting loss or family-specific converter failure is demonstrated here.
- Alternatives: native UI/import may fail to pass the selected value (parent checks); athlete may intend emitted-hand alternation (requires clarification); optimizer drops may introduce new neighboring repeats (existing spacing rules still apply). None warrants a speculative converter change.
- Prior fixes: none attempted. Existing normal test already locks independent third-candidate flipping.
- Unknowns: exact reported map/run and intended source-versus-emitted repeat meaning; installed native propagation. Parent must check actual import/reimport and clarify semantics before choosing a behavior change.
- Minimal reproduction: eight left notes at source cells 5 (straight), 1 (hook), or 9 (uppercut), two beats apart at 120 BPM; set switch chance 100, leave other options at defaults.
- Proposed verification: exact scored beat types and trace source/assigned hands across both variants at 0/50/100, mirrored right input, nonrepeat/family/guard boundaries, deterministic hashes and existing spacing controls.
- Recommended fix: none demonstrated against the established source-repeat contract. Clarify docs and strengthen normal coverage; do not silently reinterpret the setting.

Debugging record:
```text
Problem: Reported 100% switch still repeats.
Observed symptom: Family preserved; eight source-left notes emit LRRRRRRR.
Root cause: Independent source-hand flips, not emitted-hand alternation.
Evidence: applyRepeatedBoxingCandidates and existing third-repeat assertion; direct converter runs.
Failed approaches: None.
Corrective action: No converter semantics change; explicit docs and family/control coverage.
Verification test: scripts/validate-boxing-repetition.js in normal unit gate.
Related files/components: service.js, worker-protocol.js, converter.js, repetition tests.
Remaining uncertainty: User intent, actual native propagation and reported map.
```

## Tasks and results

1. Complete: trace source/assigned hand identities and reproduce all three families at 0/50/100.
2. Complete: normal regression covers each family, mirrored source hands, both Boxing variants, exact 0/50/100 scored types, trace assigned/source hands, deterministic hashes, unchanged Flow/lineage, and hand/family/guard boundaries. Existing global and same-hand spacing assertions remain green. README states the actual source-repeat behavior.
3. Complete: validation below; commit current main for parent review, no push. Bead stays in progress for parent integration/intent disposition.

### Validation and limits

- `npm run check`: PASS, all six checks.
- Expanded `validate-boxing-repetition.js`: PASS. Stable even source IDs (0,2,...14) pin left output `LLLLLLLL` at0, `LLLRLRRR` at50, `LRRRRRRR` at100; mirrored source-right controls invert each hand. All three families and both variants match. Sequential IDs (0..7) in the initial direct reproduction give `LRLRLLRR` at50; random choice deliberately depends on source identity.
- `npm test`: NOT green. Unit commands through atomic batch service pass, including repetition and cached reprocess; collection reimport then fails because local `/tmp/aerobeat-54510-f5c04797fe0831741adec66ce5386971153919d4.zip` is absent. No test skipped or threshold weakened. Remaining four unit scripts were run separately and PASS.
- `npm run test:security`: PASS.
- `npm run test:real`: NOT green. Real 4858 Expert conversion/export passes, then missing local 3D44B archive fails. No download or fixture substitution attempted.
- `npm run test:browser`: PASS, Chromium secure/insecure Window and module Worker hashing/conversion/persistence, protocol seams and DB8 callback bounds. This is owning-package browser coverage, not native UI propagation or signed game acceptance.
- Two test-development corrections: corrected the pinned 50% even-source-ID expectation from observed output, then added explicit beat-array typing to satisfy checkJs. No production fix attempted.

Next: parent reviews the evidence and checks native import setting propagation; clarify whether source flips or emitted alternation is desired before changing converter behavior.

No UI, Assembly/index, collision, schema or broad-refactor change. No installed acceptance claim.
