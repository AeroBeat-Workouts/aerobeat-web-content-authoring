# aerobeat-web-content-authoring

Provider-neutral browser conversion, local authoring persistence, and deterministic package export for AeroBeat Web.

## Responsibility

`@aerobeat/web-content-authoring` consumes a safe source bundle with exactly this capability boundary:

```js
{
  manifest,
  listEntryPaths(),
  readEntry(path)
}
```

It adapts one explicit Standard difficulty, or prepares every exact Standard difficulty in canonical Easy → Normal → Hard → Expert → ExpertPlus order, using only required entry copies and one shared audio read/hash. Worker conversion remains one difficulty per request and emits one Flow chart with shared immutable beat truth for the sole ruleset variant `flow_colliders_v1` (the visible `Flow` mode; the retired Flow Grid ruleset is deleted), plus two Boxing charts for new imports: no-knee `boxing_collider_v1` and knee-enabled `boxing_collider_knee_v1` with distinct chart and set IDs, but one shared source and audio. Both collider variants carry no conversion recipe identity (`prototype.recipeId` absent) over the row-family Balanced Height authored beats — the same beat set the Lanes/Grid conversions carried; its `recipeHash` remains as generation provenance only. Legacy stored packages keep their stored four-chart Lanes/Grid matrix (two recipes × two rulesets); both package shapes remain valid, with no data migration.

**Boxing chart rules (0.1.1, ShadowBoxr reference).** Each source note group yields at most one event. Two simultaneous notes (both hands) become ONE punch, whose hand keeps alternation, never a guard. A guard comes only from a single up-left/up-right note on the bottom or middle row; never right after an uppercut, and at most 12% of emitted events. Punch family follows the row recipe (cut direction is ignored). Hooks sit on the punching hand's own side in its inner column (left hook column 1, right hook column 2), with `entryDirection` toward the midline and `sourceCell: -1` (the judge checks swing direction only). Events are chosen chronologically: any two consecutive Boxing events are at least 250 ms apart (`colliderPunchMinGapMs`), and two punches of one hand at least 400 ms apart (`colliderSameHandPunchMinGapMs`). A guard needs only the 250 ms floor. The frozen recipe definitions keep their historical 360 ms field so stored packages still validate. New imports author three collider Boxing charts, in this order: no-knee `boxing_collider_v1` and knee `boxing_collider_knee_v1` for webcam play, plus `boxing_collider_vr_v1` for VR controllers (chart ID suffix `-boxing-collider-vr-<difficulty>`, name `… Boxing - Collider VR`). The VR chart follows every rule above, including `sameHandPunchMinGapMs` and the repeated-pattern chances, except that its event floor is 200 ms (`colliderVrPunchMinGapMs`) and it never carries knees. Webcam charts keep the 250 ms floor. Stored packages with one or two collider charts stay valid, and cached reprocess regenerates only the charts they already have.

Boxing import/reimport accepts optional `sameHandPunchMinGapMs` (integer 0–2000). Zero keeps the 400 ms default; a positive value replaces it as the minimum actual-song-millisecond gap between two punches of the same hand (a knee uses neither hand). Earlier beats win; later conflicting punches are dropped with source trace reasons. Flow output does not change. Optional independent integer percentages `repeatedPunchSwitchChancePercent` and `repeatedGuardReplaceChancePercent` (0–100, default 0) deterministically reassign repeated same-family/same-hand punches or replace later guards in a run with one feasible punch. Both zero values preserve the existing package byte identity; nonzero settings are applied on import/reimport, never to stored packages automatically. Cached selection-only Boxing previews retain the stored B percentages when the caller omits them, so adjusting live lane/guard settings does not undo an already authored repetition choice. New imports additionally accept `kneeStrikeChancePercent` (integer 0–100, default 0). After B's guard replacement, the knee chart seeds remaining guards into one `knee_left`/`knee_right` beat each in matching lowest-row cells 9/10, alternating emitted legs from left; the no-knee chart retains guards. Both variants are authored even at 0%, and stored knee percentage is retained on cached selection preview unless explicitly overridden with 0. Legacy one- and two-Boxing-chart packages remain valid and cached reprocess never adds an unsolicited chart; reimport is required to obtain every variant, including VR.

