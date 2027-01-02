# Telegram Drive ecosystem — upstream, forks and alternatives

**Date:** 2027-01-02  
**Status:** Repository discovery and source inspection; no third-party code imported, application changes, runtime benchmarks, or release.  
**Scope:** Discover existing implementations of Telegram file storage and media playback, identify feature gaps and useful designs for our local-first VPN-friendly app.  
**Related:** [CORE.md](CORE.md), [ORIGINAL-MEDIA-RESEARCH.md](ORIGINAL-MEDIA-RESEARCH.md), [MEDIA-CACHE-RESEARCH.md](MEDIA-CACHE-RESEARCH.md), [MOBILE-FINDINGS.md](MOBILE-FINDINGS.md).

## 1. Executive finding

The most relevant project is not an unrelated video library: the original [caamer20/Telegram-Drive](https://github.com/caamer20/Telegram-Drive) has advanced to **v5.0.0**, while our branch descends from the older archived VPN-specific project. Its newer source already addresses many of our research questions: adaptive video streaming, MP4 metadata discovery, fMP4 remuxing, HLS, native Android playback, original-byte video thumbnails, persistent transfer queues and folder synchronization. It is the first reference to inspect before designing these capabilities independently.

A direct sibling fork, [raaadar000/Telegram-Drive-ForVPNs](https://github.com/raaadar000/Telegram-Drive-ForVPNs), explicitly fixed buffering by sending chunks promptly. Our own source already implements immediate chunk emission and byte ranges, so importing that fix wholesale would duplicate existing work.

A separate project with a similar name, [Mahmud0808/TeleDrive](https://github.com/Mahmud0808/TeleDrive), uses native **libVLC on desktop and Media3/ExoPlayer on Android**. It is another strong candidate for what the owner recalled. Without the original link, the exact remembered repository cannot be identified.

## Contents

- [Lineage and direct forks](#2-lineage-and-direct-forks)
- [Original upstream: v5.0.0](#3-original-upstream-v500)
- [Other Telegram storage projects](#4-other-telegram-storage-projects)
- [Playback architecture comparison](#5-playback-architecture-comparison)
- [Feature opportunities](#6-feature-opportunities)
- [Research expansion and verification](#7-research-expansion-and-verification)
- [License and evidence limits](#8-license-and-evidence-limits)

## 2. Lineage and direct forks

GitHub repository metadata identifies our repository as a fork of [caamer20/Telegram-Drive-ForVPNs](https://github.com/caamer20/Telegram-Drive-ForVPNs), an archived repository whose description points to the separately maintained original [caamer20/Telegram-Drive](https://github.com/caamer20/Telegram-Drive).

Method: GitHub repository-name search (`Telegram-Drive-ForVPNs in:name fork:true`), followed by inspection of all 27 returned repositories' visible branch heads and selected histories. The fork-list API was not available through the connector. This is a name-based discovery sample, not proof that renamed, private or unindexed forks do not exist.

| Main head at inspection | Repositories in sample | Finding |
|---|---:|---|
| `1f4a2a2e` | 20 (including archived parent) | Identical visible head; no new main-branch feature to import. |
| `bb7c3656` | 3 | iamvincentong, THANOOJ666 and i979o329 share the same older Linux compatibility history. |
| `da28e082` | 1 | creatigent is an earlier parent snapshot. |
| `02280e22` | 1 | raaadar000: independent streaming and proxy changes. |
| `5e1bffa5` | 1 | rimac3: authentication and native link-opening fixes. |
| `7691f843` | 1 | Our own main at inspection; separate research branch exists. |

### Relevant sibling changes

- [raaadar000 buffering fix, d674137b](https://github.com/raaadar000/Telegram-Drive-ForVPNs/commit/d674137b): removes 4 MiB aggregation and yields incoming chunks directly to avoid high time-to-first-byte. [Earlier range support, 79f46424](https://github.com/raaadar000/Telegram-Drive-ForVPNs/commit/79f46424), plus [SOCKS5 support, 7a4915ce](https://github.com/raaadar000/Telegram-Drive-ForVPNs/commit/7a4915ce). Their [server](https://github.com/raaadar000/Telegram-Drive-ForVPNs/blob/02280e22/app/src-tauri/src/server.rs) uses 512 KiB seek chunks, 206 responses and three retries. Our [server.rs](app/src-tauri/src/server.rs) already yields chunks immediately and supports byte ranges, with additional zero-size and local access protections. Confirm actual time-to-first-frame under VPN before changing fetch strategy; a stale aggregation comment does not prove aggregation happens.
- [rimac3](https://github.com/rimac3/Telegram-Drive-ForVPNs/commits/main/): API ID/hash input validation, whitespace handling and Tauri external link opener fixes. Useful as UX/security regression checks, not a media engine.
- [iamvincentong](https://github.com/iamvincentong/Telegram-Drive-ForVPNs/commits/main/): Linux AppImage EGL/DMABuf compatibility and graceful shutdown fixes. Relevant if Linux packaging becomes a priority.

## 3. Original upstream: v5.0.0

[Release v5.0.0](https://github.com/caamer20/Telegram-Drive/releases/tag/v5.0.0); inspected main head `d04d20f22967470ae22195cedbb80fcf336b5b15`. The [README](https://github.com/caamer20/Telegram-Drive/blob/d04d20f22967470ae22195cedbb80fcf336b5b15/README.md) documents separate Android/Google TV 4.1.3, Windows/macOS/Linux and multiple new desktop workflows.

### Media playback: source-confirmed design

| Component | Observation |
|---|---|
| [Adaptive playback hook](https://github.com/caamer20/Telegram-Drive/blob/d04d20f22967470ae22195cedbb80fcf336b5b15/app/src/hooks/useAdaptiveStreaming.ts) | Uses MP4Box and MediaSource, MIME/codec capability checks, seek debouncing, MP4 metadata discovery, cancellation and fallback paths. |
| [fMP4 remux](https://github.com/caamer20/Telegram-Drive/blob/d04d20f22967470ae22195cedbb80fcf336b5b15/app/src-tauri/src/fmp4_remux.rs) | FFmpeg stream-copy into a fragmented MP4 cache; remuxing is distinct from video re-encoding. |
| [HLS helpers](https://github.com/caamer20/Telegram-Drive/blob/d04d20f22967470ae22195cedbb80fcf336b5b15/app/src/services/hlsPlayback.ts) | Authenticated HLS URL handling; README documents HLS, remux/transcode and cache fallback. |
| [Mobile media player](https://github.com/caamer20/Telegram-Drive/blob/d04d20f22967470ae22195cedbb80fcf336b5b15/app/src/components/mobile/MobileMediaPlayer.tsx) | Invokes a native Android stream player and has cached/external playback paths. |
| Upload preview (README) | MP4/M4V/MOV media-mode uploads attach a generated JPEG thumbnail, duration and dimensions while preserving source bytes; native Windows decoder first, FFmpeg elsewhere. This is directly relevant to our original-media findings. |

Other documented features: subtitles/audio track selection, playback speed, PiP on Android, resume/Continue Watching, offline viewing, HEIC previews using bounded derived JPEGs, archive browsing/extraction, image zoom/pan, and native file opening.

### Other transferable ideas

- Durable queues persisted across restarts, strict upload ordering, separate transfer concurrency, retry/cancel/pause and network-wait states.
- Verified temporary-file downloads, optional client-side encryption, local inventory and reconciliation.
- Collections, saved searches, media timeline, offline trip packs and storage/cleanup controls.
- Bidirectional folder sync with explicit conflicts, incomplete-scan protection and mass-deletion guard.
- Local WebDAV and opt-in REST access, password/expiry local links, remote URL upload, multipart upload format, proxy routing with secure credential storage, local groups and duplicate detection.
- Android share-sheet imports, foreground transfers, native downloads, phone/tablet/TV-specific UI and localization.

These features are documented upstream, not measured on our app. Desktop and Android releases differ; inspect the matching release source and compare experimental data before choosing parity targets. Existing research must be updated to acknowledge this upstream Android implementation rather than assuming our first mobile architecture must be invented from scratch.

## 4. Other Telegram storage projects

These are independent projects unless stated otherwise. Features below are documented by their repositories; source inspection was selective, not an end-to-end test.

| Project | Notable features or design | Relevance and caution |
|---|---|---|
| [Mahmud0808/TeleDrive](https://github.com/Mahmud0808/TeleDrive) — Apache-2.0 | Compose Multiplatform + TDLib, Android/desktop, seekable video/audio, scheduled folder backups with exclusions, durable transfers, multi-drive, trash, favorites, device lock and optional AES-GCM encryption. | Strong second reference for native playback and mobile transfer lifecycle. Uses different storage conventions and native libraries. |
| [subinps/TelePlay](https://github.com/subinps/TelePlay) — MIT | Web, Android/TV media library, ExoPlayer, watch progress, offline downloads, PiP, parallel streaming. | Playback-first UX and bounded read scheduling are useful; bot/server topology differs from our direct-account local app. Do not assume parallel accounts or bots safely multiply allowed bandwidth. |
| [TechShreyash/TGDrive](https://github.com/TechShreyash/TGDrive) — MIT | Media player with subtitles, audio tracks, chapters, timeline images, resume across devices, trash, WebDAV/rclone, credential-scoped links, encrypted backups. | Strong test-design and media UX comparator. Server/database architecture and bot management complicate local-only adoption. |
| [Sam8r/TGWebDrive](https://github.com/Sam8r/TGWebDrive) — MIT | HTTP range streaming, native Telegram video/document thumbs, image thumb generation, persistent upload dock, nested folder uploads, multipart files and expiring sharing. | Useful file-management patterns, but multi-user/public web hosting is not our default. |
| [tgdrive/teldrive](https://github.com/tgdrive/teldrive) — MIT | HTTP API, PostgreSQL, [rclone mounts](https://tgdrive.github.io/teldrive/guides/rclone/) with tunable transfer/VFS cache. | Reference for local mount integration and controlling cache/concurrency; not a small local standalone dependency. |
| [brunoricardobento/Teldra](https://github.com/brunoricardobento/Teldra) — MIT | TeleDrive-compatible file format, Windows/Linux mounts, Android fork, bounded cache, trash, media player, subtitles and TV casting. | Evaluate independent feature patterns and format compatibility; bundled FFmpeg/rclone/WinFsp have separate licenses. |
| [rheyoloe/TeleDrive](https://github.com/rheyoloe/TeleDrive) — MIT | Local React/Node/GramJS + SQLite, PIN, thumbnails, bilingual grid/list. | Local-first onboarding comparison; different database/channel format. |
| [0xJhinkz/Telegram-Drive-Mobile](https://github.com/0xJhinkz/Telegram-Drive-Mobile) | Expo mobile app; README explicitly labels its license proprietary. | Feature observation only. Do not reuse its code or assets without permission. |

### Verified native playback alternatives

- Mahmud0808/TeleDrive at `fcb54d179ec2efab89ad46191de8ed2f26622110`: [VlcPlayback.kt](https://github.com/Mahmud0808/TeleDrive/blob/master/desktop/src/main/kotlin/com/drdisagree/teledrive/desktop/media/player/VlcPlayback.kt) selects bundled/system libVLC using vlcj; [Android MediaPlayer.kt](https://github.com/Mahmud0808/TeleDrive/blob/master/android/src/main/java/com/drdisagree/teledrive/presentation/preview/MediaPlayer.kt) constructs Media3 ExoPlayer with native renderer and source APIs. The tree contains its desktop range stream server, frame-grabber and transfer scheduling workers.
- TelePlay at `c4ea5a88a0cbd370f8176789d2e175a80b5184f1`: [streaming.py](https://github.com/subinps/TelePlay/blob/main/backend/app/streaming.py) implements concurrent ordered chunk fetching; [PlayerModule.kt](https://github.com/subinps/TelePlay/blob/main/android/app/src/main/java/com/telegramtv/di/PlayerModule.kt) configures Media3 HTTP playback. Its README describes bot-based upload and server-side watch state.
- TGDrive at `76326cee8bba3e31961ed06a5bd6bbd988c63ad2`: repository tree contains browser playback, mobile, seek, resume, PiP, range delivery, adaptive-stream memory and multipart streaming test suites. Inspect implementation/tests before adopting ideas; existence does not demonstrate passing tests or performance.

## 5. Playback architecture comparison

| Route | Strength | Risks / acceptance questions |
|---|---|---|
| Existing direct HTML video + local range API | Smallest implementation, source bytes unchanged | OS/WebView codec support and MP4 layout determine success; seek latency/rebuffering not measured. |
| MP4Box + MediaSource (original upstream) | Incremental MP4 parsing and browser-supported fragmented playback | Not a codec decoder; unsupported codecs still need another route, and MSE buffering must be bounded. |
| fMP4 remux/HLS (original upstream) | Remux compatible compressed streams without quality loss; derived playback copies | Distinguish remux from transcode, storage/latency/cleanup costs, FFmpeg availability/license, seek and cancellation. |
| Native libVLC desktop (Mahmud0808) | Broad format/codec compatibility and native rendering options | Native binary/dependency size, platform embedding, hardware decoding and distribution obligations. |
| Android Media3/ExoPlayer (Mahmud0808 / TelePlay) | Native Android playback, transport controls, supported seeking/tracks | Device codec matrix, authenticated source integration, lifecycle and URI/range behavior, not equivalent to desktop. |
| External native player fallback | Low app complexity for unsupported formats | User consent, safe local capability/URI, installed dependency and privacy. |

**Recommended research direction:** retain direct play as the first path for supported originals; prototype bounded MP4 discovery/streaming improvements, then evaluate native player versus remux and optional transcode fallback. Do not automatically download or re-encode original media, and never replace the original with a derived rendition. Native Android playback has concrete precedents. Do not finalize an engine solely from README claims.

## 6. Feature opportunities

Order is a recommendation for further research, not approval to build features.

| Priority | Candidate | Reference / reason |
|---|---|---|
| P0 | Byte-verified atomic downloads, durable transfer queues | Original upstream, TeleDrive; protects data and transfers under VPN interruption. |
| P0 | Attach accurate preview and duration/dimension attributes on upload without changing source bytes | Original upstream and our original-media research. |
| P1 | Broad seekable video playback, bounded metadata discovery, format-aware fallback | Original upstream, Mahmud0808, TelePlay. |
| P1 | Native Android playback, share intake, background queue recovery | Existing original upstream Android app and Mahmud0808. |
| P1 | Local inventory, saved searches, favorites, Continue Watching, metadata inspector | Improve large-library responsiveness and organization before adding heavy integrations. |
| P2 | Folder sync, scheduled mobile backup, duplicate detection and optional recoverable deletion | Study conflict detection, deletion guards and data recovery first. |
| P2 | Subtitle/audio tracks, timeline previews, offline packs, HEIC/RAW and archive previews | Evaluate demand, CPU/battery, storage, licensing and codec support. |
| P3 | WebDAV/rclone mount, sharing, encryption, multipart uploads and remote URL import | Valuable but high-risk scope; separate threat model, interoperability and recovery study. Keep local-first and owner approval. |

## 7. Research expansion and verification

- Trace upstream commits and release tags for each chosen feature. Extend original-media and mobile findings with the relevant upstream code and compare with our locked dependencies. Check downstream forks of the original upstream and alternative projects where a concrete new feature is discovered.
- Confirm whether the upstream Android implementation is compatible with our existing Rust backend and local data model. Compare its bridge and platform adapters against our current mobile prototype recommendation. Reuse concepts rather than assuming drop-in source compatibility.
- For playback, create a licensed/synthetic codec/container fixture matrix including H.264, HEVC, VP9, AV1, MP4, MOV, MKV and WebM where support/licensing permits. Include metadata at beginning/end, subtitles, multiple audio tracks, invalid ranges, interrupted fetches and zero-size cases. Measure startup, seek latency, stalled time, throughput, first-frame bytes, CPU, peak RAM and derived storage on reproducible network conditions. Compare source hashes before/after download and separate source quality from optional derived preview quality.
- Verify real Windows and Android playback separately from remote CI builds. Target older hardware and a slow VPN. Do not infer performance from synthetic estimates or source comments.
- For backup, sync, sharing, encryption and multipart formats, research security, loss/recovery, concurrent changes, Telegram service limits, and compatibility before enabling them. Keep independent backups; Telegram is not a guaranteed backup service.
- Investigate every material blocker revealed by this research and extend the relevant checklist with alternatives, evidence and decision gates. Follow [AGENTS.md](AGENTS.md); official research builds run remotely, use synthetic/consented fixtures, document results and push to main.

## 8. License and evidence limits

- The original maintained upstream currently reports **GPL-3.0**. Our VPN parent README advertises MIT but the inspected repository has no asserted license in GitHub metadata; the project's own licensing and per-file history must be resolved before importing upstream code. GPL terms cannot be assumed compatible with a different intended license. Do not copy code without checking the exact revision and compatible distribution obligations.
- Apache-2.0 and MIT alternatives still require compliance with copyright/notice terms; libVLC, FFmpeg, codecs and native dependencies have their own terms. Upstream documentation also describes encryption limitations; do not treat published crypto descriptions as proof of security.
- The linked sources are public GitHub metadata, source paths, release descriptions and documentation inspected on the stated date. No third-party source has been copied into this study. No live Telegram account, media, third-party executable, or private data was used. Findings identify source-level implementations and reported features, not independently certified runtime behavior.
