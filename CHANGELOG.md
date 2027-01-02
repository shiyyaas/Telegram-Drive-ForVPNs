# Changelog

## [1.4.0] - 2027-01-02

Telegram Drive is now a general-purpose, local-first file and media manager. It no
longer presents itself as a VPN-focused tool, and the transfer, listing and upload
paths were rewritten around the defects found in the research.

### Features

- **Local folder inventory** - Listings are cached per account and folder in `<DATA_DIR>/inventory/`, with the highest *scanned* message tracked separately from the highest stored file so a folder whose recent messages carry no media still catches up. Revisiting a folder no longer walks its history: one bounded head request runs and the page is sliced locally, while pages past the cached range fetch older history lazily. `?refresh=1` rebuilds a folder on demand. Every mutation path (upload, delete, move, folder deletion) updates the inventory under the same per-folder lock, and an unresolved account ID disables the cache entirely rather than sharing one bucket.
- **Upload thumbnails** - Images are probed before upload and sent with a generated JPEG thumbnail (longest edge 320 px, quality 75, EXIF orientation applied), so a gallery can show a preview without fetching the original.
- **Upload media attributes** - Uploads carry their MIME type and, where the file can be read locally, image dimensions or MP4 duration and dimensions. Uploads remain `force_file` documents, so stored bytes are unchanged.
- **Unique photo names** - Telegram photos, which carry no name, now download as `Photo-<message id>.jpg` instead of every photo being called `Photo.jpg`.

### Performance

- Folder navigation reads new messages only, instead of re-walking history on every visit.
- Downloads resume from the bytes already on disk at chunk boundaries, so a retried transfer does not start over.

### Bug Fixes

- **Downloads are atomic and verified.** Bytes go to `<DATA_DIR>/transfers/partial/<account>/<folder>/<message>.part`, are checked against Telegram's declared size and flushed to disk, and only then published: a same-volume rename, or a copy into a staging file beside the destination followed by a rename. An interrupted download no longer leaves a truncated file that looks complete, and the destination is never removed before its replacement exists.
- **Bandwidth accounting is correct.** Photos report the size of their largest declared rendition instead of a hard-coded 1 MiB guess, and downloads count the bytes actually written rather than the declared total.
- **Interrupted downloads are resumable.** A network or write failure reports the partial file path and the next attempt continues from the last whole chunk. A size mismatch is different: the partial is discarded, because the bytes on disk are known to be wrong.
- **Upload throttling uses the real declared size** for the daily transfer budget, and downloads only reserve budget when Telegram declares a size.
- **Resume no longer corrupts files.** The partial is truncated and then seeked to the retained length; without that seek the next chunk overwrote the resumed bytes from offset zero.
- **Listing paging is cursor-correct.** `next_cursor` is now used: with the numeric offset alone, an upload between two page requests duplicated or skipped files.
- **Catch-up cannot skip messages.** Reading only the newest 200 messages and then advancing the high-water mark dropped everything in between; catch-up now reads until the previous mark, and rebuilds the folder when more than 2 000 messages arrived.
- **Listings keep their folder.** Cached items used to report a null folder, which sent downloads and deletes to Saved Messages.
- **Upload probing is bounded and off the async workers.** Image decoding runs on a blocking thread, refuses images above 80 M pixels before allocating, and only attempts formats this build can decode (JPEG and PNG).
- **Upload quota includes the thumbnail.** The extra upload is now counted and checked against the daily budget.
- **Video attributes require real metadata.** WebM, MKV and unreadable MP4 files stay plain documents instead of claiming to be streamable with zero duration.
- **Deletes verify the message first.** A message is only removed after confirming it exists in the folder that was named.

### Changed

- Branding is neutral: "Telegram Drive" replaces "Telegram Drive (Optimized for VPNs)" in the README, `CORE.md`, `AGENTS.md` and the sign-in screen, and all VPN wording is gone from the interface.
- The optional SOCKS5 proxy remains, with neutral labels ("Proxy (SOCKS5)", "Optional SOCKS5 proxy. Leave empty to connect directly."). It is a general networking setting, not a VPN feature, and removing it would break existing sessions that use it.
- Network-resilience wording now describes slow or unreliable networks instead of VPNs. Behaviour is unchanged.

### Research

- [PLAYBACK-RESEARCH.md](PLAYBACK-RESEARCH.md) - WebView codec support, chunk-aligned seeking, hardware acceleration and a comparison of playback engines.
- [INVENTORY-QUEUE-RESEARCH.md](INVENTORY-QUEUE-RESEARCH.md) - the inventory design implemented here, and the persistent transfer queue that is designed and deferred.
- [VPN-REMOVAL-AUDIT.md](VPN-REMOVAL-AUDIT.md) - every VPN-specific feature, setting and label, with the keep/remove decision.


