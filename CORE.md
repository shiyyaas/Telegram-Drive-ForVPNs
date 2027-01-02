# Telegram Drive — Project scope

Telegram Drive (Optimized for VPNs) is a local-first desktop/web interface for organizing files in a user's Telegram account, with particular emphasis on low-bandwidth and unreliable VPN connections.

## Product scope

- Browse Saved Messages and Drive-managed private Telegram channels as folders; upload, download, organize, preview, and stream files.
- Provide a responsive, original visual workspace with grid/list and alternative gallery layouts, media filters, inspector, and transfer queue.
- Preserve persistent Telegram authentication and local application data across updates. Files are stored on Telegram; local session credentials, caches, and settings stay on the user's device.
- Minimize network round trips, repeated thumbnail fetches, and avoidable full-file downloads. Respect Telegram rate limits and handle connection instability.
- Maintain the React/TypeScript/Vite frontend, Rust Axum/Actix backend using Grammers and local SQLite session persistence, and Tauri 2 native Windows desktop shell. Retain the existing browser-based package and local API.
- AI-powered metadata and image search are future, optional local features. Existing search must remain usable without AI. The proposed AI search approach requires thumbnail and account-scoped cache fixes, verified model licensing, and benchmarks before implementation decisions.

## Constraints

- Develop with privacy and user-data preservation first. Never upload Telegram credentials, sessions, or personal files to GitHub Actions or an external AI service.
- Keep the desktop backend local and avoid introducing paid/cloud dependencies without the owner's approval.
- Conduct official builds, validation, research builds, and requested releases on GitHub Actions. See [AGENTS.md](AGENTS.md).
- The scope does not authorize new features merely because they appear in research; implementation and release decisions remain with the owner.

## Research and design index

| Document | Scope | Status |
|---|---|---|
| [Design.md](Design.md) | Original visual workspace design specification | Redesigned workspace released |
| [IMPLEMENTATION-RESEARCH.md](IMPLEMENTATION-RESEARCH.md) | Frontend redesign, gallery algorithms, VPN data correctness, and verification plan | Research completed; core redesign released in v1.2.0 |
| [AI-SEARCH-RESEARCH.md](AI-SEARCH-RESEARCH.md) | Eagle and open-source alternatives, thumbnail indexing, local models, storage, privacy, evaluation and roadmap | Research completed; implementation and runtime benchmarks pending |

Update this index when adding or extending research. Document unresolved blockers, experiment conditions, measured results, sources, limitations, and recommendations in the relevant study or a linked issue-specific research document.

## Related documentation

- [README.md](README.md) — features, architecture, installation, and usage
- [AGENTS.md](AGENTS.md) — mandatory research, engineering, remote-build, release, and GitHub delivery rules
- [CHANGELOG.md](CHANGELOG.md) — release history
- [Desktop README](desktop/README.md) — native Windows desktop packaging and application behavior
