---
version: alpha
name: Eagle-Inspired Visual Asset Workspace
colors:
  primary: "#3B82F6"
  primary-hover: "#2563EB"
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
  text-muted: "#71717A"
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
    fontSize: "13px"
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
    backgroundColor: "{colors.primary}"
    textColor: "#FFFFFF"
    rounded: "{rounded.sm}"
    padding: "6px 12px"
  inspector-panel:
    backgroundColor: "{colors.surface-inspector}"
    textColor: "{colors.text-primary}"
    borderColor: "{colors.border-subtle}"
    padding: "{spacing.md}"
---

## Overview
A high-density, keyboard-first desktop visual asset and UI/UX inspiration manager modeled after **Eagle**. The interface prioritizes visual content over chrome by pairing a neutral dark workspace with a three-pane layout: hierarchical navigation on the left, a multi-layout visual canvas in the center, and rich metadata inspection on the right. Every interaction is designed for zero-friction capture, instant multi-facet filtering, and rapid keyboard navigation.

## Colors
- **Neutral Dark Canvas Philosophy:** The primary workspace uses a low-glare dark charcoal (`#141416`) so colorful UI screenshots, gradients, and illustrations remain color-accurate without optical distortion.
- **Layered Surfaces:** Sidebars (`#1B1B1E`), inspector panels (`#1E1E22`), and interactive cards (`#27272C`) rely on subtle 4–6% luminance steps and 1px hairline borders (`#2C2C32`) rather than heavy drop shadows.
- **Color-Coded Organization:** Folders and tags support user-assigned color accents (12-swatch palette) so designers can scan nested taxonomies peripherally.
- **Theme Variants:** Default to Dark Gray (`#141416`), with optional True Black (`#09090B`) for OLED screens and Neutral Light (`#F8F9FA`) for daylight environments.

## Typography
- **UI Font Stack:** `Inter` or native system sans-serif (`-apple-system`, `Segoe UI`) keeps labels crisp at small sizes (`11px–13px`).
- **Monospace Metadata:** `JetBrains Mono` is used for pixel dimensions (`1440×900`), hex color codes (`#3B82F6`), file sizes (`1.4 MB`), and keyboard shortcut badges (`⌘F`, `Space`).
- **Truncation & Density:** Asset titles truncate cleanly to a single line with middle or end ellipsis so long filenames never break thumbnail alignment.

## Layout
### Three-Pane Workspace Architecture
1. **Left Navigation Pane (`220px–260px`, resizable & collapsible):**
   - **Library Switcher:** Top dropdown to switch libraries or open quick-import actions.
   - **System Views:** All Items, Uncategorized, Untagged, Random, Trash.
   - **Smart Folders:** Dynamic rule-based collections (e.g., `Format = SVG`, `Tag contains Dark Mode`) marked with a gear/lightning icon.
   - **Folder Tree:** Nested folders with custom icons, color badges, and live item counts right-aligned in muted text.
2. **Center Canvas (`1fr` flexible width):**
   - **Top Toolbar (`44px` height):** Back/Forward history arrows, breadcrumb path, layout switcher, thumbnail zoom slider (`120px–480px`), Funnel filter toggle, and instant search bar.
   - **Collapsible Multi-Facet Filter Bar (`40px` height):** Appears directly beneath the toolbar when toggled, offering instant dropdown chips for Color, Tags, Shape/Aspect Ratio, Rating (1–5 stars), File Type, Dimensions, Date Added, and Notes.
   - **Adaptive Gallery Viewport:** Supports four distinct view modes:
     - **Justified Layout:** Preserves original aspect ratios in clean horizontal rows without cropping—ideal for mixed UI screenshots.
     - **Waterfall (Masonry) Layout:** Multi-column vertical flow built for full-page web captures and tall mobile screens.
     - **Grid Layout:** Uniform `1:1` or `4:3` bounding boxes for fast batch selection and icon/component scanning.
     - **List Layout:** Compact tabular rows displaying thumbnail, filename, dimensions, format, tags, and date modified.
