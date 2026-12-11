# BeatSaver source audio SDK slice

Status: ready for parent integration; producer limiter decision remains open. Approved C4 Option A client slice; Bead `aerobeat-web-assembly-fotdc` in the integration root ledger. Parent owns final QA and Bead closure.

## Decision and next check

Implement strict BeatSaver v1 source metadata without changing upload/YouTube behavior or decode/encodeVorbis injection signatures. Root verifies actual ZIP/version/entry acquisition; SDK verifies original audio and binds rendered bytes into native packages. Existing selected bindings validate before rebinding.

Next check: focused generated render → native export test with real local ffmpeg decode/encode, nonzero lead/gain and selected hashes. No browser, provider, AWS, model, deploy or installed acceptance. Screenshots N/A: nonvisual transport.

## Tasks

1. Complete: strict BeatSaver provider-source metadata and wrong-field regression checks. Private-provider behavior preserved.
2. Local checks complete; producer DSP choice OPEN: existing hard ceiling is pinned, nonzero lead/gain occur once, and actual FFmpeg Ogg exports bind rendered bytes and selected hashes. Parent must obtain the producer decision before paired acceptance.
3. Complete: local validation, README and explicit file commit/push. Implementation commit `e807d250d1ca8552aaa43eb8ac9e8756da3e9629` is on origin/main. Parent received ready-for-integration report and Bead notes.

## Local results

- `node scripts/validate-musical-variant-export.js`: PASS. Real synthetic WAV decoded by local FFmpeg, SDK adds 0.25s lead and 6dB once, libvorbis quality6 produces actual Ogg, native export validates both difficulties and selected hashes. Invalid original packages/sidecars fail before rebinding. Wrong original audio fails before decode; duration-only BeatSaver and malformed archive/version fields reject.
- `node scripts/validate-selected-v1-codec.js`: PASS, closed v4/canonical binding/26 negatives/legacy90 rejection/inert v3 knee carrier.
- `npm run check`: PASS, types/JSDoc/public imports/components/console policy/package surface.
- `git diff --check`: PASS.
- Existing PCM ceiling behavior pinned, not changed or declared equivalent: gain uses0.891 clipping, zero gain keeps source peaks. Producer source uses FFmpeg `alimiter=limit=0.891:level=disabled:latency=1`; local defaults attack5ms/release50ms/asc=false/level_in=level_out=1. Parent has been notified and owns decision escalation.
- No browser launched, no live source/network/media acquisition. Only synthetic local FFmpeg audio used. Root browser-codec fixture and actual build remain parent/codec lane responsibilities.

## Handoff

Changed files: `src/generated-assembly.js`, `scripts/validate-musical-variant-export.js`, `README.md`, this plan. Foreign `.beads.gate.lock` untouched. Bead remains open for parent verification/closure. Source fields constrain metadata only; Root must verify actual archive bytes/version/URL/entry association. Native render/export APIs remain unchanged.

## References

- Integration owning plan: `../aerobeat-web-assembly-menu-integration/.plans/2026-12-11-beatsaver-source-audio-client.md`.
- Wire authority: `../.paired-014-recordings-service/.plans/2026-12-10-beatsaver-source-audio-contract.md`.

## Evidence scope

Local source/library integration only. Parent owns Root actual browser-codec integration and new-output build. Existing browser script is not run under this assignment's no-browser limit. No claim of byte-identical producer rendition or installed playback.
