use grammers_client::types::{Media, Peer};
use grammers_client::InputMessage;
use grammers_tl_types as tl;
use serde::Deserialize;
use axum::{extract::{State, Query}, response::IntoResponse, Json, http::StatusCode};

use crate::commands::AppState;

/// Helper to validate file paths and prevent path traversal attacks by rejecting '..' components.
pub fn is_safe_path(path: &str) -> bool {
  let p = std::path::Path::new(path);
  !p.components().any(|c| matches!(c, std::path::Component::ParentDir))
}
use crate::models::{FolderMetadata, FileMetadata, FilePage};
use crate::commands::utils::{resolve_peer, ensure_cache_warm, map_error, current_account_id, media_declared_size, media_name_and_ext};
use crate::commands::retry::with_retry;
use crate::inventory::{self, Inventory, InventoryItem, InventoryStore};
use crate::media_meta;
use crate::transfer;

#[derive(Deserialize)]
pub struct CreateFolderPayload {
  pub name: String,
}

pub async fn cmd_create_folder(
  State(app_state): State<AppState>,
  Json(payload): Json<CreateFolderPayload>,
) -> impl IntoResponse {
  let state = &app_state.telegram;
  let name = payload.name;
  let client_opt = {
    state.client.lock().await.clone()
  };

  if client_opt.is_none() {
    let mock_id = std::time::SystemTime::now()
      .duration_since(std::time::UNIX_EPOCH)
      .map(|d| d.as_secs() as i64)
      .unwrap_or_else(|_| chrono::Utc::now().timestamp());
    log::info!("[MOCK] Created folder '{}' with ID {}", name, mock_id);
    return (StatusCode::OK, Json(FolderMetadata {
      id: mock_id,
      name,
      parent_id: None,
    })).into_response();
  }

  let client = client_opt.unwrap();
  log::info!("Creating Telegram Channel: {}", name);

  let result = match client.invoke(&tl::functions::channels::CreateChannel {
    broadcast: true,
    megagroup: false,
    title: format!("{} [TD]", name),
    about: "Telegram Drive Storage Folder\n[telegram-drive-folder]".to_string(),
    geo_point: None,
    address: None,
    for_import: false,
    forum: false,
    ttl_period: None,
  }).await {
    Ok(res) => res,
    Err(e) => return (StatusCode::INTERNAL_SERVER_ERROR, map_error(e)).into_response(),
  };

  let (chat_id, access_hash) = match result {
    tl::enums::Updates::Updates(u) => {
      let chat = match u.chats.first() {
        Some(c) => c,
        None => return (StatusCode::INTERNAL_SERVER_ERROR, "No chat in updates").into_response(),
      };
      match chat {
        tl::enums::Chat::Channel(c) => (c.id, c.access_hash.unwrap_or(0)),
        _ => return (StatusCode::BAD_REQUEST, "Created chat is not a channel").into_response(),
      }
    },
    _ => return (StatusCode::INTERNAL_SERVER_ERROR, "Unexpected response (not Updates::Updates)").into_response(),
  };

  let _ = client.invoke(&tl::functions::messages::SetHistoryTtl {
    peer: tl::enums::InputPeer::Channel(tl::types::InputPeerChannel {
      channel_id: chat_id,
      access_hash,
    }),
    period: 0,
  }).await;

  (StatusCode::OK, Json(FolderMetadata {
    id: chat_id,
    name,
    parent_id: None,
  })).into_response()
}

#[derive(Deserialize)]
pub struct DeleteFolderPayload {
  pub folder_id: i64,
}

pub async fn cmd_delete_folder(
  State(app_state): State<AppState>,
  Json(payload): Json<DeleteFolderPayload>,
) -> impl IntoResponse {
  let state = &app_state.telegram;
  let folder_id = payload.folder_id;
  let client_opt = {
    state.client.lock().await.clone()
  };
  if client_opt.is_none() {
    log::info!("[MOCK] Deleted folder ID {}", folder_id);
    return (StatusCode::OK, Json(true)).into_response();
  }
  let client = client_opt.unwrap();
  log::info!("Deleting folder/channel: {}", folder_id);
  let peer = match resolve_peer(&client, Some(folder_id), state).await {
    Ok(p) => p,
    Err(e) => return (StatusCode::BAD_REQUEST, e).into_response(),
  };
  let input_channel = match peer {
    Peer::Channel(c) => {
      let chan = &c.raw;
      let access_hash = match chan.access_hash {
        Some(h) => h,
        None => return (StatusCode::BAD_REQUEST, "No access hash for channel").into_response(),
      };
      tl::enums::InputChannel::Channel(tl::types::InputChannel {
        channel_id: chan.id,
        access_hash,
      })
    },
    _ => return (StatusCode::BAD_REQUEST, "Only channels (folders) can be deleted.").into_response(),
  };
  if let Err(e) = client.invoke(&tl::functions::channels::DeleteChannel {
    channel: input_channel,
  }).await {
    return (StatusCode::INTERNAL_SERVER_ERROR, format!("Failed to delete channel: {}", e)).into_response();
  }
  state.peer_cache.lock().await.remove(&folder_id);
  if let Some(account) = current_account_id(&client, state).await {
    let lock = app_state.inventory_locks.for_folder(account, Some(folder_id)).await;
    let _guard = lock.lock().await;
    inventory_store().remove(account, Some(folder_id));
  }
  (StatusCode::OK, Json(true)).into_response()
}

