# BeatSaver source audio SDK slice

Status: ready for parent integration after concrete limiter implementation and passing local DSP checks. Approved C4 Option A client slice; Bead `aerobeat-web-assembly-fotdc` in the integration root ledger. Parent owns final QA and Bead closure.

## Decision and next check

Implement strict BeatSaver v1 source metadata without changing upload/YouTube behavior or decode/encodeVorbis injection signatures. Root verifies actual ZIP/version/entry acquisition; SDK verifies original audio and binds rendered bytes into native packages. Existing selected bindings validate before rebinding.

Next check: focused generated render → native export test with real local ffmpeg decode/encode, nonzero lead/gain and selected hashes. No browser, provider, AWS, model, deploy or installed acceptance. Screenshots N/A: nonvisual transport.

## Tasks

1. Complete: strict BeatSaver provider-source metadata and wrong-field regression checks. Private-provider behavior preserved.
2. Initial hard-ceiling handoff superseded by the parent-approved concrete DSP follow-up: rounded-ms lead, stored two-decimal gain, linked look-ahead limiter only for nonzero gain, ceiling0.891/no auto-level,5ms anticipation/50ms release and unchanged frame count. The browser implementation is explicitly not FFmpeg waveform-equivalent; exact differences are documented and exercised.
3. Complete: local validation, README and explicit file commit/push. Implementation commit `e807d250d1ca8552aaa43eb8ac9e8756da3e9629` is on origin/main. Parent received ready-for-integration report and Bead notes.

## Local results

- `node scripts/validate-musical-variant-export.js`: PASS. Real synthetic WAV decoded by local FFmpeg, SDK adds 0.25s lead and 6dB once, libvorbis quality6 produces actual Ogg, native export validates both difficulties and selected hashes. Invalid original packages/sidecars fail before rebinding. Wrong original audio fails before decode; duration-only BeatSaver and malformed archive/version fields reject.
- `node scripts/validate-selected-v1-codec.js`: PASS, closed v4/canonical binding/26 negatives/legacy90 rejection/inert v3 knee carrier.
- `npm run check`: PASS, types/JSDoc/public imports/components/console policy/package surface.
- `git diff --check`: PASS.
- DSP follow-up replaces hard clipping with linked peak gain control. Backward envelope anticipates peaks with a fixed maximum5ms full-scale ramp; forward envelope uses50ms exponential release. This differs from FFmpeg's adaptive attack/release state machine and does not claim waveform equivalence. Gain/lead replay uses stored values only, two-decimal gain and rounded-ms delay. Zero gain bypasses limiting.
- Focused direct regressions cover anticipatory attenuation before an impulse (hard clipping would fail), linked stereo balance, peak bound, the50ms release time constant, end-of-stream transient retention, no mutation, rounded-ms lead, two-decimal gain and unchanged200frame count against actual FFmpeg latency-compensated output. The passing synthetic comparison measured maximum absolute PCM delta0.088341 from FFmpeg; this is expected waveform divergence, not an equivalence claim. Final generated-export, selected-v1 and all `npm run check` gates passed again after the limiter change.
- Scratch envelope requires one Float32 per output frame (~53MB per five minutes44.1kHz), independent of channel count; no Quest memory/performance claim.
- No browser launched, no live source/network/media acquisition. Only synthetic local FFmpeg audio used. Root browser-codec fixture and actual build remain parent/codec lane responsibilities.

## Handoff

Changed files: `src/generated-assembly.js`, `scripts/validate-musical-variant-export.js`, `README.md`, this plan. Foreign `.beads.gate.lock` untouched. Bead remains open for parent verification/closure. Source fields constrain metadata only; Root must verify actual archive bytes/version/URL/entry association. Native render/export APIs remain unchanged.

## References

- Integration owning plan: `../aerobeat-web-assembly-menu-integration/.plans/2026-12-11-beatsaver-source-audio-client.md`.
- Wire authority: `../.paired-014-recordings-service/.plans/2026-12-10-beatsaver-source-audio-contract.md`.

## Evidence scope

Local source/library integration only. Parent owns Root actual browser-codec integration and new-output build. Existing browser script is not run under this assignment's no-browser limit. No claim of byte-identical producer rendition or installed playback.