The repeated-punch percentage compares the current punch with the previous **emitted** punch's family and assigned hand after selection. It preserves the punch family. At 100%, a source `straight_left, straight_left, straight_left` run becomes `straight_left, straight_right, straight_left`; hook and uppercut follow the same rule. Consecutive emitted punches of one family alternate hands at 100%, including when spacing removes intervening candidates. Successfully emitted guards/knees or a different punch family break the repeat; rejected candidates do not. Zero retains the existing chart/hash identity. Stored packages require reimport/reprocess to obtain the correction.

Flow conversion swaps only the hands of exact-simultaneous crossed note pairs: the existing outer columns (left note in column 3, right note in column 0), plus left cell 2 or 10 paired with right cell 1 or 9 in any of the four combinations. Positions, timing, direction/any and source lineage stay with their notes; already correctly assigned and offset pairs stay unchanged. Reimporting source recomputes the Flow chart, trace and package hashes; previously signed packages are never rewritten in place.

The package does not call BeatSaver APIs, inspect ZIP structures, depend on provider DTOs, choose playlists, render UI, play media, score gameplay, or select a production Boxing winner. Boxing guard generation always places the left hand on player-left and the right hand on player-right, even when source notes are reversed; `sourcePair` remains neutral source evidence, but new beats/traces carry no crossing flag or `crossed_guard` modifier. The authoring validator refuses retired crossing evidence and the persistence load/read path returns `crossed_guard_reimport_required` for old signed packages while leaving their bytes/hashes listable, exportable, and deletable for management. Reimport from the source is required; no in-place hash mutation occurs.

## Canonical and Cross-Language Boundaries

`aerobeat-content-core` remains the durable authored-content authority. Godot authoring commit `59c93de` and content-core commit `476da22` are the final audited algorithm/contract references; browser authoring is an independent implementation.

The browser locks the canonical contract, recipes, rulesets, event IDs, lineage, target grids, timing, reach, spacing optimizer, guard relocation, obstacle checkpoints, modifiers, and conversion traces. Every SHA-256 identity in the main Window and conversion Worker routes through the shared `@aerobeat/web-hash` owner in production `auto` mode, preserving native WebCrypto where available and deterministic bundled fallback elsewhere. Normalized Beat Saber note `x`, `y`, and `cell` values deliberately remain bottom-left source coordinates. Obstacle normalization is separately versioned and mode-neutral: exact provider evidence remains in `sourceGeometry`, while `gameplayGeometry` is explicit downward `aerobeat_top_left_grid` render/collision authority and `gridMask` is derived from it. Every generated Boxing `squat`/`weave_*` retains the original BeatSaver source rectangle but canonicalizes its *derived* Boxing shape: squat spans four columns and 4.5 visible rows (`y=-3,height=4.5`, including half of the second in-grid row), while weave blocks the left or right two columns for three rows. The squat's coarse grid mask covers the full top row; exact measured nose collision/checkpoint evaluation rejects the intruding half-row as well. Each event emits a duration-clamped `end`, gameplay geometry, and derived mask; `blockedCells` must equal that mask and the instantaneous checkpoint safe cells must equal its exact complement. Punch blocking ends at the emitted `end` plus the checkpoint timing window. Those fields participate in traces, semantic parity, chart/package hashes, feasibility, reach, guard relocation, and modifier regeneration identity. V2 type 0/type 1 and v3/v4 rectangles use separate fixture-locked conversions; coordinate spaces are never silently reused. Notes, bombs, arc head/tail, and burst/chain head/tail still convert exactly once into AeroBeat top-left cells; Boxing continues to use its existing explicit top-left helpers and is not flipped twice. JavaScript loses Godot's integer-versus-float Variant distinction, so ordinary sorted JavaScript JSON cannot truthfully reproduce every Godot SHA-256. The package therefore:

- preserves and validates browser-local deterministic package/source/content hashes;
- never labels those hashes as Godot hashes;
- locks event types, event IDs, ordering, lineage and targets against the sanitized Godot golden;
- exports a documented `semanticParityHash` over a language-neutral projection.