#[derive(Deserialize)]
pub struct UploadFilePayload {
  pub path: String,
  pub folder_id: Option<i64>,
}

pub async fn cmd_upload_file(
  State(app_state): State<AppState>,
  Json(payload): Json<UploadFilePayload>,
) -> impl IntoResponse {
  let state = &app_state.telegram;
  let bw_state = &app_state.bandwidth;
  let path = payload.path;

  if !is_safe_path(&path) {
    return (StatusCode::BAD_REQUEST, "Invalid file path: path traversal detected".to_string()).into_response();
  }
  let folder_id = payload.folder_id;
  let size = match std::fs::metadata(&path) {
    Ok(m) => m.len(),
    Err(e) => return (StatusCode::BAD_REQUEST, e.to_string()).into_response(),
  };

  if let Err(e) = bw_state.can_transfer(size) {
    return (StatusCode::FORBIDDEN, e).into_response();
  }

  let client_opt = {
    state.client.lock().await.clone()
  };

  if client_opt.is_none() {
    if crate::desktop::enabled() { return (StatusCode::UNAUTHORIZED, "Sign in before uploading").into_response(); }
    log::info!("[MOCK] Uploaded file {} to {:?}", path, folder_id);
    bw_state.add_up(size);
    return (StatusCode::OK, Json("Mock upload successful".to_string())).into_response();
  }

  let client = client_opt.unwrap();
  let path_clone = path.clone();
  let client_clone = client.clone();

  let uploaded_file = match with_retry(
    || {
      let p = path_clone.clone();
      let c = client_clone.clone();
      async move {
        c.upload_file(&p).await.map_err(map_error)
      }
    },
    2,
    2000,
  ).await {
    Ok(file) => file,
    Err(e) => return (StatusCode::INTERNAL_SERVER_ERROR, e).into_response(),
  };

  let path_for_probe = std::path::PathBuf::from(&path);
  // Decoding an image is CPU-bound and blocking, so it runs off the async workers.
  let probe = {
    let probe_path = path_for_probe.clone();
    match tokio::task::spawn_blocking(move || media_meta::probe_file(&probe_path)).await {
      Ok(probe) => probe,
      Err(e) => {
        log::warn!("Media probe failed for {}: {}", path_for_probe.display(), e);
        media_meta::MediaProbe::default()
      }
    }
  };
  let display_name = path_for_probe
    .file_name()
    .and_then(|n| n.to_str())
    .unwrap_or("file")
    .to_string();

  let thumbnail_bytes = probe.thumbnail.as_ref().map(|bytes| bytes.len() as u64).unwrap_or(0);
  if thumbnail_bytes > 0 {
    if let Err(e) = bw_state.can_transfer(thumbnail_bytes) {
      log::warn!("Bandwidth limit hit for the upload thumbnail: {}", e);
      return (StatusCode::FORBIDDEN, e).into_response();
    }
  }

  let thumbnail_uploaded = match &probe.thumbnail {
    Some(bytes) => match upload_thumbnail(&client, bytes).await {
      Ok(uploaded) => Some(uploaded),
      Err(e) => {
        log::warn!("Thumbnail upload failed, sending without one: {}", e);
        None
      }
    },
    None => None,
  };

  let thumbnail_sent = thumbnail_uploaded.is_some();
  // Uploads stay documents so the stored bytes are exactly the file we read.
  let media = tl::types::InputMediaUploadedDocument {
    nosound_video: false,
    force_file: true,
    spoiler: false,
    file: uploaded_file.raw,
    thumb: thumbnail_uploaded.map(|uploaded| uploaded.raw),
    mime_type: probe
      .mime_type
      .clone()
      .unwrap_or_else(|| "application/octet-stream".to_string()),
    attributes: media_meta::document_attributes(&display_name, &probe),
    stickers: None,
    ttl_seconds: None,
    video_cover: None,
    video_timestamp: None,
  };
  let message = InputMessage::new().text("").media(media);
  let peer = match resolve_peer(&client, folder_id, state).await {
    Ok(p) => p,
    Err(e) => return (StatusCode::BAD_REQUEST, e).into_response(),
  };
  let sent = match client.send_message(&peer, message).await {
    Ok(sent) => sent,
    Err(e) => return (StatusCode::INTERNAL_SERVER_ERROR, map_error(e)).into_response(),
  };

  let account = current_account_id(&client, state).await;
  remember_upload(&app_state.inventory_locks, account, folder_id, sent.id(), &display_name, size, &probe).await;

  // The thumbnail is a second upload, so it counts against the daily budget too.
  let uploaded_thumbnail_bytes = if thumbnail_sent { thumbnail_bytes } else { 0 };
  bw_state.add_up(size + uploaded_thumbnail_bytes);
  (StatusCode::OK, Json("File uploaded successfully".to_string())).into_response()
}

