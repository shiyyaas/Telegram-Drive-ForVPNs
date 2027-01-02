# mobile-core-spike

Cross-compilation probe for [MOBILE-APP-RESEARCH.md](../../MOBILE-APP-RESEARCH.md).

It links the pieces a mobile Telegram core needs — Tokio, Grammers client,
Grammers session storage (which compiles native SQLite) — so a successful
Android build proves the dependency tree is portable. It performs no network
access, holds no credentials, and is never packaged into a product.

```bash
cargo build --release --locked
./target/release/mobile-core-spike
```

The [research workflow](../../.github/workflows/research-mobile.yml) builds it
for `aarch64-linux-android`, `armv7-linux-androideabi` and
`x86_64-linux-android` with the Android NDK, and separately attempts the real
headless backend crate in `app/src-tauri` to record which dependencies still
need work.
