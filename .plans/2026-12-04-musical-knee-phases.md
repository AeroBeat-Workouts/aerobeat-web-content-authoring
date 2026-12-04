# Plan upper-body knee actions from musical drops

Approved C4 instruction00:21 ET: finish in-flight vzbl.3 transport first, while a non-colliding planner worker may proceed in parallel. Same Lead71ffe928 owns planner/schema; C19 owns runtime helper and removal/ignoring of old leg-knee charts. Do not edit shared runtime or implement unapproved cue UI. Transport pins go to4672642 after0.1.3.

## Current decision and next check

Worker12e7e71d owns only musical-variant-planner.js and a focused new planner test in this isolated authoring worktree. Parent finishes transport, then extends the EXISTING closed annotation schema to version2. No separate knee sidecar. A new execution Bead is linked from umbrella vzbl.

The new bakeMusicalKneePlan input is analysis/durationMs/hands/durations/handActivityIntervalsMs. Hands are explicitly left, right or both. Durations require positive prepareMs/holdMs/descentMs/recoveryMs from the caller; no guessed device constants. Existing analysis.chartSeconds already includes manifest lead once. Only audio-analyzed drops yield cues. Exact drop time is contactMs: never shift, beat-snap or add lead twice.

Return hands/durations/cues/reservations. Each cue carries id/sourceCandidateId/hands/phases, with prepareStartMs,holdStartMs,descentStartMs,contactMs,recoveryEndMs. Each reservation carries cueId/hands/startMs/endMs and covers the whole prepare-through-recovery interval. Omit cues outside the song or conflicting on involved hands; other-hand activity does not block a one-hand cue. Preserve inputs and ordinary chart data.

Next passing test: existing and new actual planner functions emit deterministic exact-contact phases, full matching hand reservations and independent one-hand behavior; invalid/missing durations reject, insufficient preparation omits instead of stretching1100ms, and shifted source/chart times do not double-apply lead. No old leg-chart fallback.

After transport handoff, parent adds these outputs to explicit closed musical-annotation v2, tests export/load round-trip and gives C19 exact source shape/pin before event wiring. Seated uses the same normal calibrated upper reach; all modes remain upper-torso only. Actual device tuning and physical acceptance remain pending. Update README, normal test wiring, Beads and result records before commit/push. Do not claim the six installed parent feature rows pass from source tests.
