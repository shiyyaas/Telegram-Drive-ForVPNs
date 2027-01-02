//! Local preview and thumbnail cache.
//!
//! Entries are keyed by authenticated account, peer, message and variant so a
//! Telegram message ID can never resolve to another chat's or account's media.
//! Writes are atomic and the store is bounded by total bytes.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::SystemTime;

pub const CACHE_ROOT: &str = "cache";
/// Upper bound for thumbnail and preview bytes on disk.
pub const MAX_CACHE_BYTES: u64 = 512 * 1024 * 1024;
/// Sweep the cache directory every N writes instead of on every write.
const SWEEP_INTERVAL: u64 = 64;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CacheKind {
    Thumbnail,
    Preview,
}

impl CacheKind {
    pub fn dir_name(self) -> &'static str {
        match self {
            CacheKind::Thumbnail => "thumbnails",
            CacheKind::Preview => "previews",
        }
    }
}

pub struct CacheStore {
    root: PathBuf,
    writes: AtomicU64,
    /// Bytes currently stored, kept in step with disk so the size check does not
    /// need a directory walk on every write.
    bytes: AtomicU64,
    measured: AtomicBool,
}

fn token(value: &str) -> String {
    let cleaned: String = value
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .take(16)
        .collect();
    if cleaned.is_empty() {
        "x".to_string()
    } else {
        cleaned
    }
}

fn account_dir(account: Option<i64>) -> String {
    match account {
        Some(id) if id > 0 => format!("a{}", id),
        _ => "anon".to_string(),
    }
}

fn peer_dir(folder: Option<i64>) -> String {
    match folder {
        Some(id) if id > 0 => format!("p{}", id),
        _ => "home".to_string(),
    }
}