/// Uploads thumbnail bytes as their own file and removes the temporary copy.
async fn upload_thumbnail(
  client: &grammers_client::Client,
  bytes: &[u8],
) -> Result<grammers_client::types::media::Uploaded, String> {
  let dir = crate::data_dir().join("tmp");
  std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
  let temp = dir.join(format!(
    "thumb-{}-{}.jpg",
    std::process::id(),
    chrono::Utc::now().timestamp_nanos_opt().unwrap_or_default()
  ));
  std::fs::write(&temp, bytes).map_err(|e| e.to_string())?;
  let uploaded = client.upload_file(&temp).await;
  let _ = std::fs::remove_file(&temp);
  uploaded.map_err(map_error)
}

/// Records a finished upload in the local inventory so the next navigation does
/// not have to re-read Telegram to show it.
async fn remember_upload(
  locks: &crate::inventory::InventoryLocks,
  account: Option<i64>,
  folder_id: Option<i64>,
  message_id: i32,
  name: &str,
  size: u64,
  probe: &media_meta::MediaProbe,
) {
  // No account, no cache: writing to a shared bucket would hand one account's
  // listing to another.
  let Some(account_key) = account else {
    return;
  };
  let lock = locks.for_folder(account_key, folder_id).await;
  let _guard = lock.lock().await;
  let store = inventory_store();
  let mut inventory = store
    .load(account_key, folder_id)
    .unwrap_or_else(|| Inventory::new(folder_id));
  inventory::note_scanned(&mut inventory, message_id);
  inventory::insert_item(
    &mut inventory,
    InventoryItem {
      id: message_id,
      name: name.to_string(),
      size,
      mime_type: probe.mime_type.clone(),
      file_ext: std::path::Path::new(name)
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase()),
      created_at: chrono::Utc::now().timestamp().to_string(),
      kind: match probe.kind {
        Some(media_meta::MediaKind::Image) => "image",
        Some(media_meta::MediaKind::Video) => "video",
        Some(media_meta::MediaKind::Audio) => "audio",
        _ => "file",
      }
      .to_string(),
    },
  );
  if let Err(e) = store.save(account_key, &mut inventory) {
    log::warn!("Could not record upload in the inventory: {}", e);
  }
}

#[derive(Deserialize)]
pub struct DeleteFilePayload {
  pub message_id: i32,
  pub folder_id: Option<i64>,
}

pub async fn cmd_delete_file(
  State(app_state): State<AppState>,
  Json(payload): Json<DeleteFilePayload>,
) -> impl IntoResponse {
  let state = &app_state.telegram;
  let message_id = payload.message_id;
  let folder_id = payload.folder_id;
  let client_opt = {
    state.client.lock().await.clone()
  };
  if client_opt.is_none() {
    log::info!("[MOCK] Deleted message {} from folder {:?}", message_id, folder_id);
    return (StatusCode::OK, Json(true)).into_response();
  }
  let client = client_opt.unwrap();
  let peer = match resolve_peer(&client, folder_id, state).await {
    Ok(p) => p,
    Err(e) => return (StatusCode::BAD_REQUEST, e).into_response(),
  };

  // Deleting is destructive: confirm the message really lives in the folder we
  // were told about before removing anything from Telegram.
  match client.get_messages_by_id(&peer, &[message_id]).await {
    Ok(messages) => {
      if messages.into_iter().next().flatten().is_none() {
        return (StatusCode::NOT_FOUND, "Message not found in this folder".to_string()).into_response();
      }
    }
    Err(e) => return (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()).into_response(),
  }

  if let Err(e) = client.delete_messages(&peer, &[message_id]).await {
    return (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()).into_response();
  }
  let account = current_account_id(&client, state).await;
  forget_messages(&app_state.inventory_locks, account, folder_id, &[message_id]).await;
  (StatusCode::OK, Json(true)).into_response()
}

/// Prunes deleted messages from the local inventory.
async fn forget_messages(
  locks: &crate::inventory::InventoryLocks,
  account: Option<i64>,
  folder_id: Option<i64>,
  ids: &[i32],
) {
  let Some(account_key) = account else {
    return;
  };
  let lock = locks.for_folder(account_key, folder_id).await;
  let _guard = lock.lock().await;
  let store = inventory_store();
  if let Some(mut inventory) = store.load(account_key, folder_id) {
    inventory::remove_items(&mut inventory, ids);
    if let Err(e) = store.save(account_key, &mut inventory) {
      log::warn!("Could not update the inventory after a delete: {}", e);
    }
  }
}

fn inventory_store() -> InventoryStore {
  InventoryStore::new(crate::data_dir().join("inventory"))
}

#[derive(Deserialize)]
pub struct DownloadFilePayload {
  pub message_id: i32,
  pub save_path: String,
  pub folder_id: Option<i64>,
}

