# Infinite comparison: private direction-family authoring

Status: source-ready; child aerobeat-web-assembly-wmpi discovered from aerobeat-web-assembly-hjsk. Owner: C19 authoring coder. Parent owns player, review page, publication and physical Quest acceptance.

## Decision and next check
Use the existing cut-family classifier only for the VR chart when optional `reviewBoxingDirectionFamilies: true` is supplied through the existing import service/Worker or direct converter. Keep the row recipe's existing height allocation and every selection/spacing/recovery/validation rule. Clarification at15:58: extend the same private optional flag through existing service/Worker normalization so the parent's normal import can use it; no parallel authoring path, schema or UI option. Source normalized notes remain untouched. Default calls must retain identical bytes; Flow and webcam charts must remain identical even with the private option.

Base: 8f345677b89e04b276f6f9d8bc0520463986a1d2. Isolated detached worktree only; canonical and kpb9 worktrees are not modified. Dependencies are reused read-only through an isolated node_modules symlink, with no install or dependency edits.

## Tasks
1. Inspect existing classifier and named tests; claim child Bead. Complete.
2. Add VR-only family opt-in with distinct package/chart/set IDs and focused regression. Complete.
3. Run relevant SDK tests, syntax/static/diff checks and existing cheap SDK build. Complete with two unrelated full-suite gaps below.
4. Document exact API, mapping, unknown reference exceptions, test results and executable parent handoff. Complete; commit/push branch qa/boxing-comparison-direction-dec3.

## Mapping and limits
Existing cut-family helper: Beat Saber direction 0 (up) → uppercut; 2/3 (left/right) → hook; 1/4/5/6/7/8 (down, diagonals, dot) → straight for punch candidates. Existing single low/middle up-diagonal guard selection still takes precedence, subject to its existing cap and no-guard-after-uppercut rule. Horizontal hooks remain normalized inward. This is reconstructed, not an exact ShadowBoxr clone: unrecovered uppercut, row and sequence exceptions are not guessed. Existing source-row conversion is bottom-left row0/1/2; emitted targets remain top-left and retain existing family anchors/balancing.

## Scope and evidence
Nonvisual converter slice: screenshots N/A. No browser, remote hardware, install, publish, cold bsgen or recording campaign. Source/local SDK build proof only; parent must validate actual composed packages/player. Existing validation floors are unchanged and source timing rejection must be reported, not bypassed. No additional framework/schema/provenance layer is needed.

## API and integration handoff

Call exported `convertDifficulty(normalizedSummary, { ...existingOptions, reviewBoxingDirectionFamilies: true })`. Or call exported `reprocessBoxingChart(normalizedSummary, optionsWithFlag, "vr")` for just the VR chart/trace. The regular service/Worker import path now propagates this private optional boolean: `convertAndPersist` and `convertAllStandardAndPersist` accept it; stored `reprocessBoxing` retains it from the existing explicitly named review VR chart. This supersedes the direct-only initial handoff. Direct callers must run existing package validation; never weaken it.

Default omission or false is byte-identical. Only review package ID gains `-review-direction`; VR chart/set token gains `-review-direction` before the validator-required `-boxing-collider-vr-expert` suffix. VR name explicitly says Reconstructed Direction Review. Use different truthful song tokens for original and bsgen inputs, and the same bsgen token/settings for B and C. VR emit/drop traces carry exact normalized `sourceNotes`, including original x/y/cell/direction/start. Existing group rounding to 0.001 beat remains unchanged, not newly introduced. Source row0 is bottom, row1 middle, row2 top; target geometry remains existing top-left family anchors and balanced height policy, not the historical cut recipe's source-height policy.

Next executable step for C19: use the same cached bsgen304ea Expert normalized input twice, once without the flag (B), once with true (C); use original source input with true (A). Apply walls-off consistently before conversion and select the VR chart only. Reuse existing validator/export/player composition. No cached bsgen source artifact was found by this coder; its location was requested from parent, with no new generation performed. Parent owns browser/composed/Quest validation and visible disclaimer.