`fixtures/boxing-prototype-golden-v1.json` records the historical Godot hashes and browser semantic hash; neither it nor its old algorithm is a current same-side proof. The historical hash `sha256:8266e55e54f65dcb9d5949decfa993707581401869f15bc58cf4d134ad9d0daa` remains unchanged. Its sanitized reversed-source guard now authors `[9,10]` while preserving `sourcePair:[6,5]` as evidence. New browser Boxing content hash `sha256:b16d70cb578d3acb9e13220af8137e23297e8526777389e09d09eba03e911dce`, package hash `sha256:23c9fc6d76a7b21e46edddb8c56ed87296d50492568c5a425647b1e6f3b5dee6`, and semantic hash `sha256:755fe6891e8a4358a343feb4acb1ed746ef4bae5c497b04843ccf916ccdcf464` are explicitly next-version browser identities, not newly verified Godot parity. The prior `fixtures/task11-source-matrix-v1.json` and its hash remain unchanged historical synthetic evidence; the independent v2 source matrix omits the retired requested modifier and checks acceptance in the current sibling runtime. There is no new Godot same-side source/hashes, so exact cross-language same-side parity cannot be claimed.

## Service

```js
import { createAeroWebContentAuthoringService } from "@aerobeat/web-content-authoring";

const service = createAeroWebContentAuthoringService({
  useBrowserWorker: true,
  useIndexedDb: true
});

const authored = await service.convertAndPersist(acquiredSource, {
  difficulty: "Expert",
  sourceId: "4858",
  sourceVersionHash: "431ffaa53a1e45ffab6c81a895e456f6aad1e038",
  includeAudio: true,
  cacheSourceEntries: false,
  signal
});
```

Public operations:

- `prepareSourceMaterial(source, options)` / `prepareAllStandardSourceMaterials(source, options)`
- `convertAndPersist(source, options)` / `convertAllStandardAndPersist(source, options)`; the latter accepts private `replaceCollectionId` for an exact BeatSaver source/version and atomically swaps the existing collection after all difficulties validate. A failed conversion or transaction retains the original.
- `cancel(jobId?)`
- `getSnapshot()` / `subscribe(listener)`
- `listPackages()` / `loadPackage(handle)` / `deletePackage(handle)`
- `listCollections()` / `getCollection(collectionId)` / `deleteCollection(collectionId)`
- `getCollectionReimportSource(collectionId)` → a frozen `{ collectionId, sourceProvider, sourceId, sourceVersionHash }` or `null`; this explicit lookup does not add source provenance to public summaries or snapshots
- `readAsset(handle, path)`
- `estimateStorage()` / `migrateStorage()`
- `exportPackage(handle)`
- `getCapabilities()` / `destroy()`

The root module also exports the immutable consumer contract constants `authoredPackageSchemaId`, `authoredPackageSchemaVersion`, `authoredPackageVersion`, `flowChartSchemaId`, `flowChartSchemaVersion`, `flowCollidersRulesetId` (sole Flow ruleset), `flowGridRulesetId` (retired historical ID, exported only to recognize pre-rename stored bytes), and `flowRulesetVariants`. Consumers must compare exact values rather than infer support from package age, chart mode, beat content, or a missing field.

A new conversion aborts the previous job. Cancellation, replacement and destruction suppress stale completion. Durable writes happen only after Worker conversion and package validation; an abort observed after a write removes that record.

`convertAllStandardAndPersist` prepares one verified archive/audio source, converts canonical Standard difficulties sequentially, independently validates each one-difficulty `aerobeat.song-package.v6` package, and then performs one collection transaction. The returned bounded collection/package handles contain no media bytes. Shared audio is stored once by content hash and resolved into self-contained `readAsset` and `AEROPKG1` export operations. Worker, validation, cancellation, and quota failure before transaction completion expose no partial collection.

Public snapshots and persistence handles conform to the finalized web contracts and contain no ZIP, difficulty, audio, `Blob`, `File`, provider object, or browser capability values. Request metadata is narrowed before the first snapshot. Raw source/audio copies remain inside source, Worker-transfer, persistence, and explicit `readAsset`/export boundaries.

Source caching permits up to 8 MiB per entry by default, so large but valid difficulty files such as
BeatSaver b514's 3,874,764-byte `ExpertStandard.dat` remain available for reimport. The separate
64 MiB difficulty, 128 MiB audio and 192 MiB selected-source bounds remain unchanged. Explicit
smaller cache limits still apply. The byte-limit fix does not add Noodle Extensions/custom-wall
support: b514 still fails later on its unsupported v2 obstacle types. Compatibility discussion is
tracked separately as `aerobeat-web-assembly-igiw`.