pub async fn cmd_download_file(
  State(app_state): State<AppState>,
  Json(payload): Json<DownloadFilePayload>,
) -> impl IntoResponse {
  let state = &app_state.telegram;
  let bw_state = &app_state.bandwidth;
  let message_id = payload.message_id;
  let save_path = if crate::desktop::enabled() {
    match crate::desktop::download_path(&payload.save_path) {
      Ok(path) => path.to_string_lossy().into_owned(),
      Err(e) => return (StatusCode::BAD_REQUEST, e.to_string()).into_response(),
    }
  } else { payload.save_path };

  if !is_safe_path(&save_path) {
    return (StatusCode::BAD_REQUEST, "Invalid save path: path traversal detected".to_string()).into_response();
  }
  let folder_id = payload.folder_id;

  let client_opt = {
    state.client.lock().await.clone()
  };
  if client_opt.is_none() {
    if crate::desktop::enabled() { return (StatusCode::UNAUTHORIZED, "Sign in before downloading").into_response(); }
    log::info!("[MOCK] Downloaded message {} from {:?} to {}", message_id, folder_id, save_path);
    if let Err(e) = std::fs::write(&save_path, b"Mock Content") {
      return (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()).into_response();
    }
    return (StatusCode::OK, Json("Download successful".to_string())).into_response();
  }
  let client = client_opt.unwrap();
  let peer = match resolve_peer(&client, folder_id, state).await {
    Ok(p) => p,
    Err(e) => return (StatusCode::BAD_REQUEST, e).into_response(),
  };

  let messages = match client.get_messages_by_id(&peer, &[message_id]).await {
    Ok(m) => m,
    Err(e) => return (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()).into_response(),
  };
  let target_message = messages.into_iter().next().flatten();

  if let Some(msg) = target_message {
    if let Some(media) = msg.media() {
      let declared = media_declared_size(&media);

      if let Some(size) = declared {
        if let Err(e) = bw_state.can_transfer(size) {
          return (StatusCode::FORBIDDEN, e).into_response();
        }
      }

      let account = current_account_id(&client, state).await;
      let partial = transfer::partial_path(
        &crate::data_dir().join("transfers"),
        account,
        folder_id,
        message_id,
      );

      let destination = std::path::PathBuf::from(&save_path);
      let c = client.clone();
      let m = media.clone();
      let p = partial.clone();
      let result = with_retry(
        || {
          let c = c.clone();
          let m = m.clone();
          let p = p.clone();
          async move { download_to_partial(&c, &m, &p).await }
        },
        2,
        2000,
      )
      .await;

      let written = match result {
        Ok(bytes) => bytes,
        Err(e) => {
          return (
            StatusCode::INTERNAL_SERVER_ERROR,
            format!(
              "{}. A resumable partial file is kept at {}",
              e,
              partial.display()
            ),
          )
            .into_response()
        }
      };

      if let Err(e) = transfer::verify_size(written, declared) {
        transfer::discard_partial(&partial);
        return (StatusCode::INTERNAL_SERVER_ERROR, e).into_response();
      }
      if let Err(e) = transfer::publish(&partial, &destination) {
        return (StatusCode::INTERNAL_SERVER_ERROR, e).into_response();
      }

      bw_state.add_down(written);
      return (StatusCode::OK, Json("Download successful".to_string())).into_response();
    }
  }
  (StatusCode::NOT_FOUND, "Not found".to_string()).into_response()
}

/// Streams one media into a partial file, resuming at a chunk boundary when a
/// previous attempt left bytes behind. Returns the total bytes on disk.
async fn download_to_partial(
  client: &grammers_client::Client,
  media: &Media,
  partial: &std::path::Path,
) -> Result<u64, String> {
  let already = std::fs::metadata(partial).map(|m| m.len()).unwrap_or(0);
  let resume = transfer::resume_point(already, transfer::TRANSFER_CHUNK_SIZE);
  let mut file = transfer::open_partial_for_resume(partial, resume.keep_bytes)
    .map_err(|e| format!("Cannot open partial file: {}", e))?;

  let mut iterator = client
    .iter_download(media)
    .chunk_size(transfer::TRANSFER_CHUNK_SIZE as i32);
  if resume.skip_chunks > 0 {
    log::info!(
      "Resuming transfer at chunk {} ({} bytes already written)",
      resume.skip_chunks,
      resume.keep_bytes
    );
    iterator = iterator.skip_chunks(resume.skip_chunks);
  }

  let mut written = resume.keep_bytes;
  loop {
    match iterator.next().await {
      Ok(Some(chunk)) => {
        transfer::append_chunk(&mut file, &chunk)
          .map_err(|e| format!("Cannot write chunk: {}", e))?;
        written += chunk.len() as u64;
      }
      Ok(None) => break,
      Err(e) => return Err(map_error(e)),
    }
  }
  transfer::sync_partial(&mut file).map_err(|e| format!("Cannot flush partial file: {}", e))?;
  drop(file);
  Ok(written)
}

