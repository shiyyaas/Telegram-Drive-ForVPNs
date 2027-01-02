# Telegram Drive ecosystem — upstream, forks and alternatives

**Date:** 2027-01-02  
**Status:** Repository discovery, source inspection and integration feasibility; no third-party code imported, application changes, runtime benchmarks, or release. Part II adds code-level verification (2027-01-02).  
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
- [Part II — Source-level verification and integration feasibility](#part-ii--source-level-verification-and-integration-feasibility)
  - [9. Method and evidence limits](#9-method-and-evidence-limits)
  - [10. Licensing: the blocking facts](#10-licensing-the-blocking-facts)
  - [11. Upstream v5 implementation inventory (measured)](#11-upstream-v5-implementation-inventory-measured)
  - [12. Defects in our backend, verified against our source](#12-defects-in-our-backend-verified-against-our-source)
  - [13. Playback: where our approach actually stands](#13-playback-where-our-approach-actually-stands)
  - [14. Upstream's ad relay module: do not import](#14-upstreams-ad-relay-module-do-not-import)
  - [15. Integration feasibility matrix](#15-integration-feasibility-matrix)
  - [16. Prioritized roadmap and acceptance criteria](#16-prioritized-roadmap-and-acceptance-criteria)
  - [17. Remaining unknowns](#17-remaining-unknowns)
  - [18. Sources for Part II](#18-sources-for-part-ii)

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


---

## Part II — Source-level verification and integration feasibility

**Added:** 2027-01-02. This part replaces README-level impressions with code
evidence and adds the licensing, defect and integration analysis needed before
any feature is scheduled. It also records one upstream module we must never
import (§14) and three defects in our own backend that the upstream fixed (§12).

### 9. Method and evidence limits

- Repositories inspected through the GitHub API on 2027-01-02: metadata and
  licenses (§10), then file trees, then selected source files from the default
  branch.
- Upstream `caamer20/Telegram-Drive` inspected at `main` (`d04d20f2…`, the
  v5.0.0 line). File sizes are measured from the tree API; line counts come from
  the fetched copies.
- **Nothing was built, executed or benchmarked from these repositories.** No
  third-party code was copied into this repository. Statements about behaviour
  are source readings, not test results.
- Our own code was inspected in the same session, so every "we lack this" claim
  refers to specific files at commit `4dc61a8`.

### 10. Licensing: the blocking facts

| Repository | GitHub-reported license | Note |
|---|---|---|
| `shiyyaas/Telegram-Drive-ForVPNs` (ours) | **none** | Fork of the archived VPN repository. No `LICENSE`, `COPYING` or `NOTICE` in the tree, and no license field in `Cargo.toml`. |
| `caamer20/Telegram-Drive-ForVPNs` (parent, archived) | **none** | No license file in the tree. Without a license, default copyright applies and no reuse right is granted. |
| `caamer20/Telegram-Drive` (maintained upstream) | **GPL-3.0** | A root `LICENSE` was added on 2026-12-06 in commit `e794916f` ("TD-024: Add root LICENSE …"), after our fork lineage diverged. |

Consequences that shape every decision in §15:

1. **We currently distribute without a license file.** The owner should resolve
   this deliberately — adopt GPL-3.0 to match upstream, or record why our tree
   contains no upstream-derived code — instead of leaving the status implicit.
2. **Copying GPL-3.0 upstream code makes our distribution GPL-3.0.** Acceptable
   only with the obligations: ship the license text, keep source available for
   the binaries we distribute, preserve notices, mark modifications. That is
   incompatible with shipping the combined work under stricter terms.
3. **Reusing designs is not copying code.** Algorithms, state machines, schema
   ideas and documented failure modes can be re-implemented independently. That
   is the default recommendation for everything in §11 until (2) is decided.
4. Permissive references reduce friction: TeleDrive is Apache-2.0 (compatible
   with GPL-3.0 and with a proprietary product, with notice duties), while
   TelePlay, TGDrive, TGWebDrive, teldrive and Teldra are MIT.
5. **Bundled binaries carry their own terms.** Upstream's fMP4 remux and
   transcode paths invoke FFmpeg. Our installer ships none, which is part of why
   our artifact is small; adding it changes installer size and license duties.
6. Upstream's synthetic MP4 fixtures are worth copying as a *recipe*, not as
   files: generate our own with the same container properties (H.264, HEVC, VP9,
   AV1, and one `moov`-at-end file).

### 11. Upstream v5 implementation inventory (measured)

Sizes are bytes from the tree API; line counts are from the fetched copies.

| Module | Size | Verified design (from the code) | Do we have it? |
|---|---:|---|---|
| `transfer_engine.rs` | 116 340 B, 3 095 lines | "Durable, backend-owned desktop transfer scheduling. Transfer metadata is stored in a dedicated SQLite database. Credential handles are intentionally memory-only". Types: `TransferJob`, `TransferDirection`, `TransferKind`, `TransferStatus`, `TransferErrorCategory`, `TransferEnqueueRequest`; `recover_after_restart`, flood `Deadlines`/`Wait`, bandwidth reservation. | **No.** Our transfers are request-scoped; nothing survives a restart. |
| `sync_engine/mod.rs` | 81 075 B, 2 187 lines | Modules `config`, `executor`, `planner`, `policy`, `preview`, `readiness`, `state`, `watcher`; hash-based file identity, conflict counting, status events. | **No.** |
| `file_inventory.rs` | 58 895 B, 1 601 lines | "A single account/session-scoped folder inventory. History is walked only for bootstrap; subsequent reads catch up above an independent high-water ID and verify known IDs in batches. No Telegram update/session cursor is consumed." Exposes `RevisionTicket`, `changed(account, folder, ids)`, `invalidate(owner)`, `mark_dirty`, `mutate`. | **No.** `cmd_get_files` reads Telegram on every request. |
| `atomic_fs.rs` | 192 lines | Exclusive `create_new` temporary, staged `Save`/`Commit`/`SyncDirectory`, Windows extended paths, explicit "never unlink somebody else's temporary file". | **No.** Downloads are not atomic (§12.1). |
| `commands/fs/download.rs` | 1 089 lines | Private partial file (`download_partial_path`, `create_private_partial_file`), `PartialFileGuard`, `publish_download_file` with collision policy, declared-size comparison ("Downloaded file size mismatch before saving"), bandwidth reservation, separate encrypted-download path. | **No.** See §12.1. |
| `fmp4_remux.rs` | 561 lines | "on-the-fly conversion of progressive (moov-at-end) MP4 files into fragmented MP4 (fMP4) using FFmpeg stream-copy (no re-encoding)", cached under `$APPDATA/streaming/fmp4/{owner}_{folder}_{message}/output.mp4`, with job phases, status polling and an Actix route. | **No.** Requires FFmpeg. |
| `transcode.rs` | 81 741 B | Transcode job manager with phases, input helper and progress parsing. | **No.** |
| `webdav.rs` | 81 203 B | WebDAV surface over the library. | **No.** P3 scope. |
| `workspace/{assets,portability}.rs` | 88 142 B / 44 248 B | Per-account workspace isolation and portable data export. | Partially (caches are account-scoped). |
| `server.rs` | 62 372 B | Range selection plus, on desktop targets only, an ad relay module (§14). | We have `server.rs` with 512 KiB chunk seeking and immediate chunk yield. |
| `tests/native_e2e.rs` + fixtures | 576 441 B + synthetic MP4s | End-to-end harness with `synthetic-h264.mp4`, `synthetic-h264-moov-late.mp4`, `synthetic-hevc.mp4`, `synthetic-vp9.mp4`, `synthetic-av1.mp4`. | **No.** Our probe generates only ITS-1 fixtures. |
| Workflows | `quality-assurance.yml`, `dependency-assurance.yml`, `desktop-sync-ci.yml`, `release.yml`, `arch-package.yml` | Separate quality, dependency, sync and release pipelines. | We have validation, packaging and publish workflows. |

### 12. Defects in our backend, verified against our source

#### 12.1 Downloads are neither atomic nor verified (data integrity)

`app/src-tauri/src/commands/fs.rs` → `cmd_download_file` resolves the target
path and then calls `client.download_media(&media, &sp)` **directly on the final
destination**, inside a two-attempt retry. There is no temporary file, no size
comparison, no checksum and no resume offset.

Observable consequences on a slow or interrupted VPN connection:

- a killed app or dropped connection leaves a **truncated file under the final
  name**, indistinguishable from a complete one;
- a retry rewrites from byte zero, so a 2 GB file restarts;
- bandwidth accounting uses `Media::Photo(_) => 1024 * 1024`, an invented size,
  so photo transfers are mis-accounted in `BandwidthStats`.

Upstream's `download.rs` and `atomic_fs.rs` solve all three: partial file in a
private directory, guard-based cleanup, publish-on-success with collision policy,
and a declared-size comparison before publishing.

#### 12.2 Uploads preserve bytes but carry no preview or media attributes

`cmd_upload_file` calls `c.upload_file(&p)` and then
`InputMessage::new().text("").file(uploaded_file)`. Grammers' `file()` sets
`force_file: true`, so the upload is a **document**: bytes are preserved, and no
`thumbnail`, `duration`, `width`/`height` or file-name attribute is attached.
That matches [ORIGINAL-MEDIA-RESEARCH.md](ORIGINAL-MEDIA-RESEARCH.md): the sender
must supply those fields, we supply none, so our own uploads show no Telegram
thumbnail anywhere — including to the user who uploaded them.

#### 12.3 Every listing re-reads Telegram

**Status at the time of this study (v1.3.0).** There was no local inventory:
`cmd_get_files` and `cmd_scan_folders` walked the remote peer each time, which
cost bandwidth on every navigation and gave a future local indexer no change
signal to subscribe to.

This branch now ships a JSON inventory per account and folder
([INVENTORY-QUEUE-RESEARCH.md](INVENTORY-QUEUE-RESEARCH.md)). A listing reconciles
the messages above the last scanned one and serves the requested slice from the
store; older history beyond the cached range is still paged on demand, so the
first visit to a deep page walks Telegram. Mutations keep the store correct. The SQLite layer and a `changed(ids)` feed for an indexer are still
future work, so the change signal remains unimplemented.

### 13. Playback: where our approach actually stands

Our path is browser `<video>` against the local range server (Actix,
`STREAMING_PORT 14201`), which seeks by skipping 512 KiB `upload.getFile` chunks,
yields chunks immediately, retries three times and answers `206` with
`Content-Range`.

Source-verified weaknesses, in order of expected impact:

1. **`moov`-at-end files.** Many camera and phone exports put the index at the
   end. The browser must then fetch the tail before playback starts, and each
   chunk is a network round trip, so this is slow even though it is technically
   supported. Upstream answers with fragmented MP4 via FFmpeg stream-copy; a
   **pure-Rust MP4 remux** is the alternative that keeps our installer free of
   FFmpeg while still producing `moov`-first output, without touching codec data.
2. **Codec coverage in the WebView.** Whatever the OS WebView supports decides
   playback. HEVC and AV1 support varies by Windows version and WebView2 build;
   MKV and WebM containers are not uniformly supported.
3. **No track or subtitle selection, no picture-in-picture, no resume** —
   user-visible features that upstream and TeleDrive both ship.

Recommendation: keep direct play as the first path (zero cost, source bytes
unchanged), add a **container-level fast-start check** (our probe already reads
`moov` and `mdat` offsets), and only then choose between a pure-Rust fMP4 remux
and a native-player fallback. Measure with a fixture corpus that includes
`moov`-at-end, HEVC, VP9, AV1 and a 1080p H.264 baseline on the same machine,
reporting time-to-first-frame, seek latency and bytes fetched.

### 14. Upstream's ad relay module: do not import

`server.rs` in the maintained upstream contains `mod desktop_ads`, compiled for
non-Android/iOS targets. Source facts:

- constants `AD_SCRIPT_HOST = "www.highperformanceformat.com"`, an `AD_SCRIPT_URL`
  ad-network script and a 512 KiB `AD_SCRIPT_MAX_BYTES` cache;
- a loopback `/ad-script` endpoint that proxies that script into the app;
- `AD_BANNER_HTML`, a sponsor banner page whose CSP allows `https:` script,
  media, connect and frame sources;
- `AD_DOH_URL`, a Cloudflare DNS-over-HTTPS resolver for the ad host, which
  bypasses local DNS blocking;
- a broader monetisation surface in their release workflows (`supporter-*`).

This is a monetisation feature, not a media feature. For a privacy-first,
VPN-oriented local file manager it is unacceptable: it adds a third-party network
dependency, an in-app script surface and DNS-bypass behaviour. **Never import
it.** Our `server.rs` contains no advertising code and must stay that way; any
future port should be reviewed for this module first.

### 15. Integration feasibility matrix

| Finding (source) | Status on this branch (1.4.0 unreleased) | Legal route | Architectural change | Windows | Android | Impact |
|---|---|---|---|---|---|---|
| Atomic verified downloads + partial guard (upstream `download.rs`, `atomic_fs.rs`) | **Yes** — `transfer.rs`, §12.1 | Independent re-implementation of the design; small and self-contained | Download writes to a private partial path, verifies declared size, publishes atomically | Yes | Yes | Fixes silent corruption at negligible cost |
| Declared-size accounting for photos | **Yes** — `utils::media_declared_size` | Independent | Use the real media size accessors | Yes | Yes | Correct bandwidth statistics |
| Upload attributes + thumbnail (upstream, plus our original-media study) | **Yes** (images and MP4 attributes) — `media_meta.rs`, §12.2 | Independent; `image`/`zune-jpeg` are permissive | Generate thumbnail and attributes before `send_message`, keep `force_file` | Yes | Yes | Telegram shows a thumbnail for our JPEG/PNG uploads only: video, GIF, WebP and HEIC get attributes but no generated thumbnail. Full decode costs 121–136 ms for a 12 MP image (§5.1 of the original-media study) and the shipping code does a full decode |
| Local inventory with revisions and dirty sets (upstream `file_inventory.rs`) | **Partly** — JSON store per account and folder with high-water reconciliation, `inventory.rs`, §12.3 | Independent re-implementation | High-water ids ship; SQLite and `changed(ids)` notifications are the remaining work | Yes | Yes | Fewer round trips; the SQLite step is the prerequisite for search invalidation |
| Durable transfer queue with restart recovery (upstream `transfer_engine.rs`) | No | Independent; schema ideas only | Queue table, job states, persisted flood deadlines | Yes | Needed for mobile | Transfers survive crashes and reboots |
| Flood-wait journal (upstream `commands/flood/*`) | Partially — in-memory backoff only | Independent | Persist `FLOOD_WAIT` deadlines per scope | Yes | Yes | No thundering retries after restart |
| fMP4 remux for `moov`-at-end (upstream `fmp4_remux.rs`) | No | Independent Rust remux preferred; FFmpeg adds size and license duties | Remux module, bounded cache, route | Yes | Yes | Playback starts without a tail fetch |
| Native media player fallback (Media3, libVLC) | No | Media3 Apache-2.0; libVLC LGPL-2.1 | Mobile-first; desktop can stay on WebView | Optional | Yes | Codec coverage where WebView fails |
| Folder sync engine (upstream `sync_engine/`) | No | Independent | Planner, executor, policy, watcher, conflicts | Yes | Yes | P2: needs conflict and deletion-guard design first |
| WebDAV and rclone interoperability (upstream `webdav.rs`, teldrive) | No | Independent | New surface, auth, threat model | Yes | No | P3 scope |
| Client-side encryption (upstream `tdenc2`, TeleDrive AES-GCM) | No | Compatible licenses; independent implementation recommended | Container format, key management, migration story | Yes | Yes | P3; never silently re-encrypt existing files |
| Ad relay / sponsor module (upstream `desktop_ads`) | No | GPL-3.0 | — | — | — | **Reject** (§14) |

### 16. Prioritized roadmap and acceptance criteria

Ordering follows repository policy: data integrity, then performance, then
features. Nothing here is approved implementation; each item needs its own
research note and measurements first.

| Priority | Item | Acceptance criteria |
|---|---|---|
| P0 | Atomic, verified downloads with resume | Interrupting a 500 MB download at 50 % and killing the app leaves no file with the final name; retry resumes or restarts cleanly; the published size equals the declared size; a hash comparison on a synthetic file passes |
| P0 | Upload thumbnail, duration and dimensions with `force_file` | An uploaded 12 MP JPEG shows a Telegram thumbnail; the source SHA-256 is unchanged; thumbnail generation stays within 150 ms and 30 MB peak on the CI baseline; the builder ordering constraint has a unit test |
| P0 | Correct declared-size bandwidth accounting | `BandwidthStats` matches the sum of transferred bytes for documents and photos |
| P1 | Local inventory with revision and dirty-set notifications | Re-entering a folder is served from disk with zero `getMessages` calls; incremental catch-up picks up new messages; the change feed is consumable by a future indexer |
| P1 | Durable transfer queue, restart recovery, persisted flood deadlines | The queue survives restart; `FLOOD_WAIT` is respected across restarts; no duplicate sends |
| P1 | Playback fixture matrix and fast-start detection | Corpus with `moov`-at-end, HEVC, VP9, AV1 and 1080p H.264; time-to-first-frame and seek latency measured on one machine; derived outputs never replace originals |
| P2 | fMP4 remux or native player fallback, chosen on measurements | A `moov`-at-end file plays without downloading it fully; the derived cache is bounded and cleaned |
| P2 | Folder sync with conflict and deletion guards | Dry-run diff first; mass-deletion guard; conflicts surfaced; no automatic source deletion |
| P3 | WebDAV, encryption, sharing, multipart uploads | Separate threat model and recovery study before any code |

Next experiments to run remotely, in order:

1. Fixture corpus generation plus fast-start and `moov` measurement, extending
   `research/media-probe`.
2. A download-atomicity harness: synthetic local server, failures injected at
   fixed offsets, assert that no truncated final file is ever produced.
3. An inventory benchmark with synthetic history (10 000 messages) comparing
   per-navigation `getMessages` cost against an indexed read.

### 17. Remaining unknowns

- Whether the upstream Android app shares our Rust backend or is a separate
  stack; its Android build was not inspected file-by-file here.
- Whether `moov`-at-end prevalence among real user files justifies remux cost; a
  sampled, consented corpus is required.
- The owner's licensing decision (§10), which gates any code-level reuse.
- Real WebView2 playback behaviour on older Windows builds for HEVC and AV1.

### 18. Sources for Part II

GitHub API metadata and trees for `shiyyaas/Telegram-Drive-ForVPNs`,
`caamer20/Telegram-Drive`, `caamer20/Telegram-Drive-ForVPNs`,
`Mahmud0808/TeleDrive`, `subinps/TelePlay`, `TechShreyash/TGDrive`,
`Sam8r/TGWebDrive`, `tgdrive/teldrive` and `brunoricardobento/Teldra`, inspected
2027-01-02. Third-party files read: `app/src-tauri/src/server.rs`,
`atomic_fs.rs`, `fmp4_remux.rs`, `transfer_engine.rs`, `file_inventory.rs`,
`sync_engine/mod.rs` and `commands/fs/download.rs` from
`caamer20/Telegram-Drive@main`, plus that repository's tree with file sizes.
Our own files read: `app/src-tauri/src/{server.rs,commands/fs.rs,cache.rs,lib.rs}`
and `app/src-tauri/Cargo.toml`.
