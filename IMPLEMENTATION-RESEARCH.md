# Telegram Drive — Frontend Redesign Implementation Research

**Date:** 2027-01-01  
**Status:** Research and recommended implementation plan, not implemented or benchmarked.  
**Visual specification:** [Design.md](Design.md)  
**Scope:** Eagle-inspired visual file browsing with an original interface, retaining the existing local React/Rust/Tauri application and user data.

## Contents

- [Recommendation](#recommendation)
- [Existing implementation audit](#existing-implementation-audit)
- [Technology comparison](#technology-comparison)
- [Architecture and gallery layouts](#architecture-and-gallery-layouts)
- [Data correctness and VPN performance](#data-correctness-and-vpn-performance)
- [Implementation sequence](#implementation-sequence)
- [Verification and release gates](#verification-and-release-gates)
- [Sources](#sources)

## Recommendation

Refactor the existing React frontend rather than replace it. Keep React 19, TypeScript, Vite 7, Tailwind CSS 4, Lucide, TanStack Query and TanStack Virtual. Keep the existing preview, transfer and authentication components and the Tauri 2 shell. Use original visual tokens in Design.md. The headless Rust server, local API routes, streaming ports and data directory remain unchanged.

Start with a functional three-pane workspace, virtualized Grid/List views and read-only inspector. Implement Justified/Waterfall after aspect-ratio and virtualization experiments. Do not download full media merely to determine layout. Tags, smart folders and rich metadata require separate product/backend design.

## Existing implementation audit

| Area | Verified in repository | Implementation implication |
|---|---|---|
| Workspace | Dashboard coordinates navigation, selection, search and transfers; Sidebar, TopBar and FileExplorer are separate. | Refactor presentation in place, extract small view/controller components. |
| Gallery | FileExplorer already uses TanStack Virtual, memoized sorting/filtering and ResizeObserver. | Retain rather than rebuild the gallery from scratch. |
| Data | Raw API supplies name, size, extension, MIME type, timestamp, message and folder IDs; frontend type is narrower than runtime data. | Preserve and type the fields for inspector and operations; no new server contract for basic details. |
| Pagination | useProgressiveFiles requests 50 initially then sequential pages of 200 until complete. A generation counter ignores stale results but does not abort fetch. | Keep fast first page; evaluate demand-based next pages, capped prefetch and cancelling stale requests. |
| Thumbnails | FileCard fetches thumbnails when mounted, with component-local state and a stale-result guard. Remounts can issue new API requests even if backend disk cache hits. | Share deduplicated bounded thumbnail state across gallery modes; prioritize visible cards. |
| Search | Global search is capped at 50 document results; errors currently become an empty array. Selection is numeric ID only and several operations pass activeFolderId. | Fix result scope and identity before enabling actions on search results. Distinguish errors from empty results. |
| Keyboard | Existing global handler supports Ctrl+A/F, Delete, Escape, Enter and vertical arrows. | Scope to workspace/modal and visible sorted list; add horizontal and range navigation with explicit tests. |
| Data persistence | Tauri uses the same default %LOCALAPPDATA%/TelegramDrive/data directory as browser release. | Keep session and local data intact; only store UI preferences separately. |
| Testing | app/package.json currently exposes build/dev/preview; no frontend test runner listed. | Add repeatable mocked browser tests, then Windows native acceptance. |

Repository evidence: [Dashboard](app/src/components/Dashboard.tsx), [FileExplorer](app/src/components/dashboard/FileExplorer.tsx), [FileCard](app/src/components/dashboard/FileCard.tsx), [progressive loading](app/src/hooks/useProgressiveFiles.ts), [operations](app/src/hooks/useFileOperations.ts), [types](app/src/types.ts), [API](app/src/services/api.ts), [search and message handlers](app/src-tauri/src/commands/fs.rs), [shortcuts](app/src/hooks/useKeyboardShortcuts.ts), [desktop](desktop/README.md), [dependencies](app/package.json).

## Technology comparison

Alternatives were evaluated against existing code, mixed file types, low-bandwidth browsing and compatibility with the native WebView2/browser builds. No packages were installed and no comparative benchmark was run.

| Option | Strength | Limitation | Decision |
|---|---|---|---|
| Existing TanStack Virtual [1][2] | Headless layout, bounded DOM, existing integration. | Requires custom layout geometry and keyboard semantics. | **Keep** for all views. |
| CSS Grid/Flex + existing Tailwind | No new dependencies; full styling control. | Drag resizing and accessibility need implementation. | **Keep** for shell and styling. |
| react-resizable-panels [3] | Accessible separators, panel constraints and persistence support. MIT. | Extra dependency; test React 19 and locked version. | **Recommended conditional addition** if resize spike passes. |
| Flickr justified-layout [4] | MIT JavaScript geometry using ratios; separate from rendering. | Missing ratios require fallback; geometry alone does not virtualize. | **Preferred candidate** for justified rows, compare with a small pure TS calculator. |
| React Photo Album [5] | MIT React gallery supports rows and masonry. | Photo-oriented API expects width/height; existing mixed-file cards and virtualization need integration. | Reference/prototype only; avoid a parallel production gallery. |
| Immich justified-layout WASM [6] | Efficient layout geometry in Rust/WASM, public implementation. | Added binary/init and integration complexity; upstream timings not our measurements. | Defer unless JavaScript geometry measured too slow; verify license before adoption. |
| TanStack Query [7] | Already installed; request caching and cancellation support. | Requires passing signal and bounded cache policy. | Reuse for thumbnails and optionally folder data. |
| Playwright [8][9] | Browser-based workflow tests with mocked API and screenshot comparisons. | Browser tests do not prove native behavior. | Add dev-only test dependency. |

No framework migration, Electron migration, new database, MUI replacement, paid services, or full Eagle feature parity is required.

### Locked-version risk

The repo declares @tanstack/react-virtual ^3.13.18. Latest upstream documentation describes masonry lanes, but [upstream issue #1114](https://github.com/TanStack/virtual/issues/1114) reports lane assignment issues on 3.13.18 when estimated heights differ from measured heights. Verify the actual lockfile version and APIs before implementation; do not assume latest documentation applies. Prefer known aspect ratios/stable estimates, test column distribution, and upgrade only if needed with a regression test.

## Architecture and gallery layouts

### Presentation boundaries

Keep one source of truth for current folder, query results, selection, view mode and operation callbacks. Suggested UI modules (names illustrative, not pre-existing): WorkspaceShell, WorkspaceToolbar, GalleryViewport, GridView, ListView, JustifiedView, WaterfallView, DetailsInspector and ThumbnailProvider. All requests flow through services/api.ts. UI preferences (theme, layout, zoom and panel sizes) are validated local preferences, not account credentials.

Sidebar: existing folders/Saved Messages and connectivity; collapse cleanly for narrower windows. Center: toolbar, filter/sort controls, gallery, selection count with loading scope. Inspector: no selection = current location summary; single selection = truthful file metadata and supported actions; multiple = count/total bytes where known. Reuse preview and transfer queues. Modal focus returns to originating control.

### Layout algorithms

- **Grid:** existing virtual rows; uniform tiles with contained thumbnail; adjust columns based on available central width and zoom. Keep stable keys. Tile aspect ratio is a presentation choice, not metadata.
- **List:** fixed row virtualizer, filename, extension/type, size/date; only load thumbnail where needed. Maintain sorting and selection across view changes.
- **Justified:** group files in original sorted order into rows using known width/height ratios, spacing and target height; clamp row heights and render incomplete last row naturally. Virtualize groups of rows using their calculated heights. Fixed-ratio file-icon placeholders work for non-images or unknown ratios.
- **Waterfall:** calculate stable heights for a fixed column width; assign items to shortest lane, virtualize with TanStack lanes or explicit geometry depending on version spike. Keep reading/keyboard order consistent with data and avoid layout flicker.

For image ratios, read natural dimensions only from already loaded thumbnails, cache ratios by file identity in memory; it is thumbnail ratio (not guaranteed original dimensions). Unknown ratios use stable fallback. Never prefetch originals to calculate ratios, and never display placeholder values as original image dimensions. Recompute with a debounced panel resize, preserve visible scroll anchor; constrain when new ratios can alter rows/lanes. Handle portrait, landscape, tiny, corrupt and non-image files. Investigate extracting true dimensions from Telegram metadata only as separate optional backend work if later justified.

### Keyboard accessibility

Use standard WAI-ARIA grid and splitter guidance [10][11] as a reference; only assign grid roles if matching row/cell/focus semantics are implemented. One roving tab stop in large grids; support directional movement, Ctrl+A for visible/loaded filtered files, Shift range selection in displayed sort order and context menu keyboard access. Escape closes topmost modal first, Space previews only when gallery has focus, avoid hijacking typing or media playback controls. Destructive actions require confirmation. Retain focus under virtualization by scrolling target into view before focusing. Respect reduced motion and test contrast in both themes.

## Data correctness and VPN performance

### P0: identity and destructive actions

Do not infer a search result's source from selected navigation folder. Introduce a typed record with a source reference and stable composite key; within app-managed folders use the resolved folder/peer reference plus message ID. Saved Messages uses the correct null folder route; unknown or unverified peers are not silently normalized to null. The Rust search currently maps user/chat/channel IDs into a single folder_id number; that alone does not establish that every global result is a resolvable app-managed folder. Restrict actionable results to confirmed supported sources; for ambiguous or external sources show a clear limited state or exclude them from Drive-scoped results. Verify peer resolution and Saved Messages mapping using mocked/test data, not personal messages.

Pass resolved source into preview, thumbnail, download, move and delete; group bulk operations by source, or disable mixed-source actions until safe. Never call delete/move on an ambiguous record. Tests must include identical message IDs from two folders, search while another folder is active, stale search after folder change, and unavailable sources. Preserve existing API contract; any needed peer typing/scope change in server belongs to a separate approved backend task. Show the 50-result document-search cap and partial-loaded scopes honestly. Search failure must have error/retry UI separate from no matches.

### Request and thumbnail lifecycle

- Add optional AbortSignal to read-only calls in the centralized service. Abort on folder/query change and ignore obsolete responses; do not assume abort stops a Rust/Telegram task already started.
- Keep thumbnail requests shared by source/file key, de-duplicate inflight requests, cache successful values, cap entries/bytes and evict offscreen data. Clear account-specific cache on logout/session change. Do not persist thumbnail data in WebView localStorage; retain existing backend disk cache unchanged.
- Initial proposal: 3–4 concurrent thumbnail requests, viewport plus small overscan, bounded in-memory cache (prototype 128 entries / ~32 MiB budget); tune with measurements of actual data URL sizes and decoded memory. Make failures retryable without aggressive loops. Avoid autoplay, full-file prefetch and per-card bandwidth polling.
- Keep first 50-file fetch; consider requesting subsequent pages near viewport end rather than automatically scanning an entire huge folder. Retain a full-load option if needed, label totals and loaded-only filters/sorting/selection. No pagination semantics changes without regression tests.
- Debounce remote search, preserve stale-response guard, prevent obsolete result actions. Local filters and layout changes should cause no extra listing requests; thumbnails may load as newly visible.
- Keep the existing low-bandwidth retry/flood-wait logic, download/streaming endpoints and local server boundary. Do not move Telegram access to a remote service.

## Implementation sequence

1. **Baseline and safety:** record current workflows, build/test results, package size, baseline mock benchmark and screenshots. Use synthetic fixtures or mock API. Resolve file identity and safe search actions first.
2. **Foundation:** translate Design.md tokens into theme variables; shared shell, resizable/collapsible panes, accessible controls, theme and layout preferences. Preserve browser and native server routes.
3. **Core workspace:** restyle virtual Grid/List, toolbar, selection, inspector, navigation; use single displayed sorting/filtering pipeline, cache-aware thumbnails; exercise loading, errors and empty states.
4. **Gallery extension:** prototype justified and waterfall algorithms on synthetic mixed ratios; choose measured best candidate. Ship only if stable, scrollable and keyboard-operable; otherwise keep modes out of UI until ready.
5. **Remaining screens:** adapt login/2FA/setup, settings, all confirmations, context menus, preview, network status and transfer tray without modifying session behavior.
6. **Regression and packaging:** browser E2E, build/Rust tests, native CI artifact and local Windows acceptance. Review changes and only publish after approval.

All work should use pnpm and the existing Cargo lockfiles. Keep source separate from personal data, test credentials and generated assets. Each phase should be reviewable and revertible.

## Verification and release gates

### Test design

Use Playwright with mocked /api routes [8] so CI never needs real Telegram credentials. Use fixture media generated specifically for tests, mock slow/error/cancelled responses, and test authentication state transitions without contacting Telegram. Screenshot comparisons [9] should use a consistent CI environment; include narrow/wide layout and theme combinations. Use Tauri WebDriver or WebView2 CDP in isolated testing [12][13] for native UI smoke tests with debugging disabled in distribution.

| Case | Acceptance criteria |
|---|---|
| Existing workflows | Login/2FA, session restoration, folder navigation/create/delete, upload/download, move/delete, search, settings, media/PDF preview and playback retain behavior; no accidental action. |
| Gallery | Grid/List preserved. New modes pass mixed file, extreme ratio, 0/1/10k fixtures; resize/zoom/sort/filter preserve identity, no clipping or overlapping. |
| Network | Slow, offline, reconnect and errors are distinct; no repeated thumbnail fetch for same cached key; concurrency stays bounded; folder switch ignores stale responses. |
| Selection | Range/select-all follow visible sorted loaded results; duplicate message IDs do not collide; destructive calls never use an unrelated folder. |
| Native | Launch/close/tray, file picker/drop, playback, installer upgrade and existing session are tested in Windows on a dedicated test profile; never reset the real account. |
| Accessibility | Keyboard-only navigation, focus restoration, theme contrast, reduced motion, no hidden controls required to finish a workflow. |

### Proposed performance benchmark (not measured yet)

Use 1k and 10k synthetic mixed files, common 1366×768 resolution and a large window; same fixtures/routes before and after. Test on the user's Intel i5-4310U/12 GB/integrated graphics machine when available. Record first usable gallery time, p95 scroll-frame time, long tasks, rendered node count, thumbnail request count/bytes, memory before/after repeated navigation, bundle size and native startup. Proposed targets: DOM bounded by viewport + overscan, p95 scrolling frame under 33 ms (~30 fps), no unbounded memory/request growth, no material first-render/startup regression versus baseline. Report measurements, device, test setup, and deviations; targets are not guarantees.

### Release gate

Run `pnpm install --frozen-lockfile` and `pnpm build` in app; run `cargo test --locked` in app/src-tauri; execute existing GitHub Actions and frontend E2E. Validate native installer artifact and WebView2 workflows on Windows. Do not use live session files in GitHub Actions. No new release or tag until local acceptance and explicit approval.

## Sources

Official documentation and public upstream repositories consulted for architecture; no source code copied into this project in this research.

1. [TanStack Virtual introduction](https://tanstack.com/virtual/latest/docs/introduction)
2. [TanStack Virtual API](https://tanstack.com/virtual/latest/docs/api/virtualizer)
3. [react-resizable-panels repository and license](https://github.com/bvaughn/react-resizable-panels)
4. [Flickr justified-layout](https://github.com/flickr/justified-layout)
5. [React Photo Album repository](https://github.com/igordanchenko/react-photo-album) and [documentation](https://react-photo-album.com/documentation)
6. [Immich justified-layout WASM](https://github.com/immich-app/justified-layout)
7. [TanStack Query cancellation](https://tanstack.com/query/latest/docs/framework/react/guides/query-cancellation) and [defaults](https://tanstack.com/query/latest/docs/framework/react/guides/important-defaults)
8. [Playwright API mocking](https://playwright.dev/docs/mock)
9. [Playwright visual comparisons](https://playwright.dev/docs/test-snapshots)
10. [WAI-ARIA grid pattern](https://www.w3.org/WAI/ARIA/apg/patterns/grid/)
11. [WAI-ARIA splitter pattern](https://www.w3.org/WAI/ARIA/apg/patterns/windowsplitter/)
12. [Tauri testing documentation](https://v2.tauri.app/develop/tests/)
13. [Playwright WebView2](https://playwright.dev/docs/webview2)
14. [Eagle UI](https://en.eagle.cool/support/article/eagles-user-interface) and [gallery layouts](https://en.eagle.cool/support/article/changing-layouts) — workflow reference only.
