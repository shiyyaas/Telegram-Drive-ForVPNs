# Telegram Drive — Project scope

Telegram Drive is a local-first desktop/web interface for organizing files in a user's Telegram account, with particular attention to low-bandwidth and unreliable networks. It is a general-purpose file and media manager: no VPN is required, and the optional SOCKS5 proxy is for networks that need one.

## Product scope

- Browse Saved Messages and Drive-managed private Telegram channels as folders; upload, download, organize, preview, and stream files.
- Provide a responsive, original visual workspace with grid/list and alternative gallery layouts, media filters, inspector, and transfer queue.
- Preserve persistent Telegram authentication and local application data across updates. Files are stored on Telegram; local session credentials, caches, and settings stay on the user's device.
- Minimize network round trips, repeated thumbnail fetches, and avoidable full-file downloads. Respect Telegram rate limits and handle connection instability.
- Maintain the React/TypeScript/Vite frontend, Rust Axum/Actix backend using Grammers and local SQLite session persistence, and Tauri 2 native Windows desktop shell. Retain the existing browser-based package and local API.
- AI-powered metadata and image search are future, optional local features. Existing search must remain usable without AI. The thumbnail acquisition and account-scoped cache prerequisites for AI search were implemented in v1.3.0; verified model licensing, a measured prototype, and benchmarks are still required before any AI feature decision.

## Constraints

- Develop with privacy and user-data preservation first. Never upload Telegram credentials, sessions, or personal files to GitHub Actions or an external AI service.
- Keep the desktop backend local and avoid introducing paid/cloud dependencies without the owner's approval.
- Conduct official builds, validation, research builds, and requested releases on GitHub Actions. See [AGENTS.md](AGENTS.md).
- The scope does not authorize new features merely because they appear in research; implementation and release decisions remain with the owner.

## Research and design index

| Document | Scope | Status |
|---|---|---|
| [Design.md](Design.md) | Original visual workspace design specification | Redesigned workspace released |
| [IMPLEMENTATION-RESEARCH.md](IMPLEMENTATION-RESEARCH.md) | Frontend redesign, gallery algorithms, data correctness, and verification plan | Research completed; core redesign released in v1.2.0 |
| [PLAYBACK-RESEARCH.md](PLAYBACK-RESEARCH.md) | WebView codec support, chunk-aligned seeking, hardware acceleration, and a comparison of `<video>`, MP4Box+MSE, Rust remux, FFmpeg and libVLC | Keep the current player; capability detection and a pure-Rust remux are the next steps |
| [INVENTORY-QUEUE-RESEARCH.md](INVENTORY-QUEUE-RESEARCH.md) | Why folder navigation re-reads Telegram, the local inventory design now implemented, and the deferred durable transfer queue | Inventory implemented; durable queue designed and deferred |
| [VPN-REMOVAL-AUDIT.md](VPN-REMOVAL-AUDIT.md) | Every VPN-specific feature, setting, dependency and label, with a remove/keep/re-frame decision | Branding removed, proxy and resilience behaviour retained |
| [AI-SEARCH-RESEARCH.md](AI-SEARCH-RESEARCH.md) | Eagle and open-source alternatives, thumbnail indexing, local models, storage, privacy, evaluation and roadmap | Research completed; thumbnail/cache prerequisites resolved in v1.3.0; model evaluation and runtime benchmarks pending |
| [MEDIA-CACHE-RESEARCH.md](MEDIA-CACHE-RESEARCH.md) | Telegram thumbnail variants, cache identity and bounds, listing pagination, and remaining transport costs | Implemented and unit-tested in v1.3.0; live slow-network measurements pending |
| [ORIGINAL-MEDIA-RESEARCH.md](ORIGINAL-MEDIA-RESEARCH.md) | Original-byte and metadata preservation, why document uploads carry no thumbnail, measured client-side thumbnail cost, bounded partial reads for video previews, format and decoder licensing, inspector metadata, plus code-verified behaviour, measured EXIF coverage and the index prerequisite chain | Research completed; measured on CI; no implementation approved |
| [Original-media checklist](MEDIA-CACHE-RESEARCH.md#10-future-research-original-media-thumbnails-previews-and-metadata) | Working checklist derived from the same gap analysis | Items answered in ORIGINAL-MEDIA-RESEARCH.md; live-Telegram verification still open |
| [MOBILE-APP-RESEARCH.md](MOBILE-APP-RESEARCH.md) | Android-first feasibility, shared architecture, Telegram integration, mobile UX, transfer lifecycle, media/AI, security, benchmarking and distribution | Research plan; not yet evaluated or approved for implementation |
| [MOBILE-FINDINGS.md](MOBILE-FINDINGS.md) | Android audit, measured cross-compilation and emulator runtime results (backend serves on-device in 8.5 MB resident), architecture comparison, background-transfer rules, storage, mobile UX, security and distribution gates | Findings recorded; no framework committed; Tauri shell prototype gate pending |
| [TELEGRAM-ECOSYSTEM-RESEARCH.md](TELEGRAM-ECOSYSTEM-RESEARCH.md) | Original upstream, closely related forks, alternative Telegram storage apps, playback engines and feature opportunities, plus code-level verification of upstream modules, licensing facts, our own verified defects, an ad module to reject and an integration roadmap | Source-level review complete; benchmarks and the owner licensing decision still open |

Update this index when adding or extending research. Document unresolved blockers, experiment conditions, measured results, sources, limitations, and recommendations in the relevant study or a linked issue-specific research document.

## Related documentation

- [README.md](README.md) — features, architecture, installation, and usage
- [AGENTS.md](AGENTS.md) — mandatory research, engineering, remote-build, release, and GitHub delivery rules
- [MEDIA-CACHE-RESEARCH.md](MEDIA-CACHE-RESEARCH.md) — thumbnail acquisition, cache identity and bounds, listing pagination
- [ORIGINAL-MEDIA-RESEARCH.md](ORIGINAL-MEDIA-RESEARCH.md) — original-media fidelity, client-side thumbnails, video previews, metadata
- [MOBILE-APP-RESEARCH.md](MOBILE-APP-RESEARCH.md) and [MOBILE-FINDINGS.md](MOBILE-FINDINGS.md) — Android feasibility plan and its findings
- [TELEGRAM-ECOSYSTEM-RESEARCH.md](TELEGRAM-ECOSYSTEM-RESEARCH.md) — upstream, forks and alternatives, with code-level verification and licensing facts
- [CHANGELOG.md](CHANGELOG.md) — release history
- [Desktop README](desktop/README.md) — native Windows desktop packaging and application behavior