## [1.3.0] - 2027-01-02

### Features

- **Real Telegram Thumbnails** - Gallery tiles now request Telegram's own thumbnail variant (largest declared size up to a 320 px box, at most 256 KiB) instead of downloading the original file, and use the inline stripped thumbnail when a message carries one. Media without a usable variant falls back to a file icon rather than transferring the original.
- **Account-Scoped Bounded Media Cache** - Previews and thumbnails are stored per authenticated account, folder and message inside `<DATA_DIR>/cache/`, written atomically, and evicted oldest-first beyond a 512 MiB budget.
- **Cursor-Based Listing** - Folder pages after the first continue from the previous page's message cursor, so deep scrolling no longer re-walks the whole history over the VPN. The legacy `offset` parameter still works.
- **Preview and Player Navigation** - Step to the previous or next file inside image previews and the media player with arrow keys or the new header buttons, including a position counter.
- **Shortcut Reference** - A keyboard shortcut dialog opens with `?` or the toolbar keyboard button and lists selection, navigation, and action shortcuts.
- **Transfer Queue Downloads** - Download, bulk download, and "download folder" actions now enqueue into the transfer tray instead of blocking on a modal request.

### Performance

- Cache size checks use a tracked byte total instead of walking the whole cache directory every 64 writes; the walk now runs only when the budget is actually exceeded.
- Temporary `.part` downloads are excluded from the cache total and can no longer be deleted by an eviction sweep while a transfer is running.

### Bug Fixes

- A folder page that fails midway no longer replaces the files already on screen. The gallery keeps what loaded, reports that loading stopped, and offers a reload.
- Moving a selection that spans several source folders no longer leaves the gallery showing files that were already moved successfully; groups that failed stay selected and are reported.
- Cached media is cleared on logout and by the settings cache action for both previews and thumbnails, so a second account on the same machine cannot read the previous account's files.
- Preview responses detect the MIME type from file contents, and PDF previews are inlined in browser builds as well as desktop builds.
- Streaming a photo without a declared byte size no longer computes an invalid range or Content-Length.
- Deleted and moved files disappear from the gallery immediately instead of reloading the entire folder.
- The selection action bar stays reachable on 1024–1279 px windows instead of disappearing below 1280 px.

### Security

- The REST server binds to loopback by default; `HOST` must be set explicitly to accept remote clients, and Docker sets it to `0.0.0.0` for containers.
- A request guard rejects cross-site browser requests to the local API while leaving same-origin pages and native clients unaffected (`ALLOW_CROSS_SITE=1` opts out).
- Cache paths are derived from sanitized account, peer, message, and variant identifiers and verified to stay inside the cache root.

### Research

- Added [MEDIA-CACHE-RESEARCH.md](MEDIA-CACHE-RESEARCH.md) covering Telegram thumbnail variants, cache identity and bounds, listing pagination, derived bandwidth estimates, and the remaining transport costs.
- [AI-SEARCH-RESEARCH.md](AI-SEARCH-RESEARCH.md) preconditions were updated: thumbnails and account-scoped caching are resolved, while model evaluation and runtime benchmarks remain open.


## [1.1.9] - 2027-01-01

- Native Tauri 2 Windows desktop window with automatic local backend lifecycle, native file selection, drag-and-drop and tray controls.
- Per-user NSIS installer, separate WebView2 user profile and unchanged Telegram data directory.
- GitHub Actions installation, WebView startup, loopback and shutdown checks passed. Real Telegram operations still require manual acceptance testing.


## [1.2.0] - 2027-01-02

### Features

- **Visual File Workspace Redesign** - Rebuilt the frontend using the dark charcoal and light design tokens in `Design.md`, with a collapsible/resizable three-pane workspace (navigation sidebar, central gallery, and contextual details inspector) and locally persisted workspace preferences.
- **Virtualized Gallery Layouts** - Redesigned Grid and List layouts and added virtualized Justified and Waterfall layouts with thumbnail size controls, aspect-ratio caching without fetching originals, and selection preservation across layout switches.
- **Redesigned Screens & Dialogs** - Updated authentication wizard, image/file preview modal, media player, PDF viewer styling, move modal, confirmation dialog, unified collapsible transfer tray, settings & proxy modal, empty/error/retry states, and context menu (removed non-functional Rename action; added Move to…).
- **Keyboard Navigation** - Added `Space` preview toggle, `ArrowLeft`/`ArrowRight`/`ArrowUp`/`ArrowDown` grid/list movement, `Ctrl+A` visible-scope selection, `Ctrl+F` search focus, and prioritized `Escape` closing.

