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

A singleton guard note is a semantic two-hand cue: conversion supplies canonical paired anchors `[9,10]` before the normal guard-pair feasibility check. Its original note position remains duplicated in `sourcePair` as source evidence, not as two authored wrist positions. The canonical radius stays one subcell; wider requested spacing must still pass that radius from the canonical anchors. Paired source inputs retain their own anchors and existing feasibility rules. Timing, guard-share caps and punch-family selection are unchanged; newly emitted guards can affect later chronological selection. Existing stored packages are not rewritten and need reimport/reprocess to obtain the correction.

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
- `importPackage(bytes, {signal}?)` imports one existing `AEROPKG1` metadata-v1/v2 container into an atomic library collection without conversion. It returns `{collection, packages, defaultPackage}`, matching batch conversion. Input is a `Uint8Array`; strict song-package v6, framing, asset hashes, package hash and optional sidecar binding must validate before writing.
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

## Musical variant planning (generation helper)

`bakeMusicalVariantPlan` is exported from the root and
`@aerobeat/web-content-authoring/musical-variant-planner`. It selects safe,
beat-aligned cuts from the backend's `audioManifest.musicalAnalysis`, then bakes
Flow/Boxing alternation (`mixed`), clock10..2 (`ninety`), or adjacent30-degree
clock steps (`full-circle`). Mixed starts in Flow; both direction plans start
and finish at12. The final directional cut is strictly before the song ends,
even with zero recovery time. An unfinished trailing excursion is omitted:
ninety keeps complete four-cue excursions and full-circle keeps complete
twelve-cue rotations. With too few safe musical opportunities, the plan stays
forward rather than adding an unsafe reset or a made-up cue. Mixed is unchanged.
Plans travel through the optional validated sidecar/export path; actual fresh
generation and assembled runtime Play acceptance remain separate.

Call it with `{analysis,timing,durationMs,occupiedIntervalsMs,policy,variant}`.
Timing is the existing canonical tempo/stop record. Policy explicitly supplies
`cueLeadMs`, `recoveryMs`, `maximumShiftMs`, `minimumSpacingMs` and `beatStep`;
there are no new product defaults. Reservations must be the complete union of
visible, active and late-judgement spans from every participating chart and
other activity. Use common timing/policy/reservations across difficulties.
Unsafe candidates are omitted; no chart notes are removed or rewritten.
Coincident section/drop timestamps produce one opportunity. Missing evidence
(`analysis:null`) produces no forced transitions. Source chart seconds already
contain audio lead-in and are never shifted again.

The result is `{variant,initialState,transitions}`. Each transition carries its
source candidate identity, cue/cut milliseconds, canonical authored beat and
next mode/heading state. No runtime detection, per-athlete decisions, combined
Mixed-plus-direction variants or knee placement is implemented here. A song
may have no safe transitions. The caller owns package/schema integration and
must not insert these fields into strict existing packages without that work.

Focused check: `node scripts/validate-musical-variant-planner.js`.
The bounded computation limits and actual validation are recorded in
`.plans/2026-12-03-musical-variant-planner.md`. The forward-finish amendment and
latest checks are in `.plans/2026-12-04-forward-finish.md`.

### Standalone musical variant annotations

The root and `@aerobeat/web-content-authoring/musical-variant-annotations`
export `musicalVariantAnnotationsSchema` (closed JSON Schema) and
`validateMusicalVariantAnnotations(value)`. Validation returns the same input
reference without mutation; invalid data throws `TypeError` or `RangeError`.
This is a standalone sidecar, **not** a new field accepted by strict song packages.

Its exact top-level fields are `schema: "aerobeat.musical-variants"`,
`schemaVersion: 1`, `plannerVersion: "1.0.0"`, `durationMs`, `policy`,
`lateJudgementMs`, `activityIntervalsMs`, `chartBindings`, and `plans`.
Policy is the five explicit planner values above. Activities are
`{startMs,endMs}` intervals; bindings are `{packageId,packageHash,chartIds}`
with lowercase prefixed SHA-256 hashes. Bindings sort by package ID and chart
IDs sort by code point, without duplicates. Select one or more plans in
`mixed`, `ninety`, `full-circle` order. Plans are exact planner output, including
empty transition lists. Every object rejects unknown fields.

