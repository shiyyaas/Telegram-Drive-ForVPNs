# VPN removal audit

**Date:** 2027-01-02
**Status:** Research complete. The code and branding changes described here ship in this pull request.
**Scope:** Telegram Drive stops being a VPN-focused application and becomes a general-purpose, local-first file and media manager. This audit lists every VPN-specific feature, setting, dependency, assumption and label, and decides what to remove, keep or re-frame.
**Constraint:** The GitHub repository is **not** renamed. That needs separate approval.

## Contents

- [1. What "VPN-specific" means here](#1-what-vpn-specific-means-here)
- [2. Complete reference inventory](#2-complete-reference-inventory)
- [3. Decisions](#3-decisions)
- [4. Data and compatibility](#4-data-and-compatibility)
- [5. What we explicitly keep](#5-what-we-explicitly-keep)
- [6. Verification](#6-verification)
- [7. Remaining work](#7-remaining-work)

## 1. What "VPN-specific" means here

The repository was forked from a project aimed at users reaching Telegram from
inside a restrictive network through a VPN. That origin left three kinds of
traces, which must be treated differently:

1. **Branding** — the name, taglines and UI wording. Removed. Nothing depends on it.
2. **A networking setting** — an optional SOCKS5 proxy. This is *not* VPN-specific:
   SOCKS5 is used by corporate proxies, SSH tunnels, Tor, and self-hosted egress
   points too. Removing it would break real users for no gain. **Kept**, with
   neutral wording.
3. **Resilience behaviour** — multi-DC fallback, exponential backoff, flood-wait
   handling, adaptive polling, cached peer resolution, cursor paging. These are
   correct engineering for any high-latency or unreliable network, and the owner
   explicitly asked to preserve them. **Kept and re-framed.**

## 2. Complete reference inventory

| Location | Reference | Kind | Decision |
|---|---|---|---|
| `README.md` title and overview | "Telegram Drive (Optimized for VPNs)", "heavily optimized for users with low bandwidth accessing the Telegram API through a VPN", "VPN & Low-Bandwidth Optimizations" | Branding | Rewrite as a general-purpose local-first manager that works well on slow networks |
| `app/README.md` | Same product name in the frontend description | Branding | Rewrite |
| `CORE.md` overview | Same product name | Branding | Rewrite |
| `AGENTS.md` research policy and safety constraints | "VPN and network optimization", "Retain VPN optimizations" | Wording of a retained requirement | Re-frame as network resilience; keep every listed behaviour |
| `Design.md` | "proxy setup" retained in the auth flow, "Existing connection, proxy ... behaviour" | Design requirement | Keep the setting, neutral labels |
| `app/src/components/AuthWizard.tsx` | Tagline "Visual file workspace · VPN-optimized", proxy field on the sign-in screen | Branding + setting | New tagline, keep the field as an optional advanced input |
| `app/src/components/dashboard/SettingsModal.tsx` | "Check VPN or proxy settings", "SOCKS5 Proxy", "Optional local SOCKS5 proxy for VPN tunnels. Leave empty for direct connection." | Branding + setting | Neutral wording; keep functionality |
| `app/src/components/dashboard/Sidebar.tsx` | Tooltip "Settings & Proxy" | Label | "Settings" |
| `app/src/components/dashboard/FileExplorer.tsx` | Error hint "Check your Telegram connection or proxy settings" | Label | "Check your connection and try again" |
| `app/src/services/api.ts` | `setProxy` client method | API surface | Keep (public contract, used by the auth wizard) |
| `app/src-tauri/src/commands/auth.rs` | `SessionConfig { api_id, proxy_url }`, `cmd_set_proxy` | Implementation | Keep unchanged for data compatibility |
| `app/src-tauri/src/commands/network.rs` | DC reachability probe | General networking | Keep |
| `app/src-tauri/Cargo.toml` | `grammers-mtsender` feature `proxy` | Dependency | Keep (required by the retained setting) |
| `packaging/windows/installer.iss` | `AppId=TelegramDriveForVPNsDesktop`; `AppName=Telegram Drive` | Installer identity | **Keep the AppId** so upgrades replace the installed app instead of creating a second one; the display name is already neutral |
| `desktop/src-tauri/tauri.conf.json` | `productName: Telegram Drive Desktop`, identifier `io.shiyyaas.telegramdrive.desktop` | Shell identity | Keep (data path and update identity) |
| `CHANGELOG.md`, `release/*.md` | Historical VPN framing | Record of past releases | Leave history intact; new entries use the neutral name |
| `TelegramDriveForVPNs.png` | Screenshot asset filename | Asset | Keep the file (binary asset, referenced by README); renaming is cosmetic and can be done separately |
| `.github/workflows/*` | Workflow names and comments | CI | Neutral already; no change needed |

## 3. Decisions

**Removed**

- VPN framing from the product name, README, both frontend READMEs, `CORE.md`
  and `AGENTS.md`.
- The "VPN-optimized" tagline and every UI string that tells the user to check a
  VPN.

**Kept, with neutral wording**

- The optional SOCKS5 proxy, including its persisted `proxy_url` field and API.
  Rationale: it is a general networking capability, it is already part of the
  user data format, and its removal would break existing sessions that connect
  through a proxy.
- Every resilience mechanism the repository relies on.

**Re-framed**

- Optimisations that were described as VPN tuning are now described as what they
  are: behaviour for slow, high-latency or unreliable networks. No behaviour
  changes.

## 4. Data and compatibility

| Item | Guarantee |
|---|---|
| Telegram session files | Untouched. No re-login required. |
| `session_config.json` (`api_id`, `proxy_url`) | Same schema, same filename, same directory |
| `%LOCALAPPDATA%\TelegramDrive\data` | Unchanged default |
| Cache and inventory directories | New directories only; existing ones are read as before |
| Installer AppId | Unchanged, so an upgrade replaces the previous version |
| Installer output filename | Unchanged (`TelegramDrive-<version>-windows-x64-setup.exe`), so release provenance checks keep working |

## 5. What we explicitly keep

1. Multi-DC routing fallback and cached peer resolution.
2. Exponential backoff, flood-wait handling and chunk-level retries.
3. Adaptive network polling in the frontend.
4. Cursor pagination and direct message-ID retrieval.
5. Bandwidth accounting and the daily transfer budget.
6. The optional SOCKS5 proxy.

Removing any of these would trade real reliability for a cosmetic idea of
"general purpose". A general file manager still runs on hotel Wi-Fi and mobile
hotspots.

## 6. Verification

- `pnpm build` and `pnpm test` in `app/` must pass with no remaining VPN strings
  in the built UI (checked by grepping the build output).
- `cargo test --locked` and `cargo build --locked --release` in `app/src-tauri/`.
- A grep for `VPN`/`China` over `app/src` and `app/src-tauri/src` must return
  nothing. The check is scoped to product code and user-visible strings: it
  deliberately exempts this audit, the changelog and release notes (history), the
  research corpus (which discusses the old framing), the repository URL and the
  `TelegramDriveForVPNs.png` asset filename, and the installer `AppId`.
- The Windows packaging workflow must produce the same artifact names.

## 7. Remaining work

- Renaming the GitHub repository and the installer AppId are **explicitly out of
  scope** and need owner approval.
- The screenshot asset filename still contains the old name; cosmetic only.
- If the proxy setting is ever removed, it needs a migration plan for existing
  `session_config.json` files. It is not planned.
