# AGENTS.md — Developer & AI Agent Guide

This repository contains **Telegram Drive (Optimized for VPNs)**, a desktop/web cloud storage interface for Telegram built with a **React** frontend and a **Rust** backend server.

This document serves as the canonical reference for AI agents and human developers working in this codebase.

---

## Workspace Structure & Component Map

```
.
├── Dockerfile                  # Multi-stage Docker build for containerized server
├── README.md                   # Root user documentation and quickstart guide
├── AGENTS.md                   # Agent developer guide (this file)
├── CHANGELOG.md                # Release version history
├── app/                        # Frontend React SPA application
│   ├── public/                 # Static assets
│   ├── src/                    # React source code
│   │   ├── assets/             # CSS and media resources
│   │   ├── components/         # React UI components (Grid, PDFViewer, MediaPlayer, etc.)
│   │   ├── context/            # React Contexts (Auth, File operations, Theme)
│   │   ├── hooks/              # Custom hooks (e.g., useProgressiveFiles)
│   │   ├── services/           # API services (centralized client in `api.ts`)
│   │   ├── utils/              # Extension helpers (`fileExtensions.ts`) & utilities
│   │   ├── App.tsx             # Main layout & router
│   │   └── main.tsx            # Entry point
│   ├── package.json            # Node dependencies
│   ├── pnpm-lock.yaml          # Lockfile (pnpm required)
│   ├── tsconfig.json           # TypeScript configuration
│   └── vite.config.ts          # Vite bundler config
└── app/src-tauri/              # Headless Rust backend server
    ├── Cargo.toml              # Cargo dependencies (Axum, Actix, Grammers, Tokio)
    ├── src/
    │   ├── commands/           # REST API route handlers (auth, fs, files, search)
    │   ├── bandwidth.rs        # Bandwidth throttling & monitoring
    │   ├── lib.rs              # Router creation & state initialization
    │   ├── main.rs             # Server binary entry point (Axum + Actix threads)
    │   ├── models.rs           # Shared API request/response structs
    │   └── server.rs           # Actix Web streaming server implementation
```

---

## Build Targets & Development Commands

### Package Management Constraint
* **Package Manager**: Use **`pnpm`** exclusively for all frontend dependency installation and Node script execution in `app/`. Do not run `npm` or `yarn`.

### Frontend Commands (`app/`)
* **Install dependencies**: `cd app && pnpm install`
* **Development server**: `cd app && pnpm dev` (Runs Vite dev server on `http://localhost:1420`)
* **Type-check & build**: `cd app && pnpm build` (Compiles static assets into `app/dist`)
* **Preview build**: `cd app && pnpm preview`

### Backend Commands (`app/src-tauri/`)
* **Check compilation**: `cd app/src-tauri && cargo check`
* **Run server**: `cd app/src-tauri && cargo run` (Spawns Axum REST API on port `8550` and Actix media server on port `14201`)
* **Run unit tests**: `cd app/src-tauri && cargo test`
* **Build release binary**: `cd app/src-tauri && cargo build --release` (Generates binary at `app/src-tauri/target/release/app`)

### Docker Deployment
* **Build image**: `docker build -t telegram-drive .`
* **Run container**: `docker run -p 127.0.0.1:8550:8550 -v telegram_data:/app/data telegram-drive`

---

## Network Architecture, Ports, & Environment Variables

### Network Ports
* **`8550`**: Axum REST API & static web server (configurable via `PORT` environment variable).
* **`14201`**: Dedicated Actix Web server for streaming media files (audio/video).
* **`1420`**: Vite development server port during local UI development.

### Environment Variables
* `PORT`: Axum web server listening port (default: `8550`).
* `STATIC_DIR`: Path to compiled frontend dist directory (`app/dist`). When provided, Axum serves the SPA interface directly.
* `DATA_DIR`: Directory where `telegram.session` SQLite database, `session_config.json`, and `thumbnails/` cache are stored (defaults to relative `data/` directory or `/app/data` in Docker).
* `RUST_LOG`: Logging directive level (e.g. `info`, `debug`).

---

## Low-Bandwidth & VPN Optimization Paradigms

The backend is specifically engineered for unreliable or high-latency VPN tunnels:

1. **Multi-DC Ping & Connection Fallback**: Attempts connections across Telegram DCs 1-5 to discover the most stable data center route rather than binding to a single static IP.
2. **Exponential Backoff & Flood Wait Handling**: Retries network requests with backoff on broken pipe / TCP reset errors, and transparently sleeps during Telegram `FLOOD_WAIT` rate limits.
3. **O(1) In-Memory Peer Lookup**: Caches Telegram dialog and channel peers in an in-memory `HashMap`, avoiding expensive round-trip peer iteration.
4. **Targeted Message Fetching**: Replaces linear message scanning with `get_messages_by_id` calls for direct file downloads and thumbnail extraction.
5. **Cursor-Based Progressive Pagination**: `cmd_get_files` supports `offset` and `limit` parameters, returning `FilePage` cursor objects so the frontend can load files progressively.
6. **Adaptive Frontend Network Polling**: Scales polling interval between 30s and 45s to minimize background VPN traffic.

---

## Conventions for AI Assistants