Finite fractional milliseconds are supported within the canonical 24-hour
timeline. Activity reservations may extend beyond the conservative shared
`durationMs` endpoint, up to 24 hours; emitted cuts and recovery may not.
The validator checks cue/recovery bounds, spacing, disjoint preparation,
scheduled activity conflicts, exact transition identities and the planner's
initial/alternating/clock state sequences. Complete chart reservation safety,
canonical beat-to-time mapping and candidate shift cannot be recomputed from
this sidecar alone: callers must supply those inputs to the planner. This module
does not connect generation, persistence, export, or runtime Play.

Focused check: `node scripts/validate-musical-variant-annotations.js` (also in
`npm run test:unit`).

## Worker Protocol

The request, message, and nested result protocol is version 2 and uses exact, bounded, job-bound structured-clone-safe shapes containing plain data plus one selected `Uint8Array`. Its `aerobeat.authoring-source.v2` manifest preserves independent Info format/version/path/hash and selected beatmap format/version/path/hash fields, with an explicit difficulty `notePalette` of song authority or `null`; there is no `sourceFormatMajor` alias. Main and Worker independently revalidate the palette shape and exact Info/difficulty hash provenance, and manifest/options identities must agree. It does not require `SharedArrayBuffer`. A real disposable module Worker adapter and deterministic inline fallback are provided. Browser Worker transfer detaches its private request copy rather than the vendor source closure; cancellation, replacement, destruction, malformed messages, and mismatched job IDs settle exactly once.

## Persistence and Export

IndexedDB database `aerobeat-web-content-authoring` is schema version 8 with `packages`, `assets`, `collections`, and `meta` stores. Opening a version 1–7 database atomically preserves every package byte/hash, collection, inline asset, shared asset, and optional local-ZIP source-cache byte. Existing orientation, obstacle, spawn-timing, and palette failures retain their historical precedence. An otherwise valid v5 row remains listable/exportable/deletable but normal package load and asset/play reads fail with exact `flow_colliders_reimport_required`; DB8 records only a `preserved-reimport-required` invalidation marker and never rewrites v5 bytes, hashes, Flow charts, or traces. The exact raw-0.0.39 DB5 `flowObstacleContract` package/collection field and the dual-key DB6 rows produced by the faulty DB5→DB6 migration remain validated and translated to the sole internal `obstacleContract` field; unknown shapes abort the complete upgrade with a bounded storage error. Same-source reimport creates a current v6 package without rewriting historical bytes/hashes. Every new memory or IndexedDB write is marked `normalized_obstacle_v2` plus corrected top-left orientation internally. Reimport through `put` or `putCollection` replaces the same stable package/collection keys with current rows, after which normal loading succeeds, and scan-based garbage collection retains shared assets while any surviving package references them. The `aerobeat.authored-packages.v2` handle namespace remains unchanged, so assembly may retain stale entries for management but must surface the reimport requirement rather than silently selecting them. Both adapters provide atomic `putCollection`, `listCollections`, `getCollection`, and `deleteCollection` operations; quota/cancellation fail before commit, and optional source-cache entries remain package-local and disabled unless requested.

Exports use deterministic `AEROPKG1` framing: magic, bounded canonical metadata length, canonical package/asset table JSON, then normalized unique assets in code-point lexicographic path order. Inspection requires contiguous bounded offsets, exact total length, verified package/asset SHA-256 hashes, and no trailing bytes. Export contains no creation timestamp. IndexedDB deletion and stale-job cleanup use single read/write transactions with write-token protection; quota errors fail with `quota_exceeded`.

### Musical plan transport