Source adaptation accepts only the exact finalized `aerobeat.beatsaver-source-manifest.v2` own-data shape, including independent Info fields and complete Standard difficulty rank/format/version/palette/movement fields, plus bounded dense path/difficulty arrays, normalized unique paths, bounded selected bytes and text, and optional lowercase SHA-256 expectations. When an expected difficulty or audio hash is supplied, mismatch fails closed before conversion or persistence; no coercion/accessor hooks execute.

Current output is the reimport-required successor package schema `aerobeat.song-package.v6`, schema version `6`, package version `6.0.0`, with immutable hash-bound `source.spawnTiming`. The exact selected-difficulty Info.dat BPM/NJS/offset are carried through the strict source manifest and Worker request, then authoring recomputes HJD/reaction time/diagnostic jump distance with pinned `beatsaber_core_hjd_v1` constants and operation order; every trace and package hash binds the same exact record. Versions 1–4 require stable `spawn_timing_reimport_required` rather than inferred defaults. Version 5 requires exact `flow_colliders_reimport_required`: neither persistence nor a new consumer may derive, append, or silently promote the missing identity.

The package retains one Flow `aerobeat.chart.flow.v5` schema version `5`. Its `rulesetId` is `flow_colliders_v1` and its exact canonical `rulesetVariants` is `["flow_colliders_v1"]`. This is intentionally one array of identities over one authored `beats` array—not two charts or duplicated mutable beat truth. The same single variant appears in the Flow trace. Pre-rename stored packages carrying the historical two-variant Flow Grid bind remain readable but fail closed on load with exact `flow_grid_reimport_required` until reimported. Flow `contentHash` is SHA-256 of canonical `{beats,rulesetId,rulesetVariants,notePalette}`; therefore the Flow hash, trace hash binding, package hash, Worker result hash, export metadata hash, and semantic parity hash all bind `flow_colliders_v1` explicitly. Package `notePalette` is either a hash-authenticated authored song pair with private source provenance or `null`. Flow carries only a package palette reference/hash. Palette identity remains absent from every beat, every Boxing chart/trace identity, and scoring semantics. Downstream runtime may privately apply the one package-effective pair to left/right Boxing punch rendering; authoring does not embed palette fields in Boxing charts, traces, or events.

## Private Infinite direction comparison (not a shipping option)

The existing authoring service accepts the optional boolean
`reviewBoxingDirectionFamilies: true` in `convertAndPersist(source, options)` or
`convertAllStandardAndPersist(source, options)`. It passes through the existing
validated Worker conversion, audio/cache and persistence path. Cached
`reprocessBoxing(handle, settings)` preserves the explicitly named review VR chart.
The direct `convertDifficulty(summary, options)` and
`reprocessBoxingChart(summary, options, "vr")` seams also accept the same flag.
Only the VR chart's punch-family classifier changes; all UI/defaults stay unchanged.
Omit it for shipping; false is identical to omission.
The review assembly can forward the same explicit flag from
`game.importBeatSaverById(mapId, hash, { reviewBoxingDirectionFamilies: true })`
to its existing `authoring.convertAllStandardAndPersist` call in `convertAcquired`.
That one consumer forwarding change is owned by the review-page integrator, not
this SDK. No second authoring service or manual package rewrite is needed.
The webcam charts, Flow chart/trace, normalized source hash and existing height
allocator, timing, density, guard, repetition and recovery rules remain unchanged.

It reuses the existing cut classifier: direction `0` (up) → uppercut; `2/3`
(left/right) → hook; `1/4/5/6/7/8` (down, diagonals, dot) → straight for punch
candidates. Existing low/middle-row single up-diagonal guard selection takes
precedence, subject to the existing 12% cap and no-guard-after-uppercut rule.
Both-hand chords still become one alternating punch, using the selected hand's
source direction. Hooks still point inward. Repetition options, if supplied, keep
their existing behavior and can override the source-selected family for replaced
guards; use identical settings for comparisons.