impl CacheStore {
    pub fn new(data_dir: &Path) -> Self {
        let root = data_dir.join(CACHE_ROOT);
        let _ = fs::create_dir_all(&root);
        Self {
            root,
            writes: AtomicU64::new(0),
            bytes: AtomicU64::new(0),
            measured: AtomicBool::new(false),
        }
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    /// Deterministic cache path for one account, peer, message and variant.
    pub fn path(
        &self,
        kind: CacheKind,
        account: Option<i64>,
        folder: Option<i64>,
        message_id: i32,
        variant: &str,
        ext: &str,
    ) -> PathBuf {
        self.root
            .join(kind.dir_name())
            .join(account_dir(account))
            .join(peer_dir(folder))
            .join(format!(
                "{}-{}.{}",
                message_id,
                token(variant),
                token(ext)
            ))
    }

    pub fn read(&self, path: &Path) -> Option<Vec<u8>> {
        if !path.starts_with(&self.root) {
            return None;
        }
        fs::read(path).ok().filter(|bytes| !bytes.is_empty())
    }

    /// Write through a temporary sibling so readers never observe partial files.
    pub fn write_atomic(&self, path: &Path, bytes: &[u8]) -> io::Result<()> {
        if !path.starts_with(&self.root) {
            return Err(io::Error::new(
                io::ErrorKind::PermissionDenied,
                "cache path outside the cache root",
            ));
        }
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }
        let stamp = SystemTime::now()
            .duration_since(SystemTime::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        self.current_bytes();
        let temp = path.with_extension(format!("part-{}-{}", std::process::id(), stamp));
        let replaced = fs::metadata(path).map(|meta| meta.len()).unwrap_or(0);
        fs::write(&temp, bytes)?;
        if let Err(e) = fs::rename(&temp, path) {
            let _ = fs::remove_file(&temp);
            return Err(e);
        }
        self.record(bytes.len() as u64, replaced);
        Ok(())
    }

    /// Reserve a temporary download path for a cache entry.
    pub fn temp_path(&self, path: &Path) -> io::Result<PathBuf> {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }
        let stamp = SystemTime::now()
            .duration_since(SystemTime::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        Ok(path.with_extension(format!("part-{}-{}", std::process::id(), stamp)))
    }

    /// Move a completed temporary download into its cache entry atomically.
    pub fn commit(&self, temp: &Path, path: &Path) -> io::Result<()> {
        if !path.starts_with(&self.root) {
            let _ = fs::remove_file(temp);
            return Err(io::Error::new(
                io::ErrorKind::PermissionDenied,
                "cache path outside the cache root",
            ));
        }
        self.current_bytes();
        let written = fs::metadata(temp).map(|meta| meta.len()).unwrap_or(0);
        let replaced = fs::metadata(path).map(|meta| meta.len()).unwrap_or(0);
        if let Err(e) = fs::rename(temp, path) {
            let _ = fs::remove_file(temp);
            return Err(e);
        }
        self.record(written, replaced);
        Ok(())
    }

    /// Total bytes currently held by the store.
    pub fn total_bytes(&self) -> u64 {
        self.current_bytes()
    }

    fn current_bytes(&self) -> u64 {
        if !self.measured.swap(true, Ordering::AcqRel) {
            let mut entries = Vec::new();
            let total = match collect(&self.root, &mut entries) {
                Ok(()) => entries.iter().map(|(_, _, size)| *size).sum(),
                Err(_) => 0,
            };
            self.bytes.store(total, Ordering::Release);
        }
        self.bytes.load(Ordering::Acquire)
    }

    fn record(&self, added: u64, removed: u64) {
        self.current_bytes();
        if removed > 0 {
            let _ = self.bytes.fetch_update(Ordering::AcqRel, Ordering::Acquire, |value| {
                Some(value.saturating_sub(removed))
            });
        }
        if added > 0 {
            self.bytes.fetch_add(added, Ordering::AcqRel);
        }
        self.note_write();
    }

    fn note_write(&self) {
        let writes = self.writes.fetch_add(1, Ordering::Relaxed) + 1;
        if writes % SWEEP_INTERVAL == 0 && self.current_bytes() > MAX_CACHE_BYTES {
            let _ = self.enforce_limit(MAX_CACHE_BYTES);
        }
    }

    /// Remove every cached entry, or only one kind of entry.
    pub fn clear(&self, kind: Option<CacheKind>) -> io::Result<()> {
        let target = match kind {
            Some(kind) => self.root.join(kind.dir_name()),
            None => self.root.clone(),
        };
        if target.exists() {
            fs::remove_dir_all(&target)?;
        }
        if kind.is_none() {
            fs::create_dir_all(&self.root)?;
        }
        self.bytes.store(0, Ordering::Release);
        self.measured.store(false, Ordering::Release);
        Ok(())
    }

    /// Delete the oldest entries until the cache fits in `max_bytes`.
    ///
    /// Called only when the tracked total exceeds the budget, so the directory
    /// walk needed to find the oldest entries stays rare.
    pub fn enforce_limit(&self, max_bytes: u64) -> io::Result<u64> {
        if self.current_bytes() <= max_bytes {
            return Ok(self.current_bytes());
        }
        let mut entries = Vec::new();
        collect(&self.root, &mut entries)?;
        let mut total: u64 = entries.iter().map(|(_, _, size)| *size).sum();
        if total > max_bytes {
            entries.sort_by_key(|(modified, _, _)| *modified);
            for (_, path, size) in entries {
                if total <= max_bytes {
                    break;
                }
                if fs::remove_file(&path).is_ok() {
                    total = total.saturating_sub(size);
                }
            }
        }
        self.bytes.store(total, Ordering::Release);
        self.measured.store(true, Ordering::Release);
        Ok(total)
    }
}

/// True for an in-flight temporary download, which is neither part of the
/// stored total nor a candidate for eviction.
fn is_temporary(path: &Path) -> bool {
    path.file_name()
        .map(|name| name.to_string_lossy().contains(".part-"))
        .unwrap_or(false)
}

fn collect(dir: &Path, out: &mut Vec<(SystemTime, PathBuf, u64)>) -> io::Result<()> {
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(()),
        Err(e) => return Err(e),
    };
    for entry in entries.flatten() {
        let path = entry.path();
        match entry.file_type() {
            Ok(file_type) if file_type.is_dir() => collect(&path, out)?,
            Ok(_) => {
                if is_temporary(&path) {
                    continue;
                }
                if let Ok(metadata) = entry.metadata() {
                    let modified = metadata.modified().unwrap_or(SystemTime::UNIX_EPOCH);
                    out.push((modified, path, metadata.len()));
                }
            }
            Err(_) => {}
        }
    }
    Ok(())
}