`exportAuthoredPackage({package, packageHash, assets, musicalVariants})` explicitly selects exact metadata version2, adding only the validated `musicalVariants` field. Omitting it preserves the byte-identical version1 export. Binary framing and strict song-package v6 schemas do not change. Inspection accepts only those two closed metadata shapes.

The public `@aerobeat/web-content-authoring/musical-variant-annotations` subpath exports `validateMusicalVariantPackageBinding(value, packageRecord, packageHash)`. It returns the same annotations after structural validation and matching the actual package ID, prefixed SHA-256 and exact sorted chart-ID set. A shared multi-difficulty sidecar may bind other packages too.

`exportConvertedPackages` carries an optional bundle `musicalVariants` through real rendered-audio attachment. It first validates every original package/hash and binding, then clones and rebinds only package hashes to all final audio-attached packages. Every difficulty receives the same final sidecar. Charts, plans, timing, policy and caller data are unchanged. Pair this producer with the content reader that supports metadata version2 and `getMusicalVariants()`; this transport alone does not enable gameplay switching.

The real memory and IndexedDB adapters preserve optional validated `musicalVariants` outside the strict song package. `loadPackage(handle)` returns it only when present; `exportPackage(handle)` retains metadata-v2 and exact bound cues, phases, chart IDs and package hashes. Ordinary absent-sidecar records remain metadata-v1. Binary import stores original assets through the existing shared-asset collection transaction, not a conversion or a second cache. It retains the package's actual source fields and does not create a source ZIP cache. Distinct sidecar/asset transports have distinct handles even when their song-package hashes match; identical imports reuse the collection. Invalid imports and cancellation before commit preserve existing records.

Focused real-byte checks (local fixture required; override with `AEROBEAT_REAL_PACKAGE_PATH`): `npm run test:package-import` runs the memory/fake-IndexedDB and real Chromium scripts. These exercise storage and reload, not installed gameplay or physical acceptance.

### Upper-body knee phases (annotation v2)

Import `bakeMusicalKneePlan` from the existing `/musical-variant-planner` subpath. Its input is `{analysis,durationMs,hands,durations,handActivityIntervalsMs}`. Choose canonical hands `["left"]`, `["right"]` or `["left","right"]` and explicitly supply positive finite `prepareMs`, `holdMs`, `descentMs`, `recoveryMs` durations. Supply whole occupied hand windows across all charts/variants/difficulties sharing the annotation's `chartBindings`, including ordinary spawn/hold/judgement activity and global transitions reserved as both hands. The planner omits conflicting knees; it never removes ordinary notes. Later global One-handed remapping must apply its existing whole-demand retention to the combined ordinary+knee stream; a singleton knee profile alone does not change global input anchors. Other-hand-only activity does not block a singleton. There are no guessed physical defaults.

The result is `{hands,durations,cues,reservations}`. Every cue has `{eventId,sourceCandidateId,hands,endpointSide,actionType,placement,phases}`. `actionType` is `knee_drop_left` or `knee_drop_right`; placement is `{kind:"calibrated_upper_reach",side:endpointSide}`. Singleton endpoints follow that hand; both-hand endpoints alternate accepted cues starting left. Absolute phases are `prepareStartMs`, `holdStartMs`, `descentStartMs`, `contactMs`, `recoveryEndMs`. Contact is exactly the analyzed drop's **already lead-adjusted** `chartSeconds * 1000`, without snapping or a second lead. Reservations `{eventId,hands,startMs,endMs}` cover full preparation through recovery. Unsafe or out-of-song cues are omitted, not shifted. No evidence yields no cues.

On `/musical-variant-annotations`, `validateMusicalKneePlan(value,durationMs)` validates and returns that same plan; `musicalVariantAnnotationsV2Schema` describes the new closed annotation version. Existing `musicalVariantAnnotationsSchema` remains exact v1. Explicit annotation `schemaVersion:2,plannerVersion:"2.0.0"` adds only `kneePlans`: one to three unique profiles sorted by `hands.join('+')`. The existing annotation/binding validators accept either explicit version. The **container metadata stays version2** for either selected annotation version; song-package v6 is unchanged.

