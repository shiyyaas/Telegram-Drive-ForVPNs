# Agent instructions

## Project scope and working rules

Read [CORE.md](CORE.md) before making project decisions. Follow [Design.md](Design.md) for the visual specification and consult the research index in CORE.md before proposing new features.

- Preserve the existing React frontend, local Rust backend, Telegram integration, native Tauri desktop shell, and user data unless the owner explicitly approves a change.
- Keep API requests centralized in `app/src/services/api.ts`. Register Rust routes in `app/src-tauri/src/lib.rs` and implement handlers in `app/src-tauri/src/commands/`.
- Use pnpm exclusively for frontend dependency installation and scripts; use committed pnpm and Cargo lockfiles.
- Make targeted changes. Do not introduce unrelated refactors, new dependencies, or inline source documentation without a clear need.
- Commit and push completed work directly to `main` by default. Use a separate branch only when the owner requests it or a necessary release/protection constraint requires it; explain that constraint.
- Preserve attribution, source files, licensed application assets, and lockfiles. Do not rewrite Git history during routine cleanup.

## Research policy (required)

Before starting any research task, read [CORE.md](CORE.md) for the project's scope. Search the repository for related terms and read relevant studies, linked sources, documentation, code, and Git history. Check the research index and any evidence indexes that exist. If repository access is unavailable, disclose the limitation.

- If current work fully answers the question, summarize the findings and link the relevant files. Explain why further research was unnecessary.
- **Whenever implementation, testing, debugging, integration, or deployment becomes blocked or uncertain, investigate the issue rather than guessing or repeatedly attempting the same fix.** Check existing repository findings first, then research upstream issues, official documentation, relevant open-source implementations, and other credible evidence as needed. Document the findings, root cause or remaining uncertainty, attempted solutions, and recommended next action in GitHub. Commit and push that research even if the blocker cannot yet be resolved.
- If evidence is missing, outdated, or disputed, or the owner requests deeper investigation, identify the gap and focus on it. Check existing open-source GitHub implementations, relevant research papers, datasets, and official documentation before proposing a new approach. Update the existing study when practical. Make a separate study for a distinct question and link it from the research index.
- Distinguish prior findings, newly verified evidence, proposed features, and measured project results. Cite sources and describe experiment conditions; never treat a published benchmark as this project's own result.
- For Telegram integration and file-management research, record relevant API/client versions, source and peer identifiers, data provenance, access constraints, rate limits, bandwidth, latency, failure modes, and security implications. Use synthetic or explicitly consented data when evaluating behavior.
- For AI search, document model and runtime versions, model/dataset licenses, embedding dimensions, test datasets and ground truth, retrieval quality (such as Recall@K and nDCG), CPU/RAM use, indexing and query latency, storage, thumbnail bandwidth, and limitations. Distinguish verified retrieval results from inferred or proposed model capabilities.
- After each research task, commit useful findings and supporting notes alongside the study. Only when they add genuine clarity or analytical value, also generate and commit supporting visuals and data such as sample images, graphs, diagrams, tables, or datasets. Store them in `docs/research/assets/<study>/` and embed or link them in the study with explanatory captions.
- Cite each source and record reuse terms. If redistribution is restricted or unclear, link to the original and summarize the information. For original graphs, include shareable data or calculations and clearly label illustrative examples.
- Remove credentials, personal files, private Telegram messages, session information, sensitive metadata, and confidential data from files and embedded metadata before committing.

Apply this policy across Telegram API integration, network resilience, file management, media streaming, thumbnail acquisition and caching, local AI indexing and search, UI/UX, frontend/backend architecture, desktop packaging, security, and deployment.

## Remote builds and releases (required)

Run all official project builds, automated build validation, research builds, and releases remotely through GitHub Actions. Do not compile or package the project on the owner's laptop.

- Use the local checkout for editing, design review, and Git operations. Commit and push changes to GitHub, then trigger or monitor the relevant workflow.
- When a component needs a new build or test target, add or extend a workflow and choose a runner suited to that target. Apply this rule to future implementation plans.
- For application changes, verify frontend tests/build (`pnpm test`, `pnpm build` in `app/`) and locked Rust tests/build (`cargo test --locked`, `cargo build --locked --release` in `app/src-tauri/`) through Actions. Validate native packaging when affected. Documentation-only updates do not require application builds.
- Check workflow results and logs before reporting success. Fix failures in the source or workflow, push the correction, and rerun remotely. Research and document unresolved failures.
- Use workflow artifacts for development and research testing. Report CI results separately from live Telegram behavior, model accuracy, retrieval quality, bandwidth, and performance on the owner's hardware. Use synthetic or explicitly consented fixtures; remote CI cannot certify interactive Telegram login or real-world slow-network performance.
- Keep credentials, private datasets, sensitive files, session information, and confidential information out of public artifacts and logs.
- Publish a release only when the owner requests one. Use verified build artifacts, matching source commits and versions, checksums, lockfiles, and successful validation; do not bypass provenance checks or overwrite existing releases.

### Workflows and build performance

| Workflow | Purpose |
|---|---|
| [Validate application](.github/workflows/ci.yml) | Linux and Windows frontend/Rust validation |
| [Windows package](.github/workflows/windows-package.yml) | Legacy browser-based installer, portable package, and access-control smoke tests |
| [Tauri desktop Windows](.github/workflows/tauri-desktop.yml) | Native Windows installer, startup/shutdown, WebView, and loopback smoke tests |
| [Publish verified Tauri release](.github/workflows/publish-tauri-windows.yml) | Verify approved installer provenance and publish an explicit release |
| [Publish verified Windows release](.github/workflows/publish-windows.yml) | Verify approved legacy package and publish an explicit release |
| [Research media probe](.github/workflows/research-media.yml) | Research-only measurements for [ORIGINAL-MEDIA-RESEARCH.md](ORIGINAL-MEDIA-RESEARCH.md) on Linux and Windows; never validates or publishes the application |
| [Research mobile core](.github/workflows/research-mobile.yml) | Research-only Android cross-compilation and emulator smoke tests for [MOBILE-FINDINGS.md](MOBILE-FINDINGS.md); never packages, signs or publishes an app |

