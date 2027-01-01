# Telegram Drive Desktop (Tauri 2)

Native Windows WebView2 window for the existing React/Rust application. The shell launches the bundled backend without a console or browser, keeps the local-only ports, owns the backend process, and requests graceful shutdown on exit. Native file selection and external file drops use the existing upload queue. Tray menu offers show, hide, check for updates, and quit.

The same default data folder is used as the browser release: `%LOCALAPPDATA%\TelegramDrive\data`. A previous `DATA_DIR` override is honored. Close the old server before starting the desktop shell. Do not run both against one session. Browser UI preferences and transfer queues stored in browser localStorage are separate from the WebView2 profile. No session data is copied into builds or installers.

GitHub Actions creates an unsigned NSIS x64 installer plus a lockfile and checksums. Windows WebView2 is required; installer uses the download bootstrapper where needed. Existing v1.1.8 browser release remains available. Signed automatic updates are not enabled; the tray links to published GitHub releases.

The shell permits local navigation only, with HTTPS links opened externally and no remote Tauri IPC permissions. Native drag-drop, live Telegram sign-in, media playback and transfer behavior still need interactive Windows acceptance tests.