## Existing product import path (clarification15:58)

Parent's approved page reuses `game.importBeatSaverById` and one existing game element. The SDK now threads the same optional boolean through the normal single/batch import → Worker → validation → audio/cache/persistence path. This replaces the initial direct-only limitation. No alternate authoring flow or schema version was created. Both service and Worker reject non-boolean values. False is omitted from Worker requests and preserves default bytes.

Parent owns one forwarding addition to `AeroGame.convertAcquired` at its existing `authoring.convertAllStandardAndPersist` call:

```js
...(dataValue(raw, "reviewBoxingDirectionFamilies") === true
  ? { reviewBoxingDirectionFamilies: true } : {}),
```

Then the existing review page uses `game.importBeatSaverById("304ea", "cdc4954fd328c760e246da7d43e26a6a22157978", { reviewBoxingDirectionFamilies: true })` for A, the same flag for the cached-bsgen C acquisition, and omission for B. Existing source metadata remains truthful; actual original/generated source versions must remain distinct. Do not add this flag to shipping setup/defaults. Existing `gameSetup.obstaclesEnabled = false` is parent's presentation control. Authoring still retains exact source obstacles and all existing obstacle-feasibility rules. Cached selection/lane reprocess detects the explicitly named review VR chart and retains its classifier/ID, otherwise preview would reject its changed ID. Collection identity already binds package hashes, so row/review imports remain separate with no new identity layer.

Extended focused regression PASS through both actual service entrypoints with the real inline Worker: complete audio/cache/persistence, false/default collection identity, row/review separate collections, unchanged Flow/webcam, direct/batch package parity, cached preview byte identity, and service/Worker nonboolean rejection. Existing authoring-service, authoring-batch-service, live-boxing-reprocess, boxing-vr, cooperative-boxing-preview and security suites PASS after the change. Five nonbrowser static checks, syntax and diff checks PASS. Updated affected SDK build PASS:20modules/101ms; authoring205.49kB/gzip50.00kB; conversion-worker-BDyD8zXM.js91.54kB, under `.tmp/comparison/sdk-build-import`.

Actual original304ea normal batch import PASS for Hard/Expert/ExpertPlus, with original source obstacles retained and7,579,555audio bytes resolved via normal shared audio. Row collection `collection:4b187425e4be57ed2c58c45508243d508c6619b20289f6dbd489a40a51210592`; review collection `collection:ef56ca90c6e05b8b7f29a4948864bd9bb52fd20e2eb41770de28de2a544501c3`. Expert review package `ab-songpkg-infinite-cdc4954fd328-expert-review-direction`, hash `sha256:c6c6eb33a1fa8316f4cfce01a7ff877c4c50d45337590a5a013f0341967d952e`, VR chart `ab-chart-infinite-review-direction-boxing-collider-vr-expert`. It has627 VR beats with original obstacles retained (not the earlier637 diagnostic with obstacles removed). Current public runtime package validation PASS; cached preview byte-identical; every emitted punch retains sourceNotes. Local actual import script/log/result/package: `.tmp/comparison/check304ea-service.mjs`, `304ea-service.log`, `304ea-service-results.json`, `304ea-service-direction.json`. This package binds audio, but asset transfer/export/player/browser/Quest proof remain parent's responsibility.

## Actual results (initial direct converter checks)

