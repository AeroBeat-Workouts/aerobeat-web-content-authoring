# Original generated audio preparation

Status: approved C4 December 11 08:45 ET slice; complete source-only, ready for parent integration.
Owner: coder under session ec4ffc73. Bead: aerobeat-web-assembly-ryk1u, actual CLI actor claimed, child of aerobeat-web-assembly-dw2p4 in assembly-menu-integration ledger.

## Decision and next check

Add public prepareGeneratedSong({bundle,audio}) returning the verified original bytes, existing manifest and frozen playbackTransform {leadSeconds,gainDb}. Verify the existing manifest and original SHA256 without decode, PCM or encoding. Preserve exact seconds and dB from edits, without offline rounding. Keep existing exportConvertedPackages rebinding and offline upload/YouTube helpers. Root passes the transform through public audio load; no transform storage/schema/provenance additions.

Next check: npm run check and existing musical-variant-export validator, including original-byte export and all five Standard package bindings. Screenshots N/A: nonvisual library boundary. Evidence remains source-only; parent owns actual consumer build/playback/Quest checks. No browser/API/hardware/model jobs (therefore no separate model reviewer), codec/dependency/license removal, audio or Root edits. Foreign .beads.gate.lock is untouched.

## Tasks

1. Complete: inspect README, approved SDK and parent audio plans, current main99c97b9 and foreign lock; create/claim linked actual-actor Bead.
2. Complete: minimal helper/root export plus regression in existing validator.
3. Complete: README, checks and owned diff review; explicit owned-path commit/push is the final handoff operation.

## Results and handoff

- Public call: import prepareGeneratedSong from @aerobeat/web-content-authoring; await prepareGeneratedSong({bundle,audio}) returns {song:audio,manifest,playbackTransform:Object.freeze({leadSeconds,gainDb})}. Uses existing manifest validation and original SHA256 only. Existing exportConvertedPackages receives song unchanged and still owns final package/annotation rebinding. No consumer DSP/codec operation or transform persistence added.
- npm run check: PASS (types, JSDoc, imports, components, console-policy static check, package surface). First run caught a readonly assignment in the test; replaced it with Reflect.set and reran the entire gate successfully.
- node scripts/validate-musical-variant-export.js: PASS. Existing local FFmpeg offline path retained. Added public original-audio preparation, exact seconds/dB, immutable transform, zero codec calls, hash/manifest negatives, no input mutation, byte-exact encoded payload and all five Standard difficulties. Each export validates all five final package/hash/chart bindings. Existing selected stale-binding and unselected v1 cases still pass.
- node scripts/validate-selected-v1-codec.js: PASS (closed v4/canonical binding/26 negatives/legacy90 rejection/inert v3 knee carrier).
- git diff --check: PASS. Source/library integration evidence only, synthetic local audio; no installed build, browser, API, hardware, model/reviewer jobs or physical acceptance. Parent owns Root public source-load wiring and actual playback validation. No independent model review was run under the explicit no-model-jobs limit. No counterfactual run.
- Changed only src/generated-assembly.js, src/index.js, scripts/validate-musical-variant-export.js, README.md and this plan. Foreign .beads.gate.lock untouched; audio/Root/codecs/dependencies/licenses unchanged.
- Resume at parent integration: use returned song for existing exportConvertedPackages and returned transform for public audio source load. Do not store the transform in strict package/container schemas.

## References

- .plans/2026-12-11-beatsaver-source-audio-sdk.md (prior offline rendering remains available).
- ../aerobeat-web-audio/.plans/2026-12-11-source-playback-transform.md (approved live source transform).
