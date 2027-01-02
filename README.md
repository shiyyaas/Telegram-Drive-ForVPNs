# Telegram Drive

**Telegram Drive** is an open-source application that turns your Telegram account into an unlimited, secure cloud storage drive. Built with a **React** SPA frontend and a **Rust** backend (using **Axum** for REST API services, **Actix Web** for media streaming, and **Grammers** for Telegram API integration).

Telegram Drive is built to stay usable on **slow, high-latency or unreliable networks**: custom network polling, automatic multi-DC fallback, exponential backoff retries and deep API optimizations that keep round trips to a minimum. An optional SOCKS5 proxy is available for networks that require one, but no VPN is needed or assumed.

![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)
![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20MacOS%20%7C%20Linux%20%7C%20Docker-blue)

![Auth Screen](TelegramDriveForVPNs.png)

## What is Telegram Drive?

Telegram Drive leverages the Telegram API to allow you to upload, organize, and manage files directly on Telegram's servers. It treats your "Saved Messages" and created Channels as folders, giving you a familiar file explorer interface for your Telegram cloud.

### Key Features

* **Unlimited Cloud Storage**: Utilizing Telegram's generous cloud infrastructure.
* **High Performance Grid**: Virtual scrolling handles folders with thousands of files instantly.
* **Media Streaming**: Stream video and audio files directly via a dedicated Actix streaming server without waiting for full downloads.
* **PDF Viewer**: Native in-app PDF preview with zoom, page navigation, and thumbnail sidebar.
* **Progressive File Loading**: Cursor-based pagination loads files progressively for responsive browsing on high-latency networks.
* **Drag & Drop**: Intuitive drag-and-drop upload and file management.
* **Keyboard Navigation**: Press `?` for the shortcut reference. Arrow keys move the selection, `Space` previews, `Ctrl+A` selects the visible scope, `Ctrl+F` focuses search, `Esc` backs out, and preview/player arrow keys step through neighbours.
* **Real Thumbnail Previews & Caching**: Telegram's own 320px thumbnail variants are requested instead of originals, then cached on disk per account and folder inside a bounded 512 MiB store for instant reloading.
* **Folder Management**: Create private Telegram channels as virtual folders to organize content.
* **Privacy Focused**: Telegram session data and API keys stay local or on your server. No third-party servers.

### Network resilience and low-bandwidth behaviour

The backend and frontend are tuned for the high latency, packet loss and connection instability that any mobile hotspot, hotel Wi-Fi or distant Telegram data centre produces:

* **Multi-DC Network Checks**: Attempts connections across 5 different Telegram Data Centers (DC1-DC5) to find the most stable route rather than relying on a single hardcoded IP.
* **Latency-Tolerant Timeouts**: TCP connection timeouts are 8s, so a slow route is not mistaken for a dead one.
* **Exponential Backoff & Retries**: Uploads, downloads, and RPCs are wrapped in custom retry handlers that automatically recover from broken pipes and connection drops.
* **Flood Wait Handling**: Automatically detects and handles Telegram API `FLOOD_WAIT` rate limits before transparently resuming operations.
* **O(1) Peer Resolution**: Implements an in-memory `HashMap` cache for Telegram peers, eliminating the need to iterate through hundreds of dialogs (saving 30+ seconds of API round trips on file operations).
* **Direct Message Fetching**: Replaced O(n) message iteration with targeted `get_messages_by_id` calls for instant file downloads and thumbnail generation.
* **Adaptive Polling**: Frontend network polling scales intelligently (30s to 45s) to reduce unnecessary background traffic while keeping UI state current.
* **Resilient Authentication**: Initial connections and session verification include retry loops to prevent accidental logouts on temporary network drops.
* **Local Inventory**: Folder listings are cached per account and folder. A revisit reads only the messages above the last scanned one, so already-cached pages are served from disk instead of walking the history again; pages beyond the cached range are fetched lazily, and one bounded head request still runs so the cache cannot go stale on new uploads.
* **Atomic, Resumable Downloads**: Transfers land in a partial file, resume at 512 KiB chunk boundaries, and are size-verified before publication. The final move is a same-volume rename, or a copy to a staging file beside the destination followed by a rename, so an interrupted transfer never leaves a truncated file that looks complete.

## Screenshots