**Reviewer disclaimer:** this is a reconstructed direction control, not an exact
ShadowBoxr clone. Uppercut, row and sequence exceptions are not fully recovered.
In particular, the reused helper does not classify up-diagonals as uppercuts.
Existing source-row coordinates and exact original note times remain available in
VR emit/drop trace `sourceNotes`; emitted Boxing grouping retains its pre-existing
0.001-beat rounding and selection floors. Dense notes can be dropped, not shifted
to evade a floor. Different family sequences can change guard/drop outcomes, so
identical input does not promise identical emitted note counts.

The opted-in package ID adds `-review-direction`; its VR chart/set token adds
`-review-direction` before `-boxing-collider-vr-<difficulty>`, and the chart name
says `VR Reconstructed Direction Review`. Keep the same `songToken` for cached
bsgen row/direction comparisons, but a different token (for example,
`beatsaver-304ea` versus `bsgen-304ea`) for original versus generated inputs.
Keep source provider/id/hash metadata truthful. Existing schemas and VR ruleset
remain unchanged; never overwrite a stored shipping package with this control.
Caller owns honest labels, walls-off input selection, validation and package export.
Run `node scripts/validate-boxing-direction-review.js` for the focused regression.

## Worker Protocol

The request, message, and nested result protocol is version 2 and uses exact, bounded, job-bound structured-clone-safe shapes containing plain data plus one selected `Uint8Array`. Its `aerobeat.authoring-source.v2` manifest preserves independent Info format/version/path/hash and selected beatmap format/version/path/hash fields, with an explicit difficulty `notePalette` of song authority or `null`; there is no `sourceFormatMajor` alias. Main and Worker independently revalidate the palette shape and exact Info/difficulty hash provenance, and manifest/options identities must agree. It does not require `SharedArrayBuffer`. A real disposable module Worker adapter and deterministic inline fallback are provided. Browser Worker transfer detaches its private request copy rather than the vendor source closure; cancellation, replacement, destruction, malformed messages, and mismatched job IDs settle exactly once.

## Persistence and Export

IndexedDB database `aerobeat-web-content-authoring` is schema version 8 with `packages`, `assets`, `collections`, and `meta` stores. Opening a version 1–7 database atomically preserves every package byte/hash, collection, inline asset, shared asset, and optional local-ZIP source-cache byte. Existing orientation, obstacle, spawn-timing, and palette failures retain their historical precedence. An otherwise valid v5 row remains listable/exportable/deletable but normal package load and asset/play reads fail with exact `flow_colliders_reimport_required`; DB8 records only a `preserved-reimport-required` invalidation marker and never rewrites v5 bytes, hashes, Flow charts, or traces. The exact raw-0.0.39 DB5 `flowObstacleContract` package/collection field and the dual-key DB6 rows produced by the faulty DB5→DB6 migration remain validated and translated to the sole internal `obstacleContract` field; unknown shapes abort the complete upgrade with a bounded storage error. Same-source reimport creates a current v6 package without rewriting historical bytes/hashes. Every new memory or IndexedDB write is marked `normalized_obstacle_v2` plus corrected top-left orientation internally. Reimport through `put` or `putCollection` replaces the same stable package/collection keys with current rows, after which normal loading succeeds, and scan-based garbage collection retains shared assets while any surviving package references them. The `aerobeat.authored-packages.v2` handle namespace remains unchanged, so assembly may retain stale entries for management but must surface the reimport requirement rather than silently selecting them. Both adapters provide atomic `putCollection`, `listCollections`, `getCollection`, and `deleteCollection` operations; quota/cancellation fail before commit, and optional source-cache entries remain package-local and disabled unless requested.

A private service symbol (`aerobeat.web-content-authoring.internal-persistence-freshness`) exposes opaque `capture()` / `isCurrent(token)` checks for existing internal preparation handoffs. Capture after import and before warming; verify after warming and immediately before consumption. Every committed official adapter write, replacement or successful deletion changes an identity in the existing DB8 `meta` store within the same transaction; separate adapters/services see that persisted change. Failed/aborted writes and missing/token-mismatched deletes do not change it. Any write conservatively invalidates all tokens. Tokens belong to the issuing service, cannot be serialized/recreated, and do not expose a public field/export or alter package bytes. Missing/malformed markers and foreign/stale tokens require the generic persisted-selection fallback; storage read failures also require fallback. The approved song-to-song cache reuses only already-verified owned snapshots while this official persisted identity matches; mismatch or unsupported freshness uses the existing strict persisted load. Direct IndexedDB edits are explicitly outside that cache's threat model. This identity covers official writes by the updated adapters only: direct IndexedDB tampering or an older writer bypassing the marker is NOT detected by token checks. Generic load/validation and all existing tamper checks remain unchanged. A freshness check is a read snapshot, not a lock against later writes.

