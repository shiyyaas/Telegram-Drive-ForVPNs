# Mobile application — Research plan

**Status:** Research backlog; not yet researched, benchmarked, or approved for implementation.  
**Target under consideration:** Android first; assess iOS feasibility separately.  
**Related:** [CORE.md](CORE.md) · [AGENTS.md](AGENTS.md) · [MOBILE-FINDINGS.md](MOBILE-FINDINGS.md) · [IMPLEMENTATION-RESEARCH.md](IMPLEMENTATION-RESEARCH.md) · [MEDIA-CACHE-RESEARCH.md](MEDIA-CACHE-RESEARCH.md) · [AI-SEARCH-RESEARCH.md](AI-SEARCH-RESEARCH.md)

## 1. Research objective

Determine whether Telegram Drive can become a reliable, lightweight mobile app with the same Telegram-backed library as the Windows desktop application, while preserving original media quality, session privacy and the project's VPN-friendly behavior.

The present product uses a React/TypeScript/Vite frontend, a headless Rust server with Axum/Actix and Grammers, and a Tauri 2 Windows shell. There is no approved mobile architecture. Existing Android icon assets alone do not establish that an Android app exists or that its runtime works.

Start with a repository audit, including current code, build workflows, locked dependencies, existing studies and Git history. Research actual compatibility before committing to a framework.

## Findings

The evidence gathered against this plan — repository audit, measured Android
cross-compilation and runtime results, architecture comparison, background
transfer rules, storage, mobile UX, security and the prototype gate — is in
[MOBILE-FINDINGS.md](MOBILE-FINDINGS.md). Read it before acting on this plan.

Status of the checklist below: the stack evaluation (§2), Telegram session and
cross-device semantics (§3), Android transfer and storage rules (§4), the media
and metadata linkage (§6), security (§7) and the build feasibility (§8) are
answered in the findings document. The open items are the ones that need a
device or a prototype: Tauri mobile shell behaviour, measured low-end
performance, and signed distribution.

## Contents

