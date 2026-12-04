# Closed musical variant annotation sidecar

Approved isolated authoring slice for assembly Bead aerobeat-web-assembly-btmhj.1 (claimed and retained by parent). Base bfb6fef18d6efdbdf33980ba4bacb8b418421805. Parent plan: ../.backend2-musical/.plans/2026-12-03-mixed-generation-hook.md.

## Current action
Implementation and local source validation complete; ready for parent integration after review-branch push. No service or existing song-package validator changes. Parent owns combined integration and Bead closure.

## Contract decisions
- API: musicalVariantAnnotationsSchema and validateMusicalVariantAnnotations(value); returns original value, throws TypeError/RangeError on invalid input.
- Plans use mixed, ninety, full-circle order (subsets allowed). Bindings sort by packageId and chartIds sort by code point; all identities unique.
- Finite fractional milliseconds are supported. Timeline bound matches canonical authored timing. Per parent integration clarification, activity reservations may extend past the conservative shared durationMs endpoint, up to 24 hours; emitted cuts/recovery remain bounded by durationMs. A focused positive regression covers both crossing and wholly later reservations. Canonical beat/time mapping and complete chart reservations require the source inputs and remain the caller's responsibility.
- Nonvisual source API: screenshots N/A; focused public API tests and npm run check are the required checks. Do not download missing real-map fixtures or change unrelated tests/dependencies.

## Tasks
1. Implement closed schema and exact semantic validator (complete).
2. Add focused tests, exports, normal unit wiring and README (complete).
3. Run checks/relevant units; record results, commit explicit owned files and push review/backend2-mixed-annotations (complete; exact pin in Git/handoff).

## Validation results
- `npm run check`: PASS (types, JSDoc, imports, components, console policy, public contract).
- `node scripts/validate-musical-variant-annotations.js`: PASS against unchanged actual planner output for all three variants, 16 transitions each, fractional canonical milliseconds, and empty/no-evidence plans. Root/subpath identities, nested extra fields, versions, invalid hashes, ordering, bounds, activity conflicts, spacing and state sequences covered.
- `node scripts/validate-musical-variant-planner.js`: PASS.
- `npm run test:unit`: every reached test passed through atomic all-Standard authoring service. Chain then failed at the known `validate-collection-reimport-source.js` missing `/tmp/aerobeat-54510-f5c04797fe0831741adec66ce5386971153919d4.zip`. No fixture download, dependency installation, or unrelated test change attempted. Later chain tests were not reached.
- `git diff --check`: PASS. Source API proof only; no installed runtime or gameplay acceptance claimed.
- Local ignored node_modules symlink points to existing ../aerobeat-web-content-authoring/node_modules; shared dependency tree unchanged.

## Outputs and handoff
Owned files: src/musical-variant-annotations.js, scripts/validate-musical-variant-annotations.js, src/index.js, package.json, README.md, this plan. Integrator should pin the review commit and call the validator before accepting/storing the sidecar. No demonstrated in-scope defect or avoidable complexity remains. Schema is structural; cross-field ordering/timing/state rules are explicitly enforced by the exported validator.