3. **Right Inspector Pane (`260px–300px`, resizable & collapsible):**
   - **Live Preview & Palette:** Crisp thumbnail preview paired with an auto-extracted 5–8 swatch dominant color bar (clicking any swatch copies its hex code or filters by similar color).
   - **Metadata Fields:** Editable title, clickable tag pills (`+ Add Tag`), folder assignment chips, source URL link, and multiline notes/annotations.
   - **Technical Specs:** Key-value grid showing dimensions, file size, format badge, and creation/import timestamps.

## Elevation & Depth
- **Flat Structural Separation:** Panes sit side-by-side on the same plane separated by `1px solid #2C2C32` dividers.
- **Hover & Selection States:**
  - Unselected cards have no border.
  - Hovering reveals a subtle `1px` border (`#3F3F46`) and quick-action overlay pills (star rating, quick tag).
  - Active selection applies a crisp `2px` primary ring (`#3B82F6`) and a soft tinted backdrop (`rgba(59, 130, 246, 0.16)`).
- **Floating Overlays:** Popovers (tag picker, color wheel filter, context menus) use `#27272C` with a `1px` `#3F3F46` border and soft ambient shadow (`0 12px 32px rgba(0, 0, 0, 0.45)`).

## Shapes
- **Cards & Thumbnails:** `8px` (`--rounded-md`) outer container radius; inner media uses `6px` (`--rounded-sm`) or sharp edges when inspecting full-bleed UI screenshots so corner pixels are never clipped.
- **Filter Chips & Tag Pills:** `6px` (`--rounded-sm`) for filter triggers and `9999px` (`--rounded-full`) for removable active filter badges.
- **Inputs & Search:** `6px` (`--rounded-sm`) with `28px–32px` compact desktop control height.

## Motion & Micro-interaction
- **Zero-Latency Preview (`Spacebar` Quick Look):** Pressing `Space` opens an edge-to-edge lightbox overlay in `180ms` with smooth zoom (`100%` to `400%`), pan, grayscale toggle (to check visual hierarchy/contrast), and left/right arrow stepping.
- **Hover Scrubbing:** Hovering across video/GIF cards scrubs playback smoothly without opening a modal; hovering over multi-page items or long screenshots enables smooth scroll preview.
- **Live Layout Morphing:** Dragging the zoom slider smoothly recalculates column counts and card dimensions in real time without jarring layout jumps.

## Voice & Content Strategy
- **Terse, Action-Oriented Labels:** Use concise nouns and verbs (`Uncategorized`, `Smart Folder`, `Batch Rename`, `Copy Hex`).
- **Keyboard-First Discoverability:** Display subtle shortcut hints inside tooltips and command menus (e.g., `Quick Tag (T)`, `Filter (⌘F)`, `Grayscale (G)`).
- **Empty States:** Provide actionable prompts when a folder or search returns zero results (e.g., *"No assets match these filters"* with a one-click **Clear Filters** button).

## Components
- **Color Spectrum Filter:** Interactive hue/saturation swatch grid + hex input that matches assets within an adjustable color-similarity threshold.
- **Aspect Ratio / Shape Selector:** Visual icon toggles for Landscape, Portrait, Square, Panoramic, and Tall Web Page captures.
- **Boolean Query Search Input:** Supports keyword search alongside `OR` operators, parentheses, URL domain matching, and tag exclusions (`-tag`).
- **Batch Action Floating Dock:** Appears at the bottom center when `2+` items are selected, offering one-click Batch Tag, Move to Folder, Rate, Export, and Delete.
- **Command Palette (`⌘K` / `Ctrl+K`):** Fuzzy-searchable modal to jump to any folder, toggle panels, switch layouts, or trigger plugins.

## Do's and Don'ts
- **Do** preserve uncropped aspect ratios in Justified and Waterfall views so designers can inspect full UI layouts accurately.
- **Do** support virtual categorization (one asset living in multiple folders without duplicating files on disk).
- **Do** keep keyboard shortcuts single-key or two-key chords (`1–5` for star ratings, `T` for tags, `F` for folders, `Space` for preview).
- **Don't** crop UI screenshots into fixed squares by default, as this hides navigation bars and footers.
- **Don't** bury search or tag filters inside nested modals; keep them one click away in the top toolbar.
- **Don't** rely on bright white backgrounds around media previews, which skew color perception.
