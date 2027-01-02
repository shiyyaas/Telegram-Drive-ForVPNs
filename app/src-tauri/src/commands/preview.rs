use grammers_client::types::photo_sizes::PhotoSize;
use grammers_client::types::{Downloadable, Media};
use base64::{Engine as _, engine::general_purpose};
use serde::Deserialize;
use axum::{extract::{State, Query}, response::{IntoResponse, Response}, Json, http::StatusCode};
use std::path::Path;

use crate::cache::{image_mime, CacheKind, CacheStore};
use crate::commands::AppState;
use crate::commands::utils::{resolve_peer, current_account_id};

/// Upper bound for a remotely requested thumbnail. Telegram previews are small;
/// refusing larger candidates keeps bulk galleries cheap on slow connections.
const MAX_THUMBNAIL_BYTES: usize = 256 * 1024;
/// Preferred largest edge for a gallery thumbnail.
const PREFERRED_THUMBNAIL_EDGE: i32 = 320;

#[derive(Deserialize)]
pub struct GetPreviewParams {
    pub message_id: i32,
    pub folder_id: Option<i64>,
}

fn thumb_edge(size: &PhotoSize) -> i32 {
    match size {
        PhotoSize::Size(s) => s.width.max(s.height),
        PhotoSize::Cached(s) => s.width.max(s.height),
        PhotoSize::Progressive(s) => s.width.max(s.height),
        _ => 0,
    }
}

/// Declared properties of one thumbnail variant, separated from the Telegram
/// types so the selection policy can be tested without a network client.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Candidate {
    edge: i32,
    bytes: usize,
    downloadable: bool,
}

/// Returns the index of the largest variant whose edge does not exceed the
/// preferred edge, or of the smallest variant above it when none is small
/// enough. Undownloadable, empty and oversized variants are ignored.
fn choose_variant(candidates: &[Candidate]) -> Option<usize> {
    let mut best: Option<usize> = None;
    for (index, candidate) in candidates.iter().enumerate() {
        if candidate.edge <= 0
            || candidate.bytes == 0
            || candidate.bytes > MAX_THUMBNAIL_BYTES
            || !candidate.downloadable
        {
            continue;
        }
        let better = match best {
            None => true,
            Some(current) => {
                let current = candidates[current];
                match (
                    candidate.edge <= PREFERRED_THUMBNAIL_EDGE,
                    current.edge <= PREFERRED_THUMBNAIL_EDGE,
                ) {
                    (true, true) => candidate.edge > current.edge,
                    (true, false) => true,
                    (false, true) => false,
                    (false, false) => candidate.edge < current.edge,
                }
            }
        };
        if better {
            best = Some(index);
        }
    }
    best
}

fn select_thumbnail(thumbs: &[PhotoSize]) -> Option<PhotoSize> {
    let candidates: Vec<Candidate> = thumbs
        .iter()
        .map(|thumb| Candidate {
            edge: thumb_edge(thumb),
            bytes: thumb.size(),
            downloadable: thumb.to_raw_input_location().is_some(),
        })
        .collect();
    choose_variant(&candidates).map(|index| thumbs[index].clone())
}

fn inline_thumbnail(thumbs: &[PhotoSize]) -> Option<Vec<u8>> {
    thumbs.iter().find_map(|thumb| thumb.to_data().filter(|bytes| !bytes.is_empty()))
}

fn thumbnails_of(media: &Media) -> Vec<PhotoSize> {
    match media {
        Media::Photo(photo) => photo.thumbs(),
        Media::Document(document) => document.thumbs(),
        Media::Sticker(sticker) => sticker.document.thumbs(),
        _ => Vec::new(),
    }
}

fn extension_of(media: &Media) -> String {
    match media {
        Media::Document(d) => {
            let mut ext = Path::new(d.name())
                .extension()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or_default();
            if ext.is_empty() {
                ext = match d.mime_type() {
                    Some("image/jpeg") => "jpg".to_string(),
                    Some("image/png") => "png".to_string(),
                    Some("video/mp4") => "mp4".to_string(),
                    _ => "bin".to_string(),
                };
            }
            ext
        }
        Media::Photo(_) => "jpg".to_string(),
        _ => "bin".to_string(),
    }
}

fn mime_for_extension(ext: &str) -> Option<&'static str> {
    match ext {
        "jpg" | "jpeg" => Some("image/jpeg"),
        "png" => Some("image/png"),
        "gif" => Some("image/gif"),
        "webp" => Some("image/webp"),
        "bmp" => Some("image/bmp"),
        "svg" => Some("image/svg+xml"),
        _ => None,
    }
}

fn data_url(bytes: &[u8], fallback: Option<&'static str>) -> Option<String> {
    let mime = image_mime(bytes).or(fallback)?;
    Some(format!(
        "data:{};base64,{}",
        mime,
        general_purpose::STANDARD.encode(bytes)
    ))
}

