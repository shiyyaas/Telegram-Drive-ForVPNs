## Real thumbnails, scoped caches and faster paging

This release fixes how Telegram Drive obtains and stores previews, which is what makes large galleries practical on a slow VPN.

- **Real Telegram thumbnails.** Gallery tiles now ask Telegram for its own 320 px thumbnail variant instead of downloading the original file. Media without a usable variant shows a file icon rather than transferring the original.
- **Account-scoped, bounded cache.** Thumbnails and previews live under `%LOCALAPPDATA%\TelegramDrive\data\cache\<account>\<folder>\`, are written atomically, and are trimmed oldest-first beyond 512 MiB. Logout clears them, so a second account cannot read the first account's media.
- **Cursor-based paging.** After the first page, the gallery continues from the previous page's message cursor, so scrolling a deep folder no longer re-walks its history over the VPN.
- **No lost gallery on a dropped page.** If a background page fails, the files already loaded stay on screen and a reload button appears instead of a full-page error.
- **Preview and player navigation.** Arrow keys or the header buttons step to the previous or next file, with a position counter.
- **Shortcut reference.** Press `?` (or the toolbar keyboard button) for the full shortcut list.
- **Downloads queue up.** Download, bulk download and "download folder" now enqueue into the transfer tray instead of blocking on a modal request.
- **Cache accounting fixes.** The size check no longer walks the cache directory on every write, and an in-flight `.part` download can no longer be counted or evicted mid-transfer.

Your existing Telegram session directory remains unchanged: `%LOCALAPPDATA%\TelegramDrive\data` (or your configured `DATA_DIR`). Close the previous application before installing. The native Windows x64 installer is unsigned; signed automatic updates are not enabled.

### Verification

Publication requires a successful [application validation](https://github.com/shiyyaas/Telegram-Drive-ForVPNs/actions/runs/53309438200), [Windows package validation](https://github.com/shiyyaas/Telegram-Drive-ForVPNs/actions/runs/53309438279), and [native installer build and smoke test](https://github.com/shiyyaas/Telegram-Drive-ForVPNs/actions/runs/53309438254). The release includes the installer and its SHA-256 checksum.

The unit tests use synthetic data and a temporary cache directory. Live Telegram operations, actual VPN transfer volumes, visual acceptance on every layout, accessibility with a screen reader, and performance on older hardware have not been independently verified for this release. Bandwidth figures in [MEDIA-CACHE-RESEARCH.md](https://github.com/shiyyaas/Telegram-Drive-ForVPNs/blob/main/MEDIA-CACHE-RESEARCH.md) are labelled as derived arithmetic, not measurements.
