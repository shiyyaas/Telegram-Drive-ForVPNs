use grammers_client::Client;
use grammers_client::types::Peer;
use axum::extract::State;
use crate::commands::AppState;
use crate::TelegramState;

pub async fn resolve_peer(client: &Client, folder_id: Option<i64>, state: &TelegramState) -> Result<Peer, String> {
    if let Some(fid) = folder_id {
        {
            let cache = state.peer_cache.lock().await;
            if let Some(cached_peer) = cache.get(&fid) {
                log::debug!("Peer cache HIT for folder {}", fid);
                if matches!(cached_peer, Peer::Channel(_)) { return Ok(cached_peer.clone()); }
            }
        }

        log::debug!("Peer cache MISS for folder {}. Iterating dialogs...", fid);

        let mut dialogs = client.iter_dialogs();
        while let Some(dialog) = dialogs.next().await.map_err(|e| e.to_string())? {
            let peer_id = match &dialog.peer {
                Peer::Channel(c) => Some(c.raw.id),
                Peer::User(_) => None,
                _ => None,
            };

            if let Some(id) = peer_id {
                let mut cache = state.peer_cache.lock().await;
                cache.insert(id, dialog.peer.clone());

                if id == fid {
                    return Ok(dialog.peer.clone());
                }
            }
        }
        Err(format!("Folder/Chat {} not found", fid))
    } else {
        match client.get_me().await {
            Ok(me) => Ok(Peer::User(me)),
            Err(e) => Err(e.to_string()),
        }
    }
}

pub async fn cmd_get_stream_port() -> axum::response::Json<u16> {
    axum::response::Json(crate::server::STREAMING_PORT)
}

pub async fn ensure_cache_warm(client: &Client, state: &TelegramState) {
    {
        let cache = state.peer_cache.lock().await;
        if !cache.is_empty() {
            log::debug!("Peer cache already warm ({} entries)", cache.len());
            return;
        }
    }
    log::info!("Peer cache cold — pre-warming from dialog list...");
    let mut dialogs = client.iter_dialogs();
    while let Ok(Some(dialog)) = dialogs.next().await {
        let peer_id = match &dialog.peer {
            Peer::Channel(c) => Some(c.raw.id),
            Peer::User(_) => None,
            _ => None,
        };
        if let Some(id) = peer_id {
            state.peer_cache.lock().await.insert(id, dialog.peer.clone());
        }
    }
    log::info!("Peer cache warmed ({} entries)", state.peer_cache.lock().await.len());
}

#[derive(serde::Deserialize)]
pub struct LogPayload {
    pub message: String,
}

pub async fn cmd_log(axum::extract::Json(payload): axum::extract::Json<LogPayload>) {
    log::info!("[FRONTEND] {}", payload.message);
}

pub async fn cmd_get_bandwidth(
    State(app_state): State<AppState>,
) -> axum::response::Json<crate::bandwidth::BandwidthStats> {
    axum::response::Json(app_state.bandwidth.get_stats())
}

/// Returns the authenticated account ID for local cache scoping.
///
/// Resolved once per session and reused; a failed lookup returns `None`, which
/// routes the caller to the shared anonymous cache bucket.
pub async fn current_account_id(client: &Client, state: &TelegramState) -> Option<i64> {
    {
        let cached = state.account_id.lock().await;
        if let Some(id) = *cached {
            return Some(id);
        }
    }
    match client.get_me().await {
        Ok(me) => {
            let id = me.raw.id();
            log::info!("Authenticated account id resolved for cache scoping: {}", id);
            *state.account_id.lock().await = Some(id);
            Some(id)
        }
        Err(e) => {
            log::warn!("Could not resolve account id: {}", e);
            None
        }
    }
}

pub fn map_error(e: impl std::fmt::Display) -> String {
    let err_str = e.to_string();
    if err_str.contains("FLOOD_WAIT") {
        if let Some(start) = err_str.find("(value: ") {
             let rest = &err_str[start + 8..];
             if let Some(end) = rest.find(')') {
                 if let Ok(seconds) = rest[..end].parse::<i64>() {
                     return format!("FLOOD_WAIT_{}", seconds);
                 }
             }
        }
        return "FLOOD_WAIT_60".to_string();
    }
    err_str
}

/// Bytes Telegram says a media holds, or `None` when it does not declare a size.
///
/// Photos report the size of the largest declared rendition, which is the JPEG
/// the server stores; documents report their own size. Using the declared value
/// keeps bandwidth accounting honest without downloading anything.
pub fn media_declared_size(media: &grammers_client::types::Media) -> Option<u64> {
    match media {
        grammers_client::types::Media::Document(document) => {
            let size = document.size();
            if size > 0 { Some(size as u64) } else { None }
        }
        grammers_client::types::Media::Photo(photo) => {
            let size = photo.size();
            if size > 0 { Some(size as u64) } else { None }
        }
        _ => None,
    }
}

/// Display name and extension for a message's media.
///
/// Telegram photos carry no name of their own, so we derive one from the message
/// ID; previously every photo in a folder was called `Photo.jpg`.
pub fn media_name_and_ext(media: &grammers_client::types::Media, message_id: i32) -> (String, Option<String>) {
    match media {
        grammers_client::types::Media::Document(document) => {
            let name = document.name().to_string();
            let ext = std::path::Path::new(&name)
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| e.to_ascii_lowercase());
            (name, ext)
        }
        grammers_client::types::Media::Photo(_) => (format!("Photo-{}.jpg", message_id), Some("jpg".to_string())),
        _ => (format!("File-{}", message_id), None),
    }
}