#[derive(Deserialize)]
pub struct MoveFilesPayload {
  pub message_ids: Vec<i32>,
  pub source_folder_id: Option<i64>,
  pub target_folder_id: Option<i64>,
}

pub async fn cmd_move_files(
  State(app_state): State<AppState>,
  Json(payload): Json<MoveFilesPayload>,
) -> impl IntoResponse {
  let state = &app_state.telegram;
  let message_ids = payload.message_ids;
  let source_folder_id = payload.source_folder_id;
  let target_folder_id = payload.target_folder_id;

  if source_folder_id == target_folder_id {
    return (StatusCode::OK, Json(true)).into_response();
  }

  let client_opt = {
    state.client.lock().await.clone()
  };
  if client_opt.is_none() {
    log::info!("[MOCK] Moved msgs {:?} from {:?} to {:?}", message_ids, source_folder_id, target_folder_id);
    return (StatusCode::OK, Json(true)).into_response();
  }
  let client = client_opt.unwrap();

  ensure_cache_warm(&client, state).await;

  let source_peer = match resolve_peer(&client, source_folder_id, state).await {
    Ok(p) => p,
    Err(e) => return (StatusCode::BAD_REQUEST, e).into_response(),
  };
  let target_peer = match resolve_peer(&client, target_folder_id, state).await {
    Ok(p) => p,
    Err(e) => return (StatusCode::BAD_REQUEST, e).into_response(),
  };

  if let Err(e) = client.forward_messages(&target_peer, &message_ids, &source_peer).await {
    return (StatusCode::INTERNAL_SERVER_ERROR, format!("Forward failed: {}", e)).into_response();
  }
  if let Err(e) = client.delete_messages(&source_peer, &message_ids).await {
    return (StatusCode::INTERNAL_SERVER_ERROR, format!("Delete original failed: {}", e)).into_response();
  }
  let account = current_account_id(&client, state).await;
  if let Some(account) = account {
    forget_messages(&app_state.inventory_locks, Some(account), source_folder_id, &message_ids).await;
    // Forwarding creates new message IDs in the target, so its cached listing is
    // dropped rather than guessed at.
    let lock = app_state.inventory_locks.for_folder(account, target_folder_id).await;
    let _guard = lock.lock().await;
    inventory_store().remove(account, target_folder_id);
  }
  (StatusCode::OK, Json(true)).into_response()
}

#[derive(Deserialize)]
pub struct GetFilesParams {
  pub folder_id: Option<i64>,
  pub offset: Option<i32>,
  pub limit: Option<i32>,
  /// Message ID returned as `next_cursor` by the previous page.
  pub cursor: Option<i32>,
  /// Discard the cached listing and rebuild it from Telegram.
  pub refresh: Option<bool>,
}

/// How many messages one catch-up or walk request reads before giving up for
/// this call and letting the next request continue.
const INVENTORY_BATCH: usize = 200;
/// Upper bound on walk batches per request. Reaching it is not an error: the
/// response reports `has_more` and the next call continues where this one stopped.
const INVENTORY_MAX_BATCHES_PER_CALL: usize = 20;
/// Upper bound on messages read in one catch-up. Above this the folder is rebuilt
/// from scratch instead: capping and then advancing the high-water mark would
/// silently skip everything in between.
const INVENTORY_CATCH_UP_MAX: usize = 2_000;

