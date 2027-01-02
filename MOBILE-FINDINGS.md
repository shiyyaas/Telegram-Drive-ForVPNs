
---

# Part II — Research findings

**Date:** 2027-01-02
**Status:** Evidence gathered for the architecture decision. No mobile
implementation exists, no framework has been committed to, and nothing has been
packaged, signed or published.
**Evidence classes:** *measured* (this project's CI), *primary* (vendor
documentation, protocol schema, source code) and *inferred* (reasoning from the
two). Nothing here was validated on a physical device or a live Telegram account.

## 11. Repository audit: what is portable and what is not

| Component | Size | Mobile-relevant status |
|---|---|---|
| `app/src-tauri` (headless backend) | 3 298 lines Rust | **Portable as-is**: builds and links for three Android ABIs (§12). Uses no Windows APIs; `desktop.rs` is `cfg!(windows)`-guarded. |
| `desktop/src-tauri` (native shell) | 168 lines Rust | **Windows-only by design**: spawns a bundled `.exe` child process, waits on TCP 8550, creates a tray icon, uses `std::os::windows::process::CommandExt` and `windows_subsystem`. None of this exists on Android. |
| `app/src` (React UI) | 7 728 lines TS/TSX | Reusable in a WebView, but desktop-shaped: 12 responsive utility usages in total, three-pane layout, mouse-oriented context menus, single `viewport` meta tag and no safe-area handling. Virtualisation already exists (`@tanstack/react-virtual` in `FileExplorer.tsx`), which is the expensive part. |
| `app/src/services/api.ts` | 1 file | Already centralised. `getBaseUrl()` returns a relative `/api` unless the page runs on a dev port, so a same-origin loopback server keeps every call unchanged. |

Three coupling facts decide the mobile architecture:

1. **The backend is a server, not a library.** `create_router` builds an Axum
   router with 26 routes, and `main.rs` also starts an Actix server on
   `14201` for range streaming. On mobile both must either run in-process (with
   lifecycle ownership) or be replaced by direct calls.
2. **Ports are fixed** (`8550`, `14201`) and the desktop shell refuses to start
   when they are busy. Two apps on one device, or a retry after a crash, can
   collide; mobile needs dynamic port selection or in-process invocation.
3. **Credentials are already user-supplied.** `AuthWizard.tsx` collects
   `api_id`/`api_hash` and `auth.rs` stores them beside the session, so no
   Telegram application secret is embedded in the product. That property is
   preserved on mobile and is a genuine privacy advantage, but it also means
   onboarding must explain how to obtain an `api_id`.

## 12. Measured cross-compilation and runtime results