- Focused new normal-unit regression PASS: nine directions, all source rows, exact metadata, default false/omission identity, Flow/webcam identity, direct reprocess/full conversion parity, distinct VR/package IDs, unchanged optimizer settings and dense-note floors.
- Existing named relevant tests PASS: guard-spacing, same-hand-punch-gap, boxing-repetition, boxing-knee, boxing-vr, opposite-lane-defaults, live-boxing-reprocess, spawn-timing, plus security-adversarial validation.
- Attempted entire normal `test:unit`: 29/31 named scripts PASS after separately executing remaining scripts past first failure. Two gaps are not hidden: spawn-timing-pipeline fails `persistence_resolver_invalid` against the current reused sibling content dependency; the exact unchanged 8f34567 base fails identically. Collection-reimport-source requires missing pre-existing `/tmp/aerobeat-54510-f5c04797fe0831741adec66ce5386971153919d4.zip`. No dependency/cache patch or additional download for unrelated fixtures.
- `check:types`, `check:jsdoc`, `check:imports`, `check:components`, `check:contract`, converter syntax and `git diff --check` PASS. Browser-backed check:console intentionally not run under no-browser scope.
- Actual affected SDK Vite8.2.2 production build PASS:20 modules/97ms, authoring204.80kB/gzip49.89kB and conversion-worker-BGx1ogwh.js91.32kB. Reused existing consumer Vite build API with configFile/publicDir false, src/index.js ES library, existing @aerobeat/* and fflate externals. Output `.tmp/comparison/sdk-build`; no server/install.

### Actual original map304ea Standard Expert

Public existing map GET downloaded into uncommitted `.tmp/comparison/304ea.zip`. Vendor inspection verifies map hash `cdc4954fd328c760e246da7d43e26a6a22157978`; selected `expert.dat` SHA256 `e9e024d9f64cef1872d8c2b2e9fede60f5d0b9e29a90e8ea223f0373b595cdce`,140BPM,1094 color notes across original rows0/1/2. Read-only exact-base comparison proves complete default conversion output byte-identical to unmodified8f34567. Same walls-off normalized input/settings produced:

- Row diagnostic:636 VR events (113 straight,372 hook,78 uppercut,73 guard); package hash `sha256:99de736820e7364872a9f85115fe0ed1c7b36c4666e4b306e9645e2dee03f055`; VR content hash `sha256:aa54d77f1b2e907d40f90bc9ca45b0dc09902e7a00498d4819423da3021749b6`.
- Reconstructed direction A:637 VR events (406 straight,21 hook,137 uppercut,73 guard); package hash `sha256:ae868ac4d0ea0d1a81ec06475b05183c090d8c7760074c5c8117def5fbe7c9d9`; VR content hash `sha256:0524d28746f18fd94d7f2cdfbef995fc309ebd7c539ce9b41f6b0947a9c27031`.
- Both authoring package validators and current sibling public runtime package validator PASS. These are SDK-boundary results, NOT browser/installed/Quest proof.
- The637 events are not all1094 raw notes. Existing chord/tie selection and event/same-hand floors remain active. Row drops:9 same-hand simultaneous,110 event gap,201 same-hand gap. Direction drops:9/108/202 respectively. Family-dependent guard sequence changes explain why identical input does not guarantee identical emitted sets; do not claim same notes. No rejected timing gate was weakened.

Exact scripts, original archive, normalized-source conversion outputs, logs and summary remain local under `.tmp/comparison/`: `check304ea.mjs`, `304ea-{row,direction}.json`, `304ea-results.json`, `304ea.log`, `remaining-unit.log`. Raw archive/audio/output packages are not committed. These JSONs are conversion diagnostics without an audio binding, not ready-to-launch exports. Parent must regenerate with the original material's `audioPath`/`audioContentHash` and matching audio asset, compose shared geometry/player, and supply bsgen B/C. Adding that real audio binding changes the final package hash; the hashes above describe only the tested diagnostic options.

## Simplicity review and limits

One optional argument reuses the existing classifier; one existing generation function retains every other rule. No schema, framework, UI/default option, orchestration or new provenance mechanism. The existing service/Worker now allow one optional boolean, validated with the existing shape checks, to reach the approved converter seam. Normal trace note evidence is limited to opt-in VR output. Existing recipeHash continues to identify the row-based height-generation recipe, not a claim that review family selection is row-based. Reconstruction limits are deliberately visible in README and chart name; exact ShadowBoxr uppercut/row/sequence fidelity is unknown. No new recording/research campaign, browser, publish or canonical changes occurred.
