# Telegram Drive — Local AI Search Research

**Date:** 2027-01-02  
**Status:** Research for a future feature, not approved for implementation or release. No models were downloaded, no user files were accessed, and no runtime benchmarks have been performed.  
**Related:** [Design.md](Design.md) · [IMPLEMENTATION-RESEARCH.md](IMPLEMENTATION-RESEARCH.md)

## Prerequisite update (original-media study)

[ORIGINAL-MEDIA-RESEARCH.md](ORIGINAL-MEDIA-RESEARCH.md) now answers the two
requirements this study listed as prerequisites for indexing:

- **Thumbnail coverage.** A document thumbnail is a sender-supplied field
  (`inputMediaUploadedDocument.thumb`), which the pinned Grammers revision
  already exposes through `InputMessage::thumbnail`. Generating one at upload
  costs ~65–140 ms of CPU, ~15–25 MB of RAM and ~8 KB of transfer for a 12–24 MP
  photo when reduced-IDCT decoding is used (measured on both CI runners), so a
  thumbnail can exist for every file this app uploads instead of only for files
  Telegram happened to render.
- **Metadata for filtering.** Capture time, camera, lens and GPS are readable
  from the file in microseconds and stay local and account-scoped, giving the
  index date/camera facets without any network dependency.

What does not change: model licensing, quantisation, embedding quality and
retrieval accuracy (`Recall@K`, `nDCG`) must still be measured on this project's
own fixtures before any AI feature is proposed, and ordinary file search must
stay fully usable without AI.

## 1. Executive decision

Build optional, fully local search in stages. Keep ordinary search functional without AI or an internet connection to a model provider. Use an account-scoped SQLite catalog and bounded background indexing, with Rust inference via ONNX Runtime as the preferred architecture. Do not introduce an external AI service, Python installation, Docker dependency, separate vector database server, or model weights in the installer.

The important distinction from Eagle: Eagle's description search works against existing textual metadata, while its image-reference search compares image content. Telegram Drive should eventually support both and **text-to-image content retrieval**, where a phrase can match a photograph even if its name is meaningless.

