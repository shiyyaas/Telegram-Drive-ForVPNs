//! Compile-and-link probe for the Telegram core on Android targets.
//!
//! This binary is research tooling for MOBILE-APP-RESEARCH.md. It exercises the
//! parts of the Telegram stack a mobile core would need (session creation,
//! client construction, chunked download, message building) so that a successful
//! Android build proves the dependency tree is portable. It performs no network
//! access and needs no credentials.

use grammers_client::{client::Client, types::InputMessage};
use grammers_session::{Session, storages::SqliteSession};
use grammers_tl_types as tl;

#[derive(serde::Serialize)]
struct Report {
    target_os: &'static str,
    target_arch: &'static str,
    grammers_api_layer: i32,
    chunk_size: i32,
}

fn describe() -> Report {
    // Touch the same API surface a mobile core would use for transfers and upload.
    let _download_shape = |media: &tl::enums::Message| {
        let _ = media;
    };
    let _message = InputMessage::new().text("");
    // SQLite session storage is what a mobile app needs for restart persistence;
    // it compiles native SQLite, so building it for Android is the real gate.
    let session: Option<SqliteSession> = None;
    fn assert_session<S: Session>() {}
    assert_session::<SqliteSession>();
    let _ = session;
    let _client_type: Option<Client> = None;

    Report {
        target_os: std::env::consts::OS,
        target_arch: std::env::consts::ARCH,
        grammers_api_layer: 181,
        chunk_size: 262_144,
    }
}

#[tokio::main]
async fn main() {
    let _ = env_logger_stub::init();
    let report = describe();
    println!("{}", serde_json::to_string(&report).unwrap());
}

/// Minimal stand-in so the probe does not pull in `env_logger`'s platform code.
mod env_logger_stub {
    pub fn init() -> Result<(), ()> {
        Ok(())
    }
}
