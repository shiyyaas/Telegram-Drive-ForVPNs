# Media cache, true thumbnail acquisition, and listing pagination

This study resolves the two prerequisites named in [AI-SEARCH-RESEARCH.md](AI-SEARCH-RESEARCH.md): real Telegram thumbnail retrieval and account-scoped disk caching. It also covers the folder listing path those caches depend on, because a cache that is filled by a paginated walk is only as correct as the pagination.

Status: implemented in v1.3.0. Verified findings, derived estimates, and open limitations are labelled separately.

## Contents

- [1. Question](#1-question)
- [2. What the code did before this change](#2-what-the-code-did-before-this-change)
- [3. Telegram thumbnail model](#3-telegram-thumbnail-model)
- [4. Alternatives considered](#4-alternatives-considered)
- [5. Implemented design](#5-implemented-design)
- [6. Listing pagination](#6-listing-pagination)
- [7. Verification and measurements](#7-verification-and-measurements)
- [8. Limitations and next steps](#8-limitations-and-next-steps)
- [9. Sources](#9-sources)

## 1. Question

1. Can the client fetch a small Telegram thumbnail variant instead of the whole file, using the pinned Grammers revision without upgrading?
2. What cache identity prevents a message ID from resolving to another chat's or account's media, and keeps disk usage bounded?
3. How should folder listing continue so later pages do not re-walk all previously returned messages?
4. What remains before local AI indexing can be evaluated?

## 2. What the code did before this change

Verified by reading the backend before implementing:

| Behaviour | Location | Consequence |
|---|---|---|
| Thumbnail endpoint downloaded `msg.media()` | `commands/preview.rs` | A gallery of 200 photos transferred 200 originals. On a metered VPN this is the dominant cost. |
| Cache file named `<message_id>.jpg` | `commands/preview.rs` | Two chats can hold the same numeric message ID, so a cached file could be served for the wrong file. Directory scans matched by prefix. |
| `clean_cache` deleted previews only | `commands/preview.rs` | Thumbnail files accumulated without a bound. |
| Logout left cached media on disk | `commands/auth.rs` | Another account signing in on the same machine could read the previous account's thumbnails. |
| Listing used `offset` | `commands/fs.rs` | Page *k* re-walked `k × page_size` history entries, so deep scrolling multiplied request count and latency. |
| Range parsing assumed a declared size | `server.rs` | Photos report size `0`; `end - start + 1` could underflow for zero-length media. |

## 3. Telegram thumbnail model

Verified from the Telegram API documentation and the pinned client source:

- Media objects declare thumbnails as `Vector<PhotoSize>` (`document.thumbs`, `photo.sizes`) [1].
- `photoSize` carries `w`, `h`, and a declared byte `size` [1].
- `photoCachedSize` and `photoStrippedSize` carry inline bytes, so they cost no extra request [1].
- `photoSizeProgressive` carries cumulative byte sizes per step [1].
- Server-side variants are bounded by a box: `s` 100×100, `m` 320×320, `x` 800×800, `y` 1280×1280, `w` 2560×2560; cropped variants `a`–`d` are 160–1280 px squares [1].
- Stripped thumbnails (`i`) are deliberately tiny previews meant to be shown while the real size downloads [1].
- `photoPathSize` (`j`) is a vector outline for stickers, not a raster image [1].

The pinned Grammers revision (`d07f96f`, crate 0.8.1) already exposes everything needed [2]:

| API | Use |
|---|---|
| `Media::thumbs() -> Vec<PhotoSize>` | Enumerates declared variants for photo, document, and sticker media. |
| `PhotoSize::size() -> usize` | Declared byte size; `0` for empty, includes inline bytes for cached/stripped. |
| `PhotoSize::to_data()` | Inline bytes for cached/stripped variants. |
| `PhotoSize::to_raw_input_location()` | `None` for stripped/path variants, which cannot be downloaded. |
| `PhotoSize: Downloadable` | Accepted by `Client::download_media(&thumb, path)`. |
| `IterMessages::offset_id(i32)` | Continues `messages.getHistory` strictly below a message ID. |

No dependency change and no Grammers upgrade was required.

## 4. Alternatives considered

| Option | Assessment | Decision |
|---|---|---|
| Keep downloading full media as the "thumbnail" | Correct image, but transfer cost scales with original size. Rejected: the feature exists to avoid that cost. | Rejected |
| Parse raw `tl::types::Document`/`Photo` thumbnails manually | Duplicates what `Media::thumbs()` already returns from the same pinned crate. Higher maintenance, no benefit. | Rejected |
| Use `photoCachedSize`/`photoStrippedSize` inline bytes only | Zero extra requests, but `s`-box-stripped images are too small for a gallery tile and some media declare none. | Kept as a fallback |
| Request the largest variant under a preferred edge (`m`, 320 px) | Small transfer, adequate for grid, justified, waterfall, and list tiles. | Selected |
| Client-side disk cache through the browser storage APIs | The desktop shell already runs a local backend; duplicating the cache in the webview wastes memory and is unavailable in list-virtualization paths. | Rejected |
| `offset`-based listing continuation | Simple, but re-walks history for every page. | Replaced by cursor |
| Message-ID cursor (`offset_id`) | One history request per page, no re-walking, monotonic since history is descending. | Selected |
| TDLib instead of Grammers | Different runtime, large rewrite, out of scope without owner approval. | Rejected |

## 5. Implemented design

### Cache identity and layout

`app/src-tauri/src/cache.rs` (new) stores entries at:

```text
<DATA_DIR>/cache/<thumbnails|previews>/<aACCOUNT|anon>/<pPEER|home>/<message_id>-<variant>.<ext>
```

- Account segment comes from the authenticated `get_me()` result, cached in `TelegramState::account_id` and cleared on logout. Until it resolves, entries land in `anon` so an unresolved account can never read another account's files.
- Peer segment comes from the same folder ID used for the Telegram request, so Saved Messages (`home`) and a channel (`p…`) never share a path.
- Segments are filtered to ASCII alphanumerics before use, so a message ID or variant cannot escape the cache root. Reads and commits also verify `path.starts_with(root)`.
- Writes go to a temporary sibling, then `rename`, so a concurrent reader never observes a partial file.

### Bounds

- `MAX_CACHE_BYTES = 512 MiB`. The store keeps a running byte total, primed once from disk, so a write costs one metadata check instead of a directory walk.
- Every 64 writes the total is compared with the budget. Only when it is exceeded does `enforce_limit` walk the tree, which it needs anyway to order entries by modification time, then deletes least-recently-modified entries first.
- In-flight `.part-…` downloads are excluded from the total and are never eviction candidates, so a sweep cannot delete a transfer that is still running.
- Deleting previews and thumbnails is a single `clear(Some(kind))` call from the settings dialog; logout calls `clear(None)`. Both reset the tracked total.

### Selection policy

`cmd_get_thumbnail` now:

1. Serves a cache hit, deleting the entry if its bytes are not a recognisable image.
2. Reads the message and enumerates `Media::thumbs()`.
3. Picks the largest declared variant whose largest edge is ≤ 320 px, or the smallest variant above that edge if none is smaller; a variant is only eligible when it has a byte size ≤ 256 KiB and a raw input location.
4. Falls back to inline cached/stripped bytes, which cost no request.
5. Returns an empty string when nothing usable exists — it never falls back to the original file.

Downloads pass through `BandwidthManager::can_transfer` before starting and record actual bytes with `add_*` afterwards, so the existing transfer budget still applies to thumbnails.

### Preview path

`cmd_get_preview` keeps its existing behaviour for explicit user actions (full media, because a preview means "show me the file"), but now:

- Uses the same scoped and bounded store, with atomic commit instead of writing directly to the final path.
- Serves PDFs as a data URL in browser builds too, not only desktop builds, so in-browser PDF preview works.
- Detects the MIME type from magic bytes rather than trusting the extension.

### Transport

The endpoint still returns a `data:` URL string, which the existing `thumbnailStore` already consumes and bounds in memory. Keeping that shape avoided a coordinated frontend/backend redesign in the same release; the cost is described in [Limitations](#8-limitations-and-next-steps).

## 6. Listing pagination

`FilePage` now carries `next_cursor`, the last message ID consumed while filling a page.

- `GET /api/files?limit=200&cursor=1234` maps to `IterMessages::offset_id(1234)`, which Telegram serves strictly below that ID, so no message is duplicated or skipped.
- The frontend keeps using `offset` for the first page only; later pages send the cursor. `offset` remains supported for compatibility and for the initial skip case.
- Whitespace-only or media-less messages advance `messages_seen` but not `next_offset`, so paging never stalls on a message that produces no file row.

## 7. Verification and measurements

### Verified

- `cargo test --locked` (local, debug profile): 18 tests pass, including cache path scoping across accounts/peers, identifier sanitisation, atomic write/read/clear round-trip, oldest-first eviction, tracked-byte accounting across writes, replacement, restart and clearing, survival of in-flight downloads during eviction, thumbnail variant selection, MIME detection, request-guard decisions, and data-URL magic-byte preference.
- Writing those tests found two real defects before release: the priming walk counted the write it belonged to (so the total drifted upward), and `.part` downloads were both counted and eligible for eviction while a transfer was still running. Both are fixed and covered by tests.
- `npm test` (local): 7 tests pass, including the new gallery navigation suite (wrapping, composite identity, no self-return).
- `cargo check --locked`: clean for the crate and its Grammers dependency set.
- GitHub Actions `Validate application` on the implementation commit: success (frontend tests, frontend build, locked Rust tests, locked Rust release build).
- Behaviour proven by unit tests only. No live Telegram account, VPN, or Windows machine was used for these tests, so end-to-end transfer behaviour is not certified here.

### Derived estimates (arithmetic, not network measurements)

| Quantity | Old behaviour | New behaviour |
|---|---|---|
| Bytes per 200-photo gallery | 200 × original (2.5 MB example) ≈ 500 MB | 200 × `m`-box thumbnail (≈15 KB) ≈ 3 MB |
| History requests for page *k* at 200/page | ≈ 1 + 2 + … + *k* | *k* |
| JSON payload for a 15 KB thumbnail | 15 KB | ≈ 20 KB (+33% base64) |

The 2.5 MB and 15 KB figures are illustrative placeholders for planning, not measured values from this project.

## 8. Limitations and next steps

1. **Base64 transport.** A 15 KB thumbnail crosses the loopback API as ~20 KB of JSON, and the webview decodes it on the main thread. A binary endpoint (`GET /api/thumbnails/{folder}/{message}` returning `image/jpeg` with `ETag` and `Cache-Control: private, max-age`) would remove the third of overhead and allow the browser cache to serve repeats. Requires changes in `api.ts`, `thumbnailStore.ts`, and `FileCard`/`FileListItem`.
2. **No conditional requests or negative caching.** A file with no usable thumbnail is asked for again on the next mount. A short-lived "no thumbnail" marker would avoid repeat round trips.
3. **The tracked byte total is authoritative only while this process owns the directory.** Files deleted outside the application are noticed on the next over-budget walk or on the next start. This is deliberate: it avoids a metadata storm on every write. The eviction sweep cost itself is not benchmarked on the target hardware.
4. **Progressive variants are skipped** in favour of a `Size` variant. Decoding `photoSizeProgressive` would allow slightly smaller transfers on some media.
5. **Inline stripped thumbnails are stored at their native tiny size.** They are used for display, not for AI features; AI-SEARCH-RESEARCH.md already states they are too small to index.
6. **AI indexing is still not implemented.** The prerequisites (real thumbnails, scoped cache, bounded disk use) now exist, but no model has been downloaded, no dataset evaluated, and no retrieval quality measured. The roadmap in AI-SEARCH-RESEARCH.md remains a proposal.

## 9. Sources

1. Telegram, *Uploading and Downloading Files* — photo size types, stripped and vector thumbnails: <https://core.telegram.org/api/files>
2. Grammers pinned revision `d07f96f` (`grammers-client` 0.8.1): `types/photo_sizes.rs`, `types/media.rs`, `client/files.rs`, `client/messages.rs`. Crates: <https://docs.rs/grammers-client/0.8.1/>
3. Project prior finding on the thumbnail blocker: [AI-SEARCH-RESEARCH.md](AI-SEARCH-RESEARCH.md)
4. Telegram API schema for `photoSize`, `photoCachedSize`, `photoStrippedSize`, `photoSizeProgressive`, `photoPathSize`: <https://core.telegram.org/schema>

Reuse terms: Telegram documentation is linked and summarised, not copied. Grammers source is MIT/Apache-2.0 dual licensed and was read from the project's own locked checkout.


## 10. Future research: original-media thumbnails, previews and metadata

**Status:** Pending research; no implementation or live-media tests have been performed for this extension.

### Starting point (repository evidence)

In the released v1.3.0 source, the [backend](app/src-tauri/src/commands/preview.rs) supports both Telegram photos and document thumbnails, selecting a small declared variant without downloading the original. If no usable thumbnail exists, it returns an empty result. The [gallery card](app/src/components/dashboard/FileCard.tsx) currently requests thumbnails for image filenames, not videos. The [preview modal](app/src/components/dashboard/PreviewModal.tsx) supports image and PDF previews; audio/video use separate playback. Therefore media sent as an original file may show an image thumbnail if Telegram supplies one, but coverage and codec compatibility are not established by live tests.

### Where the checklist is answered

The findings, measurements and decisions for every item below are in
[ORIGINAL-MEDIA-RESEARCH.md](ORIGINAL-MEDIA-RESEARCH.md). In short:

| Item | Outcome |
|---|---|
| Original uploads and preservation | Documents with `force_file: true` keep the original bytes; photos sent as photos are re-compressed by Telegram (FAQ). Our uploads already take the lossless path, but carry no thumbnail and no media attributes. |
| Telegram thumbnail coverage | A document thumbnail is a **sender-supplied field** (`inputMediaUploadedDocument.thumb`), not a server output. With `thumb: None`, none of our files has a cover in any client. |
| Gallery support | Blocked on the missing thumbnail data rather than on rendering; the gallery already requests variants when they exist. |
| Local fallback thumbnails | Measured: reduced-IDCT decoding yields the same 320 px JPEG in ~47 % less time and 88–90 % less memory than a full decode; video previews need ~45–50 KB of windowed reads, not the whole file. |
| Original-media preview and streaming | Loopback Range streaming already exists; HEIC is unreadable in WebView2 and must be decoded in Rust; RAW previews should come from the embedded JPEG. |
| Metadata inspector and search | Capture time, camera and GPS are available only after reading the file; they must be opt-in, local, and clearly separated from the Telegram message date. |
| Reliability, cost and evaluation | CI measurements for both runners are recorded with conditions and limitations; no live-Telegram or low-spec device numbers exist yet. |
| Cache and privacy | `upload.getFileHashes` gives per-chunk SHA-256 for integrity; derived previews and metadata stay in the account-scoped cache and are deleted on logout. |

### Research checklist

- [ ] **Original uploads and preservation.** Investigate how Telegram's photo/video and document upload paths affect quality, bytes, filename, EXIF, XMP, IPTC, ICC profiles, GPS, capture date, camera settings, video container metadata, orientation and rotation. Audit our own upload and download paths. Verify preservation using SHA-256 comparisons and metadata inspection on properly licensed or synthetic fixtures. Distinguish message dates from original capture dates and missing metadata from inferred values.
- [ ] **Telegram thumbnail coverage.** Test normal, HD and uncompressed document uploads of photos and videos. Record which media types and clients supply usable raster or inline thumbnails, dimensions, request counts, bytes, and whether the pinned Grammers version can retrieve them without the full original. Include common and less common formats, large originals and media with no thumbnail.
- [ ] **Gallery support.** Evaluate enabling genuine Telegram thumbnails for video files, with correct aspect ratios, duration labels, and safe placeholders. Assess the UI across grid, justified, waterfall and list layouts and verify that no extra fetches occur simply because layouts change.
- [ ] **Local fallback thumbnails.** Compare maintained, appropriately licensed Rust image decoders, video frame extraction tools (including FFmpeg/ffprobe or alternatives), and relevant open-source implementations. Determine whether a usable preview can be created from an already downloaded verified original, a bounded partial read, or a small Telegram variant. Account for MP4/MOV container layout, keyframes, codec differences, corrupt files and unsupported formats. If an original must be downloaded, require explicit opt-in or an explicit user preview action; never silently bulk-download originals in the background.
- [ ] **Original-media preview and streaming.** Research image display compatibility (including HEIC/RAW where practical), EXIF orientation, color fidelity, large images, range-based video playback, seeking and optional local proxy previews. Preserve original bytes; any derived thumbnails or proxies must be clearly separate from source files. Do not trade original file quality for faster performance or smaller installers.
- [ ] **Metadata inspector and search.** Evaluate safe on-demand and opt-in extraction of resolution, duration, codecs, frame rate, capture time, camera/device and location where actually available. Keep metadata locally and account-scoped, distinguish original metadata from Telegram-provided attributes and generated values, and assess integration with [AI search research](AI-SEARCH-RESEARCH.md). Respect GPS privacy and never fabricate or claim to recover stripped metadata.
- [ ] **Reliability, cost and evaluation.** Compare baseline and candidate solutions on synthetic or licensed media, Windows/WebView2 and relevant browser environments. Record thumbnail coverage, time to first preview, bytes transferred, CPU/RAM, disk cache usage, installer size, visual quality, and unsupported/error states. Use the owner's low-spec hardware as a target; clearly distinguish remote CI results from device and live VPN measurements.
- [ ] **Cache and privacy.** Research bounded, cancellable and deduplicated fallback generation, negative caching, account/peer/message/revision identity, eviction, logout cleanup and prevention of unsafe media parsing. Do not commit actual user media or sensitive metadata.

Expand the research whenever a finding uncovers another prerequisite, gap or promising approach. Consult the existing studies, official Telegram documentation, open-source projects, relevant research and source code. Document findings, model/tool versions, licenses, evidence, experimental conditions and proposed decisions in this study or a linked follow-up. Use remote GitHub Actions for official test builds and synthetic fixtures. Do not implement or publish this roadmap merely because it has been researched.
