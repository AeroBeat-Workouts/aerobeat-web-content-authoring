# Bake musical transition plans

Owner: Mixed/Direction Lead, assembly Bead `aerobeat-web-assembly-dtsy4` (claimed). The authoring repo has no Beads database; use the existing assembly ledger. Isolated authoring base `d500752`; parent feature plan lives in the assembly review worktree.

## Scope

The approved backend-first detector is implemented (`261aef3`) and its actual service export is exercised (`f89d2bc`). Independent artifact checks passed: matching original 304ea audio and historical generated charts, 0.3-second lead applied once to 284 points, twelve sections and four drop candidates. This is retained-output replay, not fresh model inference or installed acceptance.

Implement the next smallest source slice: a pure generation-time planner that selects safe transitions from the shared audio candidates, then assigns Flow/Boxing alternation or VR clock headings. Use the existing canonical authored timing map. Require explicit generation preparation policy and complete occupied intervals from the caller; do not guess knee timing, collision windows or athlete settings. Omit candidates when they cannot fit safely. Preserve the original charts unchanged. Identical analysis/timing/reservations/policy yields the same plan for every athlete.

This slice does not yet modify strict song packages, their hashes/validators, service caches, menus or runtime scoring. Those are owning integration steps, not a second export mechanism. No new visible design is implemented. Backend/authoring owner6364 receives the pure module/API for hookup. Knees remain VR-owned.

## Execution

1. Ordinary coder adds `src/musical-variant-planner.js` and a focused Node test script. Parent owns public exports, README and integration checks.
2. Validate proper audio candidates only; no fixed-phrase/chart-gap fallback. Use canonical timing across tempo changes/stops. Cover unsafe omission, preparation intervals, no input mutation, deterministic IDs, Flow start/alternation, 90 clock10..2 and 360 adjacent30-degree wrap.
3. Parent reviews, runs focused tests and existing authoring checks. Exercise actual exported analysis against retained chart timing/reservations; report any omitted candidates honestly, not fabricated gameplay.
4. Coordinate real generation hookup and package contract with6364. Commit/push owned coherent source/docs. Actual runtime/public webcam/IWER/physical acceptance remains pending.

## Focused review: coincident section/drop duplication

**Exact observed failure:** One section and one drop both at 2s produced Mixed cuts at 2s (Boxing) and 3s (Flow) with a 3s shift budget. Actual Node reproduction printed both transitions.

**Expected:** One acoustic boundary produces at most one switch. A section/drop pair at the exact same detected time is one opportunity, not two future changes.

**Execution path:** `readCandidates` returns both records sorted by time/kind/ID → outer scheduling loop accepts the drop → section shifts past the prior recovery/minimum spacing → second switch is emitted.

**Root cause:** Sorting breaks ties but does not coalesce duplicate timestamps. This is direct code and runtime evidence, not a suspected UI problem.

**Alternatives:** Reservation handling is not causal: reproduction has no reservations. Canonical timing is not causal: constant120BPM maps both correct cut times. State alternation behaves correctly for the incorrectly duplicated opportunities.

**Previous fixes:** None. This is the first focused review/reproduction.

**Unknowns:** Near-but-distinct detector times may represent separate changes; do not invent a tolerance that merges those without a requirement.

**Minimal reproduction:** One section/start.chartSeconds=2 and drop/chartSeconds=2, positive strength/confidence, empty reservations, maximumShiftMs=3000/minimumSpacingMs=1000.

**Verification:** Add a regression requiring exactly one cut for coincident records with enough shift room for two; reverse record order and retain identical output. Existing distinct-time tests must still pass.

**Recommended fix:** Coalesce exact coincident timestamps after deterministic sorting, retaining the first (drop before section). No new heuristic window or confidence threshold.

```text
Problem: Duplicate turns from one acoustic change.
Observed symptom: Two cuts at2s/3s from coincident section/drop2s.
Root cause: Candidate list sorts but does not coalesce equal times.
Evidence: Actual Node reproduction and readCandidates/scheduling loop.
Failed approaches: None.
Corrective action: Coalesce exact-time candidates after deterministic sort.
Verification test: Coincident records yield one deterministic cut; existing suite remains green.
Related files/components: musical-variant-planner.js and focused Node test.
Remaining uncertainty: No claim that nearby nonidentical changes should be merged.
```

## Actual results

Worker12e7e71d added the pure module and focused test, then returned. Parent reviewed both and fixed the demonstrated coincident-candidate defect above with a regression. Public root/subpath exports and normal unit-suite wiring are added; no converter or strict package behavior was changed.

Focused Node assertions and all source checks (`npm run check`: types, no-any JSDoc, public imports, component/console policies and package surface) passed. Worker ran the existing unit chain successfully through atomic all-Standard authoring tests; it then stopped at the pre-existing hardcoded missing archive `/tmp/aerobeat-54510-f5c04797fe0831741adec66ce5386971153919d4.zip`. Parent read that fixture dependency and ran the remaining four chained unit scripts independently; all four passed. The full unit-suite command is therefore NOT claimed green. No new downloads or unrelated fixture/validator changes.

Parent exercised the public root helper with actual exported304ea analysis and all five packages' canonical timing. Timing records are identical. Built12,585 occupied intervals from every actual chart event's spawn through authored end plus1,000ms (current default Play note deadline). Explicit TEST policy:500ms cue/recovery,2s maximum shift,8s minimum spacing,quarter-beat grid. All three variants returned deterministic empty transition lists: no safe complete windows exist under that policy. This is the correct omission result, NOT successful Mixed/turning gameplay. These test values are not approved product defaults or proof for arbitrary collider settings.

The real-data exercise is source helper evidence, not generation→new-plan packaging or runtime integration. Next: hand pure module/API to6364 for the owning generator/schema hook and agree production policy/complete reservations; do not relax safety or manufacture turns just to make this dense sample change modes. Runtime/UI/public acceptance remains pending.

## Limits

Occupied intervals must include active spans, visibility and late judgement from all relevant mode/difficulty charts plus other scheduled activities. The helper cannot infer those caller obligations from a gap in raw note times. Preparation/recovery values are explicit generation policy, not new product defaults. A common plan across difficulties needs common timing and the union of their occupied intervals. The audio candidates have half-second resolution and heuristic confidence; this planner does not turn a weak candidate into new musical evidence.