- Root Markdown-only and release metadata-only pushes skip automatic app validation and packaging. Manual runs and pull-request validation remain available; source and workflow changes trigger the appropriate checks.
- CI and legacy Windows packaging share the Rust dependency cache; native builds use a separate cache covering both Rust workspaces. Only successful main-branch runs save caches. Application crates are rebuilt and tests still run.
- Commit updated Tauri Cargo.lock when dependencies change. CI builds with the committed lockfile and does not generate or push a replacement.
- Keep separate validation and package workflows until an artifact-sharing redesign is verified. Cache hits are not evidence of release approval.
- Do not claim build speed improvements before comparing equivalent warm-cache and baseline runs.

## Documentation and GitHub delivery (required)

- Format all research reports, design specifications, plans, and decision documents for comfortable reading in GitHub's rendered Markdown. Use descriptive headings, short paragraphs, clear lists, compact comparison tables, and a linked contents or section index when a document is long.
- Give complex screens, workflows, experiments, and findings their own subsections instead of cramming essential details into very wide tables. Include sources, limitations, and clear distinctions between verified findings and proposals.
- Keep the central research index in [CORE.md](CORE.md) current and link related documents. Check Markdown structure, internal links, and source references before reporting completion.
- Commit and push every completed, relevant project artifact, including research notes, plans, design documentation, supporting evidence, and code, to GitHub. Do not leave requested deliverables only in chat or local files. Do not commit credentials, private user information, unlicensed assets, or unrelated files.

## Repository map

| Path | Responsibility |
|---|---|
| `app/src/` | React/TypeScript UI, contexts, hooks, services, and components |
| `app/src-tauri/` | Headless Rust backend (Axum, Actix Web, Grammers, Tokio) |
| `desktop/src-tauri/` | Native Tauri 2 shell bundling backend and compiled frontend |
| `packaging/windows/` | Legacy portable launcher and Inno Setup installer |
| `.github/workflows/` | Remote validation, packaging, and release workflows |
| `release/` | Release approval metadata, provenance, and notes |
| `Dockerfile` | Container build definition |
| `docs/research/assets/` | Optional, reusable research evidence and illustrations |

### Core runtime and safety constraints

- Ports: Axum REST/static server `8550`, Actix streaming `14201`, Vite development `1420`. Desktop listeners must remain on loopback, with same-origin/client-header checks, and native remote IPC disabled. Do not expose the REST server to untrusted networks. Docker streaming requires separate validation.
- Environment: `PORT`, `STATIC_DIR` (compiled `app/dist`), `DATA_DIR` (local sessions and caches), `RUST_LOG`. Desktop defaults to `%LOCALAPPDATA%\TelegramDrive\data`; preserve overrides and existing sessions. Never package or commit actual sessions, API credentials, personal files, previews, thumbnails, caches, or generated binaries.
- Retain network resilience: multi-DC routing fallback, exponential backoff and flood-wait handling, cached peer resolution, direct message-ID retrieval, cursor pagination, and adaptive network polling.
- Use composite source/message identity for selection, downloads, caches, previews, and mutations; verify Drive-managed sources before destructive operations and guard against stale responses. The AI search research identifies remaining backend thumbnail/cache work — do not assume it is fixed.
- Keep the native shell and legacy headless/browser workflow compatible with local data. Use isolated synthetic data for smoke tests. Signed automatic updates require a separate signing decision.

## Current implementation status

- The redesigned workspace shipped in [v1.2.0](https://github.com/shiyyaas/Telegram-Drive-ForVPNs/releases/tag/v1.2.0), retaining Grid, Justified, Waterfall, and List views, media filters, inspector, transfer tray, previews, authentication, and responsive dark/light layouts.
- [v1.3.0](https://github.com/shiyyaas/Telegram-Drive-ForVPNs/releases/tag/v1.3.0) shipped real Telegram thumbnails, the account-scoped bounded media cache, cursor-based paging, preview and player navigation, and the shortcut reference. Release metadata and provenance live in `release/tauri-windows.json`; do not edit that file without a new validated build.
- v1.4.0 (this branch) removes the VPN framing, adds a disk-backed folder inventory (`app/src-tauri/src/inventory.rs`), atomic verified resumable downloads (`app/src-tauri/src/transfer.rs`), upload thumbnails and media attributes (`app/src-tauri/src/media_meta.rs`), and correct bandwidth accounting. The optional SOCKS5 proxy is retained as a general network setting. See [VPN-REMOVAL-AUDIT.md](VPN-REMOVAL-AUDIT.md) and [INVENTORY-QUEUE-RESEARCH.md](INVENTORY-QUEUE-RESEARCH.md).
- Frontend composite keys, verified mutation guards, cancellation, and bounded thumbnail caching are implemented. Since v1.3.0 the backend requests Telegram's own thumbnail variants, keys disk caches by account, folder and message with a 512 MiB bound, and continues folder listings from a message cursor. Local AI search is still a proposal: see [MEDIA-CACHE-RESEARCH.md](MEDIA-CACHE-RESEARCH.md) for what is verified and what remains.
- GitHub Actions validates and packages native and legacy Windows builds. See the workflow history for current test results rather than treating this section as live status.
- Local AI search remains a proposed future feature. Do not download models, index user media, or implement the research roadmap unless the owner requests it.
