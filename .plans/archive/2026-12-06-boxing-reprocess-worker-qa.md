# Independent Boxing Worker QA

Status: bounded QA complete and passing. Source parity passed9/9. After the proven favicon-only testbed fix c78556f, the entire existing browser harness passed in secure and insecure contexts, including unchanged zero-console/network assertions. Product remains exactly e26 with the normal closed dependency tuple. Native tracker revision23217 reports2/2 required rows (100%): source-only parity and local-built browser pass. Original invalid/failed runs remain below; no installed or Root XR acceptance is claimed.

## Scope and pin

Parent6364 owns ng0vq under iat8y/.14.1 and the ledger. QA owns only this document and `.plans/results/boxing-reprocess-worker-qa/`. Product/scripts/tests/README remain coder-owned.

Final product: `e26ff06343b2603e722c5657874e2d8f2014104c`.
Base: `d5b207bb74bb6406b77e870d59ba3cbd6b133f0c`, Git archive at `.tmp/reprocess-base` (no independent `.git`).
Both use private dependencies: content `f52a6743c6717064afa7eacae32ce9cdf5ded55c`, contracts `5b6e536edc0a3502beeb77d0b5f6bcab66aa8f1f`, hash `60de87b9b1b54c852dae79feb1162a7bd8c04fe6`, vendor `86f98830332253cf4fef596865e6e5deececeb8d`. Fixed private directories were independently compared to all pinned tracked blobs (51/81/16/51 files, zero differences). A superseded parent tuple was rejected before cases and never installed.

Native acceptance owner session: `658fe31b-98f9-403a-b401-a0070d5608a5`; required row keys `worker-byte-parity` (source-only) and `worker-browser` (local-built). Live counts belong to the native tracker, not this document. Screenshot N/A: nonvisual API/threading. No whole-song XR, frame/control, fullgame, build40, deployment or promotion claim.

## Actual checks

`AEROBEAT_REPROCESS_BASE="$PWD/.tmp/reprocess-base" node scripts/validate-boxing-reprocess-worker.js`

Managed job `bash-1643` exited0: nine base/fixed canonical package/hash comparisons; 300-second,1200-note chart; stored one/two/three Boxing shapes; stored profile/repeat/knee settings, explicit zero options, exact error checks and no preview persistence. See `byte-parity-managed.txt`. An initial shell invocation was killed by the harness20-second timeout with no output; this interruption is not an assertion failure or a pass. The managed execution is explicitly retained as the actual result.

No duplication of the coder's already-passed full source suites. The known missing54510 ZIP remains a full-suite fixture gap; no download or full-suite pass is claimed. Existing selected/v4/musical and atomic callback checks were reported by the coder/parent, not independently rerun here.

## Spark-C actual browser attempt

Claim `f54952b6c61c43f79c91ed2b1958f83a` was confirmed unchanged. Host `dgx-spark-c.tail613fcb.ts.net` was verified as `dgx-spark-c`. Fresh process inspection found no competing browser/test process. Parent supplied Ghosts-compatible CPU8–15 slot.

Exact e26 archive was mirrored to `/tmp/boxing-qa-658fe31b`. Existing Node22.23.5, existing ARM Playwright and Chromium1234 were reused; no installation. Unique userunit `boxing-qa-658fe31b` used AllowedCPUs/CPUAffinity8–15, MemoryMax8GiB, MemorySwapMax0 and a disabled service-local D-Bus address. No global controller change or tunnel.

`remote-run.cjs` only gates launch/cases and selects the installed executable/software flags. Product harness assertions are unchanged. `unit-first-ready.txt` retains first unmodified UNIT_READY (PID2883629, all7 initial threads8–15). All initial threads were explicitly taskset-bound before browser launch. `browser-first-ready.txt` retains first unmodified BROWSER_READY; `browser-postready-bound.txt` retains taskset and verification of every owned PID/thread before cases. Unique Chromium profile: `/tmp/boxing-qa-658fe31b/profile-tmp/playwright_chromiumdev_profile-SXWux3`. Actual server port42667. One browser, no overlap.

### Exact observed failure and diagnosis

At existing `scripts/validate-browser-authoring.js:108`, dynamic import failed: `TypeError: Failed to fetch dynamically imported module: http://localhost:42667/src/index.js`. Unit exited1; MainPID0. This occurred before Worker/reprocess assertions, so evidence is INVALID rather than a product failure/pass. Original log is `browser-result.txt`.

Expected: existing harness imports the actual module graph, then exercises genuine Worker dispatch and preview byte/hash identity in secure and insecure contexts.