/// Serves a cached preview: inline images, inline PDFs, or an on-disk path for
/// formats the interface offers as a download instead of rendering.
fn serve_cached_preview(store: &CacheStore, path: &Path, ext: &str) -> Response {
    let lower = ext.to_lowercase();
    match store.read(path) {
        Some(bytes) => {
            if let Some(url) = data_url(&bytes, mime_for_extension(&lower)) {
                return (StatusCode::OK, Json(url)).into_response();
            }
            if lower == "pdf" {
                return (
                    StatusCode::OK,
                    Json(format!(
                        "data:application/pdf;base64,{}",
                        general_purpose::STANDARD.encode(&bytes)
                    )),
                )
                    .into_response();
            }
            (StatusCode::OK, Json(path.to_string_lossy().to_string())).into_response()
        }
        None => (StatusCode::INTERNAL_SERVER_ERROR, "Preview file is unreadable".to_string())
            .into_response(),
    }
}

pub async fn cmd_get_preview(
    State(app_state): State<AppState>,
    Query(params): Query<GetPreviewParams>,
) -> impl IntoResponse {
    let state = &app_state.telegram;
    let bw_state = &app_state.bandwidth;
    let store = &app_state.cache;
    let message_id = params.message_id;
    let folder_id = params.folder_id;

    let client_opt = { state.client.lock().await.clone() };
    let client = match client_opt {
        Some(client) => client,
        None => return (StatusCode::OK, Json(String::new())).into_response(),
    };
    let account = current_account_id(&client, state).await;

    let peer = match resolve_peer(&client, folder_id, state).await {
        Ok(p) => p,
        Err(e) => return (StatusCode::BAD_REQUEST, e).into_response(),
    };

    let messages = match client.get_messages_by_id(&peer, &[message_id]).await {
        Ok(m) => m,
        Err(e) => return (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()).into_response(),
    };
    let target_message = match messages.into_iter().next().flatten() {
        Some(msg) => msg,
        None => return (StatusCode::NOT_FOUND, "Message not found".to_string()).into_response(),
    };
    let media = match target_message.media() {
        Some(media) => media,
        None => return (StatusCode::NOT_FOUND, "Message has no media".to_string()).into_response(),
    };

    let ext = extension_of(&media);
    let path = store.path(CacheKind::Preview, account, folder_id, message_id, "orig", &ext);
    if path.exists() {
        return serve_cached_preview(store, &path, &ext);
    }

    let size = match &media {
        Media::Document(d) => d.size() as u64,
        // Photo sizes are not declared here; the limit is checked against the
        // bytes actually written below so a preview is never refused on a guess.
        _ => 0,
    };
    if let Err(e) = bw_state.can_transfer(size) {
        log::warn!("Bandwidth limit hit for preview: {}", e);
        return (StatusCode::FORBIDDEN, e).into_response();
    }

    let temp = match store.temp_path(&path) {
        Ok(path) => path,
        Err(e) => return (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()).into_response(),
    };
    if let Err(e) = client.download_media(&media, &temp).await {
        let _ = std::fs::remove_file(&temp);
        log::error!("Preview download failed: {}", e);
        return (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()).into_response();
    }
    let written = std::fs::metadata(&temp).map(|m| m.len()).unwrap_or(size);
    if let Err(e) = store.commit(&temp, &path) {
        log::error!("Could not store preview: {}", e);
        return (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()).into_response();
    }
    bw_state.add_down(written);
    serve_cached_preview(store, &path, &ext)
}

pub async fn cmd_clean_cache(
    State(app_state): State<AppState>,
) -> impl IntoResponse {
    let store = &app_state.cache;
    let mut failures = 0;
    for kind in [CacheKind::Thumbnail, CacheKind::Preview] {
        if let Err(e) = store.clear(Some(kind)) {
            log::warn!("Could not clear {:?} cache: {}", kind, e);
            failures += 1;
        }
    }
    if failures > 0 {
        return (StatusCode::INTERNAL_SERVER_ERROR, "Some cached files could not be removed".to_string())
            .into_response();
    }
    log::info!("Local preview and thumbnail caches cleared");
    (StatusCode::OK, Json(())).into_response()
}

#[derive(Deserialize)]
pub struct GetThumbnailParams {
    pub message_id: i32,
    pub folder_id: Option<i64>,
}