pub async fn cmd_get_files(
  State(app_state): State<AppState>,
  Query(params): Query<GetFilesParams>,
) -> impl IntoResponse {
  let state = &app_state.telegram;
  let folder_id = params.folder_id;
  let offset = params.offset.unwrap_or(0).max(0) as usize;
  let limit = params.limit.unwrap_or(50).clamp(1, 500) as usize;
  let cursor = params.cursor.filter(|c| *c > 0);
  let refresh = params.refresh.unwrap_or(false);

  let client_opt = { state.client.lock().await.clone() };
  if client_opt.is_none() {
    log::info!("[MOCK] Returning mock files for folder {:?}", folder_id);
    return (StatusCode::OK, Json(FilePage {
      files: Vec::new(),
      has_more: false,
      next_offset: 0,
      total_fetched: 0,
      next_cursor: None,
    })).into_response();
  }
  let client = client_opt.unwrap();
  let peer = match resolve_peer(&client, folder_id, state).await {
    Ok(p) => p,
    Err(e) => return (StatusCode::BAD_REQUEST, e).into_response(),
  };

  // The inventory is keyed by account. Without a resolved account there is no
  // safe key, so we serve straight from Telegram and persist nothing rather than
  // share one bucket between accounts.
  let account = match current_account_id(&client, state).await {
    Some(account) => account,
    None => {
      log::warn!("Account ID unresolved; serving folder {:?} without the inventory cache", folder_id);
      // The cursor already positions the iterator, so the numeric offset must not
      // be applied on top of it.
      let skip = if cursor.is_some() { 0 } else { offset };
      return match network_page(&client, &peer, folder_id, cursor, skip, limit).await {
        Ok(page) => (StatusCode::OK, Json(page)).into_response(),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, e).into_response(),
      };
    }
  };

  // One writer at a time per folder: the inventory is a read-modify-write file.
  let folder_lock = app_state.inventory_locks.for_folder(account, folder_id).await;
  let _folder_guard = folder_lock.lock().await;

  let store = inventory_store();
  let mut inventory = if refresh {
    None
  } else {
    store.load(account, folder_id)
  }
  .unwrap_or_else(|| Inventory::new(folder_id));

  let start = match cursor {
    // The cursor is a message ID from the previous page. Counting how many stored
    // items are newer than it keeps paging correct even when a new upload shifted
    // the numeric offset between requests.
    Some(cursor_id) => inventory
      .items
      .partition_point(|item| item.id > cursor_id),
    None => offset,
  };

  if let Err(e) = reconcile_inventory(&client, &peer, &mut inventory, start + limit).await {
    return (StatusCode::INTERNAL_SERVER_ERROR, e).into_response();
  }

  let (items, more_stored, next_cursor) = inventory::page(&inventory, start, limit);
  let total_fetched = items.len() as i32;
  let has_more = more_stored || !inventory.complete;
  let files: Vec<FileMetadata> = items
    .into_iter()
    .map(|item| file_metadata_from_item(item, folder_id))
    .collect();

  if let Err(e) = store.save(account, &mut inventory) {
    // A cache that cannot be written must never break a successful listing.
    log::warn!("Could not save the inventory for folder {:?}: {}", folder_id, e);
  }

  (StatusCode::OK, Json(FilePage {
    files,
    has_more,
    next_offset: (start + total_fetched as usize) as i32,
    total_fetched,
    next_cursor,
  })).into_response()
}

/// Lists a folder without the inventory, for when the account is unknown or the
/// cache is unusable. Same response shape, no persistence.
async fn network_page(
  client: &grammers_client::Client,
  peer: &Peer,
  folder_id: Option<i64>,
  cursor: Option<i32>,
  skip: usize,
  limit: usize,
) -> Result<FilePage, String> {
  let mut iterator = client.iter_messages(peer);
  if let Some(id) = cursor {
    iterator = iterator.offset_id(id);
  }

  let wanted = skip + limit;
  let mut collected: Vec<FileMetadata> = Vec::new();
  let mut scanned = 0usize;
  let mut exhausted = false;
  // Text and service messages must not consume the page budget, so the loop runs
  // until enough *files* are collected. The message budget only exists to stop a
  // pathological folder from scanning forever in one request.
  while collected.len() < wanted && scanned < INVENTORY_BATCH * INVENTORY_MAX_BATCHES_PER_CALL {
    match iterator.next().await {
      Ok(Some(message)) => {
        scanned += 1;
        if let Some(item) = inventory_item_from_message(&message) {
          collected.push(file_metadata_from_item(item, folder_id));
        }
      }
      Ok(None) => {
        exhausted = true;
        break;
      }
      Err(e) => return Err(map_error(e)),
    }
  }

  let page: Vec<FileMetadata> = collected.into_iter().skip(skip).take(limit).collect();
  let next_cursor = page.last().map(|file| file.id as i32);
  let total = page.len() as i32;
  Ok(FilePage {
    files: page,
    has_more: !exhausted || total as usize == limit,
    next_offset: (skip + total as usize) as i32,
    total_fetched: total,
    next_cursor,
  })
}

/// Brings an inventory up to date for the page we are about to serve.
///
/// New messages are read above the high-water mark first, because they are the
/// only ones that can appear out of order. Older history is walked only when the
/// requested page reaches past what is stored, and never more than
/// [`INVENTORY_MAX_BATCHES_PER_CALL`] batches deep.
async fn reconcile_inventory(
  client: &grammers_client::Client,
  peer: &Peer,
  inventory: &mut Inventory,
  items_needed: usize,
) -> Result<(), String> {
  if inventory.head_id == 0 {
    // Never scanned: walk down from the newest message until the requested page
    // is filled or the folder ends.
    walk_older(client, peer, inventory, items_needed).await?;
    return Ok(());
  }

  // Catch up on everything above the last scanned message. The loop runs until it
  // reaches that mark, or asks for a rebuild: capping it and then advancing the
  // mark would silently drop everything in between. The budget counts every
  // scanned message, so a burst of text or service messages cannot make each
  // listing re-read the whole head.
  let previous_head = inventory.head_id;
  let mut iterator = client.iter_messages(peer);
  let mut incoming = Vec::new();
  let mut scanned = 0usize;
  let mut reached_known_history = false;
  loop {
    match iterator.next().await {
      Ok(Some(message)) => {
        let id = message.id();
        if id <= previous_head {
          reached_known_history = true;
          break;
        }
        scanned += 1;
        inventory::note_scanned(inventory, id);
        if let Some(item) = inventory_item_from_message(&message) {
          incoming.push(item);
        }
        if scanned >= INVENTORY_CATCH_UP_MAX {
          break;
        }
      }
      Ok(None) => {
        reached_known_history = true;
        break;
      }
      Err(e) => return Err(map_error(e)),
    }
  }

  if !reached_known_history {
    log::warn!(
      "More than {} new messages in folder {:?}; rebuilding the inventory",
      INVENTORY_CATCH_UP_MAX,
      inventory.folder_id
    );
    let folder_id = inventory.folder_id;
    *inventory = Inventory::new(folder_id);
    walk_older(client, peer, inventory, items_needed).await?;
    return Ok(());
  }

  if !incoming.is_empty() {
    let added = inventory::merge_head(inventory, incoming);
    log::debug!("Inventory catch-up found {} new item(s)", added);
  }

  walk_older(client, peer, inventory, items_needed).await
}