1. **Documentation Constraint**: Keep modifications restricted to high-level Markdown documentation files (e.g. `README.md`, `app/README.md`, `AGENTS.md`). Do **NOT** add or edit inline docstrings or comments in source code files (`.rs`, `.ts`, `.tsx`, `.js`) unless specifically requested.
2. **Central Frontend API Service**: All API calls from React should originate or be routed through `app/src/services/api.ts`.
3. **Central Rust Command Handlers**: API endpoints are registered in `app/src-tauri/src/lib.rs` and implemented in `app/src-tauri/src/commands/`.
4. **Verification**: Always run `cargo test` in `app/src-tauri` and `pnpm build` in `app` after making changes to verify compilation and test integrity.

---

## Context Progress & Implementation Status

* **Client-Side Media Categorization Filter**: Implemented pure client-side media filtering (All, Videos, Photos) in `FileExplorer.tsx` using React `useMemo` caching to filter extensions (`.mp4`, `.mkv`, `.avi`, `.mov`, `.webm` for videos; `.jpg`, `.jpeg`, `.png`, `.webp`, `.gif`, `.heic` for photos) without triggering network re-fetches over VPN connections. Includes natural fallback state for empty filter results.
* **Three-Pane Visual File Workspace Redesign**: Implemented `Design.md` dark charcoal (`#141416`) and light (`#F8F9FA`) tokens, resizable/collapsible `Sidebar` and `InspectorPanel`, unified `TransferTray`, `SettingsModal`, redesigned `AuthWizard` / `PreviewModal` / `MediaPlayer` / `PdfViewer` / `MoveToFolderModal` / `ConfirmContext`, and four virtualized layouts (`grid`, `justified`, `waterfall`, `list`) with thumbnail size slider.
* **Composite Identity & Thumbnail Cache**: File identity and selection now use `getFileKey(file)` (`folder_id + id`), file mutations route through `resolveFileFolderId` and verify Drive-managed source membership (`isVerifiedDriveSource`) to block unsafe mutations on external global-search results, global search surfaces errors and aborts/guards stale responses, and `services/thumbnailCache.ts` provides LRU caching (128 entries, cleared on logout), deduplication, cancellation, and concurrency limiting (4).
* **Verification**: Frontend builds cleanly (`pnpm build`: CSS `44.96 kB` / `8.49 kB` gzip, main chunk `559.91 kB` / `166.15 kB` gzip). Verified against synthetic 200-file Playwright regression suite (`0` unexpected console/page errors, `0` thumbnail refetches on layout switch, `12–24` DOM cards rendered across all 4 layouts, verified duplicate message ID targeting & stale search cancellation, verified `1366x768`, `1150x720`, `800x540` dark/light viewports). Local Rust toolchain is not installed in this environment; backend tests (`cargo test --locked`) and native Windows packaging run in GitHub Actions.

## Repository Hygiene and Remote Builds

- Keep local Telegram sessions, API credentials, personal files, previews, thumbnails, generated builds and dependency caches out of Git and remote build contexts. Use a local `DATA_DIR` outside the checkout when possible.
- Retain source, application icons/assets, lockfiles, documentation and original-project attribution. Do not rewrite Git history as part of routine cleanup.
- GitHub Actions validates the frontend with frozen pnpm installs and the Rust backend with locked Cargo dependencies. It does not publish releases or use personal Telegram data.
- The Windows package workflow builds the existing headless Rust backend and React frontend together; it does not restore the obsolete Tauri packaging. Docker media streaming requires separate validation; the current REST server must not be exposed to untrusted networks.

## Windows Packaging

- `packaging/windows/` contains the portable launcher and per-user Inno Setup installer definition. The Windows workflow stages only compiled assets and the executable.
- Desktop mode uses `--desktop`, fixed loopback ports, a local data directory outside the install folder, native file selection and same-origin API controls. Never package existing data or sessions.
- Validate compilation, Rust tests, package startup, access controls and distinct data storage in CI. Actual Telegram login, uploads, downloads, PDF preview and playback require a local acceptance test. Public releases are separate from CI artifacts.

## Native Windows Desktop (Tauri 2)

The native shell lives in `desktop/src-tauri/` and bundles the existing headless server and compiled React frontend as resources. Do not replace the old browser-based release until native acceptance testing is complete. Desktop builds run in GitHub Actions using the committed Tauri Cargo lockfile; update and commit it with dependency changes before triggering a build. CI never generates or pushes a replacement lockfile. No signing keys or Telegram data are used for CI. Remote IPC permissions remain disabled; the local API and ordinary browser workflow are preserved. Signed automatic updates require a separate signing decision.

## Build performance

- Main-branch pushes containing only root Markdown or release metadata skip the application validation and legacy packaging workflows; manual runs and pull-request validation remain available. Source and workflow changes still trigger the corresponding checks.
- CI and Windows packaging share a Rust dependency cache by toolchain, platform and Cargo dependency state. Native desktop builds use a separate cache for both Rust workspaces. Only successful main-branch runs save caches; application crates are rebuilt and tests still run. No user data, sessions or credentials are cached.
- The locked native installer build performs compilation directly instead of first running a redundant `cargo check`. Tests, installation/startup checks, package access-control checks, checksums, lockfile artifacts and release provenance verification remain in place. Keep the separate validation and packaging workflows until a verified artifact-sharing redesign is approved; do not treat cache hits as release approval.
- Baseline (v1.2.0, cold runner): native workflow 13m46s; app validation and legacy packaging approximately 7m each. Cache benefits require a successful warm-up and a comparable follow-up run; do not claim a speedup before measurement.