Before visual indexing, the existing thumbnail acquisition and disk cache had to be fixed: the backend retrieved full media under a thumbnail endpoint and keyed cached bytes by message ID alone. Both prerequisites were resolved in v1.3.0 and are documented in [MEDIA-CACHE-RESEARCH.md](MEDIA-CACHE-RESEARCH.md). What remains before indexing is model evaluation and a measured prototype; see [Limitations](MEDIA-CACHE-RESEARCH.md#8-limitations-and-next-steps).

## Contents

- [Existing products and open-source implementations](#2-existing-products-and-open-source-implementations)
- [Repository audit and prerequisites](#3-repository-audit-and-prerequisites)
- [Model comparison](#4-model-comparison)
- [Runtime and index storage](#5-runtime-and-index-storage)
- [Proposed architecture](#6-proposed-architecture)
- [Bandwidth, memory and sizing](#7-bandwidth-memory-and-sizing)
- [User experience and feature roadmap](#8-user-experience-and-feature-roadmap)
- [Benchmark and acceptance gates](#9-benchmark-and-acceptance-gates)
- [Sources](#10-sources)

## 2. Existing products and open-source implementations

Research started with existing GitHub projects rather than inventing a new architecture.

| Product / project | Verified approach | What to learn |
|---|---|---|
| Eagle AI Search [1–3] | Separate local plugin, model setup, per-library indexing, image-to-image similarity and semantic text metadata search | Optional model setup, progress, reverse-image interaction, privacy |
| Immich [4] | Contextual CLIP search plus metadata filters using PostgreSQL/VectorChord | Text-to-image retrieval and mixed filters; server database unnecessary for our local app |
| Ente Photos [5] | Optional on-device CLIP content search | Local-only inference and indexing UX for remotely stored photos |
| Czkawka [6] | Perceptual image hashes for near-duplicate finding | Lightweight non-AI option for duplicates, not semantic content search |
| FastEmbed Rust [7] | Local text/image embedding APIs, aligned model pairs | Rust integration, supported-model examples; verify model/runtime versions |
| OpenAI CLIP [8] / MobileCLIP [9] | Public image and text encoders / efficient architectures | Comparative research references, not automatically deployable model weights |

### Eagle's actual behavior

Eagle's official March 2026 launch and support documentation describe:

- Reverse-image matching uses image appearance, including layout, color, style and subjects. Users can drag an existing asset or paste a reference image.
- Natural-language query matching is based on the associated filenames, notes, descriptions and other text fields. It does **not** directly infer image content from pixels for text queries.
- The first setup downloads appropriate models, then indexes the current library. Each library maintains its own index. Windows Intel/AMD graphics use the CPU version; compatible NVIDIA GPUs can accelerate.
- Eagle's plugin API exposes text, base64-image and existing-item search, each returning ranked results with similarity values; it also has service readiness and indexing status methods.

Exact proprietary Eagle weights, embedding dimensions, vector database, index implementation and runtime have not been confirmed from the official documentation. Do not claim it uses CLIP, FAISS or another specific internal technology. Our proposed implementation is independent.

## 3. Repository audit and prerequisites

Evidence from current repo:

- [File metadata](app/src-tauri/src/models.rs) includes folder_id, message ID, filename, file size, extension, MIME type and created_at. There are no persistent tags/notes/captions in this model.
- [Current pagination/search](app/src-tauri/src/commands/fs.rs) is Telegram-based. Global document search requests up to 50 results and the redesigned UI limits actionable results to verified Drive sources. This is not a complete library-wide local index and excludes some media.
- [Existing frontend API](app/src/services/api.ts) has thumbnail/preview and standard file operations. [Thumbnail store](app/src/services/thumbnailStore.ts) is bounded in memory and uses folder/message identity.
- **Former critical finding, now resolved in v1.3.0.** [Rust preview.rs](app/src-tauri/src/commands/preview.rs) used a message-ID-only filename pattern in both disk caches, scanned directories by filename prefix, and obtained "thumbnails" by calling `download_media` on the entire `Media` object; cache clearing also skipped thumbnail files. The resolution — account/peer/message-scoped paths, atomic writes, a 512 MiB byte bound, and selection of a real `PhotoSize` variant — is verified in [MEDIA-CACHE-RESEARCH.md](MEDIA-CACHE-RESEARCH.md).
- [Desktop architecture](desktop/README.md) already provides React in a Tauri 2 WebView2 shell, a local Rust backend and persistent DATA_DIR. Reuse this structure, not remote services.

### P0 — True thumbnail acquisition (resolved in v1.3.0)

Kept for traceability. The implemented selection policy, cache identity, bounds, and remaining transport costs are recorded in [MEDIA-CACHE-RESEARCH.md](MEDIA-CACHE-RESEARCH.md). The original proposal follows.

The Telegram API supports selecting a thumbnail size through the photo/document file location's thumb_size field [10]. Crucially, our pinned Grammers revision d07f96f already has mechanisms for this [11]:

- Photo::thumbs() and Document::thumbs() expose PhotoSize variants.
- PhotoSize implements Downloadable and offers declared byte size and thumbnail type. Normal sizes expose dimensions; some cached or stripped variants provide inline bytes and need no remote request.
- The ordinary Photo implementation selects its largest available size; the ordinary Document implementation uses an empty thumb_size (original document). Therefore passing the whole Media object is inappropriate for bulk visual indexing.

Prototype the exact pinned Grammers download API for a selected PhotoSize or use MTProto thumbnail location, rather than upgrading Grammers unnecessarily. Decode only supported raster thumbnails. Prefer an available 224–320-pixel preview and a hard transfer budget (initial proposal: 128 KiB/item, configurable and tested; do not exceed the cap just because the item has no thumbnail). Inline stripped thumbnails may be too small to index accurately. If unavailable, corrupt or below minimum useful resolution, skip it or mark pending; never silently download an original. Existing locally downloaded files can be used only if their identity/provenance is verified and the user opts in.

Before any new background scan, fix both caches using canonical authenticated account + peer kind + peer ID + message ID + media revision + thumbnail variant. Check account/peer authorization before cache access. Use direct file paths computed from validated keys, atomic writes and byte-based eviction; ignore legacy message-ID-only entries instead of reusing them. No cache migration should identify old ambiguous files as valid. Ensure that regular preview/download still works for explicit user actions. Add tests with duplicate message IDs across two folders and two accounts, plus a server mock proving only thumbnail bytes are requested.

### P0 — Local catalog safety

Only enroll Saved Messages and verified Drive-managed folders; no general chat scraping. Store only necessary catalog and embedding metadata, never session keys or credentials. A stable account ID must come from authenticated backend state, not the front end. Ordinary file operations must still resolve and verify the real peer and current message before using a stale index hit. On logout immediately stop tasks and make the previous account index inaccessible; allow explicit deletion of derived data. Never attach the index to a different account. Use per-account generation cancellation like the existing frontend cache; ensure old in-flight workers cannot write after logout.

There is no requirement to migrate, overwrite or read the user's existing Telegram session database to create the AI index. Use a separate derived database.

## 4. Model comparison

Numbers below are **public model file sizes**, not measured RAM consumption, speed, or installed app size. MB is decimal and approximate. Tokenizer, processor configurations, runtime, and indexes add overhead. Compare exact model revisions, verify all licenses/model-card intended uses independently and record SHA-256 for every artifact before enabling downloads.

### Text metadata search (filename and optional future descriptions)

| Candidate | Output | Quantized ONNX file | License/notes | Decision |
|---|---:|---:|---|---|
| SQLite FTS5 (no neural model) [12] | n/a | 0 MB model | Keyword/prefix/substring or BM25 queries; not semantic | Mandatory baseline; very low resource |
| BAAI/bge-small-en-v1.5 [13] | 384 | ~34 MB (Xenova model_quantized.onnx) | MIT upstream; English | First semantic filename prototype |
| intfloat/multilingual-e5-small [14] | 384 | ~118 MB (Xenova model_quantized.onnx) | MIT upstream; multilingual; performance varies by language | Compare for multilingual names, including Malayalam/English/code-switching |

A metadata embedding can understand similar phrases but cannot know what is inside a randomly named image or document. Use real filename text, normalize extensions and separators, preserve original names, index optional future descriptions/captions only when explicitly supported. Do not present guesses as known metadata. Respect each encoder's required query/passage prefixes, pooling and normalization (E5 uses query:/passage: conventions). Keep lexical match fallback and evaluate literal searches, partial names, numbers, exact extensions, multilingual and ambiguous queries.

### Image-reference search and text-to-image search

Both modes can use **one paired vision/text model**: encode each indexed thumbnail once, then encode visual or textual queries into its matching vector space. Image-only mode need not load or download the text encoder. A single model can retrieve related images and support descriptions even with random filenames.

| Candidate | Public quantized files (vision + text) | License / intended use | Decision |
|---|---:|---|---|
| Google SigLIP base patch16 224 (Xenova ONNX) [15] | 99.5 + 111 = ~210.5 MB | Upstream Apache-2.0; image-text retrieval listed | First visual + content search candidate; compare CPU latency/quality |
| Google SigLIP2 base patch16 224 (ONNX Community) [16] | 94.6 + 283 = ~377.6 MB | Upstream Apache-2.0; multilingual family; retrieval listed | Higher-download alternative; test English/Malayalam relevance |
| OpenAI CLIP ViT-B/32 (Xenova ONNX) [8][17] | 89.1 + 64.5 = ~153.6 MB | MIT-tagged conversion, but original model card explicitly discourages deployed use and unconstrained search | Research benchmark only after appropriate testing; do not select for release |
| LAION OpenCLIP ViT-B/32 [18] | Not sized here | MIT-tagged model; model card also excludes deployed use | Research reference, not production recommendation |
| Apple MobileCLIP-S0 [9] | No validated ONNX distribution measured | Efficient architecture (11.4M vision + 42.4M text params per upstream); model license restricts to research and excludes product use | **Exclude from production**; do not assume small model means free commercial redistribution |
| Nomic Embed Vision v1.5 + compatible text model [19] | Not sized here | Paired visual/text embedding research; evaluate exact artifact and licensing | Secondary candidate if primary models fail |

The Google model cards expressly list retrieval as an intended use. That makes them better deployment candidates than selecting OpenAI CLIP merely because it is prevalent. SigLIP base is not guaranteed to be fastest or best; select the smallest approved candidate that meets in-domain quality and CPU targets. Validate conversion provenance and exact paired encoders. SigLIP scoring methods (sigmoid-trained logits vs normalized cosine) should be evaluated against the exported model's reference implementation; rank by a validated comparable score, not an invented probability. Do not mix embeddings from different models or normalization schemes.

Do not use face recognition, identity inference, sensitive-attribute inference, surveillance or people profiling. The feature is for user-controlled retrieval of their own assets. Image/text models have biases and failure modes; present ranked suggestions, never certainty or automated destructive actions.

## 5. Runtime and index storage

| Technology | Pros | Cons | Recommendation |
|---|---|---|---|
| Rust + ort (ONNX Runtime) [20] | Fits existing server, local CPU inference, controlled threads, no Python | Native runtime distribution, CPU feature compatibility | Preferred, test a release-compatible pinned version |
| FastEmbed Rust [7] | High-level text/image embeddings; model discovery and pretrained wrappers | Default models may download automatically; preprocessing and supported artifacts must match; wrapper dependency changes | Prototype and compare to direct ort; configure explicit local artifacts and no surprise downloads |
| Transformers.js / ONNX Runtime Web [21] | Existing React/WebView2 runtime; useful isolated prototype | WASM/WebGPU support varies, browser worker memory/caches, UI contention and native integration | Secondary prototype only, avoid depending on Intel HD WebGPU |
| SQLite FTS5 [12] | Local, transactional metadata/lexical search | Doesn't do semantic vectors alone | Baseline catalog |
| SQLite BLOB vectors + exact dot/cosine scan | No ANN server; simple rollback and reference correctness | O(N×D) scoring; benchmark at scale | First vector index; bounded memory/top-K |
| sqlite-vec [22] | Small embedded vector extension, Rust binding; float/int8/binary support | Version and build stability; approximate search not assumed | Evaluate after exact baseline |
| USearch [23] | Embedded approximate nearest neighbors and quantized representations | Graph storage/build complexity and approximate recall | Consider for large libraries only if measured necessary |

Use a separate SQLite database under authenticated per-account DATA_DIR, not the Grammers session file. If adding rusqlite, inspect Cargo.lock for the exact libsqlite3-sys version to avoid competing native links with Grammers. Use FTS5 with Unicode handling, parameterized queries, and exact normalized filenames/extensions where relevant. For typical libraries begin with normalized Float32 vectors stored in SQLite, scan in fixed-size chunks with top-K heap and filters; consider keeping a capped in-memory view after tests. Use a single writer and transactional incremental writes.

The existing HP EliteBook target is an Intel i5-4310U, 12 GB RAM and integrated graphics. ort's published prebuilt x86-64-v3 baseline includes Haswell [20]; verify actual CPU features, OS, native runtime and target CI binary on this specific laptop. No GPU dependency. Test 1 inference worker, initially 1–2 intra-op threads, and never run blocking model operations on Tokio/Axum async workers or the WebView UI thread. Use spawn_blocking or a dedicated worker with bounded queues; measure whether parallelism harms transfers.

## 6. Proposed architecture

### Flow

```mermaid
flowchart TD
    A[Verified Telegram folder metadata] --> B[Account-scoped SQLite catalog]
    B --> C[FTS5 lexical search]
    B --> D[Opt-in indexing queue]
    D --> E[Verified capped Telegram thumbnail or local cached bytes]
    E --> F[On-device vision encoder]
    F --> G[Image vectors]
    B --> H[On-device text metadata encoder]
    H --> I[Metadata vectors]
    J[Typed query or reference image] --> K[Matching local encoder]
    K --> G
    K --> I
    C --> L[Filtered ranked search results]
    G --> L
    I --> L
    L --> M[Existing gallery and verified file actions]
```

This is a proposed design, not an existing data flow.

### Model packs

- Optional AI Search setting with explicit download size, disk requirements and mode choices (metadata only, visual only, both). Keep installer small; do not download any weights until approved.
- Pin revision, file names, expected byte count, SHA-256, runtime compatibility, original license and notices, tokenizer and image preprocessing configuration. Download to temporary files, support resume where verified, validate before atomic activation. Allow user-provided verified local pack for offline installation. No untrusted ONNX custom ops, remote code execution or runtime provider fallback without consent.
- Store model packs separately from every account's data. Do not include models, source images, embeddings or search text in GitHub releases or Actions. Disable automatic inference telemetry or external fetches. No cloud AI API.
- Indexed embedding model identity includes exact weight version, output index name, dimension, preprocessing and quantization version. No cross-model comparisons. Changing model requires a new versioned index; keep the old one usable until successful rebuild, then remove with user approval.

### Catalog and indexing lifecycle

Suggested conceptual entities (not migration SQL): account; verified peer; source item with composite identity and media fingerprint; index job; embedding (kind, model version, dimension, normalized bytes); index state (cursor, last success, skipped reason, coverage); optional metadata FTS table. Use database transaction for item/embedding updates. Never depend on message ID globally.

- On enable, catalog only selected folders via existing paginated backend; persist cursor. Prioritize recently viewed/already cached assets and explicitly queued folders.
- Index thumbnails in sequential or small batched work; no parallel full scans. Pause on transfer activity, offline status, rate-limit/flood-wait, VPN change or user request. Retry boundedly with backoff; respect the server's file access and throttling controls. User controls byte and time budget.
- Record seen metadata and thumbnail variant. Resume after restart; don't redo existing embeddings unless source/content or model version changes.
- On upload, update catalog on confirmed server completion; on delete/move remove or re-key old source after confirmation. Telegram move may create a new message ID. A periodic, explicit sync reconciles changes without scanning every folder every time. Do not infer deletion from a partially fetched page; only after a verified complete folder sync.
- Account sign-out cancels jobs and prevents stale writes; login with a new account starts a separate catalog. Offline queries may show indexed metadata/results only when permitted by account/session policy. Opening an original still requires an active Telegram connection unless a verified local cache exists.

### Query handling and UX integration

1. Regular search remains separate and still works without AI. Select semantic metadata, image content, similar images or all indexed modes. Exact search is always available.
2. Typed content query goes to paired visual text encoder; reference image goes to vision encoder; metadata query goes only to its own text model. Do not cross-compare unrelated vector spaces.
3. Apply account/folder/type/size/date filters to eligible results. For small collections use exact search; if combining lexical and multiple vector rankings, use calibrated rank fusion such as RRF rather than adding incompatible scores.
4. Return stable source keys, rank, mode, indexing completeness and optional similarity score labeled as relevance; not a probability or confidence. Keep lookup read-only. Existing launch/download/move/delete verifies current source identity, and mutation still requires confirmation when applicable.
5. Local API proposal: index status, start/pause/resume/cancel, model download state, text search, image query, similar-item search, remove derived index. UI calls through the centralized API layer; keep existing local-only HTTP access restrictions. Validate bounded inputs and content types; don't accept arbitrary filesystem paths or external image URLs. Clipboard/reference bytes stay local.
6. No-result states distinguish no indexed match, missing thumbnail, unindexed folder, initialization, and genuine errors. Show indexed file counts and skipped counts, not fake completion. Gallery previews and download operations can still need Telegram.

## 7. Bandwidth, memory and sizing

These are arithmetic **planning estimates**, not benchmark results. One vector of dimension D stored as float32 takes D×4 bytes (not including DB overhead, model files, ANN structure, RAM or thumbnail cache).

| Number of items | 384-D metadata vectors | 512-D image vectors | 768-D image vectors |
|---:|---:|---:|---:|
| 1,000 | 1.536 MB | 2.048 MB | 3.072 MB |
| 10,000 | 15.36 MB | 20.48 MB | 30.72 MB |
| 100,000 | 153.6 MB | 204.8 MB | 307.2 MB |

A 10,000-item index with both 384-D metadata and 768-D vision embeddings is ~46.08 MB raw; SQLite overhead additional. Float16/int8 storage can reduce raw bytes, but only adopt when recall and CPU performance are verified. Quantized model weights and quantized vector storage are independent choices.

| Hypothetical mean thumbnail size | 1k assets | 10k assets | 100k assets |
|---:|---:|---:|---:|
| 20 KB | 20 MB | 200 MB | 2 GB |
| 50 KB | 50 MB | 500 MB | 5 GB |
| 1 MB full image | 1 GB | 10 GB | 100 GB |

Network framing, pagination and retries add overhead. Cached thumbnails may eliminate some traffic. Measure actual on-wire bytes, not just decoded image size. Offer a metadata-only option (no media downloads), cached-only visual scan, selected folder scan, and explicit background network budget. A model download is distinct from indexing traffic.

Model file size is not inference RAM; ONNX runtime, model sessions, activation buffers, decoded images and queues can use additional RAM. Benchmark peak RSS with only the chosen encoder loaded, after unload, with gallery and transfers active. Use bounded thumbnail size, image decoder pixel limits, maximum query length, cancellation and memory budget; never parse full untrusted documents or videos in the first release.

## 8. User experience and feature roadmap

### Phase 0 — Preconditions and baseline (partly complete)
- Done in v1.3.0: true Telegram thumbnails, account-scoped cache identity, preview cache correctness, cursor-based listing.
- Outstanding: rate-limit and flood-wait tests against a mock transport, a local catalog/FTS5 baseline, a synthetic large-library fixture, and incremental catalog verification.
- Outstanding: model licensing and pinned dependency review. No user account access in CI.

### Phase 1 — Local metadata search
- Text match using exact/FTS baseline plus optional compact semantic model.
- Search existing filename fields, allow local catalog to cover more than the Telegram search limit.
- Display coverage, filter scope, progress, and offline limitations. Evaluate English and Malayalam.

### Phase 2 — Similar image search
- Build true-thumbnail embedding worker using optional vision pack. Use existing gallery and inspector for "Find similar" plus local clipboard/picker reference input.
- Allow cached-only or selected-folder indexing, pause/resume and view skipped items. Add a simple pHash baseline for near duplicates, separate from semantic similarity.

### Phase 3 — Text-to-image content search
- Enable the matching model's text encoder only after quality and latency gates. Natural query should retrieve an image even with random filename.
- Combine exact/filter search and relevance ranks, with explicit result-source labels.
- Evaluate multilingual model only if it improves actual query quality enough to justify weight size.

### Later, separate research
OCR for text inside screenshots/PDFs, document content embeddings, video keyframes and audio transcripts require different data pipelines, privacy/storage controls and benchmarks. Do not add these automatically. No people identification or facial recognition.

## 9. Benchmark and acceptance gates

No comparative performance/quality results are claimed yet. Implement a reproducible synthetic or appropriately licensed evaluation harness before selecting models. Use COCO/Flickr-style retrieval only with suitable licensed assets; record dataset URLs, licenses and split. Include generated fixture images and synthetic filenames with random names, exact extension/number matches, confusing near neighbors, portraits used only as generic images (no identity labels), landscapes, screenshots, corrupt inputs, mixed formats and multilingual queries. Record provenance and do not upload personal assets.

**Retrieval quality:** query set with multiple relevant images, metadata-only queries and text-to-image queries whose filenames contain no hints. Measure Recall@1/5/10, mAP or nDCG@10, duplicate retrieval precision and wrong-result examples; compare lexical baseline, pHash, SigLIP/SigLIP2 and optionally BGE/E5 on their applicable tasks. Separate development tuning and held-out evaluation. Compare original versus thumbnail resolution in licensed fixtures to quantify quality loss and skipped coverage. Don't compare unrelated embedding-space scores directly.

**Resource experiments:** benchmark on the user's actual older i5/12 GB laptop and a GitHub Windows runner; machine specs, runtime/model versions, cold/warm loading, CPU threads, VPN simulation and power state recorded. Compare 1k, 10k, 100k catalogs and 128/224/320 pixel thumbnails; 1/2 workers, float/int8 storage; report model downloads, RSS, disk bytes, p50/p95 query time, average embeddings/sec, total scan time, transfer bytes per item, retry overhead, gallery responsiveness and battery/CPU impact. Use offline synthetic/mocked Telegram sources in CI; do not claim GitHub runner performance equals old laptop performance.

**Initial proposed pass conditions (not measured guarantees):**
- P0: zero wrong-account or wrong-folder cache hits, no original-media downloads by indexing, no private data in logs/network/CI artifacts, and no stale index write after account switch. Test duplicate numeric message IDs, cancellation, stale edits/moves, missing thumbnails and damaged DB.
- Core search remains functional when AI unavailable; at 10k indexed assets lexical p95 under 200 ms and warm vector query p95 under 1.5 s including query encoding on target CPU are initial goals. If slower, expose loading/cancel and optimize or defer.
- Target one background indexing worker, cap CPU threads and decoded bytes; record peak memory. Initial working-set goal under 1 GB incremental RSS with one loaded model, subject to actual benchmarks. The foreground gallery and transfers must remain responsive. Do not set fictitious indexing throughput requirements before measurement.
- Demonstrate content search quality over baseline for held-out semantic queries, including randomly named images; publish results and failure cases. Select exact-storage or ANN using measured recall and latency; no premature architecture migration.
- Test model pack checksum rejection, offline startup, download interruption/resume, removal/rebuild, permissions, focus/accessibility and session isolation. Verify source ownership before any existing mutation.
- Before release: pnpm build/test, Rust unit/integration tests, mock network and native Windows smoke plus manual local acceptance. Installer size without models should remain small; optional downloads and cache sizes must be shown clearly. No live account required for GitHub Actions.

## 10. Sources

Reviewed official project documentation, upstream code and model repositories. Sizes and license labels reflect the referenced artifacts as inspected on 2027-01-02; verify their exact revisions and terms again before production.

1. [Eagle AI Search launch](https://en.eagle.cool/blog/post/eagle-plugin-ai-search)
2. [Eagle support: AI Search](https://en.eagle.cool/support/article/ai-search)
3. [Eagle Plugin API: AI Search](https://developer.eagle.cool/plugin-api/extra-module/ai-search)
4. [Immich source](https://github.com/immich-app/immich) · [Search docs](https://docs.immich.app/features/searching/)
5. [Ente source](https://github.com/ente/ente) · [Magic Search docs](https://help-content.ente.io/help/photos/features/search-and-discovery/magic-search)
6. [Czkawka source and similar-image FAQ](https://github.com/qarmin/czkawka/blob/master/instructions/FAQ.md)
7. [FastEmbed Rust](https://github.com/Anush008/fastembed-rs)
8. [OpenAI CLIP](https://github.com/openai/CLIP) · [CLIP model card](https://huggingface.co/openai/clip-vit-base-patch32)
9. [MobileCLIP source and model table](https://github.com/apple-aiml-research/ml-mobileclip) · [Apple model license](https://github.com/apple-aiml-research/ml-mobileclip/blob/main/LICENSE_MODELS)
10. [Telegram file/thumbnail API](https://core.telegram.org/api/files)
11. Grammers pinned revision: [media.rs](https://github.com/Lonami/grammers/blob/d07f96f/grammers-client/src/types/media.rs), [photo_sizes.rs](https://github.com/Lonami/grammers/blob/d07f96f/grammers-client/src/types/photo_sizes.rs), [downloadable.rs](https://github.com/Lonami/grammers/blob/d07f96f/grammers-client/src/types/downloadable.rs)
12. [SQLite FTS5](https://www.sqlite.org/fts5.html)
13. [BGE-small-en-v1.5](https://huggingface.co/BAAI/bge-small-en-v1.5) · [quantized ONNX file listing](https://huggingface.co/Xenova/bge-small-en-v1.5/tree/main/onnx)
14. [Multilingual E5-small](https://huggingface.co/intfloat/multilingual-e5-small) · [quantized ONNX listing](https://huggingface.co/Xenova/multilingual-e5-small/tree/main/onnx)
15. [Google SigLIP base model card](https://huggingface.co/google/siglip-base-patch16-224) · [ONNX artifacts](https://huggingface.co/Xenova/siglip-base-patch16-224/tree/main/onnx)
16. [Google SigLIP2 model card](https://huggingface.co/google/siglip2-base-patch16-224) · [ONNX artifacts](https://huggingface.co/onnx-community/siglip2-base-patch16-224-ONNX/tree/main/onnx)
17. [Quantized OpenAI CLIP artifacts](https://huggingface.co/Xenova/clip-vit-base-patch32/tree/main/onnx)
18. [LAION CLIP model card and out-of-scope uses](https://huggingface.co/laion/CLIP-ViT-B-32-laion2B-s34B-b79K)
19. [Nomic Vision v1.5](https://huggingface.co/nomic-ai/nomic-embed-vision-v1.5) · [Nomic Text v1.5](https://huggingface.co/nomic-ai/nomic-embed-text-v1.5)
20. [ort Rust](https://github.com/pykeio/ort) · [CPU prebuilt binary requirements](https://github.com/pykeio/ort/blob/main/docs/content/misc/prebuilt-binaries.mdx)
21. [Transformers.js](https://github.com/huggingface/transformers.js) · [ONNX Runtime Web documentation](https://onnxruntime.ai/docs/tutorials/web/)
22. [sqlite-vec](https://github.com/asg017/sqlite-vec) · [Rust integration](https://github.com/asg017/sqlite-vec/blob/main/site/using/rust.md)
23. [USearch](https://github.com/unum-cloud/usearch)

### Prerequisite update 2 (code verification and change feed)

[ORIGINAL-MEDIA-RESEARCH.md](ORIGINAL-MEDIA-RESEARCH.md) Part II verifies the
two prerequisites against our own source: uploads are `force_file` documents that
preserve bytes but attach no thumbnail or media attributes, and no metadata
extractor exists anywhere in the product, while a synthetic-JPEG probe confirms
`kamadak-exif` reads make, model, lens, capture date, orientation and GPS in
0.002 ms on Linux and 0.007 ms on Windows.

The one prerequisite that is still missing is the **change feed**. Without a
local inventory, an indexer must re-walk Telegram on every start, which is
unacceptable on a slow VPN. [TELEGRAM-ECOSYSTEM-RESEARCH.md](TELEGRAM-ECOSYSTEM-RESEARCH.md#11-upstream-v5-implementation-inventory-measured)
documents a proven design — an account-scoped SQLite inventory bootstrapped from
history, catching up above an independent high-water message ID, exposing
`changed(account, folder, ids)` notifications and revision tickets.

Recommended dependency order before any model choice: atomic downloads → local
inventory with change feed → metadata extraction → thumbnails → index build →
semantic search. Corpus size, metadata coverage and thumbnail distribution all
change the storage and latency budget, so model selection before that point would
be guesswork.