IndexedDB package and collection listings, individual package loads, and export reads finish their read transaction before checking the private result snapshots. Each individual load/export captures the package and all referenced shared assets in one atomic readonly transaction, without host yields; bounded raw reference routing only queues asset requests and never replaces validation. The same canonical-data, copy, schema, asset, stale-generation, and summary checks then run in their existing order and yield host tasks between records and during large canonical traversals with an 8 ms cooperative budget. Results and bytes remain owned, and invalid records still reject with the existing storage errors. Synchronous serializers, memory storage, and write transactions do not acquire host yields. Native cloning remains an atomic operation; the cooperative budget is not an installed frame-time guarantee.

Generated audio's already-async assembly/render and Vorbis encoder yield host tasks during large sample-edit and planar-to-interleaved PCM loops, using that same 8 ms driver. `applyGeneratedAudioEdits` stays synchronous and drains the identical private steps immediately. Sample order, gain/clamping/lead arithmetic, owned output bytes, manifest verification, original-Ogg bypass, encoder arguments and error/cleanup behavior stay unchanged.

Only `reprocessBoxing`'s ephemeral preview selects cooperative package and chart serialization while running the same validation checks. It still verifies both stored and regenerated packages, source-cache hashes, supported variants and ownership, then returns a frozen private result without persisting or publishing it. Public/generic validation, synchronous canonical serialization and write/import/migration callers retain their existing scheduling. These cooperative checkpoints are not a native frame-time guarantee; allocation, cloning and final string operations remain atomic.

Exports use deterministic `AEROPKG1` framing: magic, bounded canonical metadata length, canonical package/asset table JSON, then normalized unique assets in code-point lexicographic path order. Inspection requires contiguous bounded offsets, exact total length, verified package/asset SHA-256 hashes, and no trailing bytes. Export contains no creation timestamp. IndexedDB deletion and stale-job cleanup use single read/write transactions with write-token protection; quota errors fail with `quota_exceeded`.

## Validation

```bash
npm run check
npm run test:unit
npm run test:real
npm run test:browser
```

Coverage includes:

- strict JavaScript ESM/JSDoc and public import boundaries;
- strict v2 type-0/type-1, v3 inline, and v4 indexed obstacle normalization, including stable rejection of present non-array obstacle containers; exact continuous geometry plus derived-mask truth; and exactly-once top-left Flow emission for notes, bombs, arcs, and v3/v4 bursts/chains;
- exact sanitized `3C9D` Standard Easy orientation evidence, including beat `21` `(x=3,y=0)` → canonical cell `11`;
- normal unit and Chromium conversion checks of all four center swap pairs, existing outer corners, simultaneous chords/duplicates, direction/any, offset negatives, emitted trace and deterministic chart/package hashes;
- immutable historical Godot type/lineage reference, plus separately pinned same-side browser Boxing/package/semantic hashes and deterministic reruns (no new Godot parity claim);
- Worker cancellation, no-partial-persistence behavior, and exact inline/real-Chromium rejection of every mixed v1/v2 envelope/manifest/message/result seam plus stale `sourceFormatMajor`;
- memory, fake IndexedDB, and real Chromium DB8 preservation/list/export/delete/reimport/shared-asset paths, including exact `spawn_timing_reimport_required` behavior for v1–v4 and `flow_colliders_reimport_required` for v5;
- adversarial removal, partial declaration, reordering, duplication, and attacker-rehash of the Flow ruleset variants, all rejected without persistence;
- deterministic package export whose package hash binds the successor ruleset identity;
- current sibling-runtime v6 integration plus a hash-pinned, authoring-owned historical-v5 acceptance oracle, so old-consumer fail-closed evidence cannot drift when sibling runtime support advances;
- Chromium secure-localhost and genuine non-loopback Tailscale-style HTTP Window + module Worker hashing, conversion, IndexedDB persistence/reload, deterministic export, exact native/fallback identity parity, and zero warning/error console policy;
- content-hashed synthetic Task 11 v2/v3/v4 source-matrix conversion through the public service and current sibling runtime, including exact chart IDs, same-side guard targets, lineage and modifier unions; historical v1 fixture hashes are not re-pinned;
- hash-pinned, uncommitted BeatSaver `4858` Standard Expert (invalid HDR palette fallback and legacy obstacle end markers), `3D44B` Standard Hard (v2.1 Info/v3.3 beatmap and custom palette), Fall Out Boy `9a0c` Standard Hard/Expert/ExpertPlus (finite nonpositive walls omitted), Skillet `52cac` Standard Expert/ExpertPlus (absent v3 wall coordinates), and Low T `54510` Standard Expert/ExpertPlus (off-grid source geometry clipped for gameplay). Every converted real-map package passes authored and public `@aerobeat/web-content` runtime validation, deterministic persistence, and export checks. Optional transient `53F26` remains available only when a local/live vendor fixture is safely supplied; the committed exact raw `3c9d` Standard Hard source/hash oracle and sanitized `3C9D` Standard Easy successor package/Flow/semantic hashes remain covered;
- optional exact Catalyst proof (`npm run test:catalyst`) for BeatSaver `1AE3A` version `1348bac90dd94d7299bda388bd101a2b967e28b3`: Standard Expert and ExpertPlus become two unchanged v1 packages, ten charts, one atomic collection and one shared audio asset while public collection state remains media-free.