Execution path: harness serves `/src/index.js` → exported generated assembly imports `fflate` → browser server maps to `/node_modules/fflate/esm/browser.js`. Local fflate files are absolute symlinks to Pico's authoring checkout. QA tar preserved those symlinks on Spark-C, where the target does not exist. Independent remote Node import also produced `ERR_MODULE_NOT_FOUND` for fflate from generated-assembly.js. This establishes a mirror setup defect, not Worker behavior.

Alternative hypotheses: a product module error is not evidenced; missing fflate targets explain both browser and Node failures. Other graph gaps remain untested until that setup issue is corrected. No repair or browser retry has been attempted. Minimal reproduction is importing the exact remote mirror's root module with its dangling fflate links. Proposed verification: dereference fflate into only the owned mirror, inspect imports before one explicitly approved corrected-environment browser run. No product/dependency rewiring needed.

Problem: remote mirror cannot load module graph.
Observed symptom: dynamic import fails before Worker cases.
Root cause: QA preserved absolute fflate symlinks across hosts.
Evidence: remote dangling links and independent ERR_MODULE_NOT_FOUND.
Failed approaches: first environment attempt only; no attempted product fix.
Corrective action: proposed mirror-only dereferenced copy, pending parent decision.
Verification test: existing unchanged browser harness after valid mirror setup.
Related files/components: generated-assembly.js, fflate, QA copy command.
Remaining uncertainty: actual independent browser Worker outcome not reached.

## Cleanup and handoff

Parent authorized the final bounded existing check at00:55. QA dereferenced only existing fflate files into the owned mirror. Independent Node import then reported NODE_MODULE_GRAPH_OK. No coder dependency, product source or assertion changed.

Corrected-environment unit `boxing-qa-658fe31b-r2` used the same resource controls and new profile `/tmp/boxing-qa-658fe31b/profile-r2/playwright_chromiumdev_profile-RtXSqo`. Node PID2933145 and browser PID2933541 were captured at first unmodified READY; all owned PIDs/threads were then taskset-bound and verified8–15 before cases. See r2-first-ready/bound evidence files. Actual browser duration was about21seconds including gated preparation; CPU3.355seconds, peak211.6MiB, swap0.

The unchanged harness reached final line178, so both secure and insecure Worker dispatch, canonical preview parity, package/audio parity and preceding protocol/persistence assertions passed. It then failed `assert.deepEqual(errors, [])` on two404 resource console errors. The runner does not log request paths; favicon is a hypothesis, not an established cause. No third run, error suppression or retry-green. `r2-browser-result.txt` retains exit1/MainPID0. Report the specific Worker assertions as observed pass, not the whole browser harness as pass. Parent owns triage of the unidentified404s; no ledger mutation by QA.

Both units stopped/reset and are absent with MainPID0. Both browser profiles emptied automatically, then the owned mirror/profile directories were deleted and absence verified in `cleanup.txt`. No Chromium process remained. No tunnel was created; test HTTP servers exited with their owning Node processes. Standing claim remains untouched: no claim/release performed. Parent bug remains open for Root's genuine XR frame/control acceptance. Exact fixed/base source/test archives were compared to Git blobs (93/90 matching files) in `pin-check.txt`. Managed job bash-1643 was collected exit0; no background job remains.

## Bounded read-only404 follow-up (01:01)

Existing artifacts cannot recover exact404 URLs. The retained systemd journal contains only the two generic console strings. Harness line68 records `message.text()` without location; line30 returns bare404 without request logging. There is no configured HAR, trace, response-status collector or browser network artifact. Both units/profiles and the owned mirror were already removed before this follow-up; absence reconfirmed01:01 with MainPID0/not-found. A newly visible unrelated browser was not touched.

Committed `.testbed/demo/index.html` has only the web-hash importmap and `./main.js` module reference, no explicit icon, stylesheet or image reference. Both files were in the exact archived mirror and the93-file fixed comparison matched. The committed testbed tree has no favicon file. These facts do not prove that either404 was a favicon or another missing asset. No exact missing-path/hash can honestly be reported, and no product cause is established.

Smallest next harness change, if the parent commissions another check: coder adds diagnostic logging of local response URL and status for responses>=400 (or console message location), retaining the zero-noise assertion unchanged. Then a separately approved run could identify and fix the exact asset/setup path. No blanket404 ignore, placeholder asset, browser relaunch, source edit, new framework or audit was performed here. The external-request assertion at line179 was not reached after line178 failed.

## Authorized diagnostic reproduction ty036 (01:07–01:10)

Parent authorized one changed-observability reproduction at committed `8e2cf23`, preserving product src exactly e26 and all zero-console/network assertions. QA made no harness/source change and did not repeat the nine source-parity cases. Existing evidence R1INVALID/R2FAIL is preserved above.