The normal runtime composer binds planner `eventId` to the actual selected chart/package and uses a distinct knee plan/score identity. These timed actions never reinterpret legacy leg-knee beats or invent `authoredBeat`. Seated and one-handed modifiers consume the same calibrated upper-reach contract. Runtime integration, real music review and device tuning remain separate; synthetic transport tests are not physical acceptance.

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

Optional converter profiles use exact `aerobeat/prototype_profile` v1 records in class `converter_regeneration`. The profile hash covers schema/version/profile ID/profile version/class plus bounded integer `guardRelocationRadius` and `reachAllowanceSubcells` settings. `guardRelocationRadius` is the maximum 8×6-subgrid Manhattan displacement permitted independently from each hand's guard anchor center to its generated guard cell center (canonical `[9,10]` anchors for singleton semantic cues; original source anchors for paired inputs); the existing deterministic guard-pair tie-break remains unchanged. `reachAllowanceSubcells` is added to the fixed difficulty reach-subcells-per-beat rate, never multiplied. Both values are bounded 0..8. The main thread verifies the profile before dispatch, the Worker independently verifies the same source record, and regenerated packages bind it into source provenance, top conversion trace, every Boxing chart, every Boxing trace, package hash, and semantic identity. Flow traces never carry Boxing converter-profile fields; validation rejects profile fields that silently appear there. Before persistence the main thread recomputes the full semantic projection and independently compares every provenance location to the requested normalized profile. `aero.converter.canonical` and `aero.converter.prototype-reach` remain experimental; selecting one outside conversion never rewrites existing content, so applied truth requires package provenance carrying the selected profile hash. Omitting a profile is backward compatibility only: it bypasses the relocation-radius gate entirely and preserves the legacy unrestricted guard search rather than using a numeric sentinel.

## Optional knees on normal browser imports

`convertAllStandardAndPersist(source, { ...options, musicalKnees })` now accepts
metadata for the **exact original audio** being imported. `musicalKnees` has only
`audioContentHash` (prefixed SHA256), `sourceVersionHash` (exact BeatSaver version),
`analysis` (existing bsgen v1/algorithm1.0.0 original unshifted analysis),
`durations` (`prepareMs`, `holdMs`, `descentMs`, `recoveryMs`) and
`lateJudgementMs`. Optional `sourceBinding` has only `difficulty`,
`sourceInfoHash`, and `sourceDifficultyHash`; it limits annotation to that exact
Standard chart source. Other difficulties remain ordinary. This is a batch
request option, not a new song-package or v1 export field. No analysis or cues
are generated from chart gaps.

The service independently checks the acquired audio hash and version against
this metadata. With measured energy it now varies straight placement as described
below; every ordinary demand remains, but changed placements change chart/package
hashes. After normal validation,
each difficulty independently reserves **all its charts'** complete spans from
visible approach through late judgement, including sustained notes and
whole-body activity. It calls the existing musical knee planner for left,
both and right hands, validates the closed schema2/package/chart/hash binding,
and includes the annotations in the same atomic collection write. The
schema-required mixed plan is inert (no transitions); it does not switch modes.
Omission leaves the original package/export behavior unchanged.

The result's package entries include `musicalKneeDiagnostics`: accepted counts
and each omitted actual drop's reason, conflicting activity count and chart IDs.
These diagnostics are not extra fields in the closed annotation schema. Zero
safe cues is a valid result, not permission to shorten reservations or fabricate
beats. Existing persisted load/export/import preserve the annotations.

`node scripts/validate-real-import-musical-knees.js` uses the existing local
15e09 original ZIP and its retained original analysis; override their paths with
`AEROBEAT_KNEE_REAL_ZIP` and `AEROBEAT_KNEE_REAL_ANALYSIS`. It does not download or
publish music. Actual December4 result: every difficulty's left/both/right plans
has zero safe cues because all three real drop windows overlap ordinary chart
activity. That earlier knee-only result kept package hashes identical; music-led
straight placement now changes supported 15e09 roots. Mismatched audio/version
still fail before persistence. Actual normal content load/reload and Flow/Boxing
selection are checked separately from browser or scored-controller acceptance.