### Bug Fixes

- Guarded drag-and-drop source and destination, filtered global results to verified Drive folders and Saved Messages, and rejected ambiguous source peers.
- Cancel queued transfers only; active server-side transfers finish and report their actual result.
- Thumbnail cache now has bounded bytes and dimensions, independent subscribers, cancellation and generation isolation on sign-out.
- Scoped keyboard shortcuts, added range selection and keyboard-resizable panels.
- **Composite File Identity & Source Targeting** - Keyed files and selection by `folder_id + id` instead of message ID alone so duplicate message IDs from different Telegram chats remain distinct, and grouped move/delete/download/preview operations by each file's true source folder.
- **Stale Global Search Protection** - Added sequence tracking to cancel out-of-order global search responses and clearly labeled the 50-result cross-chat search scope.
- **Thumbnail Caching & Concurrency** - Added an LRU in-memory thumbnail cache (128 entries, cleared on logout) with request deduplication, `AbortSignal` cancellation, and a concurrency limit of 4 fetches to reduce VPN traffic.
- **Responsive Panel Mounting** - Mounted only one sidebar and one inspector instance across desktop and compact breakpoints to eliminate duplicate DOM nodes and thumbnail requests.

---

## [1.1.7] - 2026-05-01

### Bug Fixes

- **Grid Selection** - Fixed a bug where clicking the selection circle on a file card bubbled the event and triggered single-file selection. Multi-selection via the circle is now natively supported without requiring modifier keys, specifically constrained to grid view.

---

## [1.1.6] - 2026-05-01

### Features

- **Support the Project** - Added a new "Donate" button and modal to the authentication screen with links to support the project via PayPal, Litecoin, and Bitcoin.

### Bug Fixes

- Added missing `@tauri-apps/plugin-shell` frontend dependency required to open external links natively.

---

## [1.1.5] - 2026-04-29

### Bug Fixes

- **Graceful Shutdown** - Fixed an issue where the application would ignore Ctrl+C (SIGINT) and window close events, requiring a forced kill to exit. The process now terminates cleanly by gracefully shutting down the detached Actix-web streaming server and signaling the grammers network runner to close all connections.

---

## [1.1.4] - 2026-04-27

### Bug Fixes

- **Cross-distro AppImage EGL compatibility** - Post-build patching step strips bundled Mesa EGL/GL libs from the AppImage that shadow host GPU drivers on distros like Arch Linux, causing EGL_BAD_ALLOC crashes. The new AppRun wrapper normalises locale to C.UTF-8 if not generated, silences AT-SPI accessibility bridge warnings, auto-detects EGL_PLATFORM from Wayland/X11 session, points GLVND to system ICD paths, preloads system libEGL.so.1, supports llvmpipe software rendering fallback, and orders LD_LIBRARY_PATH with system paths before bundled paths.
- Added `libfuse2` to Ubuntu CI dependencies for AppImage extraction.

---

## [1.1.3] - 2026-04-27

### Bug Fixes

- **Linux WebKit Renderer Fix** - Set WEBKIT_DISABLE_DMABUF_RENDERER before WebKitGTK initializes to resolve EGL_BAD_ALLOC crashes on Linux distros (particularly Arch Linux) where the AppImage's bundled Mesa conflicts with the host GPU driver stack. Only activates on Linux builds; completely inert on Windows and macOS.

---

## [1.1.2] - 2026-04-22

### Branding Updates
- Updated application name and title to "Telegram Drive for VPNs".
- Removed emojis from changelog and release notes.

---

## [1.1.1] - 2026-04-22

### CI/CD Fixes
- Restored working GitHub Actions workflows.
- Pinned exact versions for Tauri plugins to prevent drift.

---

## [1.1.0] - 2026-04-22

### New Features

- **Progressive File Loading** — Files now load in pages (50 first, then 200 at a time in the background) instead of all-at-once, dramatically improving responsiveness for VPN users with high-latency connections.
- **PDF Viewer** — Full in-app PDF viewer with page navigation, zoom (fit-width / fit-page / manual), rotation, thumbnail sidebar, keyboard shortcuts, and download fallback for corrupted files.
- **Paginated Backend API** — `cmd_get_files` now accepts `offset` and `limit` parameters and returns a `FilePage` struct with `has_more` / `next_offset` for cursor-based pagination.

### Security

- **Content Security Policy** — Replaced the permissive `csp: null` with a strict per-directive CSP (default-src, script-src, style-src, connect-src, img-src, worker-src, object-src, base-uri, form-action).

### Improvements