Fresh inspection identified Ghosts node2935840 and browser2935852 in `aerobeat-ghosts-ofpsj-round4-r13.service`; every queried thread was0–7, consistent with its AllowedCPUs0–7 and8GiB/swap0. Parent's explicitly compatible8–15 slot was used; no foreign process was touched. Resource precheck is retained.

Exact8e2cf23 archive and current closed dependencies were mirrored to `/tmp/boxing-qa-658fe31b-diag`, dereferencing fflate from the outset. Independent module import succeeded. All241 mirrored product/dependency/harness file hashes matched local exact bytes (`diag-mirror-verification.txt`). One owned browser ran in `boxing-qa-658fe31b-diag`, CPU8–15/8GiB/swap0, disabled service-local D-Bus, no installation/GPU/tunnel. Fresh first-unmodified unit/browser READY and subsequent taskset ALL owned PID/thread verification are retained before cases. NodePID2938116; browser/profile IDs are in `diag-browser-first-ready.txt`.

**Observed exact404 paths: `["/favicon.ico","/favicon.ico"]`.** The instrumented existing assertion reported both at01:08:29 (`diag-browser-result.txt`, line180). The unchanged preceding real Worker dispatch and canonical package/hash assertions passed in both contexts. Final zero-console assertion FAILED; external-request assertion was not reached. No fix, ignore, fabricated green or further reproduction occurred.

This establishes a missing test-server favicon route/asset, not a Worker failure. No content hash exists for the missing404 resource. The committed archive contains no favicon and HTML declares none. Smallest proposed correction is a normal explicit testbed icon resource/reference (or self-contained declared icon) served by the existing harness, rather than suppressing404s or weakening the assertion. Parent owns that narrow testbed change and any separately authorized validation; QA does not implement it here.

Cleanup: diagnostic unit stopped/reset, MainPID0/not-found/inactive, Node2938116 absent, browser profile empty then owned mirror/profile deleted. No tunnel was created. Compatible Ghosts primary PIDs remained on0–7 after cleanup and were untouched. Standing claim remains unchanged by QA. See `diag-cleanup.txt`. Native browser row remains FAIL/local-built and total1/2, now with the exact harness-only cause; no Worker NO-GO or Root XR acceptance is inferred.

## Authorized post-fix verification c78556f (01:12–01:15)

Parent fixed only the diagnosed testbed icon request by declaring `<link rel="icon" href="data:,">`. Existing diagnostic logging and zero-console/network assertions stayed unchanged. Product source still matches e26; the normal closed dependencies stayed unchanged. The9/9 source parity result was retained, not rerun. This check validates a concrete fixture fix rather than blindly retrying a failed assertion.

Fresh Ghosts0–7 thread masks/group were verified and left untouched. Exact c78556f archive was mirrored with dereferenced fflate. Independent module graph succeeded; all243 product/dependency/harness/testbed files matched exact local/committed bytes. One browser ran in unique `boxing-qa-658fe31b-postfix` with AllowedCPUs/CPUAffinity8–15, MemoryMax8GiB/swap0, software/noGPU and disabled service-local D-Bus. First-unmodified UNIT/BROWSER_READY proofs were retained before taskset verification of ALL owned PIDs/threads and release of cases.

**Entire existing harness PASS**,01:13:35, unit success/ExecMainStatus0/MainPID0. Actual origins were localhost35637 (secure) and100.104.252.20:35637 (insecure). Real module Worker dispatch/preview canonical bytes/hash, protocol, DB preservation/conversion/persistence and final zero-console-errors/zero-external-requests assertions all passed. Actual package hash: `sha256:4c0c4465264b90a384e9db1ddeb5229c9c577a4647e6fffe85e71a64460a74fb`. See `postfix-browser-result.txt`.

Native browser reference now explicitly binds fixture c78556f separately from product build e26/current normal tuple. Both required rows pass at revision23217, native2/2=100%. Screenshot N/A for this nonvisual API/threading check. This is source/local-built proof, not installed gameplay, XR frame/control, physical or whole-song acceptance. Prior R1INVALID/R2FAIL/R3faviconFAIL artifacts remain untouched.

Cleanup: successful transient unit auto-unloaded before explicit stop (the stop command returned unit-not-loaded; this was investigated, not ignored). Verification then confirmed MainPID0/LoadStateNotFound/inactive, Node2941052 absent, profile empty, owned `/tmp/boxing-qa-658fe31b-postfix` mirror/profile deleted, no owned processes/server/tunnel remaining. No tunnel was created. Ghosts primary PIDs remained0–7 after cleanup; no foreign kill or claim mutation. Details in `postfix-cleanup.txt`. No background jobs or child sessions remain. Parent's actual XR acceptance remains open.

No concrete avoidable product complexity was demonstrated in this bounded check. The shared Worker operation and narrow cooperative read approach avoid a parallel execution implementation. No cleanup redesign or new heartbeat gate is proposed.