The audio-analysis owner confirms 15e09 is an intentional zero-cue case. Do not
remove ordinary notes, relax reservations or force this song positive. Positive
real-song acceptance uses the owner-supplied original 6b55 Hard analysis instead.

`node scripts/validate-real-positive-import-musical-knees.js` exercises actual
6b55 ZIP acquisition and the assembly metadata lookup before normal batch
conversion. Hard has no row-derived straights, so its original chart/package
hashes still match the plain-import baseline; this is not a claim that analysis
leaves straight-containing charts unchanged. Hard has one safely accepted cue per left/both/right alternative at
exactly68s (full64.8–68.8s window), and the normal Flow and Boxing streams each
retain all ordinary events plus that knee. Strict binding, atomic store,
export/reimport and content reload pass. The actual current planning bound is
259000ms. Other difficulties receive no Hard-specific annotations. Wrong actual
Info/Hard hashes reject before persistence.

The vendor computes source hash `e855d1a7b17904322aa3ebaf3bb002421bce568a` from this
retained archive. The test explicitly does not claim live published-version
lookup; normal browser acquisition must resolve that and match its computed
source. The source-version value in the old backend summary (`f3bb3036...`) is
an archive SHA256 prefix, not a BeatSaver version. It is not copied into metadata
or package bindings. Every annotation binds the newly converted actual root,
not the old generated package hash. There are no generated globals in normal
raw import; no mixed/global engine behavior was added.

### Music-led straight heights using the same original analysis

The existing `musicalKnees` metadata also reaches normal batch Worker conversion
and `reprocessBoxing(handle, settings, { musicalKnees })`. Direct
`convertDifficulty`/`reprocessBoxingChart` accept the same optional metadata. No
new API, cache, schema or audio analysis is introduced. Exact audio/version and
optional Info/difficulty bindings are checked before placement; another bound
difficulty remains ordinary. The existing import seam requires original unshifted
audio. It uses `chartSeconds` directly, never adds lead or guesses meter.

Family selection and ordinary safety/spacing/count decisions happen first.
Only straight spatial targets then use existing top/middle/bottom rows0/1/2;
hands, lanes, event IDs, source rows/lineage, times and nonstraight beats stay
unchanged. Final targets recompute judged subcells and pass the same obstacle
blocking filter. Trace targets and hashes bind the resulting placement. Existing
runtime shared row/tier placement supplies the ±0.40WU envelope and calibrated
reach; the SDK does not create offsets, change tuning or add a wrist-reach gate.
Seated and One-handed remain downstream controls, not new SDK modifiers.

For each straight, map its bin's `rmsRelative` to the song's measured min–max
range. Neighbor-bin rises/falls bias that level by ±0.12; an agreeing sustained
RMS section rise/fall adds ±0.08. Values in the lower/middle/upper thirds request
low/middle/high. A spectral-only section contributes no energy-direction vote.
These are deterministic placement policy thresholds, not new analyzer fields.
Every straight is considered, not just one accent per bin. Middle bridges
opposite extremes. Each changed straight also checks the actual previous and
following fixed hook/uppercut target, globally and for its hand, so neither
forward nor backward mixed-family edges gain an extreme jump. Neighboring chosen
straights still stay at most one tier apart. After four same-tier straights,
consider every safe tier, ranked by measured level/trend, then return toward the
requested energy tier. Fixed neighbors can force middle and extend a run. This cap is deliberate movement variety within sustained measured
energy, not a claim of per-note onset detection. Never drop or retime a demand.

Absent metadata or absent/empty energy summaries preserve the exact old package.
Flat populated summaries use middle without fabricated intensity or cap-driven
alternation. Missing time coverage also selects middle. Flat/missing data or no
safe adjacent alternative can therefore exceed four; safety wins over variety.
Invalid/out-of-range/overlapping bins reject. The import seam still rejects
nonzero lead, malformed timing and mismatched source/audio instead of silently
realigning or falling back.

