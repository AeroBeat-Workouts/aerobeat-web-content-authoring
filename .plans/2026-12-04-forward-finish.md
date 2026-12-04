# Directional songs finish facing forward

Status: approved implementation starting. Owner Lead71; Coordinator pico/session-43415b9f-d800-4133-977e-393b093a76a8. Bead aerobeat-web-assembly-vzbl.7 in assembly ledger.

## Decision

Derrick06:53 ET through C4 requires every90°/360° song to end facing12 o'clock. The last turn must return to12 before the end, preserving90° clock10..2 and360° adjacent30° steps. Initial heading remains12. Mixed and knees do not change.

Use latest owned authoring4bade49, retaining the current knee/store implementation. Keep the canonical heading order and existing closed annotation contracts. The smallest safe change is to retain only the prefix ending at12: omit an unfinished trailing excursion. Ninety completes each four-step excursion; full-circle completes each twelve-step rotation. With too few safe musical opportunities, stayforward rather than manufacture a cue. Never add chart-gap evidence, shift beyond policy, cross reservations, jump multiple lanes or force a reset at song end. Directional cuts must be strictly before durationMs even when recoveryMs=0. No package/schema/version/store/cache/runtime/deployment change. Previously stored bytes remain unchanged; the generator owner must consume the new planner pin for new generation.

## Execution and acceptance

1. Checkpoint this plan before code. One focused coder owns only src/musical-variant-planner.js and existing scripts/validate-musical-variant-planner.js. Parent owns docs/QA/handoff.
2. Extend the actual public planner regression: incomplete/full/multiple excursions, too few/zero opportunities, blocked late opportunities and zero-recovery end boundary; both variants finish12 or remaininitial12. Retained turns preserve audio provenance, order, lead/spacing/reservations, canonical beat timing and adjacent steps. Mixed/knee behavior and input immutability remain unchanged.
3. Parent runs focused planner plus existing annotations/export/knee and source checks, then a genuine public bake→closed annotation validation/export roundtrip using existing fixtures. No new proof framework, visual gate or simulated installed acceptance. Screenshot N/A for this nonvisual generation rule. Do not repeat unrelated browser suites.
4. Update README and umbrella plan/acceptance expectations; record exact results, close the completed coder/parent source Beads, commit/push explicit files. Hand stable source pin to C4 and owning generator. Original installed feature acceptance stays0/6; actual fresh generation/runtime/device acceptance remains separate.

V4 review controls are already complete at88f78945; SVG integration/publication still waits Derrick's files. Do not publish provisional artwork while doing this planner slice.
