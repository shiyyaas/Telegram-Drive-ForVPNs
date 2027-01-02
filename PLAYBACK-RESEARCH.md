# Playback research — rendering, seeking, codecs and engines

**Date:** 2027-01-02
**Status:** Research complete for the decision we need now; no playback engine change ships in this pull request.
**Scope:** Close the playback questions left open by [TELEGRAM-ECOSYSTEM-RESEARCH.md](TELEGRAM-ECOSYSTEM-RESEARCH.md#13-playback-where-our-approach-actually-stands): which codecs actually play in our WebView, how seeking behaves against Telegram's chunk model, what hardware acceleration we can rely on, and which alternative engines are worth their cost.
**Related:** [ORIGINAL-MEDIA-RESEARCH.md](ORIGINAL-MEDIA-RESEARCH.md), [MEDIA-CACHE-RESEARCH.md](MEDIA-CACHE-RESEARCH.md), [TELEGRAM-ECOSYSTEM-RESEARCH.md](TELEGRAM-ECOSYSTEM-RESEARCH.md).

## Contents

- [1. What we ship today](#1-what-we-ship-today)
- [2. Codec support inside the WebView](#2-codec-support-inside-the-webview)
- [3. Seeking against Telegram's chunk model](#3-seeking-against-telegrams-chunk-model)
- [4. Hardware acceleration](#4-hardware-acceleration)
- [5. Alternative engines compared](#5-alternative-engines-compared)
- [6. Decision](#6-decision)
- [7. What still needs a device](#7-what-still-needs-a-device)
- [8. Sources](#8-sources)

## 1. What we ship today

Verified in our own source (`app/src-tauri/src/server.rs`, `app/src`):

| Behaviour | Implementation | Evidence |
|---|---|---|
| Delivery | Actix server on loopback port 14201, `Range` header parsing, `206` with `Content-Range`, `Accept-Ranges` advertised | `stream_media`, `RangeResult::{Full, Partial, Invalid}` |
| Seeking | Seek by skipping whole 512 KiB `upload.getFile` chunks (`skip_chunks` = `start / 512 KiB`), then trimming the first chunk | `chunk_size = 512 * 1024`, `skip_chunks` |
| Streaming | Chunks are yielded as they arrive, three retries per chunk | `build_buffered_stream`, `CHUNK_RETRY_COUNT = 3` |
| Frontend | Plain `<video>` element pointing at the loopback URL | player components |
| Derived renditions | None | no FFmpeg, no transcode, no remux |

The consequence of chunk-aligned seeking: a seek to byte `B` re-reads up to
512 KiB before `B`, and the server cannot answer `moov`-at-end files faster than
the browser's tail request allows. Both are latency properties, not correctness
bugs.

## 2. Codec support inside the WebView

The desktop shell is Tauri 2, which renders in **WebView2 (Chromium-based, Edge
runtime)** on Windows. Chromium's own documentation lists what is built in:

- Built-in, royalty-free: **AV1, VP8, VP9** ([chromium.org/audio-video](https://www.chromium.org/audio-video)).
- Proprietary, "limited to Google Chrome, **requires hardware support**":
  **H.264 / AVC** and **H.265 / HEVC**, same page.

In practice on Windows that means:

| Codec | Typical Windows outcome | Confidence |
|---|---|---|
| H.264 (baseline/main/high, 8-bit) | Plays; hardware decode via Media Foundation/DXVA | High — universal |
| VP9 / WebM | Plays | High |
| AV1 | Plays in current Edge/WebView2; software fallback works | High |
| HEVC / H.265 | Plays **only** when the device has an HEVC hardware decoder *and* the HEVC Video Extension is installed; otherwise Chrome/Edge report no support and playback fails | High — documented requirement, widely reported |
| 10-bit H.264, ProRes, DNxHD | Fails | High |
| MKV container | Not supported as a container by Chromium, even if the codecs inside are supported | High |
| AC-3 / E-AC-3 / DTS audio | Usually fails on Windows without extra codecs | Medium — depends on the audio stack |

Two hard cases remain undetectable in the shipping build. Our committed probe
(`app/src-tauri/src/media_meta.rs`) walks the MP4 box tree just far enough to read
`mvhd` duration and `tkhd` dimensions. It does not inspect the codec (`stsd`) and
does not record where `moov` sits, and it only runs on a **local file** during
upload — it is not wired into the player, which streams through the Rust server
and reports only a generic `onError`. Detecting HEVC or a tail `moov` before
playback would need a bounded metadata read of a message's bytes plus a
capability check in the frontend; both are future work, not shipped behaviour.

**Implication:** "plays in the browser" is not a property of the file alone.
Any playback decision must be made per device with a runtime capability check,
which is exactly what `<video>.canPlayType` plus a real `error` event gives us.

## 3. Seeking against Telegram's chunk model

Each `upload.getFile` request is a network round trip of at most 512 KiB. At
100 ms RTT over a slow link, a 10 MB seek window costs a serial chain of 20
requests, so seek latency is dominated by round trips, not bandwidth.

Two measurable improvements exist without changing the player:

1. **Prefetch in parallel around the seek target.** Upstream's transfer engine
   and TelePlay's `streaming.py` both issue concurrent ordered chunk fetches.
   For playback the win is bounded (read-ahead of 2-4 chunks), and it costs
   bandwidth for seeks the user abandons.
2. **Serve a `moov`-first rendition for files whose index sits at the end.**
   Either a pure-Rust MP4 remux (rewrite `moov` before `mdat`, adjust `stco`/`co64`
   offsets, no codec work) or an FFmpeg stream-copy like the upstream project.

Neither changes *whether* playback is possible. The second changes how long it
takes to start: a tail `moov` forces the player to read the end of the file
before it can seek, which our range-capable server allows but only after extra
round trips. It is therefore a startup-latency fix, not a playback-enabling fix,
and the first is a tuning knob to revisit after real measurements.

## 4. Hardware acceleration

- WebView2 uses the GPU through Chromium's normal path; on Windows that is
  DXVA/Media Foundation for H.264, and D3D11 for AV1 where the driver supports it.
- Nothing in our application controls this, and nothing needs to: we neither
  decode nor encode.
- The realistic risk is **software fallback on old hardware**: a 4K HEVC file on a
  2015 laptop either fails (no codec) or decodes at single-digit frame rates.
  A capability check that refuses playback with an explanatory message is more
  honest than a stuttering player.

## 5. Alternative engines compared

| Option | Strengths | Costs | Verdict for us |
|---|---|---|---|
| Current `<video>` + range server | Zero dependencies, source bytes untouched, already shipped | Codec set limited to WebView; `moov`-at-end slow; no subtitles/tracks | **Keep as the default path** |
| MP4Box.js + Media Source Extensions (upstream v5) | Incremental MP4 parsing, fragmented playback without re-encoding, still no native dependencies | More frontend complexity, MSE buffering must be bounded, codec support still comes from the browser | **Best incremental step** if measurements show a problem |
| fMP4 remux in Rust (no FFmpeg) | Fixes `moov`-at-end for all codecs the browser can decode; keeps the installer small | Needs careful box rewriting and offset patching; must be validated on real files | **Preferred remux route** |
| FFmpeg stream-copy remux (upstream v5) | Simple, battle-tested, handles odd files | +29 MiB of installer, FFmpeg license obligations, a child process to supervise | Only if Rust remux proves insufficient |
| Native libVLC (Mahmud0808/TeleDrive desktop) | Widest codec/container support, hardware decode options | Large native dependency, distribution obligations, platform embedding work | No for desktop |
| Media3/ExoPlayer (Android) | The standard Android player, track and subtitle support | Android-only work | Later, with the mobile prototype |

Measured cost anchor: our Windows installer is 6.3 MiB; the upstream Windows
installer that bundles the media pipeline is 35.3 MiB
([ORIGINAL-MEDIA-RESEARCH.md](ORIGINAL-MEDIA-RESEARCH.md#181-application-size-measured)).

## 6. Decision

1. **Keep the current player.** It is correct, dependency-free and preserves the
   original bytes; nothing in this research justifies replacing it now.
2. **Add capability detection before playback** (media element `error` event →
   explain "this device cannot decode HEVC" instead of a blank player).
3. **Treat `moov`-at-end as the first real fix**, with a pure-Rust remux as the
   chosen route and FFmpeg only as a documented fallback.
4. **Do not add transcoding.** Re-encoding is the single largest quality and
   installer-size risk in this area and contradicts the original-media policy.
5. **Defer** track selection, subtitles, PiP and timeline previews to a separate
   feature decision; they need UI work, not just plumbing.

## 7. What still needs a device

None of the following can be asserted from CI:

- Time to first frame for a 1080p H.264 file on a slow link, before and after any
  read-ahead change.
- Whether HEVC plays on the specific Windows builds our users run.
- Seek latency distribution on a real VPN.
- Whether older integrated GPUs keep 4K H.264 smooth.

The next step is a fixture corpus (H.264, HEVC, VP9, AV1, `moov`-at-end) plus a
manual matrix on two Windows machines, recording time to first frame, seek
latency and CPU. Until then, this document claims no performance improvement.

## 8. Sources

- [Chromium audio/video codec support](https://www.chromium.org/audio-video) —
  built-in AV1/VP8/VP9, proprietary H.264/H.265 requiring hardware support.
- [HEVC hardware decoding requirements, per-platform notes](https://github.com/StaZhu/enable-chromium-hevc-hardware-decoding) —
  Windows requires the HEVC Video Extension plus a hardware decoder.
- [Bitmovin: Chrome HEVC support](https://bitmovin.com/blog/google-adds-hevc-support-chrome) —
  HEVC only where the OS provides decoding.
- Upstream `caamer20/Telegram-Drive` at `main`: `fmp4_remux.rs` (FFmpeg stream
  copy), `useAdaptiveStreaming.ts` (MP4Box + MSE), `transcode.rs`.
- Our own code: `app/src-tauri/src/server.rs`, `app/src/components/**`.