/// Appends older history until the inventory can serve `items_needed` items.
async fn walk_older(
  client: &grammers_client::Client,
  peer: &Peer,
  inventory: &mut Inventory,
  items_needed: usize,
) -> Result<(), String> {
  let mut batches = 0;
  while !inventory.complete && inventory.items.len() < items_needed && batches < INVENTORY_MAX_BATCHES_PER_CALL {
    // Continue below the lowest message already scanned, whether or not it
    // carried media, so a folder with gaps still moves forward.
    let resume_below = if inventory.scan_cursor > 0 {
      Some(inventory.scan_cursor)
    } else {
      inventory.items.last().map(|item| item.id)
    };
    let mut iterator = client.iter_messages(peer);
    if let Some(id) = resume_below {
      iterator = iterator.offset_id(id);
    }

    let mut fetched = 0;
    let mut exhausted = false;
    while fetched < INVENTORY_BATCH {
      match iterator.next().await {
        Ok(Some(message)) => {
          fetched += 1;
          let scanned_id = message.id();
          inventory::note_scanned(inventory, scanned_id);
          if let Some(item) = inventory_item_from_message(&message) {
            inventory::insert_item(inventory, item);
          }
        }
        Ok(None) => {
          exhausted = true;
          break;
        }
        Err(e) => return Err(map_error(e)),
      }
    }
    if exhausted {
      inventory.complete = true;
    }
    if fetched == 0 {
      inventory.complete = true;
      break;
    }
    batches += 1;
  }
  Ok(())
}

fn inventory_item_from_message(message: &grammers_client::types::Message) -> Option<InventoryItem> {
  let media = message.media()?;
  let (name, ext) = media_name_and_ext(&media, message.id());
  let size = media_declared_size(&media).unwrap_or(0);
  let mime_type = match &media {
    Media::Document(document) => document.mime_type().map(|m| m.to_string()),
    Media::Photo(_) => Some("image/jpeg".to_string()),
    _ => None,
  };
  let kind = match &media {
    Media::Photo(_) => "image",
    Media::Document(_) => match ext.as_deref() {
      Some("jpg") | Some("jpeg") | Some("png") | Some("webp") | Some("gif") | Some("heic") => "image",
      Some("mp4") | Some("m4v") | Some("mov") | Some("webm") | Some("mkv") => "video",
      Some("mp3") | Some("m4a") | Some("flac") | Some("wav") | Some("ogg") => "audio",
      _ => "file",
    },
    _ => "file",
  };

  Some(InventoryItem {
    id: message.id(),
    name,
    size,
    mime_type,
    file_ext: ext,
    created_at: message.date().to_string(),
    kind: kind.to_string(),
  })
}

/// `folder_id` must travel with the item: the frontend sends it back on download
/// and delete, and a null folder resolves those to Saved Messages.
fn file_metadata_from_item(item: InventoryItem, folder_id: Option<i64>) -> FileMetadata {
  FileMetadata {
    id: item.id as i64,
    folder_id,
    name: item.name,
    size: item.size,
    mime_type: item.mime_type,
    file_ext: item.file_ext,
    created_at: item.created_at,
    icon_type: item.kind,
  }
}

fn extract_file_from_message(m: &tl::types::Message, self_id: Option<i64>) -> Option<FileMetadata> {
  let media = m.media.as_ref()?;
  let doc_media = match media {
    tl::enums::MessageMedia::Document(d) => d,
    _ => return None,
  };
  let doc = match doc_media.document.as_ref()? {
    tl::enums::Document::Document(doc) => doc,
    _ => return None,
  };

  let name = doc.attributes.iter().find_map(|a| match a {
    tl::enums::DocumentAttribute::Filename(f) => Some(f.file_name.clone()),
    _ => None,
  }).unwrap_or_else(|| "Unknown".to_string());

  let size = doc.size as u64;
  let mime = doc.mime_type.clone();
  let ext = std::path::Path::new(&name)
    .extension()
    .map(|os| os.to_str().unwrap_or("").to_string());

  let folder_id = match &m.peer_id {
    tl::enums::Peer::Channel(c) => Some(c.channel_id),
    tl::enums::Peer::User(u) if self_id == Some(u.user_id) => None,
    _ => return None,
  };

  Some(FileMetadata {
    id: m.id as i64,
    folder_id,
    name,
    size,
    mime_type: Some(mime),
    file_ext: ext,
    created_at: m.date.to_string(),
    icon_type: "file".into(),
  })
}