Real archives and audio are local test inputs and are never committed. `npm run test:real` requires five local ZIPs: `4858`, `3D44B`, Fall Out Boy `9a0c`, Skillet `52cac`, and Low T `54510`. Set `AEROBEAT_BEATSAVER_4858_ZIP`, `AEROBEAT_BEATSAVER_3D44B_ZIP`, `AEROBEAT_BEATSAVER_9A0C_ZIP`, `AEROBEAT_BEATSAVER_52CAC_ZIP`, and `AEROBEAT_BEATSAVER_54510_ZIP` to their respective local archives; otherwise the test checks the established vendor `.testbed` paths for the first two and the pinned `/tmp` archive paths for the three new maps. A missing archive fails with code `missing-local-fixture`; the test does not download fixtures. The optional Catalyst proof uses `AEROBEAT_BEATSAVER_1AE3A_ZIP` or its local fixture when present and otherwise performs transient live acquisition without writing the archive.

Optional converter profiles use exact `aerobeat/prototype_profile` v1 records in class `converter_regeneration`. The profile hash covers schema/version/profile ID/profile version/class plus bounded integer `guardRelocationRadius` and `reachAllowanceSubcells` settings. `guardRelocationRadius` is the maximum 8×6-subgrid Manhattan displacement permitted independently from each hand's source guard cell center to its generated guard cell center; the existing deterministic guard-pair tie-break remains unchanged. `reachAllowanceSubcells` is added to the fixed difficulty reach-subcells-per-beat rate, never multiplied. Both values are bounded 0..8. The main thread verifies the profile before dispatch, the Worker independently verifies the same source record, and regenerated packages bind it into source provenance, top conversion trace, every Boxing chart, every Boxing trace, package hash, and semantic identity. Flow traces never carry Boxing converter-profile fields; validation rejects profile fields that silently appear there. Before persistence the main thread recomputes the full semantic projection and independently compares every provenance location to the requested normalized profile. `aero.converter.canonical` and `aero.converter.prototype-reach` remain experimental; selecting one outside conversion never rewrites existing content, so applied truth requires package provenance carrying the selected profile hash. Omitting a profile is backward compatibility only: it bypasses the relocation-radius gate entirely and preserves the legacy unrestricted guard search rather than using a numeric sentinel.

## License

The code is [MIT](LICENSE), Copyright (c) 2026 Gambit Games LLC.

Third-party files keep their own licenses:

- `fflate` (MIT).
- `@ffmpeg/ffmpeg` (MIT) and `@ffmpeg/core` (GPL-2.0-or-later), development dependencies that load ffmpeg.wasm for the Ogg Vorbis encoder.

AeroBeat, the AeroBeat logo and AeroBeat art are trademarks of Gambit Games LLC. The open-source license covers the code only and grants no right to use the AeroBeat name or branding; forks must use a different name.
