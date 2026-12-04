# Preserve musical sidecars through the real library

## Approved scope and observed failure

Coordinator pico/session-43415b9f-d800-4133-977e-393b093a76a8 approved this slice04:22 ET Dec4. C19 found that real authoring1af storage rejects musicalVariants and service load/export loses it, emitting metadata-v1. The assembly currently accepts source ZIPs, not exported binary packages. Previous direct binary-loader tests used a resolver stub and did not cover this real store.

Owner: Lead71ffe928. Bead aerobeat-web-assembly-vzbl.5, discovered from closed transport.3. Base authoring1af797f in this private worktree; paired content543b035 in ../.mixed-real-store-content. Current0.1.3 stays frozen. This is source delivery for the next integration, not installed acceptance.

## Smallest product change

1. Add service.importPackage(bytes, options?) for existing AEROPKG1 metadata-v1/v2 bytes. Reuse existing framing/asset-hash inspection and strict song-package-v6 validation. Return the same collection/packages/defaultPackage shape as convertAllStandardAndPersist, using genuine stored handles and existing collection mechanisms. Do not reconvert chart events or invent source provenance.
2. Permit an optional validated musicalVariants value in stored records. Preserve exact binding, phases and IDs through copying, real Memory/IndexedDB storage, service.loadPackage and service.exportPackage. Keep absent-sidecar records and ordinary metadata-v1 behavior unchanged. Reuse existing musical binding validator; no schema relaxation, new cache, second store or endpoint.
3. Select the actual persisted library collection, load its exported bytes through content runtime using the actual service as resolver, and compose the normal/VR knee profile. No fake resolver or injected downloadedPlayable. C19 retains actual assembly startFromMenu/guarded Start ownership; no bare startSession bypass.

## Work and validation

One focused authoring coder owns service/persistence/codec changes and repo-local regressions. Parent owns paired content check and actual real-store boundary verification. Review the diff for correctness and avoidable complexity, without another audit layer.

Relevant checks: authoring existing checks and storage/export/service tests; focused binary-import/store/export v1/v2 regression; browser IndexedDB roundtrip using existing project runner; paired content real collection selection. Retained playable package7eb641e6 is available at ../.mixed-direction-plan/.tmp/loaded-knee-retained304ea-playable.aeropkg for a genuine-byte run. Its audio is real29s; chart events and analysis remain synthetic and not matched to the recording.

Reject corrupt package/asset hashes and mismatched sidecars before writes, preserving prior collections. Reload/re-export preserves sidecar and audio exactly. No new UI, world/head rotation, leg fallback, paid/IAM action, assembly edit or release. Screenshot N/A for nonvisual storage; actual client/device proof remains pending. Acceptance tracker owner Lead71ffe928 remains0/6 required installed rows.

## Authoring implementation checkpoint (04:34 ET)

Coder actor ecbdbe7e-7eb0-471e-bfcd-ca35dafc4be8 owns only .5.1; it remains open for parent paired QA. Branch review/musical-sidecar-real-store starts at 1af797f. README and repository status inspected; no repo AGENTS files or unrelated edits found. Private dependency links only.

Diagnosis: copyRecord accepts six exact stored-row shapes, none allowing musicalVariants; therefore both real adapters reject it before writing. service.loadPackage and exportPackage project only package/assets and drop the optional annotation. There is no binary import method. The existing inspector already verifies closed metadata-v1/v2, hashes, framing and binding, but returns only summaries. No previous fix attempted. Alternative fixture problems cannot explain these explicit projections; unknowns are browser transaction behavior and exact fixture validity. Verification: import real bytes through the actual service into memory and IndexedDB, reload and compare exports/audio/annotations, then reject corrupt bytes without record changes. Smallest fix: reuse inspector in one decoder, strict v6 validator before persistence, existing atomic collection transaction and job lifecycle; extend only optional stored-row field with binding validation. No new stores, provenance, conversion, UI or schema relaxation. Documentation and focused regressions follow implementation. Screenshots N/A for this nonvisual boundary; paired installed acceptance stays parent-owned.

## Handoff

Commit/push coherent authoring and content changes on review/musical-sidecar-real-store. Record exact APIs, pins, tests and gaps. Send stable pins to C19 and integration Lead467 through the assigned Coordinator. Do not close the parent feature or claim guarded client Start until its owner runs it.
