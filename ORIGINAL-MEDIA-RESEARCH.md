# Original-media fidelity, thumbnails, previews and metadata — Research

**Status:** Research completed; no production feature has been implemented or
approved from this study.
**Scope:** Photos and videos uploaded to Telegram *as documents* (original
bytes), what Telegram preserves in that path, how the application can give those
originals a real thumbnail and inspector metadata without downloading them, and
what a safe local fallback looks like when Telegram supplies no thumbnail.
**Related:** [CORE.md](CORE.md) · [AGENTS.md](AGENTS.md) ·
[MEDIA-CACHE-RESEARCH.md](MEDIA-CACHE-RESEARCH.md) ·
[AI-SEARCH-RESEARCH.md](AI-SEARCH-RESEARCH.md) ·
[MOBILE-APP-RESEARCH.md](MOBILE-APP-RESEARCH.md)

## Contents

- [1. Question and method](#1-question-and-method)
- [2. What the application does today](#2-what-the-application-does-today)
- [3. Quality and metadata preservation](#3-quality-and-metadata-preservation)
- [4. Why our own uploads have no thumbnail](#4-why-our-own-uploads-have-no-thumbnail)
- [5. Client-side thumbnails: measured cost](#5-client-side-thumbnails-measured-cost)
- [6. Video previews from a bounded partial read](#6-video-previews-from-a-bounded-partial-read)
- [7. Format coverage: HEIC, RAW, MP4/MOV/MKV](#7-format-coverage-heic-raw-mp4movmkv)
- [8. Metadata inspector and search](#8-metadata-inspector-and-search)
- [9. Reliability, cost and evaluation](#9-reliability-cost-and-evaluation)
- [10. Cache, identity and privacy](#10-cache-identity-and-privacy)
- [11. Decisions and implementation sequence](#11-decisions-and-implementation-sequence)
- [12. Open questions](#12-open-questions)
- [13. Sources and reuse terms](#13-sources-and-reuse-terms)

## 1. Question and method

The owner's checklist in
[MEDIA-CACHE-RESEARCH.md §10](MEDIA-CACHE-RESEARCH.md#10-future-research-original-media-thumbnails-previews-and-metadata)
asks whether originals stay originals, whether metadata survives, and how a
gallery can show a real preview of files that Telegram itself never rendered.

This study answers it from three kinds of evidence, kept separate throughout:

| Evidence | Where it comes from | Weight |
|---|---|---|
| Protocol facts | Telegram's own schema, API pages, TDLib reference | Primary |
| Source-code facts | the locked Grammers revision, this repository | Primary |
| Measurements | [`research/media-probe`](research/media-probe), GitHub Actions runners | Project measurements, not live-Telegram results |

Everything labelled *measured* was produced by the workflow
[`.github/workflows/research-media.yml`](.github/workflows/research-media.yml)
on `ubuntu-latest` and `windows-latest` (4 vCPU, 16 GB, Rust 1.101.0), and by
the same binary in a 4 vCPU sandbox. Nothing was measured against a live
Telegram account, a VPN, or low-spec hardware; §9 states what that limits.

## 2. What the application does today

Three code paths decide what a user's originals look like after upload and how
they come back.

**Upload** — [`app/src-tauri/src/commands/fs.rs`](app/src-tauri/src/commands/fs.rs)
calls `client.upload_file(&path)` and then `InputMessage::new().text("").file(uploaded_file)`.
In the pinned Grammers revision (`d07f96f`) that builder emits:

```rust
InputMediaUploadedDocument {
    nosound_video: false,
    force_file: true,
    spoiler: false,
    file: file.raw,
    thumb: None,                       // no client thumbnail
    mime_type,
    attributes: vec![DocumentAttributeFilename { file_name }],  // filename only
    stickers: None,
    ttl_seconds, video_cover: None, video_timestamp: None,
}
```

So every upload today is a **document with original bytes, no thumbnail, and no
media attributes beyond the filename**.

**Download** — the same file calls `client.download_media(&media, &path)`. In
Grammers (`grammers-client/src/client/files.rs`) that writes with
`fs::File::create(path)` directly at the destination and streams chunks into it;
files larger than 10 MB are fetched by four parallel workers into a
pre-sized file. There is no temporary file, no size or hash verification after
completion, and a retry starts from zero.

**Preview** — [`commands/preview.rs`](app/src-tauri/src/commands/preview.rs)
already asks Telegram for a small declared thumbnail variant (photo sizes and
document `thumbs`), caches it under an account/peer/message key, and returns an
empty result when none exists. The gallery card only requests it for
image-extension filenames, and the inspector
([`InspectorPanel.tsx`](app/src/components/dashboard/InspectorPanel.tsx)) shows
size, MIME type, source folder, message date and message ID.

Playback is already partial-read capable: [`server.rs`](app/src-tauri/src/server.rs)
serves `/stream/{folder}/{message}` on loopback with HTTP Range support and
`skip_chunks`, so seeking does not refetch the head of a file.

## 3. Quality and metadata preservation

### 3.1 Sending a photo as a photo is lossy; sending it as a file is not

Telegram states the trade-off itself:

> "Telegram makes photos smaller before sending so they load instantly and use
> less mobile data. You have three options: Standard — the default, good for
> most chats. High Definition — 4 times more pixels, while still using less than
> 0.5 MB. As a file — the original photo with no compression at all."
> — <https://telegram.org/faq>

Because this application always uses the document path with `force_file: true`,
it sits in the third category: **the bytes that leave the user's disk are the
bytes that are stored**. Two schema facts support treating that as byte-exact
storage rather than a hopeful assumption:

- `inputFile#f52ff27f id:long parts:int name:string md5_checksum:string`
  carries an MD5 of the file, i.e. the upload is content-addressed and the
  server can reject a corrupted transfer
  (<https://core.telegram.org/schema>).
- Documents are re-served from `inputDocumentFileLocation` by
  `upload.getFile` with an offset/limit window, so the stored blob is read back
  verbatim (<https://core.telegram.org/api/files>).

What is *not* verified without a live account: that the storage tier performs no
server-side re-encode of any document subtype. Nothing in the schema or API
documentation suggests it does for `force_file` documents, and the whole point
of the "as a file" option would be lost if it did, but §12 records the exact
test that settles it (upload a fixture, download it, compare SHA-256).

### 3.2 What that means for EXIF, GPS, XMP, ICC and container metadata

Photographs sent as photos are re-encoded, so their container-level metadata is
the sender client's business; Telegram only guarantees the pixels. Photographs
and videos sent as files keep their container, so EXIF, XMP, IPTC, ICC profiles,
GPS blocks, capture timestamps, camera and lens tags, and video container
metadata (container brand, codec strings, rotation matrix, creation time) travel
inside the file. **This application therefore preserves metadata today — by
never touching the file, not by extracting it.** The gap is that it never *shows*
it.

Two practical consequences deserve to be stated plainly in the UI:

- A file's **message date is not its capture date**. The inspector currently
  labels the Telegram message date "Created", which reads as a capture date.
  A capture date can only come from the file itself (EXIF `DateTimeOriginal`,
  QuickTime `©day`/`mvhd` creation time), and only after that file has been read.
- Missing metadata must stay missing. There is no way to recover EXIF that a
  camera never wrote or a messenger already stripped, and the UI must not imply
  otherwise.

### 3.3 Video: the sender is expected to normalise, we deliberately do not

TDLib, Telegram's own client library, documents what a *video message* expects:

> "Video to be sent. The video is expected to be re-encoded to MPEG4 format with
> H.264 codec by the sender."
> — <https://core.telegram.org/tdlib/docs/classtd_1_1td__api_1_1input_message_video.html>

That is the opposite of this project's promise. A video message is a
compatibility-first, lossy rendition. Sending video **as a document** keeps the
user's HEVC, AV1, ProRes, MKV or 10-bit file untouched — with the trade-offs in
§6 and §7: the container may be one WebView2 cannot play, and Telegram has no
reason to generate a cover.

The schema does include server-generated video renditions
(`document.video_thumbs`, `messageMediaDocument.alt_documents`,
`videoSize#de33b094` with `video_start_ts`), which is what Telegram's
"video qualities" for streamed video messages are built from. These are
**renditions of a video message**, produced by transcoding. Relying on them would
mean asking Telegram to re-encode the user's original, so this study treats them
as out of scope: originals stay originals, and any preview we need, we derive.

## 4. Why our own uploads have no thumbnail

For a document, the thumbnail is not generated by the server; it is a field of
the message the *sender* sends:

> "thumb | flags.2?InputFile | Thumbnail of the document, uploaded as for the file"
> — <https://core.telegram.org/constructor/inputMediaUploadedDocument>

TDLib says the same thing in client terms, and states the limits:

> "Document thumbnail; pass null to skip thumbnail uploading."
> — <https://core.telegram.org/tdlib/docs/classtd_1_1td__api_1_1input_message_document.html>

> "A thumbnail to be sent along with a file; must be in JPEG or WEBP format for
> stickers, and less than 200 KB in size." … width/height "usually shouldn't
> exceed 320".
> — <https://core.telegram.org/tdlib/docs/classtd_1_1td__api_1_1input_thumbnail.html>

The Bot API repeats the same rule for `sendDocument`/`sendVideo`:

> "Thumbnail of the file sent; can be ignored if thumbnail generation for the
> file is supported server-side. The thumbnail should be in JPEG format and less
> than 200 kB in size. A thumbnail's width and height should not exceed 320."
> — <https://core.telegram.org/bots/api#senddocument>

Since this application passes `thumb: None`, every file it uploads is stored
without a thumbnail — in every Telegram client, not just this one. The gallery's
empty-tile fallback is not a rendering bug; the data is missing because we never
sent it.

**Good news:** the pinned Grammers revision already exposes the field, so this
is a wiring problem, not a protocol problem:

```rust
// grammers-client/src/types/input_message.rs (rev d07f96f)
pub fn thumbnail(mut self, thumb: Uploaded) -> Self {
    if let Some(tl::enums::InputMedia::UploadedDocument(document)) = &mut self.media {
        document.thumb = Some(thumb.raw);
    }
    self
}
```
— <https://github.com/Lonami/grammers/blob/d07f96f/grammers-client/src/types/input_message.rs>

Call order matters: `file()` replaces the whole media value, while `thumbnail()`
and `attribute()` mutate the media that already exists, so the builder must be
`.file(uploaded).attribute(..).thumbnail(..)` — a thumbnail set before `file()`
is silently discarded. That ordering constraint deserves a unit test.

The same revision also lets a caller add media attributes
(`InputMessage::attribute`), which matters for §8: without
`documentAttributeImageSize` or `documentAttributeVideo`, even *Telegram's* other
clients cannot show a resolution or duration for our files.

## 5. Client-side thumbnails: measured cost

Generating a thumbnail is only acceptable if it is cheap on the machines this
project targets. The harness
[`research/media-probe`](research/media-probe) compares three ways to turn a
full-size JPEG into a 320 px thumbnail, on synthetic 12 MP (4000×3000, 7.4 MB)
and 24 MP (6000×4000, 14.9 MB) fixtures with EXIF written by the probe:

| Method | How it works |
|---|---|
| `full` | `image` crate decodes every pixel, then Lanczos resize |
| `scaled` | `zune-jpeg` reduced IDCT at 1/8, then resize to 320 |
| `stream` | `zune-jpeg` scanline streaming, averaged into a 320 px accumulator |

### 5.1 Results (median of 5 runs, warm file cache)

**ubuntu-latest, 4 vCPU, 16 GB (run [53313102540](https://github.com/shiyyaas/Telegram-Drive-ForVPNs/actions/runs/53313102540))**

| Fixture | Method | Time | Peak RSS | Thumbnail |
|---|---|---|---|---|
| 12 MP | `full` | 135.9 ms | 125.5 MB | 8 527 B |
| 12 MP | `scaled` 1/8 | **71.7 ms** | **14.9 MB** | 8 569 B |
| 12 MP | `stream` | 97.6 ms | 13.0 MB | 8 629 B |
| 24 MP | `full` | 260.4 ms | 243.6 MB | 7 432 B |
| 24 MP | `scaled` 1/8 | **138.2 ms** | **24.6 MB** | 7 460 B |
| 24 MP | `stream` | 205.9 ms | 20.4 MB | 7 474 B |

**windows-latest, 4 vCPU, 16 GB (same run)**

| Fixture | Method | Time | Peak working set | Thumbnail |
|---|---|---|---|---|
| 12 MP | `full` | 121.0 ms | 117.7 MB | 8 527 B |
| 12 MP | `scaled` 1/8 | **64.7 ms** | **14.4 MB** | 8 569 B |
| 24 MP | `full` | 239.2 ms | 228.9 MB | 7 432 B |
| 24 MP | `scaled` 1/8 | **129.1 ms** | **23.8 MB** | 7 460 B |

EXIF parse of the same files costs 0.002–0.005 ms and reads all six synthetic
tags (camera, model, orientation, capture time, lens, GPS).

### 5.2 What the numbers mean

- Reduced-IDCT decoding is ~47 % faster and uses **88–90 % less memory** than a
  full decode on both operating systems. On a 24 MP photo the difference is
  229 MB versus 24 MB of working set — the difference between "fine" and
  "swapping" on a 4 GB Windows tablet.
- A 320 px JPEG thumbnail is **7.4–8.6 KB** at quality 80, far below Telegram's
  200 KB ceiling. Uploading one per file costs roughly what downloading one
  Telegram thumbnail already costs, once, at upload time, and then every client
  in the world gets a cover for free.
- Peak memory is the deciding metric, not time. Streaming keeps memory at
  ~13–20 MB but re-decodes every coefficient, so it is slower than reduced IDCT;
  it is the fallback for files whose dimensions are unknown until mid-stream.

### 5.3 Caveats that belong in the implementation design

- `zune-jpeg` does **not** apply EXIF orientation (verified: no orientation
  handling in the crate). A portrait photo shot with orientation 6 must be
  rotated explicitly when the thumbnail is generated, or galleries will show
  sideways covers. The orientation tag itself is cheap to read (above).
- Reduced IDCT output is produced by the decoder's own scaled IDCT, not by
  resizing a full frame; the final step to exactly 320 px still needs a resize
  kernel (`fast_image_resize`, MIT/Apache-2.0, SIMD, measured above).
- All three paths above assume the file is already local. For a file that is
  not, §6 explains what may be fetched and what must not.

## 6. Video previews from a bounded partial read

When a video has no thumbnail and is not on disk, the question is what the
smallest honest read is. Telegram supports arbitrary windowed reads:

> "The size of each file in bytes is available, which makes it possible to
> download the file in parts using the parameters offset and limit, similar to
> the way files are uploaded." … without `precise`: "offset must be divisible by
> 4 KB", "limit must be divisible by 4 KB", and "the requested part should be
> within one 1 MB chunk from the beginning of the file".
> — <https://core.telegram.org/api/files>

`upload.getFile#be5335be … offset:long limit:int`
(<https://core.telegram.org/schema>) is the same primitive the app already uses
for HTTP Range playback, and Grammers exposes it directly:

```rust
// grammers-client/src/client/files.rs (rev d07f96f)
iter_download(&media).chunk_size(262_144).skip_chunks(n)
```

The remaining question is *what* has to be fetched. The probe reads the
ISO-BMFF box structure and the sample tables, then reports the bytes needed
before the first coded frame exists in the reader:

| Fixture | File size | `moov` position | Bytes for first frame |
|---|---|---|---|
| `video-faststart.mp4` (320×180, 2 s) | 18 098 B | offset 32 (before `mdat`) | 5 193 B |
| `video-moov-end.mp4` (320×180, 2 s) | 18 098 B | offset 16 935 (after `mdat`) | 4 030 B |
| `video-large-faststart.mp4` (1080p, 6 s) | 4 604 869 B | offset 32 | **48 002 B** |
| `video-large-moov-end.mp4` (1080p, 6 s) | 4 604 869 B | offset 4 601 997 | **45 130 B** |
| `video-moov-end.mp4`, first 4 KiB only | — | not present in the prefix | unreadable |

Measured on the same CI run as §5.1 (Linux job; Windows produced identical
numbers for the committed fixtures).

Reading that table:

- The cost of a video preview is **tens of kilobytes, not megabytes**, and it
  does not grow with the file: 45–48 KB for a 4.6 MB 1080p clip, versus the
  4.6 MB a naive "download then thumbnail" would move over a VPN.
- Real camera and recorder files usually put `moov` **at the end**, so a
  prefix-only read cannot even find the sample tables (last row). A correct
  implementation needs two windows: a tail read for `moov`, then a head read
  covering the first keyframe.
- Both windows are 4 KB-aligned and each stays inside one 1 MB chunk, matching
  Telegram's documented constraints.

Decoding the fetched keyframe is a separate problem, and the honest answer is
platform-specific (§7). The important policy point is that **this read is only
acceptable on an explicit user action or for a file that is already local**; the
gallery must never silently start pulling parts of originals for every tile.

## 7. Format coverage: HEIC, RAW, MP4/MOV/MKV

| Format | Can Telegram store it as an original? | Can WebView2 show it? | Practical decode path | Licence |
|---|---|---|---|---|
| JPEG, PNG, WebP, GIF | yes | yes | `image` / `zune-jpeg` | MIT/Apache-2.0 |
| AVIF, HEIC/HEIF | yes | AVIF yes, HEIC no (Chromium does not ship HEVC) | `libheif` (C, dynamic) or AV1 `dav1d` | LGPL / BSD |
| RAW (CR2, NEF, ARW…) | yes | no | embedded JPEG preview extraction first; `LibRaw`/`rawloader` only if needed | LGPL-2.1 / CDDL |
| MP4, MOV | yes | H.264 yes; HEVC depends on OS codec | Media Foundation Source Reader on Windows; container parse via `mp4parse` | MIT/Apache; MPL-2.0 |
| MKV, WebM | yes | WebM yes, MKV no | container parse via `matroska`; frame decode needs a codec | MIT/Apache-2.0 |

Evidence and consequences:

- **HEIC.** Chromium does not decode HEIF/HEIC images in `img` tags; Windows
  Photos can, through the HEIF Image Extensions, but that does not extend to
  Edge/WebView2 pages. The only primary-source statement available is
  Chromium's codec policy; the browser-support claims here come from secondary
  trackers (<https://www.testmuai.com/learning-hub/heif-browser-support>,
  <https://heiccon.com/blog/heic-for-web>) and must be confirmed on the target
  device before any UI promise is made. The safe design is to decode HEIC
  **in Rust** and hand the browser a JPEG: `libheif` is LGPL (see
  `COPYING` in <https://github.com/strukturag/libheif>), which is compatible
  with dynamic linking but adds a C dependency and installer size.
- **RAW.** Every mainstream RAW file embeds a full-resolution or preview-size
  JPEG. Extracting that embedded JPEG gives a correct-looking preview in
  milliseconds without implementing demosaicing, without `LibRaw`
  (LGPL-2.1 / CDDL-1.0, <https://github.com/LibRaw/LibRaw>) and without its
  ~1–2 MB of code. `rawloader` (LGPL-2.1) is the Rust alternative if full
  decoding is ever needed.
- **Video containers.** `mp4parse` (MPL-2.0) parsed every fixture above,
  including codec strings, dimensions, duration and sync-sample tables, without
  decoding a frame. `matroska` (MIT/Apache-2.0) covers MKV metadata. Neither
  decodes pixels.
- **Frame decoding on Windows without shipping FFmpeg.** Media Foundation's
  Source Reader is designed exactly for this:

  > "The Source Reader is an alternative to using the Media Session and the
  > Microsoft Media Foundation pipeline to process media data." … "If the media
  > source delivers compressed data, you can use the source reader to decode the
  > data."
  > — <https://learn.microsoft.com/en-us/windows/win32/medfound/source-reader>

  It is part of Windows, costs 0 bytes of installer, and uses the same codecs the
  OS already installed. HEVC still depends on the user's installed codec, so a
  failure path is mandatory. A pure-Rust H.264 decoder (`openh264`, BSD-2-Clause,
  <https://crates.io/crates/openh264>) is the portable fallback if a
  Windows-only design is judged too narrow — for example for the mobile work in
  [MOBILE-APP-RESEARCH.md](MOBILE-APP-RESEARCH.md).
- **Never bundle FFmpeg casually.** It is LGPL-2.1-or-later, becomes GPL if any
  GPL-only part is enabled, and compliance requires dynamic linking plus source
  availability:

  > "FFmpeg is licensed under the GNU Lesser General Public License (LGPL)
  > version 2.1 or later. However, FFmpeg incorporates several optional parts and
  > optimizations that are covered by the GNU General Public License (GPL)
  > version 2 or later."
  > — <https://ffmpeg.org/legal.html>

  This repository has no LICENSE file, so the project's own licensing is still
  an open decision; adding a GPL-linked binary before that decision would be
  premature. `ffmpeg-sidecar` (MIT wrapper) does not change the licence of the
  binary it runs.

## 8. Metadata inspector and search

Three tiers of metadata exist, and they must never be confused in the UI:

| Tier | Where it comes from | Cost | Example |
|---|---|---|---|
| Telegram attributes | the `document` already in the message | zero | filename, MIME, size, message date, and *if the sender set them* dimensions and duration |
| Container metadata | parsed from a local or partially read file | µs–ms, no decode | EXIF capture time, camera, lens, GPS; MP4 creation time, rotation, codec |
| Derived values | computed by this app | ms | thumbnail dimensions, dominant colours, embeddings |

Today the inspector shows only tier 1, and only the part Telegram always
provides. Two concrete improvements follow from the evidence above, both cheap:

1. **Send media attributes at upload.** `documentAttributeImageSize{w,h}` and
   `documentAttributeVideo{duration,w,h,supports_streaming,preload_prefix_size}`
   exist in the schema (<https://core.telegram.org/schema>) and Grammers exposes
   `InputMessage::attribute`. Without them, our own files report no resolution or
   duration to *any* client, and `supports_streaming` stays unset, which is what
   other clients use to decide whether to stream instead of download.
2. **Extract tier-2 metadata on demand.** Parsing is effectively free
   (0.002–0.005 ms measured); the only cost is obtaining bytes, which is the §6
   problem. Extraction must therefore be tied to opening the inspector or the
   preview for a file that is already local, or to an explicit "read metadata"
   action for one that is not — never to a background sweep of the gallery.

Privacy rules for tier 2, non-negotiable:

- GPS coordinates are personal data. Show them behind an explicit reveal, never
  in a gallery tooltip, never in logs, never in a share preview.
- Metadata stays local and account-scoped, like the thumbnail cache; it is not
  uploaded anywhere, including to AI services.
- The inspector must label the message date as "Uploaded" (or similar) and show
  capture time separately, with no value invented when the tag is absent.

For [AI-SEARCH-RESEARCH.md](AI-SEARCH-RESEARCH.md) this study closes two
prerequisites rather than adding features: thumbnails can exist for every file
this app uploads (from upload time onward), and camera/model/capture-time fields
become available for filtering and for enriching the local index. It does not
change the conclusion that model licences, quantisation and retrieval quality
must still be measured on this project's own fixtures before any AI feature is
approved.

## 9. Reliability, cost and evaluation

### 9.1 What was measured, and under what conditions

- Harness: `research/media-probe` at the commit that added this study; fixtures
  generated in-process (JPEG + EXIF) or from FFmpeg's synthetic `testsrc2`
  pattern (MP4) — no user media, no third-party sample files.
- Runners: `ubuntu-latest` (Ubuntu 26.04 image) and `windows-latest`
  (Windows Server 2025, MSYS bash), 4 vCPU / 16 GB each, Rust 1.101.0, release
  profile, median of 5 runs after a warm page cache.
- Results are reproducible with `cargo build --release --locked` followed by the
  commands in the workflow; raw JSON for both operating systems is attached to
  the workflow run as the `media-probe-*` artifacts.

### 9.2 What was **not** measured

- Live Telegram behaviour: whether our document uploads come back byte-identical,
  whether any client attaches a thumbnail to forwarded copies, real upload and
  download rates, `FLOOD_WAIT` incidence, or CDN redirects.
- VPN conditions: latency, loss, reconnects, and the cost of a 48 KB partial read
  over a throttled link (arithmetic only: at 50 KB/s that is ~1 s; at 5 KB/s,
  ~10 s).
- Low-spec hardware. A 4 vCPU cloud runner is not a 2-core Celeron with 4 GB of
  RAM; the memory ratios (≈10×) should transfer, the absolute times should not be
  quoted as device numbers.
- Windows Media Foundation frame extraction and `libheif` HEIC decoding: both
  need a Windows-hosted experiment with a real codec set.

### 9.3 Expected effect sizes if implemented as recommended

| Change | Cost | Effect |
|---|---|---|
| Thumbnail at upload (reduced IDCT) | ~65–140 ms CPU, ~15–25 MB RAM per photo, ~8 KB uploaded | every client shows a cover; gallery needs no extra fetch for new files |
| Media attributes at upload | negligible | resolution/duration visible in the inspector and other clients; streaming flags set |
| Metadata on demand | µs–ms CPU | capture time, camera, GPS, codec, rotation available where present |
| Video preview from partial read | ~45–50 KB + one decode, on explicit action | real cover for videos that have none, without transferring the file |

## 10. Cache, identity and privacy

- Derived thumbnails and extracted metadata are **derived data**, never the
  original: they live beside the existing bounded thumbnail cache, keyed by
  account, peer, message and variant
  (see [MEDIA-CACHE-RESEARCH.md](MEDIA-CACHE-RESEARCH.md)), and are deleted on
  logout with it.
- A thumbnail uploaded **into the message** is different: it is part of the
  Telegram message, visible to whoever can see the file. It must be generated
  only from the file itself (no synthetic content), must not embed GPS or
  camera metadata (re-encode without EXIF, which the measured encoder already
  does), and must never be used to represent something the file is not.
- Failed extractions need negative caching so a corrupt file is not retried on
  every scroll. The existing cache already stores "no thumbnail" as an empty
  result; the same rule should apply to metadata.
- Parsing untrusted media is an attack surface: decoders must stay in Rust
  where possible (`image`, `zune-jpeg`, `mp4parse`, `matroska`), size limits
  must apply before allocation (the probe's reduced-IDCT path allocates from
  declared dimensions, so a malicious header can request a huge buffer — a real
  production path must cap dimensions first), and C decoders (`libheif`,
  Media Foundation) must run on a bounded, validated input window.

## 11. Decisions and implementation sequence

Recommended, in priority order, each independently shippable:

1. **Send our own thumbnail and media attributes at upload** (`thumbnail()` +
   `attribute()` in the existing upload path). Highest value per line of code:
   it fixes the missing-cover problem at the source, for this app and every
   other Telegram client, and it is already supported by the pinned Grammers
   revision.
2. **Generate that thumbnail with reduced-IDCT decoding, orientation applied,
   on a bounded worker**, reusing the existing cache conventions for the
   temporary file. Cap source dimensions before decoding.
3. **Fix download integrity while in this area**: write to a temporary file,
   verify length (and optionally per-chunk SHA-256 via `upload.getFileHashes`,
   which Telegram recommends), then rename; never truncate an existing file at
   the start of a transfer. This is a data-loss issue independent of previews
   and should not wait for them.
4. **Inspector metadata on demand**, local and account-scoped, with explicit
   GPS reveal and "Uploaded" versus "Captured" labels.
5. **Video fallback previews** from two bounded windows (tail for `moov`, head
   for the first keyframe), decoded through Media Foundation on Windows with a
   clear failure state, only on explicit action.
6. **HEIC/RAW support** last, because each adds a C dependency or a size cost,
   and both have a cheap partial answer (embedded JPEG preview for RAW; convert
   on demand for HEIC).

Not recommended: bundling FFmpeg, relying on Telegram to re-encode videos into
streamable renditions, or extracting metadata in a background sweep.

## 12. Open questions

1. **Byte-exactness on live Telegram.** Upload a synthetic fixture with EXIF and
   download it again; compare SHA-256 and re-read the tags. This is the only way
   to convert §3.1 from a well-supported inference into a measured fact.
2. **Does `force_file: false` with `documentAttributeVideo` produce a
   server-side thumbnail or renditions for our uploads?** If it does, it is
   still re-encoding and should not be used for originals, but the answer
   determines what other clients see for files we send.
3. **Media Foundation decode of a 48 KB partial window on real Windows 10/11**
   with and without the HEVC extension — success rate per codec family.
4. **HEIC on the target hardware**: whether the HEIF extension is present, and
   whether `libheif` (≈1–2 MB) is an acceptable installer increase versus
   refusing the format.
5. **Low-spec measurement**: repeat §5.1 on a 2-core/4 GB Windows machine to
   replace the ratios with device numbers.

## 13. Sources and reuse terms

Protocol and product documentation (linked, summarised, not copied):

- Telegram schema — <https://core.telegram.org/schema> (`inputMediaUploadedDocument`,
  `document`, `videoSize`, `documentAttributeVideo`, `documentAttributeImageSize`,
  `upload.getFile`, `upload.getFileHashes`)
- `inputMediaUploadedDocument` parameters —
  <https://core.telegram.org/constructor/inputMediaUploadedDocument>
- Uploading and downloading files, partial reads, chunk hashing —
  <https://core.telegram.org/api/files>
- Telegram FAQ, "How do I send photos in full quality?" — <https://telegram.org/faq>
- Bot API, `sendDocument`/`sendVideo` thumbnail parameter —
  <https://core.telegram.org/bots/api#senddocument>
- TDLib reference: `inputThumbnail`, `inputMessageDocument`, `inputMessageVideo`,
  `inputMessagePhoto` —
  <https://core.telegram.org/tdlib/docs/classtd_1_1td__api_1_1input_thumbnail.html>
- Media Foundation Source Reader —
  <https://learn.microsoft.com/en-us/windows/win32/medfound/source-reader>
- FFmpeg legal and licence compliance — <https://ffmpeg.org/legal.html>

Source code read from the project's own locked checkouts:

- Grammers `d07f96f` — `grammers-client/src/types/input_message.rs`
  (`file`, `thumbnail`, `attribute`), `grammers-client/src/client/files.rs`
  (`iter_download`, `chunk_size`, `skip_chunks`, `load`, `download_media`).
  MIT/Apache-2.0 dual licensed.
- This repository — `app/src-tauri/src/commands/fs.rs`, `commands/preview.rs`,
  `server.rs`, `app/src/components/dashboard/{FileCard,InspectorPanel}.tsx`.

Crates and libraries evaluated (licences from crates.io metadata):

| Crate | Version | Licence | Role |
|---|---|---|---|
| `image` | 0.25.10 | MIT OR Apache-2.0 | baseline decode |
| `zune-jpeg` | 0.5.19 | MIT OR Apache-2.0 OR Zlib | reduced IDCT, streaming |
| `fast_image_resize` | 6.2.0 | MIT OR Apache-2.0 | SIMD resize |
| `kamadak-exif` | 0.6.2 | BSD-2-Clause | EXIF read |
| `little_exif` | 0.6.23 | MIT OR Apache-2.0 | EXIF write (test fixtures) |
| `mp4parse` | 0.17.0 | MPL-2.0 | ISO-BMFF metadata |
| `matroska` | 0.30.1 | MIT/Apache-2.0 | MKV metadata |
| `openh264` | 0.9.11 | BSD-2-Clause | portable H.264 decode |
| `libheif-rs` | 3.1.0 | MIT wrapper over LGPL `libheif` | HEIC decode |
| `rawloader` | 0.37.2 | LGPL-2.1 | RAW decode (if ever needed) |
| `rexiv2` | 0.10.0 | GPL-3.0-or-later | **rejected**: copyleft binding to Exiv2 |

Reference applications reviewed for behaviour (not copied): Telegram Desktop
(GPL-3.0), TDLib (BSL-1.0), Immich (AGPL-3.0), PhotoPrism (Polyform/AGPL as
declared upstream), libvips (LGPL-2.1), sharp (Apache-2.0). None of their code
is reused here; only their public behaviour and documentation informed the
comparisons.

Fixtures: JPEGs are generated in-process from pseudo-random pixels with EXIF
written by `little_exif`; MP4s are generated from FFmpeg's `testsrc2` synthetic
pattern. Both are self-created, contain no personal data, and may be
redistributed with this repository.

---

## Part II — Code verification and prerequisite closure

**Added:** 2027-01-02, in response to a follow-up review request. Part I reasoned
from protocol schema, measured probes and library documentation. Part II checks
the claims against **our own source**, closes the remaining prerequisites and
links the ecosystem study that removed the last blocker.

### 14. What our code actually does today (verified)

| Claim | Verification | Result |
|---|---|---|
| Files are uploaded as documents, so bytes are preserved | `app/src-tauri/src/commands/fs.rs` → `cmd_upload_file` calls `InputMessage::new().text("").file(uploaded_file)`; Grammers' `file()` sets `force_file: true` | **Confirmed.** No re-encode, no resize, no metadata stripping by us. |
| No thumbnail, duration or dimension is attached | The same call chain never invokes `InputMessage::thumbnail` or `attribute`, and `app/src-tauri/src/commands/fs.rs` contains no `thumbnail`/`attribute` reference | **Confirmed.** Our uploads are invisible as previews, including to the uploader. |
| No metadata is extracted anywhere in the product | `grep -r "exif\|DateTimeOriginal\|GPS"` over `app/src-tauri/src` and `app/src` returns no extractor | **Confirmed.** The inspector can only show fields Telegram returns (name, size, MIME, date), never capture date, camera or GPS. |
| Downloads do not alter bytes | `cmd_download_file` streams Telegram's bytes to the destination path with no transform | **Confirmed for transformation**, but see the integrity defect in [TELEGRAM-ECOSYSTEM-RESEARCH.md](TELEGRAM-ECOSYSTEM-RESEARCH.md#12-defects-in-our-backend-verified-against-our-source): the write is not atomic and is not verified against the declared size. |
| A Telegram-supplied thumbnail is used when present | `cache.rs` + `preview.rs` fetch and cache previews by composite key | **Partially confirmed:** works for third-party photos and videos, which carry thumbs; our own document uploads have none, so the app falls back to a MIME icon. |

The practical summary: **we preserve quality faithfully and expose almost none of
the metadata or preview value that the preserved bytes contain.**

### 15. Measured metadata coverage

The probe's EXIF path is the exact library a metadata feature would use
(`kamadak-exif`, BSD-2-Clause). CI writes a synthetic JPEG carrying the six
fields a photo inspector needs and then reads them back. Real output from
[run 53313102540](https://github.com/shiyyaas/Telegram-Drive-ForVPNs/actions/runs/53313102540):

```text
ubuntu-latest  {"file":"photo-12mp.jpg","median_ms":0.002,"peak_rss_kib":11332,"fields":6,
  "sample":"Make='ResearchCam'; Model='Synthetic-1'; Orientation=row 0 at right and column 0 at top;
  DateTimeOriginal=2024-05-06 07:08:09; LensModel='Synthetic 35mm f/2'; GPSLatitude=51 deg 30 min 0 sec"}
windows-latest {"file":"photo-12mp.jpg","median_ms":0.007,"peak_rss_kib":11288,"fields":6, ...}
```

Interpretation:

- **Extraction is effectively free** next to decoding: 0.002 ms (Linux) and
  0.007 ms (Windows) for six fields, with no decoding performed.
- **The values are the ones a user cares about**: camera make and model, lens,
  capture date, orientation and GPS, exactly as the inspector design in §8 needs.
- **Orientation is readable but not applied.** Any thumbnail generator must apply
  it, otherwise portrait photos appear sideways — a defect present in many
  implementations.
- **GPS is a privacy decision, not a technical one.** We preserve it in the
  original (correct, §3), we should surface it in the inspector, and we must not
  copy it into generated thumbnails by default.

### 16. Format coverage: what our dependency set can and cannot do

| Format | Container parse | Pixel decode with our current crates | Verdict |
|---|---|---|---|
| JPEG | `image`, `zune-jpeg` | Yes, including scaled 1/8 IDCT | Fully covered today |
| PNG | `image` | Yes | Covered |
| WebP | not in the current feature set | No | Needs an added decoder (permissive) |
| HEIC/HEIF | not parsed | No | Needs a platform decoder on Windows or `libheif` (LGPL-2.1); see §7 |
| RAW (CR2/NEF/ARW/RAF/DNG) | not parsed | No | Needs `libraw` (LGPL/CDDL) or a platform codec; embedded preview extraction is the cheap path |
| MP4/MOV | `mp4parse` (MPL-2.0) | No pixel decode | Container layout and sample tables are readable (§6); frame extraction needs a decoder |
| MKV/WebM | not parsed | No | `matroska` (MIT/Apache-2.0) can parse metadata; playback belongs to the WebView or a native player |
| AVIF/AV1 stills | not parsed | No | Needs `libavif`/`dav1d`; treat as future work |

The important consequence for the prompt's "never download whole files for
thumbnails" rule: for **videos we cannot yet decode a frame without a decoder**,
so the honest first implementation is (a) the Telegram-supplied video thumb when
it exists, (b) a neutral placeholder otherwise, (c) frame extraction only when a
decoder is available and only from a bounded partial read (§6). Full-file
downloads for thumbnails must never happen.

### 17. Thumbnail and preview pipeline: recommended shape

Ordered by cost, cheapest first, and never violating §16:

1. **Telegram-supplied thumbnail** (third-party photos and videos) — already
   implemented in `preview.rs`: inline thumbnail bytes are used first
   (`PhotoSize::to_data`), otherwise the smallest downloadable variant of at
   least 320 px and at most 256 KiB (`MAX_THUMBNAIL_BYTES`) is fetched once and
   cached by account, peer, message and variant.
2. **Client-side photo thumbnail** — read the local file (import) or the original
   once ordered by the user, decode with the scaled IDCT path and resize with
   SIMD. Measured cost is in §5.1: about 70 ms and 15 MB peak for a 12 MP JPEG,
   roughly half the cost of a full decode at a ninth of the memory.
3. **Client-side video preview** — bounded partial read (§6) plus frame
   extraction *if and only if* a decoder is configured; otherwise placeholder.
4. **MIME-aware placeholder** — a neutral icon with the correct type, never a
   misleading generic image.

Two rules that must be encoded, not remembered:

- **Never** download an original in full to produce a thumbnail. Any code path
  that needs the whole file is a preview *of a local copy*, not of a remote file.
- **Never** replace an original with a derived rendition, and never attach a
  generated thumbnail to an existing message (that would require re-uploading and
  change the file identity). Generated previews are local caches only; Telegram
  thumbnails are only available for **new** uploads, at upload time.

That last rule is the reason the upload-time work matters: it is the only way new
files get previews on other devices, and the only way the future indexer sees
consistent thumbnails for our own content.

### 18. Performance position for older Windows machines and slow VPNs

Verified cost centres, in the order they hurt:

| Cost centre | Measured or stated | Mitigation that keeps quality |
|---|---|---|
| Full-resolution decode for thumbnails | 131–136 ms and ~128 MB peak for 12 MP; 260 ms for 24 MP (§5.1) | Scaled IDCT: ~70 ms and ~15 MB (§5.1), no quality change in the output size |
| Long-lived cache growth | Undefined without a cap | Bound by total bytes, per-account keys, LRU eviction (§10) |
| Repeated remote reads during navigation | Every folder open re-reads Telegram (§ ecosystem study §12.3) | Local inventory with change feed (§19) |
| Video preview byte cost | ~45–50 KB of windowed reads per file (§6) | Only on user action, never per tile |
| Thumbnail cache on disk | Proportional to item count × variant size | One variant per display density, evicted by size |

Memory is the constraint that matters on 4 GB machines: the difference between
128 MB and 15 MB peak is the difference between a usable and an unusable app
when several thumbnails are generated concurrently. Concurrency should therefore
be bounded to one or two decodes at a time, independent of CPU count.

#### 18.1 Application size, measured

The two rows for our own builds come from the **same** workflow
(`tauri-desktop.yml`, NSIS `*-setup.exe` artifact), because the repository also
publishes a legacy Inno Setup installer whose size is not comparable:

| Build | Installer | Note |
|---|---:|---|
| Ours, v1.3.0 Tauri NSIS | **6 569 213 B (6.26 MiB)** | Baseline: shell plus our Rust backend, no FFmpeg, no libVLC. Rebuilt from `main` with run 53335070503 to get a like-for-like number |
| Ours, v1.4.0 Tauri NSIS | **6 862 363 B (6.54 MiB)** | Same shell plus `image` and `kamadak-exif` for upload thumbnails: +293 150 B (+4.46 %), artifact of run 53332662372 |
| Ours, v1.3.0 legacy Inno Setup | 6 569 322 B (6.3 MiB) | Different packaging workflow; listed only so the two numbers are not confused |
| Upstream v5.0.0, Windows x64 | 37 020 067 B (35.3 MiB) | Bundles the video pipeline that enables fMP4 remux and transcode fallback |
| Upstream v5.0.0, Debian package | 27 675 426 B | Linux equivalent of the same feature set |
| Upstream v5.0.0, AppImage | 103 393 784 B | Includes the full runtime |

The 5.4× Windows difference (37.0 MB against 6.86 MB) is the price of the media
pipeline, not of the file manager. This is the key trade-off for older Windows
machines on slow links: our installer stays small and starts quickly, and we get
broad playback only by either using the OS codecs through the WebView or by
accepting a much larger artifact. Any proposal to bundle FFmpeg must state the new installer size and
license obligations before it is accepted.

### 19. AI search: the prerequisites are now closed (with one exception)

[AI-SEARCH-RESEARCH.md](AI-SEARCH-RESEARCH.md) listed two prerequisites: a
thumbnail for every indexed item, and metadata available for filtering. Part I
answered both technically. This part answers the operational question — *how does
an index know what changed?*

The ecosystem study (§11) documents a proven design in the upstream project: a
**single account/session-scoped folder inventory** in SQLite, bootstrapped once
from history and then catching up above an independent high-water message ID,
with `changed(account, folder, ids)` notifications and revision tickets. That
gives an indexer exactly what it needs: a cheap, ordered change feed instead of
re-walking Telegram.

Remaining exception, stated plainly: **we do not yet have the inventory in our
own codebase.** Until it exists, any indexer would either re-walk everything at
startup or rely on timestamps, and both are unacceptable on a VPN. So the
dependency chain is:

```text
atomic downloads (§ ecosystem 12.1) → local inventory + change feed → metadata extraction (§15) → thumbnails (§17) → index build → semantic search
```

Each step is independently useful, and each is measurable. No embedding model,
dimension count or index format should be chosen before the first four exist,
because the corpus size, thumbnail distribution and metadata coverage all change
the storage and latency budget.

### 20. Acceptance criteria for the next implementation slice

Nothing here is approved implementation; these are the criteria a future change
must meet before it is considered done.

| Slice | Acceptance criteria |
|---|---|
| Metadata extraction and inspector | Six fields visible for a synthetic JPEG identical to §15 on Windows; `null` handled for files without EXIF; extraction adds < 5 ms to an inspector open; no decoding performed |
| Client-side photo thumbnail | 12 MP JPEG → 320 px thumbnail within 150 ms and 30 MB peak on the CI baseline; orientation applied; GPS not copied; source SHA-256 unchanged; cache entry keyed by composite identity |
| Upload-time thumbnail and attributes | New upload shows a Telegram thumbnail on a second client; `force_file` still true; duration/width/height present for MP4/MOV; builder ordering unit-tested |
| Video preview | Preview rendered from ≤ 1 MB of ranged reads for a `moov`-first 1080p file; no full download; explicit placeholder when no decoder is available |
| Inventory and change feed | Re-opening a folder issues zero `getMessages`; new messages appear once; the feed reports exact changed ids |

### 21. Open questions after Part II

- Whether WebView2 on the minimum supported Windows build decodes HEVC at all;
  this decides if HEVC files need a derived preview for playback (§16, §17).
- Whether Windows' built-in HEIF extension can be relied on, or whether
  `libheif` must be bundled (size and license consequence).
- How large the derived thumbnail cache grows for a realistic library (needs a
  synthetic 10 000-item corpus and a measurement, not an estimate).
- Whether metadata should be stored per account (privacy) or shared across
  profiles on one machine (convenience). Recommendation: per account, matching
  the existing cache scoping.

### 22. Sources added in Part II

Our source: `app/src-tauri/src/commands/fs.rs`, `preview.rs`, `cache.rs`,
`server.rs`, `app/src/services/api.ts`, `app/src/components/**`.
Third-party protocol and library documentation already cited in §13, plus the
ecosystem study's source readings for upload attributes and inventory design
([TELEGRAM-ECOSYSTEM-RESEARCH.md](TELEGRAM-ECOSYSTEM-RESEARCH.md#part-ii--source-level-verification-and-integration-feasibility)).
Measured evidence: [research-media workflow runs](https://github.com/shiyyaas/Telegram-Drive-ForVPNs/actions/workflows/research-media.yml),
specifically run 53313102540 (EXIF, thumbnail cost, container layout on Linux and
Windows).