`node scripts/validate-straight-heights.js` and
`node scripts/validate-straight-height-transport.js` are part of `test:unit`.
They exercise deterministic conversion, tier/hand adjacency, unchanged ordinary
demands, flat/absent/malformed data, real Worker executor transport, normal
service persistence/export and ephemeral cached regeneration. Optional arguments
to the first script are an existing source ZIP, unmodified package and original
analysis JSON; it reauthors locally without analyzing or fetching audio.
Retained15e09 Easy: each Boxing variant keeps132 events/45 straights, changes
heights16 times, longest same-tier run45→6 (fixed-neighbor safety exception), with
11high/34middle/0low. No new forbidden global or same-hand punch edges; existing
extreme edges across all families reduce from81 to38 (counting both sequence
views; immutable nonstraight edges are not repaired here). Retained6b55
Hard keeps280 events and has0 straights, so cannot demonstrate height variation.
These are local source results, not installed, musical-quality or comfort proof.

### Knees during cached selection and lane changes

Normal library selection regenerates cached Boxing charts, even when the
selected mode is Flow. Changed settings produce a new package hash, so the
previously stored annotation cannot safely be reused. Call
`reprocessBoxing(handle, converterSettings, { musicalKnees })` with the same
validated original-analysis metadata used at import. The service reuses the
existing knee baker against every regenerated chart's full hand reservations
and returns fresh `musicalVariants` plus diagnostics, bound to the actual new
root. It does not persist the preview, duplicate audio, retime cues or copy the
old annotation. Conservative reservations can legitimately produce zero cues.

Omitting the third argument (or its metadata) preserves the ordinary two-field
`{ package, packageHash }` return. The normal assembly caller must explicitly
supply supported-song metadata and forward the whole result to the content SDK.
Missing or rejected annotations still trigger the SDK's existing clear control;
never suppress that control or bypass cached regeneration to retain old knees.

`node scripts/validate-real-cached-knee-reprocess.js` covers actual cached 6b55
and all five 15e09 difficulties through persisted-source metadata rehydration,
regeneration, SDK replacement, and Flow/Boxing VR composition. Rehydration uses
the normal assembly helper and the same two packaged analysis files, without
an acquired ZIP wrapper, new cache or stored-analysis field. It reproduces the
old missing-handoff failure before checking the corrected path. Real changed settings must change every tested
root; fresh 6b55 plans retain one68s cue per hand alternative, while every 15e09
plan remains zero. Stricter reservations suppress the positive cue honestly.
Old bindings reject and clear, wrong source/audio metadata rejects, and ordinary
Flow/audio/persisted collections stay unchanged. The SDK alias is the exact clean
commit/tree used by the real build, not main or a mock consumer. These are local
source integration results, not browser or physical-controller acceptance.

The latest owner sources were inspected at authoring `7bf1625d` and content
`f52a6743`. Their existing knee planner retains the same exact-drop, closed-span
exclusion semantics, and their content runtime already exposes package-bound
annotations through `getMusicalVariants()`. The newer authoring validator adds
schema3 stance behavior, but schema2 knees already work in this assignment's
pinned tuple. Its normal batch service still does not attach musical annotations.
The smallest correction remains this optional normal-service seam, reusing the
existing planner/validator/transport, not a duplicate planner or broad engine
upgrade. Do not write the other owners' mixed worktrees or silently repin them.

## License

The code is [MIT](LICENSE), Copyright (c) 2026 Gambit Games LLC.

Third-party files keep their own licenses:

- `fflate` (MIT).
- `@ffmpeg/ffmpeg` (MIT) and `@ffmpeg/core` (GPL-2.0-or-later), development dependencies that load ffmpeg.wasm for the Ogg Vorbis encoder.

AeroBeat, the AeroBeat logo and AeroBeat art are trademarks of Gambit Games LLC. The open-source license covers the code only and grants no right to use the AeroBeat name or branding; forks must use a different name.