Workflow: [`.github/workflows/research-mobile.yml`](.github/workflows/research-mobile.yml).
Runs: [53315118136](https://github.com/shiyyaas/Telegram-Drive-ForVPNs/actions/runs/53315118136)
and [53314277430](https://github.com/shiyyaas/Telegram-Drive-ForVPNs/actions/runs/53314277430).

### 12.1 Build and link results

Built with Rust 1.101.0, NDK r30 (`27.x`), API level 24, `--release`, not stripped,
on `ubuntu-latest`.

| Target | Spike (Tokio + Grammers + native SQLite) | Full headless backend | Result |
|---|---|---|---|
| `aarch64-linux-android` (arm64-v8a) | 2 416 936 B | 21 950 352 B | pass |
| `x86_64-linux-android` (x86_64) | 2 259 376 B | 21 175 832 B | pass |
| `armv7-linux-androideabi` (armeabi-v7a) | 2 071 044 B | 16 035 728 B | pass |

The spike links `grammers-client`, `grammers-session` (which compiles native
SQLite through `cc`) and Tokio; a failure there would have meant a native
dependency problem. The headless backend adds Axum, Actix Web, `tower-http` and
`env_logger`, and still builds unchanged. The only diagnostic was one
`deprecated` warning, not an error.

Sizes are before stripping, per-ABI, and exclude the frontend assets and any
WebView shell. They are the right order of magnitude for a release APK that
ships one ABI per artifact.

### 12.2 Runtime on an Android userspace

See §21.1 for the outcome of the emulator smoke test, which pushes the x86_64
build into an API 34 emulator, starts it, forwards both ports and probes
`/api/health`.

### 12.3 What this does and does not prove

Proven: the dependency tree has no Windows-only, desktop-only or
musl-only assumption that blocks Android, native SQLite compiles with the NDK,
and no source change was needed to reach a linkable Android binary on three
ABIs.

Not proven: on-device behaviour (no physical device was involved), battery and
thermal cost, background execution, file-system and permission behaviour, real
WebView rendering, or Telegram authentication on a phone. A green build is a
gate passed, not a product.

## 13. Architecture options

| Option | What it reuses | Evidence | Main risks |
|---|---|---|---|
| **A. Tauri 2 mobile + existing React UI + Rust in-process** | React UI, all Rust logic, one language for the core | Tauri 2 targets Android and iOS; `tauri-plugin-localhost` exists precisely to expose app assets through a loopback server; the Rust core already cross-compiles (§12) | Tauri mobile plugin coverage per platform must be checked one by one; in-process server lifecycle; WebView performance on low-end devices |
| **B. Kotlin + Jetpack Compose + Rust core over UniFFI** | Rust core only; new UI | Full native control of foreground services, SAF, share sheet, notifications; UniFFI generates Kotlin bindings from Rust | A second UI codebase and design system; bridge design and error mapping; larger long-term maintenance |
| **C. Flutter + Rust core (flutter_rust_bridge)** | Rust core only; new UI | Mature Dart↔Rust bridge, single UI codebase for Android+iOS | Third language/toolchain; UI must be rebuilt; no reuse of React design tokens |
| **D. Keep the headless server + system browser** | Everything | Zero new code; the desktop shell already works this way | Not an app: no background transfers, no notifications, no share sheet, poor UX on phones. Rejected as a product path (it remains the Docker/self-host mode). |

**Recommendation: A first, with B as the documented fallback.** Option A is the
only one that reuses both the existing UI and the existing Rust logic, and the
one hard prerequisite — "does the core compile and run on Android?" — is already
answered. Its risk is concentrated in Tauri's mobile plugin matrix and in the
WebView UI, both of which are testable in one narrow prototype:

- one screen (gallery), one transfer (upload one file), one permission (photo
  picker), one background behaviour (transfer continues while the screen is off);
- measured on a low-end device, not only on an emulator.

If that prototype shows WebView scrolling or memory unacceptable, or if a
required plugin (background service, share intent, file access) has no mobile
support, option B becomes the recommendation — with the Rust core unchanged,
because §12 removed the platform risk from the core itself.

Two sub-decisions inside option A:

- **Server or direct calls?** Keep the loopback server for the first prototype
  (`tauri-plugin-localhost` + existing `api.ts`), because it needs no frontend
  changes. Long term, replace `fetch` calls with Tauri commands to remove a
  listening socket from a phone; `api.ts` is the single file to change.
- **Port choice.** Bind `127.0.0.1` on an ephemeral port and hand the URL to the
  WebView; never hard-code 8550 on mobile.

## 14. Telegram integration and cross-device behaviour

- **Per-device authorization, no copying.** Each install authorizes its own
  session with the user's `api_id`/`api_hash` and login code. Never transfer a
  desktop session file to a phone; the schema and Telegram's own clients treat a
  session as a device. `grammers-session` already provides SQLite-backed
  storage, which is what survives process death (§12).
- **Two-step verification and QR login** exist in the protocol
  (`auth.checkPassword`, `auth.exportLoginToken` in
  <https://core.telegram.org/schema>); the desktop app implements the code path
  today, and mobile should add the QR path only if the prototype shows it is
  needed.
- **Cross-device semantics are Telegram's, not ours.** The library lives in
  Telegram, so a file uploaded on the phone appears on the desktop through the
  normal update flow. The rules that matter are already documented in this
  repository: composite source/message identity, verified mutation guards,
  stale-response handling, and Drive-managed source checks before destructive
  operations. Mobile must reuse them, not invent a parallel scheme.
- **No external sync database.** Telegram is the source of truth for files. Local
  state (transfer queue, cache, settings, derived metadata) stays device-local;
  a shared cloud database would add privacy cost and a second failure domain
  without evidence of need.
- **Rate limits and flood waits** apply identically on mobile
  (`FLOOD_WAIT_X`, `FLOOD_PREMIUM_WAIT_X`, per
  <https://core.telegram.org/api/files>), and the desktop backoff logic is
  reusable. Mobile adds one new failure mode: the OS suspending the process
  mid-request (§15).

## 15. Background transfers and lifecycle

This is the single biggest mobile-specific risk, and the documentation is
unambiguous.

- **Doze suspends networking.** "While in Doze … Suspends network access …
  Doesn't let `JobScheduler` run." (https://developer.android.com/training/monitoring-device-state/doze-standby)
  A permanently connected MTProto session is therefore impossible to guarantee.
- **`dataSync` foreground services are time-limited.** From Android 15
  (API 35): "The system permits an app's `dataSync` services to run for a total
  of 6 hours in a 24-hour period, after which the system calls the running
  service's `Service.onTimeout(int, int)` … you cannot start another `dataSync`
  foreground service unless the user has brought your app to the foreground."
  (https://developer.android.com/about/versions/15/behavior-changes-15)
  For a file manager whose whole purpose is moving large files, a 6-hour ceiling
  is a product constraint, not an implementation detail.
- **User-initiated data transfer jobs are the designed answer.**
  "UIDT jobs are intended for longer-duration data transfers that are initiated
  by the device user … require a notification, start immediately, and may be able
  to run for an extended period of time as system conditions allow. You can run
  several user-initiated data transfer jobs concurrently."
  (https://developer.android.com/develop/background-work/background-tasks/uidt)
  They need `RUN_USER_INITIATED_JOBS`, `setUserInitiated(true)` and a network
  request, and they are exempt from the usual job quotas
  (https://developer.android.com/reference/android/app/job/JobInfo.Builder).

Recommended transfer model, in priority order:

1. **Foreground transfers while the app is visible** — the primary experience,
   with a progress notification and an explicit "keep screen on" affordance for
   slow links.
2. **UIDT job for long transfers the user explicitly started**, with a
   notification, pause/cancel, and size estimate (`setEstimatedNetworkBytes`).
3. **No silent background polling.** The gallery refreshes when the app is
   opened or when the user pulls to refresh; Telegram update catch-up handles
   what was missed.
4. **Persistent, resumable queue.** Every transfer is a row in local storage with
   state, byte offsets and a retry budget; on restart the queue is reconciled,
   and a partial file is either resumed (if the protocol position is known) or
   discarded and restarted. Telegram's `upload.getFile` offsets make resume
   possible for downloads; uploads are re-sent whole unless `saveFilePart`
   offsets prove otherwise for the specific part.
5. **Known limitation to state in the UI:** while the device is dozing, transfers
   pause. The app must show "waiting for the device" rather than a fake progress
   bar, and must never claim background reliability it cannot deliver.

## 16. Storage, imports and exports

- **Import with the Photo Picker** for camera-roll media: "a built-in way to
  grant your app access to only selected images and videos, instead of their
  entire media library", with "persistent media access" and "opt-in EXIF
  location metadata"
  (https://developer.android.com/training/data-storage/shared/photopicker).
  The EXIF opt-in matters for §18: if the user does not grant location metadata,
  the imported file will not carry GPS, and the app must not pretend otherwise.
- **Import files and folders with the Storage Access Framework**
  (`ACTION_OPEN_DOCUMENT`, `ACTION_OPEN_DOCUMENT_TREE`), which provides
  "long-term, persistent access to documents owned by a document provider"
  (https://developer.android.com/guide/topics/providers/document-provider).
  Use `ACTION_GET_CONTENT` when a one-off copy is the correct behaviour.
- **Receive shares** through a share-target intent so that "send to Telegram
  Drive" works from the gallery and other apps.
- **Export** to a user-chosen SAF directory (or `MediaStore` for gallery
  visibility), with a progress notification and a completion summary. Never
  write into broad shared storage by path.
- **Restore-safe paths.** Persist URI permissions; on revoke or device reboot,
  degrade to "re-select the folder" instead of crashing.
- **Originals stay originals** (see
  [ORIGINAL-MEDIA-RESEARCH.md](ORIGINAL-MEDIA-RESEARCH.md)): import copies exact
  bytes, the upload path keeps `force_file` documents, and any preview or
  thumbnail is derived, never substituted.

## 17. Mobile interface and user experience

The desktop workspace is a three-pane layout with an inspector and a transfer
tray. Shrinking it would produce a poor phone experience; the mobile design
should keep the visual identity and change the navigation model.

- **Structure:** bottom navigation (Library, Transfers, Search, Settings) with a
  single-column gallery; folders as a browsable level; the inspector becomes a
  bottom sheet; bulk selection replaces the desktop's modifier keys.
- **Reuse what is expensive:** the four view modes, media filters, transfer
  logic, composite-key identity and virtualisation already exist. What must be
  new is layout, gestures, sheets, safe-area handling, and touch-sized targets.
- **Thumbnails at display density** instead of desktop sizes; the existing cache
  keys must include the requested size (they already include a variant).
- **Offline and slow-network states are first-class:** skeleton tiles, "waiting
  for network", per-file retry, and a clear distinction between "not downloaded"
  and "downloading".
- **Accessibility:** 48 dp touch targets, screen-reader labels on every action,
  text scaling without clipped labels, contrast that holds in the dark theme.
- **Keyboard/tablet:** support landscape and tablets with the desktop's two-pane
  layout, so the same components serve both.

## 18. Media, metadata and AI search on mobile

- **Decoding must use platform paths.** Mobile cannot assume Media Foundation.
  Android provides `MediaCodec`/`MediaMetadataRetriever` for a video frame and
  metadata; images go through `BitmapFactory`, which also supports HEIF on recent
  versions. A Rust-only path (`image`, `zune-jpeg`, `mp4parse`, as measured in
  [ORIGINAL-MEDIA-RESEARCH.md](ORIGINAL-MEDIA-RESEARCH.md)) is portable and
  already proven to cross-compile, but hardware-accelerated platform decoders are
  the right default on a phone.
- **Thumbnail generation belongs where the bytes are.** If the file was imported
  on the phone, generate the thumbnail there (measured: ~65–140 ms and 15–25 MB
  on a desktop-class CPU; expect several times that on a low-end phone, so run it
  off the UI thread with a bounded queue). If the file already exists in
  Telegram without a thumbnail, a video preview costs ~45–50 KB of windowed
  reads per file — acceptable per user action, not per tile.
- **Metadata parity:** capture time, camera, orientation and GPS come from the
  file; the message date is not a capture date. Photo Picker's opt-in EXIF
  location means some imports will legitimately lack GPS.
- **AI search stays optional and device-local.** Mobile constraints are stricter
  than desktop (RAM, thermals, battery, app size). The prerequisite work — every
  uploaded file having a thumbnail, and metadata being available for filtering —
  carries over. Model choice, quantisation and index size must be measured on
  the target phone before any mobile AI feature is proposed; ordinary search must
  remain fully functional without models.

## 19. Security and privacy

| Concern | Mobile position |
|---|---|
| Session at rest | The Telegram session is a credential. Store it encrypted with a key held in the Android Keystore ("protects key material from unauthorized use … prevents the extraction of the key material", <https://developer.android.com/privacy-and-security/keystore>), not in plain SQLite. |
| Backups | Disable cloud backup for session and cache directories (`android:allowBackup`, data-extraction rules) so a session is not copied off-device by the OS. |
| Logs | Keep the existing redaction rules; never log phone numbers, codes, tokens, file names or coordinates. |
| Loopback surface | If an in-process server is used, keep the same-origin and client-header guard the desktop already enforces, bind `127.0.0.1` only, and prefer ephemeral ports. On a phone, other apps can reach loopback, so the guard is not optional. |
| Untrusted media | Decoders are attack surface: cap dimensions and file sizes before allocation, run platform decoders on a bounded input, and fail closed. |
| Credentials in artifacts | `api_id`/`api_hash` are user-supplied; nothing is embedded, so CI artifacts stay clean. Signing keys must live in CI secrets only. |
| Permissions | Request photo/file access only when the user imports or exports; no broad storage permission by default. |

## 20. Builds, testing and distribution

- **Toolchain (verified in CI):** Rust with the four Android targets, NDK r30,
  Java 21, `CARGO_TARGET_*_LINKER` pointing at the NDK clang wrapper, and
  `CC`/`AR` exported so native SQLite compiles. Tauri's own prerequisites page
  documents the same setup (`ANDROID_HOME`, `NDK_HOME`, `JAVA_HOME`, rustup
  targets aarch64/armv7/i686/x86_64-linux-android,
  <https://v2.tauri.app/start/prerequisites/>).
- **Testing:** emulator jobs are feasible on hosted runners (§12.2) but they are
  not device evidence. Keep unit tests for pure Rust logic (they already run on
  Linux), add instrumentation tests for storage and transfers, and record device
  measurements separately.
- **Signing:** a release keystore is required for updates; it must be generated
  once, stored as CI secrets, and never committed. Debug builds must never be
  distributed as releases.
- **Distribution:** GitHub-side loading of an APK is acceptable for early
  testing; Play distribution adds policy declarations (foreground service types,
  data-safety form, photo/video permissions) and review latency. Publishing is
  an explicit owner decision; nothing is published by this research.
- **Versioning:** keep `version` in lockstep with the desktop app and the
  changelog, and keep the Windows installer pipeline untouched.

## 21. Decision, gates and acceptance criteria

### 21.1 Gate results so far

| Gate | Result |
|---|---|
| Core compiles and links for Android ABIs | **Pass** — three ABIs, no source changes (§12.1) |
| Core runs in an Android userspace | **Pass** — 21 175 832-byte x86_64 binary pushed to an API 34 emulator, backend answered `health=[telegram-drive]`, `stream=[14201]`, Axum bound :8550 and Actix bound :14201 with 2 workers, resident 8 764 KiB (§21.4) |
| Tauri 2 mobile shell can host the existing UI | Not yet tested — requires a narrow prototype |
| Transfers survive screen-off | Not yet tested — requires a device and a UIDT job |
| Low-end device performance | Not yet tested — no device available |

### 21.2 Acceptance criteria for the prototype gate

1. One ABI artifact installs on a physical Android 10+ device and launches
   without a crash.
2. Gallery scrolling stays smooth (no dropped-frame storm) with 2 000 synthetic
   items at phone display density.
3. A 500 MB upload completes over Wi-Fi with the screen off for at least ten
   minutes, or the app reports honestly that it paused.
4. Killing the app mid-transfer leaves no corrupt file and a resumable queue.
5. The Telegram session is unreadable without the Keystore key.
6. Cold start under 3 s and resident memory under 250 MB on the test device.
7. No Windows packaging, data format or login-session behaviour changes.

### 21.3 Recommended next step

Build the narrow Tauri-mobile prototype described in §13 (one screen, one
upload, one permission, one background behaviour) in a separate workflow, keep
it isolated from the desktop release pipeline, and decide between options A and
B on its measurements. Until that gate passes, the mobile plan stays research.

### 21.4 Runtime smoke test: result and history

**Result: pass**, run 53327578467, `android runtime (emulator)` in 2m41s. Measured
evidence from the device:

```text
app/src-tauri/target/x86_64-linux-android/release/app: 1 file pushed (21175832 bytes)
launched
health=[telegram-drive]   stream=[14201]
[INFO app_lib::server] Streaming Server started successfully on http://127.0.0.1:14201
[INFO actix_server::server] starting service: "actix-web-service-127.0.0.1:14201", workers: 2
Telegram Drive running at http://127.0.0.1:8550.
shell  1621  1  10825660  8764  futex_wait  0 S telegram-drive
```

What this proves, and what it does not:

- **Proves** the existing Rust backend — Axum REST server, Actix streaming server,
  Tokio runtime and the SQLite session layer — starts and serves on Android's
  bionic libc without a single source change, using 8.5 MB resident at idle.
- **Does not prove** anything about the Tauri mobile shell, WebView rendering,
  foreground services, Doze behaviour, or filesystem access rules. Those remain
  §21.2 items 1 and 3-6.
- The emulator is x86_64 with an API 34 `google_apis` image; ARM device behaviour
  and real codec support are still untested.

#### Why the first seven attempts failed

Each failure had a different root cause. They are recorded because they are
environment traps, not application defects, and any future mobile job will hit
them again.

The runtime job pushes the x86_64 release binary into an emulator, starts it with
`--no-browser` and asks `/api/health` through `adb forward`. Every attempt failed
before the device could answer. Each failure had a different root cause, and each
is worth recording because they are environment traps, not application defects.

| Attempt | Symptom | Root cause | Fix |
|---|---|---|---|
| 1 | Job ran 40 minutes then failed with `telegram-drive: command not found` and `adb: forward requires an argument` | The third-party emulator action runs its `script` on the **host**; inline `adb shell "… &"` quoting was split, so host commands ran instead | Move the device-side start into a pushed script |
| 2 | Same host-side error after 3m31s | Same action behaviour, quoting still fragile | Replaced the action with plain `adb` calls |
| 3 | `timeout: failed to execute process: No such file or directory`, exit 127 | `adb` is not on `PATH` on this runner image | Install `platform-tools` and use `$ANDROID_HOME/platform-tools/adb` |
| 4 | `adb wait-for-device` timed out after 300 s | No AVD existed; its creation error had been discarded | Print `avdmanager` output, verify the system image |
| 5 | `ls: cannot access '/home/runner/.android/avd'`, exit 2 | `avdmanager` wrote the AVD to `$HOME/.config/.android/avd` while the emulator searched `$HOME/.android/avd` | Export one `ANDROID_AVD_HOME` for both |
| 6 | `device never appeared` ~60 s after launch | `yes \| sdkmanager … \| tail -5` died with SIGPIPE mid-install, leaving the emulator package and image incomplete | Use the preinstalled image, install without a pipe |
| 7 | Emulator launched but `timeout 300 '' wait-for-device` | `$GITHUB_ENV` writes do not apply to the current step, so `$ADB` expanded to an empty string | Assign `ADB` as a shell variable first, export it for later steps too |
| 8 | Boot passed, runtime step exited 127 | The `ADB=… >> $GITHUB_ENV` line had been lost in an earlier edit | Re-export and verify with `grep` before pushing |

Verified environment facts from these runs (useful for any future mobile job):

- `/dev/kvm` **is** present and world-writable on the `ubuntu-26.04` runner used
  here, so hardware acceleration is available once the emulator starts.
- The SDK at `/usr/local/lib/android/sdk` has `cmdline-tools/latest` and
  `platform-tools`, but `adb` is not exported on `PATH`.
- `avdmanager` respects `ANDROID_AVD_HOME`; do not rely on the default location.
- The Rust build for the emulator ABI takes about three minutes warm, so a
  working boot plus smoke test should fit comfortably in a 25-minute job.

What this means for the decision: **the compile-and-link gate is solid and
reproducible; the runtime gate is an unfinished CI task with a known shape.** It
must pass before mobile work is planned, because a binary that starts on a device
is the minimum evidence that Axum, Actix and the SQLite session layer behave
under Android's runtime (bionic libc, SELinux, no `$HOME`).

## 22. Limitations and open questions

- **No physical device and no live Telegram account were used.** Every
  performance number in this document is either from a cloud runner or from the
  source study; neither is a phone.
- **Tauri mobile plugin coverage** must be verified per plugin (filesystem,
  notifications, share intents, deep links, background execution). The plugin
  table exists, but "listed for Android" is not the same as "meets our
  acceptance criteria".
- **UIDT behaviour under Doze** with a real modem, VPN and long transfers is
  untested; the documentation describes intent, not measured reliability.
- **iOS remains unevaluated**, including whether a Telegram client of this kind
  is distributable there.
- **App size and ABI splitting** need a real bundle measurement once a prototype
  exists; §12.1 measures unstripped binaries, not an APK.

## 23. Sources

Primary documentation and protocol references:

- Tauri: <https://v2.tauri.app/start/> (mobile-capable framework),
  <https://v2.tauri.app/start/prerequisites/> (Android toolchain),
  <https://v2.tauri.app/plugin/localhost/> (loopback asset server),
  <https://v2.tauri.app/plugin/> (per-platform plugin matrix)
- Android background work:
  <https://developer.android.com/training/monitoring-device-state/doze-standby>,
  <https://developer.android.com/about/versions/15/behavior-changes-15>,
  <https://developer.android.com/develop/background-work/background-tasks/uidt>,
  <https://developer.android.com/reference/android/app/job/JobInfo.Builder>,
  <https://developer.android.com/develop/background-work/services/fgs/service-types>
- Android storage and privacy:
  <https://developer.android.com/guide/topics/providers/document-provider>,
  <https://developer.android.com/training/data-storage/shared/photopicker>,
  <https://developer.android.com/privacy-and-security/keystore>
- Telegram: <https://core.telegram.org/schema>,
  <https://core.telegram.org/api/files>
- UniFFI and Flutter bridges (evaluated, not adopted):
  <https://mozilla.github.io/uniffi-rs/>, <https://cjycode.com/flutter_rust_bridge/>

Repository evidence: `app/src-tauri/src/{main.rs,lib.rs,desktop.rs,server.rs}`,
`app/src-tauri/Cargo.toml`, `desktop/src-tauri/src/main.rs`,
`desktop/src-tauri/tauri.conf.json`, `app/src/services/api.ts`,
`app/src/components/AuthWizard.tsx`, `app/src/components/dashboard/FileExplorer.tsx`.

Measured artifacts: workflow runs
[53314277430](https://github.com/shiyyaas/Telegram-Drive-ForVPNs/actions/runs/53314277430)
and
[53315118136](https://github.com/shiyyaas/Telegram-Drive-ForVPNs/actions/runs/53315118136),
with build logs attached as `mobile-cross-*` artifacts.