#[derive(Deserialize)]
pub struct SearchGlobalParams {
  pub query: String,
}

pub async fn cmd_search_global(
  State(app_state): State<AppState>,
  Query(params): Query<SearchGlobalParams>,
) -> impl IntoResponse {
  let state = &app_state.telegram;
  let query = params.query;
  let client_opt = { state.client.lock().await.clone() };
  if client_opt.is_none() {
    return (StatusCode::OK, Json(Vec::<FileMetadata>::new())).into_response();
  }
  let client = client_opt.unwrap();
  let mut files = Vec::new();
  log::info!("Searching global for: {}", query);

  let result = match client.invoke(&tl::functions::messages::SearchGlobal {
    q: query,
    filter: tl::enums::MessagesFilter::InputMessagesFilterDocument,
    min_date: 0,
    max_date: 0,
    offset_rate: 0,
    offset_peer: tl::enums::InputPeer::Empty,
    offset_id: 0,
    limit: 50,
    folder_id: None,
    broadcasts_only: false,
    groups_only: false,
    users_only: false,
  }).await {
    Ok(res) => res,
    Err(e) => return (StatusCode::INTERNAL_SERVER_ERROR, map_error(e)).into_response(),
  };

  let messages = match result {
    tl::enums::messages::Messages::Messages(msgs) => msgs.messages,
    tl::enums::messages::Messages::Slice(msgs) => msgs.messages,
    _ => Vec::new(),
  };

  let self_id = client.get_me().await.ok().map(|me| me.raw.id());
  for msg in messages {
    if let tl::enums::Message::Message(m) = msg {
      if let Some(file) = extract_file_from_message(&m, self_id) {
        files.push(file);
      }
    }
  }

  (StatusCode::OK, Json(files)).into_response()
}

pub async fn cmd_scan_folders(
  State(app_state): State<AppState>,
) -> impl IntoResponse {
  let state = &app_state.telegram;
  let client_opt = { state.client.lock().await.clone() };
  if client_opt.is_none() {
    return (StatusCode::OK, Json(Vec::<FolderMetadata>::new())).into_response();
  }
  let client = client_opt.unwrap();
  let mut folders = Vec::new();
  let mut dialogs = client.iter_dialogs();

  log::info!("Starting Folder Scan...");

  while let Some(dialog) = match dialogs.next().await {
    Ok(d) => d,
    Err(e) => return (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()).into_response(),
  } {
    let peer_id = match &dialog.peer {
      Peer::Channel(c) => Some(c.raw.id),
      Peer::User(u) => Some(u.raw.id()),
      _ => None,
    };

    if let Some(id) = peer_id {
      state.peer_cache.lock().await.insert(id, dialog.peer.clone());
    }

    match &dialog.peer {
      Peer::Channel(c) => {
        let id = c.raw.id;
        let name = c.raw.title.clone();
        let access_hash = c.raw.access_hash.unwrap_or(0);
        log::debug!("[SCAN] Processing Channel: '{}' (ID: {})", name, id);

        if name.to_lowercase().contains("[td]") {
          log::info!(" -> MATCH via Title: {}", name);
          let display_name = name
            .replace(" [TD]", "")
            .replace(" [td]", "")
            .replace("[TD]", "")
            .replace("[td]", "")
            .trim()
            .to_string();
          folders.push(FolderMetadata {
            id,
            name: display_name,
            parent_id: None,
          });
          continue;
        }

        let input_chan = tl::enums::InputChannel::Channel(tl::types::InputChannel {
          channel_id: c.raw.id,
          access_hash,
        });
        match client.invoke(&tl::functions::channels::GetFullChannel {
          channel: input_chan,
        }).await {
          Ok(tl::enums::messages::ChatFull::Full(f)) => {
            if let tl::enums::ChatFull::Full(cf) = f.full_chat {
              if cf.about.contains("[telegram-drive-folder]") {
                log::info!(" -> MATCH via About: {}", name);
                folders.push(FolderMetadata {
                  id,
                  name: name.clone(),
                  parent_id: None,
                });
              }
            }
          },
          Err(e) => log::warn!(" -> Failed to get full info: {}", e),
        }
      },
      peer => {
        log::debug!("[SCAN] Skipped Peer: {:?}", peer);
      }
    }
  }

  log::info!("Scan complete. Found {} folders.", folders.len());
  (StatusCode::OK, Json(folders)).into_response()
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn test_is_safe_path() {
    assert!(is_safe_path("normal_file.txt"));
    assert!(is_safe_path("/tmp/uploads/file.png"));
    assert!(is_safe_path("./downloads/file.zip"));
    assert!(!is_safe_path("../etc/passwd"));
    assert!(!is_safe_path("/var/www/../../etc/shadow"));
    assert!(!is_safe_path("foo/bar/../baz"));
  }
}
