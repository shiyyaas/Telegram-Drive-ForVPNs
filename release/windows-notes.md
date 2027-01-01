## Windows desktop release

The existing React frontend and Rust backend are now packaged together for Windows x64. Launch Telegram Drive from the installer shortcut or extract the portable ZIP and run `Launch Telegram Drive.cmd`. The interface opens in your default browser and the backend runs on your computer only in desktop mode.

### Downloads

- Windows x64 installer (per-user, no administrator required)
- Windows x64 portable ZIP
- SHA-256 checksums for both packages

### What's new

- Local desktop startup with bundled frontend and native Windows file selection.
- Loopback-only desktop API and media listeners, with local-origin checks.
- Separate local session and download storage; installation and uninstallation do not migrate or delete existing Telegram data.
- Repository cleanup and automated GitHub Actions build/test workflow.

### Data and compatibility

The default data directory is `%LOCALAPPDATA%\TelegramDrive\data`. Existing session data is not migrated automatically. To reuse a previous session, back it up, stop the old application, and specify its path using `DATA_DIR` before starting the new desktop application.

The installer is unsigned and may trigger Windows reputation warnings. The interface uses your default browser; keep the server console running.

### Verification

[Windows package build and logs](https://github.com/shiyyaas/Telegram-Drive-ForVPNs/actions/runs/53120059329) passed frontend compilation, Rust tests and release compilation, packaged server startup, loopback/access-control checks, installer compilation, and artifact generation. Real Telegram sign-in, file transfers, PDF preview and playback have not been manually tested in this packaged build.
