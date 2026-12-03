# kpb9: cooperative authoring IndexedDB listings

Status: READY for Integration/QA. Five focused SDK scripts and all six static gates pass. Actual source-entry SDK build passes (19 modules,84ms); no installed performance claim. Native performance acceptance remains pending.

Owner: worker143 / parent VR Lead c19. Parent Bead: aerobeat-web-assembly-kpb9 (remains open). Parent consumer plan: `.vr-next-song-prefetch-kpb9/.plans/kpb9-next-song-prefetch.md`. Existing acceptance rows belong to worker143's tracker: next-song-playing-advance and next-song-stale-fallback; this plan adds no gate.

## Approved boundary
Coordinator43415 approved this narrow exception at06:01ET on December3: authoring SDK IndexedDB list/read path only, with necessary private copy/check helpers. Exact tested baseline is d5007521baed89561695f39f349fd82b746b4224. Isolated branch fix/kpb9-authoring-cooperative-read lives in `.vr-authoring-read-kpb9`. Canonical main was clean at that exact baseline and is not modified; existing frozen/installed artifacts are untouched. No audio/hash SDK, authoring write transaction, API, schema, cache, worker protocol, browser, remote, release or consumer repin changes.

## Observed failure and diagnosis
The actual84e9f91+/content8401/vendor86/authoringd500752 run already proves warm duringN and first valid next frame with unchanged current content, final rating and hosted app/world/session/calibration. It fails250ms: whole/boundary965.2/952ms; end→valid5460.5ms. This BEFORE is authoritative and will not be repeated. Actual served API bundle column2:59137 maps guardedIdbCallback,2:36156/36176 maps listIndexedDbCollections packages.getAll success→all-record copyRecord. Its canonical/clone work fills902.921/857.600ms callbacks. The async caller above that callback is not recorded; refresh walltime is not proof of that caller.

## Small product change
- listIndexedDbCollections finishes its readonly transaction and privately retains the native IndexedDB result snapshots. Only afterward does the cooperative driver run the SAME copy, canonical-data, size, schema and collection-summary checks, preserving bounded storage errors.
- The other existing IndexedDB bulk list uses the same cooperative driver after its transaction completes. No write transactions, migrations, asset lookups or deletion/cancellation paths are rescheduled.
- Existing canonical serialization and record copying become resumable internal steps rather than a second validator. Synchronous public canonicalJson and existing copyRecord callers drain those exact steps immediately, with the same output/error/check order and no host yield. The new internal iterator is NOT exported by the package entry.
- Only the IndexedDB listing driver yields MessageChannel host tasks between records and at the existing checks during canonical traversal when8ms is spent. Large single records therefore do not force their entire canonical traversal into one callback. Ownership/clone operations, limits, hashes, privacy and summary shapes are retained. Native structuredClone/string operations remain atomic;8ms is a cooperative checkpoint budget, not an installed frame-time guarantee.

## Focused verification
The existing validate-indexeddb-callback-bounds script now covers list/listCollections ×65-record/single4096-beat snapshots. It observes actual readonly completion, forbids a host yield before completion, requires progress/yield inside the one large record, preserves owned public summaries and checks durable package/asset bytes unchanged. Existing10 valid/18 hostile operations, exact errors, one settlement, cancellation and rollback cases remain. It failed the new list/many host-yield assertion before the read driver landed and passes after.

Executed successfully from this worktree:
```
node scripts/validate-indexeddb-callback-bounds.js
node scripts/validate-persistence-collections-indexeddb.js
node scripts/validate-persistence-collections-memory.js
node scripts/validate-authoring-service.js
node scripts/validate-authoring-batch-service.js
npm run check
```
All passed. npm check includes actual TypeScript/JS checking, JSDoc/import/component/console/package-surface checks. No unrelated full suite, audit or Native run was added. The README documents the new read scheduling and atomic-clone limitation.

Actual source-entry SDK build uses the already installed consumer Vite compiler (no new framework/config/dependency). Command: import build from ../.vr-next-song-prefetch-kpb9/node_modules/vite/dist/node/index.js and build with configFile:false, publicDir:false, lib entry src/index.js, ES format, output .tmp/kpb9-read/sdk-build, keeping existing @aerobeat/* and fflate external. SDK package remains source ESM; npm pack additionally constructs the actual package payload after the clean source commit. Exact commit/tree/build/archive results are sent with the ready-QA handoff.

## Remaining acceptance / next owner
Integration15c repins ONLY this authoring candidate onto the tested consumer84e9f91+/fe6 host-yield, content8401/vendor86 tuple, rebuilds and stages NEW immutable bytes. Parent books a fresh authorized AFTER plus matched normal run. Measure whole-XR maximum and complete end→first-valid-render together over one natural run; preserve all final-rating/currentN/one-world checks. No benchmark or source suite is a native250ms pass. The next native run determines whether any remaining atomic clone or other stage still exceeds250ms. Worker143 does not launch remote/browser, publish or edit canonical integration pins.