| Dashboard | File Preview |
|-----------|--------------|
| ![Dashboard](https://raw.githubusercontent.com/caamer20/Telegram-Drive-ForVPNs/refs/heads/main/screenshots/DashboardWithFiles.png) | ![Preview](https://raw.githubusercontent.com/caamer20/Telegram-Drive-ForVPNs/refs/heads/main/screenshots/ImagePreview.png) |

| Grid View | Authentication |
|-----------|----------------|
| ![Dark Mode](https://raw.githubusercontent.com/caamer20/Telegram-Drive-ForVPNs/refs/heads/main/screenshots/DarkModeGrid.png) | ![Login](https://raw.githubusercontent.com/caamer20/Telegram-Drive-ForVPNs/refs/heads/main/screenshots/LoginScreen.png?raw=true) |

| Audio Playback | Video Playback |
|----------------|----------------|
| ![Audio Playback](https://raw.githubusercontent.com/caamer20/Telegram-Drive-ForVPNs/refs/heads/main/screenshots/AudioPlayback.png?raw=true) | ![Video Playback](https://raw.githubusercontent.com/caamer20/Telegram-Drive-ForVPNs/refs/heads/main/screenshots/VideoPlayback.png?raw=true) |

| Auth Code Screen | Upload Example |
|------------------|-------------|
| ![Auth Code Screen](TelegramDriveForVPNs.png) | ![Upload Example](https://raw.githubusercontent.com/caamer20/Telegram-Drive-ForVPNs/refs/heads/main/screenshots/UploadExample.png?raw=true) |

| Folder Creation | Folder List View |
|-----------------|------------------|
| ![Folder Creation](https://raw.githubusercontent.com/caamer20/Telegram-Drive-ForVPNs/refs/heads/main/screenshots/FolderCreation.png?raw=true) | ![Folder List View](https://raw.githubusercontent.com/caamer20/Telegram-Drive-ForVPNs/refs/heads/main/screenshots/FolderListView.png?raw=true) |

## Tech Stack & Architecture

* **Frontend**: React 19, TypeScript, Vite, Tailwind CSS, Framer Motion, TanStack Query, TanStack Virtual, PDF.js
* **Backend**: Rust
  * **Axum**: REST API and web server (default port `8550`)
  * **Actix Web**: High-performance media streaming server (port `14201`)
  * **Grammers**: Pure-Rust Telegram client implementation
  * **SQLite**: Local session persistence (`telegram.session`)
* **Package Manager**: `pnpm`

### Network Ports & Architecture

```
┌─────────────────────────────────────────────────────────┐
│                      Browser / UI                       │
│              (Vite Dev Server: Port 1420)               │
└────────────┬──────────────────────────────┬─────────────┘
             │                              │
   /api REST requests               Media Streaming
             │                              │
             ▼                              ▼
┌──────────────────────────┐   ┌──────────────────────────┐
│     Axum REST Server     │   │  Actix Streaming Server  │
│       (Port 8550)        │   │       (Port 14201)       │
└────────────┬─────────────┘   └────────────┬─────────────┘
             │                              │
             └──────────────┬───────────────┘
                            │
                            ▼
               ┌─────────────────────────┐
               │  Grammers MTProto Client│
               └────────────┬────────────┘
                            │
                            ▼
               ┌─────────────────────────┐
               │   Telegram Data Center  │
               └─────────────────────────┘
```

## Native Windows desktop (Tauri 2)

The [native Windows desktop application v1.3.0](https://github.com/shiyyaas/Telegram-Drive-ForVPNs/releases/tag/v1.3.0) is implemented in [desktop/](desktop/README.md). It bundles the same React frontend and headless Rust backend, automatically manages the local backend, and includes native drag and drop and a tray menu. The existing v1.1.8 browser-based package remains available. See [native desktop builds](https://github.com/shiyyaas/Telegram-Drive-ForVPNs/actions/workflows/tauri-desktop.yml).

## Windows application

The [Windows package workflow](https://github.com/shiyyaas/Telegram-Drive-ForVPNs/actions/workflows/windows-package.yml) remotely builds the React frontend and Rust backend, runs tests, smoke-tests the staged app, and uploads an unsigned per-user installer, a portable ZIP and SHA-256 checksums. No Telegram credentials are needed.

- **Installer:** install, then open Telegram Drive from the Start menu.
- **Portable:** extract the ZIP completely and run `Launch Telegram Drive.cmd`.
- The packaged frontend opens in the default browser; keep the server console running and press Ctrl+C to stop it.
- Desktop mode uses loopback ports 8550 and 14201. Existing processes using those ports must be stopped first.
- Data defaults to `%LOCALAPPDATA%\TelegramDrive\data`. Downloads go into individual folders in `data\downloads`. Uninstalling does not remove this directory.
- To reuse a previous local session, first back up the old data directory and stop the old application. Set `DATA_DIR` to the existing directory before running `TelegramDrive.exe --desktop`. There is no automatic migration or copying of credentials.
- The workflow does not publish a GitHub Release automatically. Real Telegram sign-in, file transfers and playback need a manual acceptance test before public distribution.

## Getting Started

### Prerequisites

* **Node.js (v20+)**: Required for building and running the frontend interface.
* **pnpm (v10+)**: Package manager used across the frontend repository (`corepack enable` or `npm i -g pnpm`).
* **Rust (latest stable)**: Required to compile the Rust backend. Install via [rustup](https://rustup.rs/):
  * **macOS/Linux:** `curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh`
  * **Windows:** Download and run `rustup-init.exe` from [rustup.rs](https://rustup.rs/)
* **Docker (Optional)**: For running containerized server deployments.
* **Telegram API Credentials**: You need your own API ID and API Hash to communicate with Telegram's servers.
  1. Log into [my.telegram.org](https://my.telegram.org).
  2. Go to "API development tools" and create a new application to retrieve your `api_id` and `api_hash`.

### Installation & Development

1. **Clone the repository**
   ```bash
   git clone https://github.com/shiyyaas/Telegram-Drive-ForVPNs.git
   cd Telegram-Drive-ForVPNs
   ```

2. **Install Frontend Dependencies**
   ```bash
   cd app
   pnpm install
   ```

3. **Run the Application**

   * **Option A: Run Frontend & Backend separately for development**

     Terminal 1 (Backend Axum & Actix server on port 8550 and 14201):
     ```bash
     cd app/src-tauri
     cargo run
     ```

     Terminal 2 (Frontend Vite dev server on port 1420):
     ```bash
     cd app
     pnpm dev
     ```

     Open `http://localhost:1420` in your browser.

   * **Option B: Run with Docker**
     ```bash
     docker build -t telegram-drive .
     docker run -p 127.0.0.1:8550:8550 -v telegram_data:/app/data telegram-drive
     ```

     Open `http://localhost:8550` in your browser. Docker media streaming is not yet validated: the streaming server binds to loopback inside the container. For the full application, prefer the local development setup until packaging and streaming are tested.

4. **Production Build**

   * **Build Frontend Assets:**
     ```bash
     cd app
     pnpm build
     ```
     This generates optimized static files in `app/dist`.

   * **Build Release Backend Server Binary:**
     ```bash
     cd app/src-tauri
     cargo build --release
     ```
     The binary will be generated at `app/src-tauri/target/release/app`.

## Configuration & Environment Variables

The backend server reads configuration from environment variables:

| Variable | Description | Default |
|----------|-------------|---------|
| `PORT` | HTTP port for the Axum REST API and web server | `8550` |
| `STATIC_DIR` | Path to static frontend build directory (`app/dist`) | `../app/dist` (relative to the server working directory; set explicitly for production) |
| `DATA_DIR` | Base directory for storing `telegram.session`, `session_config.json`, and the `cache/` folder for thumbnails and previews | Relative `data/` directory or `/app/data` in Docker |
| `RUST_LOG` | Logging filter level (e.g. `info`, `debug`, `app=debug`) | `info` |

## Local Data and Build Safety

The repository contains source code and application assets only. Telegram stores uploaded files; the Rust backend uses the directory selected by `DATA_DIR` (default: relative `data/`) for the Telegram session, session configuration, thumbnails and previews.

- Keep `DATA_DIR` outside the repository when possible. Never commit Telegram session files, API credentials, personal photos, or local caches.
- GitHub Actions validates the frontend and Rust backend from the committed sources. It does not require Telegram credentials or create a public release.
- The original Tauri publishing workflows are retired. The Windows package uses the current Rust server and React frontend, with a local browser launcher.
- The legacy development/server mode binds to all interfaces with permissive CORS; do not expose it to untrusted networks. Windows desktop mode restricts both backend ports to loopback and rejects cross-origin API requests.

## Open Source & License

This project is **Free and Open Source Software**. You are free to use, modify, and distribute it under the **MIT License**.

---
*Disclaimer: This application is not affiliated with Telegram FZ-LLC. Use responsibly and in accordance with Telegram's Terms of Service.*

<div align="center">
  <!-- PayPal -->
  <div style="margin: 15px 0;">
    <a href="https://www.paypal.me/Caamer20">
      <img src="https://raw.githubusercontent.com/stefan-niedermann/paypal-donate-button/master/paypal-donate-button.png" alt="Donate with PayPal" width="200">
    </a>
    <div style="font-size: 14px; margin-top: 8px;">paypal.me/Caamer20</div>
  </div>

  <!-- Litecoin -->
  <div style="margin: 15px 0;">
    <a href="litecoin:ltc1q6wkr5ac4u0pxx4hx7xgwn0gsaku25ws0df73rp">
      <img src="https://img.shields.io/badge/Donate-LTC-345D9D?style=for-the-badge&logo=litecoin&logoColor=white" alt="Donate LTC">
    </a>
    <div style="font-family: monospace; font-size: 13px; margin-top: 8px; word-break: break-all;">
      ltc1q6wkr5ac4u0pxx4hx7xgwn0gsaku25ws0df73rp
    </div>
  </div>

  <!-- Bitcoin -->
  <div style="margin: 15px 0;">
    <a href="bitcoin:bc1q5pt7m2fk6w0dzsnf6vvd5k6nw5k44785286ujy">
      <img src="https://img.shields.io/badge/Donate-BTC-F7931A?style=for-the-badge&logo=bitcoin&logoColor=white" alt="Donate BTC">
    </a>
    <div style="font-family: monospace; font-size: 13px; margin-top: 8px; word-break: break-all;">
      bc1q5pt7m2fk6w0dzsnf6vvd5k6nw5k44785286ujy
    </div>
  </div>
</div>
