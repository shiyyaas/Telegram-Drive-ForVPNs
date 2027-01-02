use grammers_client::Client;
use grammers_client::types::{LoginToken, PasswordToken, Peer};
use tokio::sync::Mutex;
use std::sync::Arc;
use std::collections::HashMap;

use crate::bandwidth::BandwidthManager;

#[derive(Clone)]
pub struct AppState {
    pub telegram: TelegramState,
    pub bandwidth: Arc<BandwidthManager>,
    pub cache: Arc<crate::cache::CacheStore>,
    /// Per-folder locks so two listings cannot overwrite each other's inventory.
    pub inventory_locks: Arc<crate::inventory::InventoryLocks>,
}

#[derive(Clone)]
pub struct TelegramState {
    pub client: Arc<Mutex<Option<Client>>>,
    pub login_token: Arc<Mutex<Option<LoginToken>>>,
    pub password_token: Arc<Mutex<Option<PasswordToken>>>,
    pub api_id: Arc<Mutex<Option<i32>>>,
    pub runner_shutdown: Arc<std::sync::Mutex<Option<tokio::sync::oneshot::Sender<()>>>>,
    pub runner_count: Arc<std::sync::atomic::AtomicU32>,
    pub peer_cache: Arc<Mutex<HashMap<i64, Peer>>>,
    pub proxy_url: Arc<Mutex<Option<String>>>,
    /// Authenticated Telegram user ID, used to scope local caches and derived data.
    pub account_id: Arc<Mutex<Option<i64>>>,
}

pub mod auth;
pub mod fs;
pub mod preview;
pub mod utils;
pub mod network;
pub mod retry;

pub use auth::*;
pub use fs::*;
pub use preview::*;
pub use utils::*;
pub use network::*;
