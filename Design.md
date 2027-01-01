---
version: beta
name: Telegram Drive — Visual File Workspace
colors:
  primary: "#3B82F6"
  primary-hover: "#2563EB"
  primary-button: "#1D4ED8"
  primary-soft: "rgba(59, 130, 246, 0.16)"
  secondary: "#8B5CF6"
  background-canvas: "#141416"
  surface-sidebar: "#1B1B1E"
  surface-inspector: "#1E1E22"
  surface-elevated: "#27272C"
  surface-hover: "#2F2F36"
  border-subtle: "#2C2C32"
  border-focus: "#3B82F6"
  text-primary: "#F4F4F6"
  text-secondary: "#A1A1AA"
  text-muted: "#92929C"
  accent-star: "#FBBF24"
  accent-success: "#10B981"
  accent-warning: "#F59E0B"
  accent-danger: "#EF4444"
typography:
  app-title:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "14px"
    fontWeight: "600"
    lineHeight: "1.3"
  section-header:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "11px"
    fontWeight: "600"
    lineHeight: "1.2"
    letterSpacing: "0.06em"
  body:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "14px"
    fontWeight: "400"
    lineHeight: "1.45"
  caption:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "11px"
    fontWeight: "400"
    lineHeight: "1.3"
  mono:
    fontFamily: "JetBrains Mono, Fira Code, ui-monospace, monospace"
    fontSize: "11px"
    fontWeight: "500"
    lineHeight: "1.3"
rounded:
  xs: "4px"
  sm: "6px"
  md: "8px"
  lg: "12px"
  full: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
motion:
  fast: "120ms cubic-bezier(0.2, 0, 0, 1)"
  standard: "180ms cubic-bezier(0.2, 0, 0, 1)"
  modal: "220ms cubic-bezier(0.16, 1, 0.3, 1)"
components:
  sidebar-nav:
    backgroundColor: "{colors.surface-sidebar}"
    textColor: "{colors.text-secondary}"
    borderColor: "{colors.border-subtle}"
    padding: "{spacing.sm}"
  asset-card:
    backgroundColor: "{colors.surface-elevated}"
    textColor: "{colors.text-primary}"
    rounded: "{rounded.md}"
    padding: "{spacing.xs}"
  filter-pill:
    backgroundColor: "{colors.surface-elevated}"
    textColor: "{colors.text-secondary}"
    rounded: "{rounded.sm}"
    padding: "4px 8px"
  button-primary:
    backgroundColor: "{colors.primary-button}"
    textColor: "#FFFFFF"
    rounded: "{rounded.sm}"
    padding: "6px 12px"
  inspector-panel:
    backgroundColor: "{colors.surface-inspector}"
    textColor: "{colors.text-primary}"
    borderColor: "{colors.border-subtle}"
    padding: "{spacing.md}"
---

# Telegram Drive — Visual File Workspace

> **Design status:** proposed frontend specification, checked against Eagle's public documentation and this repository's current implementation (2027-01-01). Eagle is a workflow and usability reference, not the product being reproduced. The tokens and dimensions above are original Telegram Drive design decisions, not measured or official Eagle design tokens.

## Contents