/// Detects an image MIME type from leading magic bytes.
pub fn image_mime(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        Some("image/jpeg")
    } else if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some("image/png")
    } else if bytes.starts_with(b"GIF8") {
        Some("image/gif")
    } else if bytes.len() > 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Some("image/webp")
    } else if bytes.starts_with(b"BM") {
        Some("image/bmp")
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TempDir(PathBuf);

    impl TempDir {
        fn new(name: &str) -> Self {
            let path = std::env::temp_dir().join(format!(
                "td-cache-{}-{}-{}",
                name,
                std::process::id(),
                SystemTime::now()
                    .duration_since(SystemTime::UNIX_EPOCH)
                    .unwrap()
                    .as_nanos()
            ));
            fs::create_dir_all(&path).unwrap();
            Self(path)
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn paths_are_scoped_by_account_peer_and_variant() {
        let dir = TempDir::new("paths");
        let store = CacheStore::new(&dir.0);
        let home = store.path(CacheKind::Thumbnail, Some(7), None, 42, "x", "jpg");
        let folder = store.path(CacheKind::Thumbnail, Some(7), Some(11), 42, "x", "jpg");
        let account = store.path(CacheKind::Thumbnail, Some(8), None, 42, "x", "jpg");
        let variant = store.path(CacheKind::Thumbnail, Some(7), None, 42, "m", "jpg");
        assert_ne!(home, folder);
        assert_ne!(home, account);
        assert_ne!(home, variant);
        assert_eq!(
            home,
            store.path(CacheKind::Thumbnail, Some(7), None, 42, "x", "jpg")
        );
        assert!(home.starts_with(store.root()));
        assert_eq!(home.file_name().unwrap(), "42-x.jpg");
        let parts: Vec<String> = home
            .components()
            .map(|c| c.as_os_str().to_string_lossy().to_string())
            .collect();
        assert!(parts.ends_with(&["thumbnails".into(), "a7".into(), "home".into(), "42-x.jpg".into()]));
    }

    #[test]
    fn identifiers_cannot_escape_the_cache_root() {
        let dir = TempDir::new("traversal");
        let store = CacheStore::new(&dir.0);
        let path = store.path(CacheKind::Preview, None, None, 1, "../../etc", "passwd/../x");
        assert!(path.starts_with(store.root()));
        assert!(!path.to_string_lossy().contains(".."));
        assert!(store.read(Path::new("/etc/hostname")).is_none());
        assert!(store.write_atomic(Path::new("/tmp/td-escape-test"), b"x").is_err());
    }

    #[test]
    fn write_read_and_clear_round_trip() {
        let dir = TempDir::new("roundtrip");
        let store = CacheStore::new(&dir.0);
        let path = store.path(CacheKind::Thumbnail, Some(1), Some(2), 9, "x", "jpg");
        store.write_atomic(&path, b"thumbnail").unwrap();
        assert_eq!(store.read(&path).as_deref(), Some(&b"thumbnail"[..]));
        assert!(store.path(CacheKind::Thumbnail, Some(1), Some(2), 9, "x", "jpg").exists());
        store.clear(Some(CacheKind::Thumbnail)).unwrap();
        assert!(store.read(&path).is_none());
        assert!(store.root().exists());
    }

    #[test]
    fn limit_evicts_oldest_entries_first() {
        let dir = TempDir::new("limit");
        let store = CacheStore::new(&dir.0);
        let mut paths = Vec::new();
        for id in 0..5 {
            let path = store.path(CacheKind::Preview, Some(1), None, id, "orig", "bin");
            store.write_atomic(&path, &[0u8; 100]).unwrap();
            paths.push(path);
        }
        let total = store.enforce_limit(250).unwrap();
        assert!(total <= 250, "cache still holds {} bytes", total);
        assert_eq!(paths.iter().filter(|path| path.exists()).count(), 2);
    }

    #[test]
    fn tracked_bytes_follow_writes_replacement_and_clearing() {
        let dir = TempDir::new("bytes");
        let store = CacheStore::new(&dir.0);
        assert_eq!(store.total_bytes(), 0, "empty cache");

        let first = store.path(CacheKind::Thumbnail, Some(1), None, 1, "x", "jpg");
        let second = store.path(CacheKind::Thumbnail, Some(1), None, 2, "x", "jpg");
        store.write_atomic(&first, &[0u8; 100]).unwrap();
        store.write_atomic(&second, &[0u8; 60]).unwrap();
        assert_eq!(store.total_bytes(), 160);

        // Replacing an entry adjusts the total instead of counting both copies.
        store.write_atomic(&first, &[0u8; 40]).unwrap();
        assert_eq!(store.total_bytes(), 100);

        // A new process must rebuild the total from disk.
        let reopened = CacheStore::new(&dir.0);
        assert_eq!(reopened.total_bytes(), 100);

        store.clear(None).unwrap();
        assert_eq!(store.total_bytes(), 0);
        assert_eq!(
            CacheStore::new(&dir.0).total_bytes(),
            0,
            "clearing resets the measured total"
        );
    }

    #[test]
    fn downloads_committed_from_a_temp_file_are_counted() {
        let dir = TempDir::new("commit");
        let store = CacheStore::new(&dir.0);
        let path = store.path(CacheKind::Preview, Some(3), Some(4), 5, "orig", "mp4");
        let temp = store.temp_path(&path).unwrap();
        fs::write(&temp, [7u8; 128]).unwrap();
        store.commit(&temp, &path).unwrap();
        assert!(!temp.exists());
        assert_eq!(store.total_bytes(), 128);
    }

    #[test]
    fn limits_are_not_enforced_while_the_cache_fits() {
        let dir = TempDir::new("under-limit");
        let store = CacheStore::new(&dir.0);
        for id in 0..70 {
            let path = store.path(CacheKind::Thumbnail, Some(1), None, id, "x", "jpg");
            store.write_atomic(&path, &[1u8; 32]).unwrap();
        }
        // 70 writes pass the sweep interval; nothing is removed because the
        // tracked total stays far below the budget.
        assert_eq!(store.total_bytes(), 70 * 32);
        assert!(store
            .path(CacheKind::Thumbnail, Some(1), None, 0, "x", "jpg")
            .exists());
    }

    #[test]
    fn eviction_never_deletes_an_in_flight_download() {
        let dir = TempDir::new("inflight");
        let store = CacheStore::new(&dir.0);
        for id in 0..3 {
            let path = store.path(CacheKind::Preview, Some(1), None, id, "orig", "bin");
            store.write_atomic(&path, &[0u8; 100]).unwrap();
        }
        let target = store.path(CacheKind::Preview, Some(1), None, 9, "orig", "bin");
        let pending = store.temp_path(&target).unwrap();
        fs::write(&pending, [0u8; 500]).unwrap();

        let total = store.enforce_limit(100).unwrap();
        assert_eq!(total, 100, "the partial download is not counted");
        assert!(pending.exists(), "an in-flight download must survive eviction");
        assert_eq!(
            store.total_bytes(),
            100,
            "the tracked total follows the eviction"
        );
    }

    #[test]
    fn detects_image_mime_from_magic_bytes() {
        assert_eq!(image_mime(&[0xFF, 0xD8, 0xFF, 0xE0]), Some("image/jpeg"));
        assert_eq!(image_mime(b"\x89PNG\r\n\x1a\n1234"), Some("image/png"));
        assert_eq!(image_mime(b"GIF89a"), Some("image/gif"));
        assert_eq!(image_mime(b"not an image"), None);
    }
}
