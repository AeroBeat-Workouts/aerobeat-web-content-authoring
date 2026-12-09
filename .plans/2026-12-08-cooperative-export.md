# December 8 cooperative SDK export and persistence

Approved by C4 at 19:03 ET. Owning Bead aerobeat-web-content-authoring-2ms; integration dependency assembly aerobeat-web-assembly-fz8cg. Isolated branch review/dec8-cooperative-export, baseline e26ff06343b2603e722c5657874e2d8f2014104c. Source-only assignment; Parent owns actual build/Quest acceptance and repin.

## Current decision / diagnosis
Observed old Quest task770.371ms / CPU741.511ms includes SDK export Ut → canonical j → Ze230.749ms inclusive /224.522ms self. Source confirms export.js canonicalJson calls at package hash and metadata serialization synchronously drain existing canonicalJsonSteps. Runtime4b does not change this SDK path. Persistence separately repeats canonical validation/copy/encoding in83–95ms phases. Native clone/parse/stringify/encoding and allocation cannot be preempted; no8ms hard guarantee for those primitives.

Expected: large canonical traversals yield on real host tasks near8ms using existing runCooperatively; cancellation/checkpoint can stop before subsequent CPU phases. Preserve deterministic bytes/hashes, descriptor/accessor rejection, limits, asset privacy, immutable snapshots and all old sync canonicalJson behavior.

Execution: async export validates record, serializes mutable caller package synchronously, hashes (await), then copies assets and serializes original caller package again. Metadata and asset values therefore need one private call-time snapshot before introducing any new yield. Public sync serializer remains untouched. Existing persistence read uses generator scheduler; writes still synchronously drain validators. Alternative browser/GPU causes remain Parent-owned; this source diagnosis names an independently confirmed CPU path, not proof all770ms disappear.

Minimal reproduction: export a full multi-chart package with large event/trace arrays, queue a host task, observe no interleave during old canonical traversal. Compare exact export bytes/hash against old synchronous export under identical package/assets. Abort between chunks and retry without changing input; mutate caller package/assets after invocation to confirm snapshot integrity. Existing security/IDB callback tests remain mandatory.

Failed approaches: runtime validation cooperativity cannot alter SDK-owned export serialization. No SDK fix has been attempted in this lane. Unknown: residual physical tasks, native encode/clone time and full Root gate integration; Parent will measure actual affected candidate.

## Tasks / ownership
1. COMPLETE — Lead: existing scheduler now supports optional signal/beforeContentWork; async export/hash metadata paths drain the existing canonical generator cooperatively. Native phase boundaries and chunked final asset assembly prevent accidental same-task chaining. Public sync serializer unchanged. Safe caller snapshots precede awaits; only known fully frozen trees from existing deepFreeze skip redundant snapshot copies.
2. COMPLETE — worker1260b6a3: private persistence snapshot validation/encoding phases now yield; duplicate write/read copy passes removed. getForExport alone gains optional cooperative options for both adapters. Callback/upgrades remain synchronous. Worker source tests passed; Lead reviewed integration and preserved storage_record_invalid mapping for frozen invalid trees.
3. COMPLETE — Integrated explicit types/jsdoc/imports/components/contract gates PASS. Final twelve-validator source chain PASS, zero failed scripts; earlier export/security/service/persistence/codec chains also PASS. Full production-converted four-chart package is6,476,245 canonical bytes; exact old-sync export framing/hash parity is8,573,835 bytes with2MiB asset, real host-task interleave, caller/returned-byte privacy, abort/retry and gate forwarding.
4. COMPLETE (source delivery) — README documents exact API/limits. Scoped SDK source/tests/plan delivered on review/dec8-cooperative-export; final handoff records exact commit/tree and pushed state. No package/pin changes. Parent owns repin/build and actual Quest validation.

## Boundaries
No assembly/nav/dist/cloud/servers/other worktrees/branch changes. No browser on pico and no SDK check:console. Dependency reuse symlinked existing owning checkout node_modules without package/pin changes. One bounded worker, no research/audit chain. Final source results do not pass installed acceptance.

## Final source evidence and limitations

All twelve targeted scripts PASS in one final chain: validate-cooperative-export, validate-persistence-cooperative, validate-musical-variant-export, validate-selected-v1-codec, validate-authoring-service, validate-authoring-batch-service, validate-persistence-collections-memory, validate-persistence-collections-indexeddb, validate-indexeddb-callback-bounds, validate-security-audit, validate-local-reimport-source, validate-boxing-reprocess-worker. Commands are `node scripts/<name>.js`; none invokes browser validation. Callback coverage includes10 valid and18 hostile operations, races, exact error settlement and atomic rollback. Shared-scheduler preview regression covers300-second charts in all three stored Boxing shapes; baseline source differential was not requested/run (baseParityCases0).

Explicit `npm run check:types`, `check:jsdoc`, `check:imports`, `check:components`, `check:contract` and `git diff --check` PASS. Full aggregate test/check and console/browser runners were NOT run.

Supplemental existing real-map runner passed4858 Expert and3D44B Hard through conversion, persistence, reload, runtime validation and export, then stopped at missing local9a0c ZIP. It is NOT a full passing real-map suite. Supplemental collection-reimport-source stopped at missing local54510 ZIP; local-reimport-source separately passed in the final chain. No download/cloud request was made to fill those fixtures.

Exact final gate API: `service.exportPackage(handle, {signal?, beforeContentWork?})`, plus the same optional second argument on public exportAuthoredPackage and inspectAuthoredPackageExport and adapter getForExport. Callback `(signal?: AbortSignal) => void | Promise<void>` is called after synchronous input capture and before/after host-task work chunks and native export phases. Signal rechecked around callback and during traversal. Abort rejects with operation_aborted; scheduler uses AbortError. Caller gate must handle its signal while waiting. SDK has no XR entry policy. Service forwards options through persistence and export, and returns the fresh owned export buffer without a redundant full native copy.

Remaining device limits: initial mutable caller snapshot, native clone/parse/encode/allocation/hash, memory-adapter quota accounting and active IndexedDB callbacks cannot be preempted. Canonical traversal's8ms target is not a hard task-time guarantee. Source parity does not prove disappearance of every old770ms task. Parent must repin this exact SDK with its content/runtime gate candidate and measure the actual affected Quest journey. No counterfactual removal run, browser/Quest run or installed acceptance in this lane.

Native acceptance tracker owns the source scope rows `sdk-export-cooperative` and `sdk-persistence-cooperative` in this session; screenshots N/A for nonvisual source APIs. It does not own Parent's installed acceptance.