- [Design direction](#design-direction)
- [Eagle research and corrections](#eagle-research-and-corrections)
- [Current capabilities and scope](#current-capabilities-and-scope)
- [Visual system](#visual-system)
- [Workspace layout](#workspace-layout)
- [Screens and interaction states](#screens-and-interaction-states)
- [Keyboard and accessibility](#keyboard-and-accessibility)
- [Performance, data and integration](#performance-data-and-integration)
- [Implementation acceptance](#implementation-acceptance)
- [Sources](#sources)

## Design direction

Build a compact, desktop-first Telegram file manager optimized for browsing and organizing visual media, with an original charcoal interface, blue selection accents, Lucide icons, clear file metadata and an uncluttered workspace. The product remains Telegram Drive, not a design-inspiration library: it presents the user's Saved Messages and app-managed Telegram folders, along with uploads, downloads, media playback and account/network status.

Use the common productivity pattern of navigation, content and details, but differentiate Telegram Drive through its own visual hierarchy, typography, toolbar grouping, file cards, inspector organization, transfer tray and branded sign-in flow. Do not copy Eagle logos, screenshots, exact proprietary visual assets, or attempt pixel-for-pixel reproduction.

The existing React + TypeScript + Vite + Tailwind frontend and Rust/Axum/Actix backend remain the implementation basis. Tauri 2 wraps the same UI in a native Windows window. This document specifies the proposed redesign; it does not authorize backend changes or a new release.

## Eagle research and corrections

Eagle's official support documentation confirms the core browsing pattern: sidebar, toolbar, central asset list and inspector. The inspector varies with no selection, single selection and multiple selection. Its documented gallery layouts are Justified, Waterfall, Grid and List. Eagle also supports system collections, metadata, filtering and smart folders, but these are features of Eagle's own asset library rather than features automatically available in Telegram Drive.

| Original design claim | Research result | Telegram Drive decision |
|---|---|---|
| Three-pane workspace and search/filter toolbar | Verified by Eagle's interface guide [1], [2]. | Retain the general workflow with a distinct layout and original visual treatment. |
| Justified, Waterfall, Grid and List | All four are documented [3]. | Grid and List first; Justified and Waterfall are design extensions, not existing modes. |
| Spacebar Quick Look | Space can invoke Eagle's preview; OS Quick Look on Windows requires separate software [4]. | Use the existing in-app preview; Space is a proposed shortcut, not OS Quick Look. |
| Rating, tag, color, dimensions and other filters | Eagle supports advanced filters and metadata [2], [5], [6]. | Show only filters supported by actual Telegram metadata in the first redesign. |
| Boolean search and exclusion | Eagle documents keyword combinations, OR, exclusions and parenthesized expressions [2]. | Telegram search is not equivalent. Do not advertise this syntax unless implemented and tested. |
| Keyboard-first actions | Eagle has Windows-specific shortcuts such as Ctrl+Shift+F for filters [7]. | Retain Telegram Drive shortcuts; do not claim Eagle's shortcuts are already supported. |
| Rich inspector and live palettes | Eagle 4 documents configurable inspector sections, tagging and color palette improvements [5]. | Use real file details now; defer editable metadata/palette extraction. |
| Exact dark colors, sizes and motion timings | Not established as official Eagle values by the reviewed sources. | Treat these as our own design tokens, not evidence about Eagle. |
| Zero-latency preview and hover scrubbing | Eagle offers preview features [4], [6], but no such latency guarantee is established. | Cache-aware, user-triggered preview with loading states; no network-heavy autoplay. |

## Current capabilities and scope

The current backend returns file name, size, MIME type, extension, creation timestamp, icon type, message ID and folder ID; the presentation type currently omits some raw fields. It supports paginated folder browsing, folder scanning/creation/deletion, file upload/download/delete/move, global search, thumbnails, preview, streaming, bandwidth information and authentication. The current UI has grid/list virtualization, photo/video filtering, basic name/size/date sorting, selection, transfer queues, and light/dark themes.

| Capability | Status | Design requirement |
|---|---|---|
| Saved Messages and app-managed Telegram folders | Implemented; folder scans currently return flat entries | Use truthful folder navigation; do not fabricate nested folders. |
| Grid and List | Implemented | Preserve virtualization and selection behavior; restyle both. |
| Photos / Videos / All, name/size/date sort | Implemented | Keep near the toolbar; apply to loaded content without additional requests. |
| Justified and Waterfall gallery | Proposed frontend extension | Implement only with bounded thumbnail sizing, virtualization and reliable image ratios. |
| Inspector | Proposed frontend extension | Present existing metadata; require unavailable values to remain unknown, not invented. |
| File type, size and date filters | Proposed from available metadata | Can be client-side for loaded pages, explicitly labeled where incomplete. |
| Tags, ratings, favorites, notes, URL, color extraction, dimensions | Not supported by current metadata/API | Later feature design; no fake persistent controls. |
| Smart folders, nested folders, multiple-library switching, multi-folder membership, Trash or reversible delete | Not supported | Defer until storage semantics and backend/API contracts are designed. |
| Boolean search, AI search, plugin management, batch rename, annotations | Not supported | Not part of the first redesign. |
| Upload/download/move/delete, authentication and media playback | Implemented | Preserve working operations, paths, confirmations and error reporting. |

The primary phase is a real, usable frontend redesign, not an Eagle feature-parity project. Do not silently change the data model, add dependencies or claim new capabilities just because a mockup contains them.

## Visual system

### Color and contrast

- Default visual direction: dark charcoal canvas `#141416`, sidebar `#1B1B1E`, inspector `#1E1E22`, elevated controls `#27272C`, subtle dividers `#2C2C32`.
- Blue `#3B82F6` is for selection, focus indicators and small accents. Filled primary buttons use deeper blue `#1D4ED8` with white text for stronger legibility. Red is reserved for destructive actions; green for success, amber for warnings.
- Primary text `#F4F4F6`, secondary `#A1A1AA`; muted text is for nonessential or disabled information and must not make actionable text hard to read. Check actual foreground/background contrast, including hover and disabled states.
- Preserve the existing light/dark setting and system preference on first launch. Define light tokens for canvas `#F8F9FA`, surfaces `#FFFFFF`, border `#DDE1E6`, primary text `#18181B`, secondary `#52525B` and primary button `#1D4ED8`. True Black is optional later, not a current theme.
- Do not color-shift thumbnails or use bright white borders around photos. Use neutral preview backgrounds and a visible focus outline independent of color.

### Typography, spacing and density

- Inter when available locally; otherwise Segoe UI/native sans-serif. Do not require an external font download at startup.
- Body and filename labels: 13–14 px; key controls 14 px. Metadata and compact captions: 11–12 px, with sufficiently contrasting text. Monospace only for technical values, shortcuts and file metadata where it improves scanning.
- Use the token scale above: 4/8/12/16/24 px spacing, 6–8 px controls and cards, 12 px larger overlays. Use a consistent 16–20 px Lucide icon size with a minimum 32 px hit area.
- Single-line filename ellipsis with full name available in the inspector or tooltip. Keep asset size and file type aligned. Avoid gratuitous uppercase headings, ornamental badges or duplicate labels.

### Depth and motion

- Flat panel separators, subtle hover fills, clear blue selection rings; avoid permanent heavy shadows. Context menus and modals use elevated surfaces and restrained shadows.
- 120–220 ms transitions are proposed timings for UI chrome only, not download or preview latency guarantees. Honor reduced-motion preferences. Avoid animating every virtualized item.
- Asset cards keep complete thumbnails visible in fit mode. Provide a consistent fallback icon for unknown/non-image files; never stretch media. Reserve fill/crop for explicit user choice.

## Workspace layout

### Navigation rail

- Width: approximately 224 px, resizable (suggested 180–300 px). At compact sizes, collapse the rail into an icon strip or accessible drawer.
- Own Telegram Drive name and connection badge; **Saved Messages** at the top, followed by flat **Folders** with create and refresh actions. Use actual folder names.
- An optional local recent-view section may be designed later. Do not show All Items across every folder, Smart Folders, Untagged, Trash, nested hierarchy or library switcher as working functionality until supporting data and storage semantics exist.
- Bottom area: transfer activity/network information, theme switch and account/logout. Keep logout separate from ordinary file actions.

### Central workspace

- Content header: current location, search and upload. Keep the existing upload button easy to reach in all folder states.
- Compact view toolbar: All / Photos / Videos, sort with direction, Grid/List switch; visible active filter state. A density or thumbnail-size control is a proposed local UI setting.
- Grid: responsive uniform card boundaries with thumbnails contained by default; filename and secondary metadata below. Use the existing virtualized rendering, not a DOM item per asset.
- List: compact rows with thumbnail/icon, filename, size, type and added date where available; sort indicators and appropriate keyboard focus.
- Future layout options: **Justified** preserves proportions in aligned rows; **Waterfall** arranges variable-height thumbnails in columns, useful for tall screenshots. Neither should fetch full assets solely to determine aspect ratios. Keep controls hidden until the layouts work.
- Search panel distinguishes current-folder filtering from global search, shows progress/results/clear action and scope. Show a clear label for loaded or limited results; don't promise a complete library count when pagination is incomplete.
- The content area uses flexible width and one primary scroll container. Never shrink the gallery into a narrow strip with an empty dataset; placeholder, skeleton, results and errors occupy the same available pane.

### Details inspector

A proposed collapsible panel (approximately 280 px, 240–320 px range) with its own scroll region and a clear toggle. At narrow window widths, open details as a side drawer or overlay so the content area remains usable.

- **No selection:** show concise current-folder context and loaded count, or a short instruction to select an item; do not request any media.
- **One selection:** use cached thumbnail/placeholder, full filename, format, MIME type, size, created date and location where available. Show Preview, Download, Move and Delete using existing handlers. The selection's actual source folder determines the action target.
- **Multi-selection:** show selected count, total known size and supported bulk actions. Do not attempt to preview every selected item.
- Future metadata section can add dimensions, tags, rating, notes, source URL and dominant colors after implementing their source/persistence contracts. Omit all unimplemented actions from the live interface.

### Preview and transfers

- Full media preview is a separate temporary surface with a close action. Image, PDF, video/audio or unsupported-format download fallback should use the existing preview/player modules and metadata. Show a loading, failure and retry state while fetching.
- Use a transfer drawer or compact bottom tray for upload/download queue progress and errors; preserve current queue behavior and avoid obscuring the gallery. Never label queued or failed transfers as successful.
- Use existing native upload picker/drag-and-drop behavior where available; distinguish external file upload from internal move-to-folder. Confirm destructive folder or file deletion explicitly; current backend is not a recoverable Trash system.
- A selection action bar may group supported Download, Move and Delete actions; keep it stable and avoid an overlay that blocks content. Batch tagging/rating/rename remain deferred.

## Screens and interaction states

| Screen or state | Required content and behavior |
|---|---|
| Startup / reconnecting | Restore the existing valid local Telegram session automatically; communicate connection/loading and retry without forcing sign-in unnecessarily. |
| Authentication | Preserve API credentials/help, phone/code/password steps, proxy setup and errors. Original Telegram Drive branding, dark/light support. Never include real credentials in examples. |
| Dashboard | Navigation, searchable content, selection/details, uploads/downloads, network status; keyboard and pointer operation. |
| Folder or search empty | Distinguish genuinely empty folder, no matches, loading, disconnected and permission error. Offer upload, clear filter or retry as appropriate. |
| Folder creation / move | Use current API semantics; validate inputs and target folder; show pending and error states. |
| Destructive confirmation | Clear selected file(s)/folder and action consequence; cancel is safe default. No fake Undo or Trash. |
| Preview | Images, PDF and supported video/audio through real endpoints; no fake thumbnails or file contents. |
| Settings / account | Existing connection, proxy, theme, cache cleaning and logout behavior; clear separation of local caches and Telegram-stored files. |

## Keyboard and accessibility

| Shortcut | Current / proposed behavior |
|---|---|
| Ctrl+A | Existing select-all behavior; ensure it selects the visible/filter scope, never hidden unexpected files. |
| Ctrl+F | Existing focus search. |
| Enter | Existing open/preview; use correct media routing. |
| Up/Down | Existing selection movement; extend to Left/Right for Grid only when implemented. |
| Escape | Clear selection/close overlay; prioritize the active modal and restore focus. |
| Delete | Existing deletion handler; preserve or strengthen confirmation, never destructive while typing. |
| Space | Proposed in-app preview toggle when an item has focus; not OS Quick Look. |
| Ctrl+Shift+F | Proposed focus/toggle filters if implemented; do not display a shortcut badge prematurely. |
| Ctrl+K | Optional future command palette, not required for first redesign. |

Use Windows shortcut notation first; no Mac-only glyphs in the primary experience. Respect text input focus, provide visible focus states, accessible names for icon buttons and dialogs, selection semantics, keyboard navigation and non-color error cues. At 100% and 125–150% scaling, long names and controls must remain usable. Do not intercept normal browser or OS shortcuts unless the app intentionally handles them.

## Performance, data and integration

- Continue progressive pagination, TanStack Virtual rendering, memoized card components, existing thumbnail cache, lazy PDF viewer and network/backoff logic. Avoid per-card full file fetches, hover video streaming, eager dominant-color analysis or unbounded gallery rendering on slow connections.
- Asset identity must include both the source folder/peer and message ID: message IDs alone are not unique across Telegram conversations. Audit global search before connecting inspector or bulk actions: the existing backend calls Telegram global document search with a 50-result limit, and the frontend transforms results and sometimes passes the active folder to actions. Do not label this as a complete, app-folder-only asset index or permit mutation of ambiguous results. Constrain the scope or resolve the exact source before offering delete/move/download on global results.
- Telegram folders correspond to channels, and move forwards then removes the original message. It is not non-destructive virtual membership. No local data migration, new permanent metadata or automatic changes to Telegram messages are part of a visual redesign.
- Preserve `DATA_DIR`, Telegram session storage and existing user preferences; do not overwrite or ship them in frontend assets. Keep local-only backend access controls and existing `api.ts` client header, Tauri resource paths and native picker.
- Inspector can reuse raw metadata returned by the API; preserving existing compatibility may require translating or retaining those fields in the frontend type. Do not fabricate dimensions, file creation dates different from Telegram timestamps, total item counts or palette values.
- Use local mock fixtures only in a clearly labeled test/demo context. No mock success states in a real account. Validate real operations manually in a dedicated test account; never use personal data in CI.

## Implementation acceptance

1. Start with the original dark and light design tokens and redesign existing components; keep repository API contracts and native desktop shell intact.
2. Verify 1150×720 desktop, 800×540 minimum window, 1366×768 and common Windows scaling. Navigation and inspector must not crowd content; collapsed panes remain accessible.
3. Check empty, loading, offline, failure, large-folder, single/multiple selection, search and transfer states. Ensure keyboard focus, labels, contrast and available actions.
4. Retain photo/video filter, Grid/List, file selection, sorting, upload, download, move, deletion confirmation, folder management, previews, network/proxy and logout. Confirm correct source context before performing mutations.
5. Run `pnpm build` and `cargo test --locked`; verify native Windows package with existing GitHub Actions. Test actual keyboard, Telegram authentication, file transfer and playback before claiming interactive parity.
6. Do not implement later Eagle-inspired metadata features without separate functional design and explicit approval. No public release until requested.

## Sources

Official Eagle product and support documentation, consulted 2027-01-01:

1. [Eagle user interface](https://en.eagle.cool/support/article/eagles-user-interface) — main workspace regions and selection-dependent inspector.
2. [Interface 2: Toolbar](https://en.eagle.cool/support/article/interface-toolbar) — display, search syntax, sorting and filters.
3. [Changing Layouts](https://en.eagle.cool/support/article/changing-layouts) — four layout modes and trade-offs.
4. [Adjust Spacebar Default Behavior](https://en.eagle.cool/support/article/adjust-spacebar-default-behavior) — preview vs OS Quick Look.
5. [Meet Eagle 4](https://en.eagle.cool/blog/post/eagle4) — inspector/filter changes and design evolution.
6. [Eagle product website](https://en.eagle.cool/) — asset collection, organization, search and preview features.
7. [Eagle Keyboard shortcuts](https://kr.eagle.cool/support/article/keyboard-shortcuts) — Windows keyboard reference.
8. [Exclude tags from tag filter](https://en.eagle.cool/support/article/how-to-exclude-tags-from-tag-filter) — inclusion/exclusion filter behavior.
9. [Folders or tags](https://en.eagle.cool/blog/post/folders-or-tags) — difference between folder membership, tags and smart collections.

Repository evidence: [API client](app/src/services/api.ts), [frontend types](app/src/types.ts), [backend models](app/src-tauri/src/models.rs), [file commands](app/src-tauri/src/commands/fs.rs), [Dashboard](app/src/components/Dashboard.tsx), [FileExplorer](app/src/components/dashboard/FileExplorer.tsx), [keyboard shortcuts](app/src/hooks/useKeyboardShortcuts.ts), [ThemeContext](app/src/context/ThemeContext.tsx) and [native desktop](desktop/README.md).
