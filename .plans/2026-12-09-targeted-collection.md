# Targeted selected collection lookup

Status: complete; C4 accepted the bounded legacy-alias compatibility edge December 9 at 12:07 ET. Ready for normal Parent intake. Owner: Lead467 delegated producer worker. Bead: aerobeat-web-content-authoring-5pa. Root dependency: aerobeat-web-assembly-fz8cg.8. Branch: existing main.

## Decision and next check
Keep the public getCollection API and summary unchanged. Use existing persistence.getCollection and validate only the selected collection's packageKeys with existing copyRecord. No schema, public exports, trust flags, generic list changes, browser runs, or Root edits.

Parent authority: ../aerobeat-web-assembly-menu-integration/.plans/2026-12-08-daily-quest-p0.md, Architecture execution order item 1; C4 approval relayed in assignment.

## Diagnosis
Observed report: Quest IndexedDB result stall 4.351s plus whole-library copy about 44s before play. Source confirms service.getCollection -> persistence.listCollections -> packages.getAll + collections.getAll -> copyRecord canonical JSON/clone for every package. Expected: same selected summary without unrelated reads. Alternative GPU/activation causes are outside this slice; this does not establish the whole three-second budget. No earlier fixes attempted here. Unknown: physical Quest improvement, to be measured by Parent.

Verification: real service + memory/fake IndexedDB regression forbids getAll/list paths, records exact selected reads, compares public summary/provenance/order and checks missing/corrupt selected data. Existing collection, persistence, export and source validators remain gates. Screenshots N/A: nonvisual source boundary; installed proof belongs to Parent.

## Tasks
1. Complete — service calls persistence.getCollection, copies the same four public summary fields and ordered package entries. Memory/IndexedDB read and copyRecord-validate only selected packageKeys; IndexedDB does so in one readonly transaction. Generic list APIs and schema remain unchanged. Missing member rejects storage_record_invalid rather than returning a broken family. Shared assets are not read by summary lookup; playback-only stale gates remain with playback.
2. Complete — focused regression 3/3; normal npm run check all six stages PASS. Existing memory collections, IndexedDB collections/migrations, callback bounds (10 valid + 18 hostile operations), batch service, authoring service/export, security, and local reimport validators all PASS. First type check exposed the throwing test stub's inferred void return; corrected with explicit never annotation and rerun passed. Real collection-reimport-source cannot run: missing /tmp/aerobeat-54510-f5c04797fe0831741adec66ce5386971153919d4.zip (ENOENT). No download attempted. No browser, installed or physical Quest/performance pass claimed.
3. Complete — README documents targeted reads/errors; focused regression is wired into test:unit. Close own Bead and commit/push these six explicit files. Parent owns Root pin, source intake and genuine build/device verification.

## Exact compatibility dependency found during final check
Product commit ccc588bbed1b06e780a0a4c7645ac01d836fab93 (tree 1a745be3eb4583e00e2df2cce6d4844a1ecd29a5) is pushed. Normal collection IDs and actually listed standalone legacy IDs pass. A concrete edge differs: for a package k already grouped in collection c, old listCollections().find for fabricated legacy:k returns null, while existing adapter.getCollection("legacy:k") synthesizes a summary. A direct memory/service check reproduced both results after commit. This is not the normal Root imported selection, but exact equivalence for every string ID is therefore not claimed. Determining whether a legacy key is grouped requires a reverse membership lookup not present in current targeted storage operations; existing list semantics discover it by walking collections. No index/schema/API or scan workaround added. C4 explicitly ACCEPTED existing adapter semantics for this unlisted alias at 12:07 ET, with NO reverse index/full scan. Linked low-priority follow-up aerobeat-web-content-authoring-l3t records the fabricated-alias trigger and duplicate-management-identity impact. Own Bead 5pa is complete under that accepted bounded decision. No remaining producer blocker.

## Package version decision
Keep package version 0.1.0. This private source supplier's observed baseline does not bump per slice: the preceding VR-chart product commit c5372eb changed package scripts/product behavior without changing 0.1.0, and later product fixes also retained it. No owning README/plan requires patch bumps; Root consumes exact Git commit/tree archives, not a registry version. Therefore no package/lockfile churn is necessary for this slice. No public publish or API/minor change is made. Prior six-stage package checks remain valid because the final acceptance update changes only this plan.

## Root handoff
Root's documented normal intake is npm run prepare:integration-suppliers after updating the @aerobeat/web-content-authoring approved commit/tree pin in scripts/release-fingerprint.js. The helper stages git archive of the exact commit from the canonical sibling into .tmp/theme-snapshots/aerobeat-web-content-authoring; it never reads live source. Serialize intake because staging replaces shared snapshots. npm run install:integration-suppliers is documented for initial setup; unchanged dependency file links do not require reinstall. No Root files or frozen vendor bytes edited here. Preserve Root's 120s timeout. Device timing and the complete three-second architecture remain unproved.

Foreign dirt: pre-existing untracked .beads.gate.lock; leave untouched.