- [Architecture and stack evaluation](#2-architecture-and-stack-evaluation)
- [Telegram integration and cross-device behavior](#3-telegram-integration-and-cross-device-behavior)
- [Android integration and background transfers](#4-android-integration-and-background-transfers)
- [Mobile interface and user experience](#5-mobile-interface-and-user-experience)
- [Media, metadata and AI search](#6-media-metadata-and-ai-search)
- [Performance, security and reliability](#7-performance-security-and-reliability)
- [Remote builds, testing and distribution](#8-remote-builds-testing-and-distribution)
- [Experiment plan and decision gates](#9-experiment-plan-and-decision-gates)
- [Autonomous investigation and delivery](#10-autonomous-investigation-and-delivery)

## 2. Architecture and stack evaluation

Evaluate at least the following alternatives, without assuming that the desktop architecture can be shipped unchanged:

| Candidate | Questions to resolve |
|---|---|
| Tauri 2 Mobile + existing React UI + Rust | Can the Rust backend be reused in-process or through a mobile-compatible bridge? Can the web UI be adapted for touch? Which existing plugins and native capabilities work on Android? |
| Flutter + shared Rust core | Can a stable Dart/Rust bridge reuse Telegram/file logic, and what would a mobile-specific UI rewrite cost? |
| Kotlin / Jetpack Compose + shared Rust core | Does native Android integration offer meaningful advantages for permissions, URIs, lifecycle, transfers, and reliability? What is the maintenance cost? |
| Alternative evidenced by research | Investigate other credible approaches, including mobile-compatible Telegram clients or supported local architectures, if they solve a demonstrated blocker. |

- [ ] Audit the frontend and backend for platform-coupled code: process spawning, fixed ports, filesystem paths, native dialogs, desktop-only commands, system tray, WebView resource loading, OS signals, and network binding.
- [ ] Determine whether to extract a reusable Rust core with platform-specific adapters while keeping desktop behavior intact. Compare a local HTTP service, in-process calls/native IPC, and a native bridge. Investigate lifecycle ownership, sandbox rules, WebView access, port collisions, shutdown, and security.
- [ ] Audit the locked Rust dependency tree for Android targets and ABIs, Grammers/MTProto, SQLite, crypto/TLS, codecs, and native build/link requirements. Test realistic cross-compilation rather than assuming dependency compatibility.
- [ ] Compare development effort, shared-code percentage, testability, accessibility, runtime overhead, package size, native feature coverage, dependency/community health, maintenance, licensing, and upgrade complexity.
- [ ] Research existing maintained open-source Telegram clients and media/file managers. Record which code or patterns are reusable under their licenses; do not reproduce proprietary UI or reuse incompatible code.

The platform decision is an output of research, not a predetermined commitment to Tauri, Flutter, or Kotlin.

## 3. Telegram integration and cross-device behavior

- [ ] Evaluate direct, authorized MTProto access on mobile using the existing Grammers client where feasible, versus suitable alternatives. Verify authentication flows, phone code, supported QR login, two-step verification, account/session lifecycle, revocation, and Telegram API constraints.
- [ ] Investigate keeping a separately authorized session per device/account; never copy desktop credentials or session files to mobile, embed private API secrets in public artifacts, or use a third-party relay unnecessarily.
- [ ] Determine whether Saved Messages, Drive-managed channels, folder conventions and file operations remain interoperable across desktop and mobile. Verify source identity, ownership checks, reordering, renames, moves, duplicate IDs, deletions, and concurrent changes.
- [ ] Research synchronization semantics. Telegram should be the primary source of stored files; distinguish server-backed content from device-local caches, transfer jobs, UI settings, tags, derived metadata, and AI indexes. Evaluate offline re-entry, update subscriptions/polling, conflicts, safe reconciliation, and whether any extra sync mechanism is truly necessary. Do not introduce an external cloud database without an evidenced requirement and owner approval.
- [ ] Audit Telegram file limits, pagination, thumbnail variants, flood waits, data-center routing, upload/download retry behavior, and VPN/network switching.
- [ ] Evaluate multiple account isolation, source verification, account logout/revocation, and safe management of session state on Android.

## 4. Android integration and background transfers

- [ ] Research Android file/picker options, Storage Access Framework, Photo Picker, content URIs, MediaStore, scoped storage, removable storage where supported, and persisted access after process death. Avoid broad storage access unless clearly necessary and justified.
- [ ] Design original-media imports from gallery and files, including multi-select, camera roll, folders where permitted, and Android share-sheet receiving from other apps. Preserve exact original file bytes, filename and metadata where obtainable; distinguish providers that export edited or transformed copies.
- [ ] Research download destinations, system notifications, Files/gallery visibility, sharing/export, opening files externally, and user-selected storage.
- [ ] Compare supported approaches to background transfers, foreground services, WorkManager, user-initiated transfer jobs, OS-version restrictions, notifications, network constraints, and battery policy. Verify current Android documentation; do not promise indefinite background execution.
- [ ] Investigate persisted transfer queues, resumable upload/download semantics, partial transfer cleanup, retry/backoff, cancellation, pause/resume, network changes, process death, reboot, low storage, and logout during transfers. Test which Telegram operations can actually resume, and identify safe fallbacks.
- [ ] Evaluate clipboard/link import and external intents, secure deep links, file-open handlers, user consent, system back actions, native dialogs, and permission rationale.
- [ ] Research supported Android versions, target/minimum SDK, runtime permissions, background restrictions, ABI targets and distribution implications. Record a justified compatibility matrix.

## 5. Mobile interface and user experience

- [ ] Study mobile file managers, Telegram's own upload workflows, and original visual patterns from media-library apps. Identify what enables fast one-handed use and large-library browsing.
- [ ] Map desktop workflows to mobile-native navigation rather than shrinking the three-pane desktop workspace. Consider home/folders, gallery/list, search, transfers, settings, account state, bottom navigation, full-screen preview, context menus, bottom sheets, selection and bulk actions.
- [ ] Cover first launch, authentication, folder management, import/share, background jobs, upload/download details, image/video/audio/PDF preview, metadata inspector, destructive-action confirmations, error recovery, slow networks, and offline/empty/loading states.
- [ ] Evaluate virtualized scrolling, gesture interactions, thumbnails of appropriate display density, adaptive layouts for phones/tablets and landscape, accessibility, text scaling, screen readers, touch target size, contrast, safe areas, keyboard handling, system back navigation and dark/light theme.
- [ ] Determine which React components, design tokens and behavior can be reused and which require a mobile-specific design. Keep the existing project identity and use original UI. Produce a justified screen inventory, interaction flows and responsive design requirements after researching.

## 6. Media, metadata and AI search

- [ ] Link work to the original-media checklist in [MEDIA-CACHE-RESEARCH.md](MEDIA-CACHE-RESEARCH.md#10-future-research-original-media-thumbnails-previews-and-metadata). Evaluate photo/video uploads as files, metadata integrity, supported formats, actual Telegram thumbnail coverage, safe derived previews and local fallback generation.
- [ ] Research mobile decoding, image orientation/color fidelity, video playback/seek, codecs, PDF rendering, large-file streaming, and platform-native versus bundled decoding choices. Do not sacrifice original media quality for storage or speed.
- [ ] Preserve the original filename, bytes and available metadata. Use checksums on synthetic or licensed fixtures. Clearly distinguish Telegram message timestamps from capture timestamps and derived metadata; never fabricate missing values.
- [ ] Investigate optional local metadata/AI search on mobile: model compatibility, hardware acceleration, storage and RAM limits, thermal load, indexing battery cost, optional model packs, scheduling and quality. Do not assume desktop model results transfer to Android. Ordinary file search must remain usable without AI.
- [ ] Consider whether derived metadata or AI indexes should be device-local or synchronized; document privacy, consistency, bandwidth and duplication tradeoffs before proposing a solution.

## 7. Performance, security and reliability

- [ ] Profile expected startup, memory, CPU, GPU, battery, thermal load, network requests, transfer throughput, thumbnails, storage usage and app size on representative low-end and mid-range Android devices.
- [ ] Benchmark cold/warm behavior, large libraries, constrained data, high latency and intermittent network. Compare with desktop and relevant mobile alternatives only when conditions are comparable.
- [ ] Audit local session storage, Android Keystore options, app sandboxing, cache scoping and eviction, sensitive metadata (including location), backups, log redaction, transport/IPC isolation, input validation and untrusted media handling.
- [ ] Ensure there are no private account sessions, credentials, media, or sensitive metadata in GitHub, CI artifacts or logs. Use synthetic or explicitly consented fixtures, and report limitations honestly.
- [ ] Research offline behavior, session expiration, process lifecycle and restoration, storage pressure, app updates/migrations, crash recovery, denial/cancellation, rate limits and graceful degradation.
- [ ] Identify any impact on desktop compatibility, performance or published behavior. Avoid weakening desktop safety or existing quality to enable mobile support.

## 8. Remote builds, testing and distribution

- [ ] Research a GitHub Actions mobile workflow with pinned SDK/NDK/JDK/Gradle/Rust targets as appropriate for the chosen architecture, caches, reproducible locks, and separate mobile/desktop validation.
- [ ] Compare hosted runners, emulator and device tests, instrumentation and browser/WebView testing, native-link validation, ABI artifacts, APK/AAB packaging, and build time/cost.
- [ ] Research Android debug vs signed release builds, signing-key ownership and secure CI configuration, version synchronization, package ID and upgrade behavior. Never commit signing keys or passwords. Do not publish an APK or app store release until the owner authorizes publication.
- [ ] Investigate Play Store policy requirements versus GitHub sideload distribution, permission declarations and privacy disclosures. Treat any iOS feasibility investigation separately, including signing, platform limitations, tooling and distribution.
- [ ] Define regression checks for the existing Windows installer and local data. Measure on real target devices before claiming real-world performance; CI emulator results must be reported separately.
- [ ] Run all official builds and research build experiments through GitHub Actions. If a prototype needs a new workflow, keep it narrow, isolated and non-publishing.

## 9. Experiment plan and decision gates

Research should propose meaningful acceptance criteria after evaluating available evidence. At minimum, cover:

| Experiment | Evidence to collect |
|---|---|
| Architecture compatibility | Cross-compiled minimal prototype; dependency/ABI results; shared code and platform-specific gaps |
| Authentication and local data | Authorized session lifecycle using safe test fixtures, logout isolation, restart persistence; no real user sessions in CI |
| Cross-device semantics | Synthetic or explicitly consented interoperability cases, duplicates, concurrent operations, safe failure behavior |
| Original media integrity | Before/after SHA-256 and metadata comparison, thumbnail-only transfer checks |
| Background transfers | Interruption, restart and retry behavior under documented Android conditions; bytes and status correctness |
| Mobile browsing | Large synthetic library, scrolling/render metrics, first useful thumbnail latency, accessibility and UI checks |
| Resource efficiency | CPU/RAM, startup, battery/thermal measurements on identified devices or clearly labelled emulator limitations |
| Build/distribution | Remote prototype artifacts, reproducibility, dependency licenses and size breakdown |

Separate these phases:
1. Repository and external evidence audit.
2. Comparative architecture evaluation and blocker research.
3. Minimal research prototypes and acceptance criteria.
4. Evidence-led architecture decision, mobile scope, screen inventory, implementation plan and risk register.
5. Production implementation and release only after separate owner authorization.

If a gate fails, identify the root cause, research alternatives and revise the proposed approach. Do not conceal failures or select a framework simply because it is already used elsewhere in the project.

## 10. Autonomous investigation and delivery

This checklist is a starting point, not the limit of research. Follow [AGENTS.md](AGENTS.md): recursively investigate discovered blockers, dependencies, conflicting evidence, unanswered questions and promising approaches. Check prior repository work, upstream issues and documentation, existing GitHub implementations, relevant studies and benchmarks before proposing new solutions.

For each completed research area, record sources, reuse terms, exact versions, experiment conditions, measured results, limitations, alternatives and recommended decisions. Distinguish published metrics from project measurements and open questions from confirmed results. Include diagrams, shareable tables or calculations only where useful; do not commit protected media or private data.

Maintain the checklist and link new studies from [CORE.md](CORE.md). Commit useful findings directly to `main`. No production mobile implementation, framework commitment or release has been approved by this research plan.