pub async fn cmd_get_thumbnail(
    State(app_state): State<AppState>,
    Query(params): Query<GetThumbnailParams>,
) -> impl IntoResponse {
    let state = &app_state.telegram;
    let bw_state = &app_state.bandwidth;
    let store = &app_state.cache;
    let message_id = params.message_id;
    let folder_id = params.folder_id;

    let client_opt = { state.client.lock().await.clone() };
    let account = match &client_opt {
        Some(client) => current_account_id(client, state).await,
        None => None,
    };

    let path = store.path(CacheKind::Thumbnail, account, folder_id, message_id, "t", "img");
    if let Some(bytes) = store.read(&path) {
        if let Some(url) = data_url(&bytes, Some("image/jpeg")) {
            return (StatusCode::OK, Json(url)).into_response();
        }
        let _ = std::fs::remove_file(&path);
    }

    let client = match client_opt {
        Some(client) => client,
        None => return (StatusCode::OK, Json(String::new())).into_response(),
    };

    let peer = match resolve_peer(&client, folder_id, state).await {
        Ok(p) => p,
        Err(e) => return (StatusCode::BAD_REQUEST, e).into_response(),
    };

    let messages = match client.get_messages_by_id(&peer, &[message_id]).await {
        Ok(m) => m,
        Err(e) => return (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()).into_response(),
    };
    let media = match messages.into_iter().next().flatten().and_then(|msg| msg.media()) {
        Some(media) => media,
        None => return (StatusCode::OK, Json(String::new())).into_response(),
    };

    let thumbs = thumbnails_of(&media);
    if thumbs.is_empty() {
        log::debug!("Message {} declares no thumbnail; skipping download", message_id);
        return (StatusCode::OK, Json(String::new())).into_response();
    }

    if let Some(thumb) = select_thumbnail(&thumbs) {
        let declared = thumb.size() as u64;
        if let Err(e) = bw_state.can_transfer(declared) {
            log::warn!("Bandwidth limit hit for thumbnail: {}", e);
            return (StatusCode::OK, Json(String::new())).into_response();
        }
        let temp = match store.temp_path(&path) {
            Ok(temp) => temp,
            Err(e) => return (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()).into_response(),
        };
        if let Err(e) = client.download_media(&thumb, &temp).await {
            let _ = std::fs::remove_file(&temp);
            log::warn!("Thumbnail download failed for message {}: {}", message_id, e);
            return (StatusCode::OK, Json(String::new())).into_response();
        }
        let written = std::fs::metadata(&temp).map(|m| m.len()).unwrap_or(declared);
        if let Err(e) = store.commit(&temp, &path) {
            log::warn!("Could not store thumbnail for message {}: {}", message_id, e);
            return (StatusCode::OK, Json(String::new())).into_response();
        }
        bw_state.add_down(written);
        if let Some(bytes) = store.read(&path) {
            if let Some(url) = data_url(&bytes, Some("image/jpeg")) {
                return (StatusCode::OK, Json(url)).into_response();
            }
        }
        return (StatusCode::OK, Json(String::new())).into_response();
    }

    // Stripped or cached thumbnails arrive inside the message itself.
    if let Some(bytes) = inline_thumbnail(&thumbs) {
        if let Some(url) = data_url(&bytes, Some("image/jpeg")) {
            let _ = store.write_atomic(&path, &bytes);
            return (StatusCode::OK, Json(url)).into_response();
        }
    }

    log::debug!("No usable thumbnail variant for message {}", message_id);
    (StatusCode::OK, Json(String::new())).into_response()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_known_thumbnail_extensions_to_mime_types() {
        assert_eq!(mime_for_extension("jpg"), Some("image/jpeg"));
        assert_eq!(mime_for_extension("png"), Some("image/png"));
        assert_eq!(mime_for_extension("svg"), Some("image/svg+xml"));
        assert_eq!(mime_for_extension("pdf"), None);
        assert_eq!(mime_for_extension("mkv"), None);
    }

    fn candidate(edge: i32, bytes: usize, downloadable: bool) -> Candidate {
        Candidate { edge, bytes, downloadable }
    }

    #[test]
    fn thumbnail_policy_prefers_the_largest_variant_within_the_preferred_edge() {
        let variants = [
            candidate(100, 3_000, true),
            candidate(320, 15_000, true),
            candidate(800, 120_000, true),
            candidate(1280, 400_000, true),
        ];
        assert_eq!(choose_variant(&variants), Some(1));
    }

    #[test]
    fn thumbnail_policy_uses_the_smallest_variant_when_all_are_too_large() {
        let variants = [candidate(1280, 400_000, true), candidate(800, 120_000, true)];
        assert_eq!(choose_variant(&variants), Some(1));
    }

    #[test]
    fn thumbnail_policy_rejects_oversized_undownloadable_and_empty_variants() {
        let variants = [
            candidate(320, 0, true),
            candidate(0, 4_000, true),
            candidate(320, MAX_THUMBNAIL_BYTES + 1, true),
            candidate(320, 9_000, false),
            candidate(160, 5_000, true),
        ];
        assert_eq!(choose_variant(&variants), Some(4));
        assert_eq!(choose_variant(&[]), None);
        assert_eq!(choose_variant(&[candidate(320, 9_000, false)]), None);
    }

    #[test]
    fn data_urls_prefer_magic_bytes_over_the_file_extension() {
        let png = b"\x89PNG\r\n\x1a\nrest";
        assert_eq!(
            data_url(png, Some("image/jpeg")).unwrap(),
            format!("data:image/png;base64,{}", general_purpose::STANDARD.encode(png))
        );
        assert_eq!(data_url(b"plain", None), None);
        assert_eq!(
            data_url(b"plain", Some("image/svg+xml")).unwrap(),
            format!("data:image/svg+xml;base64,{}", general_purpose::STANDARD.encode(b"plain"))
        );
    }
}