- **Centralized File Extensions** — Extracted all file-extension lists into `utils/fileExtensions.ts` with O(1) Set lookups, eliminating duplicated inline arrays across `FileTypeIcon`, `PreviewModal`, `ContextMenu`, and `FileCard`.
- **Smarter Refreshes** — File operations (delete, bulk delete, move, upload) now call the progressive-loader's `refetch()` instead of blowing away the React Query cache, avoiding full re-fetches.
- **Auth Branding** — Login screen title updated to "Telegram Drive for VPNs"; auth gradient changed to green tones.

### Cleanup

- Deleted stale `commands.rs.bak` and empty `commands/menu.rs`.
- Removed dead video-preview branch from `PreviewModal` (videos already handled by `MediaPlayer`).
- Deduplicated `FileTypeIcon` by deriving icon/color from the shared extension sets instead of a 40-line inline map.

---

## [1.0.4] - 2026-02-13

### Fixes

- Finally squashed the grid overlap bug for real. Cards were using CSS `aspect-[4/3]` to size themselves, but the virtualizer was computing row heights separately — at certain window widths these disagreed and rows would bleed into each other. Now both use the same explicit pixel height, so no more overlap regardless of how you resize the window.

### Cleanup

- Went through the whole codebase and ripped out every `console.log` / `console.error` we'd left in from debugging (16 of them). The one in `ErrorBoundary` stays since that's the whole point of an error boundary.
- Got rid of all `as any` casts on the frontend — everything's properly typed now.
- Ran Clippy and fixed all 7 warnings, including a couple of `collapsible_match` ones in `fs.rs` that needed manual refactoring.
- Dropped `clsx`, `tailwind-merge`, and `@tauri-apps/plugin-opener` from `package.json` — none of them were actually imported anywhere.
- General comment cleanup throughout.

---

## [1.0.3] - 2026-02-09

### Bug Fixes

- **Grid Spacing Fix** - Fixed cards overlapping in grid view
- **Dynamic Row Height** - Grid now properly calculates row height based on window size
- **Virtualizer Re-measurement** - Grid correctly updates when resizing window

---

## [1.0.2] - 2026-02-07

### Automated Release Pipeline

- **GitHub Actions Workflow** - Automatic builds triggered on version tags
- **Cross-Platform Builds** - Windows, Linux, macOS (Intel + ARM) built in parallel
- **Signed Updates** - All builds signed with Ed25519 for secure auto-updates
- **Automatic Publishing** - Releases published to GitHub automatically

---

## [1.0.1] - 2026-02-07

### Auto-Update System

- **Automatic Update Checks** - App checks for updates 5 seconds after startup
- **Update Banner** - Beautiful animated banner when new version available
- **One-Click Updates** - Download and install updates with progress indicator
- **Cross-Platform** - Windows, Mac, and Linux users get platform-specific updates

### 🔧 Technical

- Added Tauri updater plugin with Ed25519 signing
- Created `useUpdateCheck` hook for update lifecycle management
- Added `UpdateBanner` component with download progress

---

## [1.0.0] - 2026-02-06 🎉

### First Stable Release

Telegram Drive is now production-ready! This release focuses on performance, reliability, and user experience polish.

### ✨ New Features

- **Virtual Scrolling** - Smooth performance with folders containing 1000+ files
- **Inline Thumbnails** - Image files now display thumbnails directly in the file grid
- **Thumbnail Caching** - Thumbnails are cached locally for instant loading on revisit
- **API Setup Help Guide** - Step-by-step modal explaining how to get Telegram API credentials

### 🚀 Performance Improvements

- Grid and list views now only render visible items (virtualized)
- Responsive column layout adapts to window width
- Lazy loading of thumbnails to reduce initial load time

### 🎨 UI/UX Improvements

- Refined grid spacing (6px gaps between cards)
- Gradient overlay on thumbnail cards for text readability
- Improved light mode support across all components

### 🔧 Technical

- Added `@tanstack/react-virtual` for virtualization
- Separate thumbnail cache directory (`app_data_dir/thumbnails/`)
- FileTypeIcon now supports multiple sizes

---

## [0.6.0] - 2026-02-05

### Reliability Update

- Session persistence (window state, UI state, active folder)
- Network resilience with connection status indicator
- Queue persistence for uploads/downloads
- Light mode UI fixes

---

## [0.5.0] - 2026-02-04

### Drag & Drop Update

- Stable hybrid drag-drop system
- External drop blocker
- GitHub Actions workflow fixes

---

## [0.4.0] - 2026-02-01

### Media & Performance

- Audio/Video streaming player
- Global search filter
- Internal drag & drop between folders
