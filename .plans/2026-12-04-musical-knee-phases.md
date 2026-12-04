# Plan upper-body knee actions from musical drops

Status: approved source/SDK slice complete. C4 assigned00:21 ET and confirmed canonical actions/ownership00:41 on2026-12-04. Owner: session-71ffe928-8498-46be-9215-f39fd4eb9f07. Coordinator: pico/session-43415b9f-d800-4133-977e-393b093a76a8. Bead: aerobeat-web-assembly-vzbl.4 in the existing assembly ledger.

## Delivered and verified

The shared planner now bakes explicit upper-body hand phases ending exactly on analyzed musical drops. The existing closed annotation schema has an explicit v2, not a separate knee sidecar.

- Authoring code pin:8919a38a40227df573649605552d26002ece2953, review/musical-knee-phases. Planner/annotation modules, two focused regressions, normal test wiring and README are committed/pushed; remote hash verified.
- Content boundary regression:5c5a7c3727c643f2c7dc780d0ba7784cc4b4d8ff, review/musical-knee-roundtrip. No production loader changes beyond the earlier transport pin.
- Authoring check/types/security and existing/new planner, annotation and export regressions PASS. New suite covers163 malformed cases. Published v1 schema remains unchanged.
- Parent full content npm test PASS: actual public producer exports with BOTH annotation versions load through the binary persistence resolver, preserve exact frozen data, all three hand profiles/six cues, reload and plain clear. Package/audio identity is independent of annotations.
- Existing Chromium runner PASS after the reserved01:00–20 replay, at01:20: real exported annotation-v2 bytes fetched over HTTP in secure localhost AND genuine insecure HTTP contexts. Exact getter data/frozen records/audio verified; zero page/console/HTTP errors. No browser/server remains running.
- Existing full authoring unit/real runs retain unavailable54510/9a0c fixture gaps; checks were not weakened. Synthetic transport audio/drops do not prove musical quality, installed gameplay or physical tuning. Required parent feature acceptance remains0/6.

## Contract

`bakeMusicalKneePlan` on the existing public planner subpath takes `{analysis,durationMs,hands,durations,handActivityIntervalsMs}`. Hands are exactly left, right or both. Caller supplies finite positive prepareMs/holdMs/descentMs/recoveryMs and real whole occupied hand windows across ALL charts/variants/difficulties sharing the root chartBindings, including global transitions as both hands. No guessed physical defaults. Existing analysis.chartSeconds already includes lead once. Only analyzed drops yield actions; contact is never shifted, beat-snapped or offset again. Unsafe/out-of-song candidates are omitted; no evidence yields no cues. Other-hand-only activity does not block a singleton.

Return is exactly `{hands,durations,cues,reservations}`. Cue keys are eventId/sourceCandidateId/hands/endpointSide/actionType/placement/phases. Actions are knee_drop_left/right; placement is `{kind:calibrated_upper_reach,side:endpointSide}`. Singleton endpoints follow that hand; both alternate accepted cues starting left. Phases are absolute prepareStartMs,holdStartMs,descentStartMs,contactMs,recoveryEndMs. Matching `{eventId,hands,startMs,endMs}` reservations cover full preparation through recovery. Inputs and ordinary chart data remain unchanged.

Annotation-v1 stays exact. Explicit schemaVersion2/plannerVersion2.0.0 adds only kneePlans: one to three unique profiles sorted by hands.join('+'). The existing pure annotation subpath exports musicalVariantAnnotationsV2Schema and validateMusicalKneePlan(value,durationMs), returning the same reference. Existing annotation/binding validators support either explicit version. Container metadata stays version2 for either selected annotation version; strict song-package v6 is unchanged. Structural validation is not independent acoustic or physical verification.

## Ordered next-release handoff

1. Existing annotations52ec2fec, then frozen transport authoring261303a + content6a33554. The latter exposes getMusicalVariants() outside shared snapshots. Metadata-v1 bytes remain unchanged.
2. Authoring knee code8919a38 and content regression5c5a7c3. Full branch history includes plan checkpoints; selective cherry-picks need authoring0f5a5a0+d8fa227 before8919a38, and earlier transport documentation checkpoints7aee8f3/5bbca53 for those implementation commits.
3. C19 owns existing resolved_content_event v3 composition without authoredBeat, actual selected chart/package binding, normal judgement and distinct knee_drop_upper_body_v1 score identity. Runtime-only calibrated trails/tolerances come after canonical composition. Modifier owner06f3 consumes for Seated/One-handed/mirror only. Seated uses the same normal calibrated upper reach. Never reinterpret old leg-knee/9–10 charts.
4. Integration4672642 picks up AFTER0.1.3 only, after C19/modifier seams are ready. Frozen current-release pins are untouched. No new cache, endpoint, deployment, chart rewrite or unapproved runtime cue UI is authorized here.

## Consumer boundary clarified01:35

The planner rejects knee candidates against caller-supplied ordinary hand activity and prior accepted knee windows. It NEVER deletes/replaces ordinary notes. Append-only composition is safe for unchanged hands only when the generator supplied complete real activity. Global One-hand can remap an otherwise other-hand note into conflict; its existing approved whole-demand/400ms retention must see combined normal+knee events. Knee demand is the entire prepareStartMs through recoveryEndMs, not contact-only. Keep phases/placement unchanged; reject a whole linked event/sequence, not isolated phases. Singleton knee selection alone never changes global input anchors. Source knee-specific recovery and global One-hand policy are distinct. This boundary was answered directly to06f3 and C19.

Remaining: C4 assigned the actual v2 generator hook to bsgen6364dc40 (aqda6), with initial configured durations/tuning from C19. Hook implementation is queued after their separate cost-proof work; actual generation/runtime/menu handback, real music review and device/physical acceptance remain pending. The original Mixed/VR feature goal stays active in the same session. This source handoff is not terminal landing.
