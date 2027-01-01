## Native Windows desktop release

Telegram Drive now opens in a dedicated Tauri 2 Windows application window. The bundled React frontend and Rust backend run locally, without opening a separate browser or console.

- Automatic startup and shutdown of the local backend.
- Windows file picker, external drag-and-drop support, and tray controls.
- Local-only API and media listeners.
- Existing Telegram data directory remains in place: `%LOCALAPPDATA%\TelegramDrive\data` (or a configured `DATA_DIR`).
- Per-user NSIS installer with WebView2 installation support.

Close the previous browser-based server before launching the native version. The application shares the session directory, but WebView2 uses a separate profile for browser UI preferences and transfer queues. No personal files, Telegram sessions or credentials are included in this release.

### Verification

[Native Windows build and logs](https://github.com/shiyyaas/Telegram-Drive-ForVPNs/actions/runs/53124039523) passed React compilation, Rust tests, backend and Tauri compilation, installer installation, WebView page load, loopback binding and shutdown checks. The installer is unsigned; signed auto-updates are not enabled. Real Telegram login, drag-and-drop, transfers and playback still need interactive testing.

The [v1.1.8 browser-based release](https://github.com/shiyyaas/Telegram-Drive-ForVPNs/releases/tag/v1.1.8) remains available as a fallback.
