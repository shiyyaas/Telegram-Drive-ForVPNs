//! Local preview and thumbnail cache.
//!
//! Entries are keyed by authenticated account, peer, message and variant so a
//! Telegram message ID can never resolve to another chat's or account's media.
//! Writes are atomic and the store is bounded by total bytes.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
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
        let temp = path.with_extension(format!("part{}-{}", std::process::id(), stamp));
        fs::write(&temp, bytes)?;
        if let Err(e) = fs::rename(&temp, path) {
            let _ = fs::remove_file(&temp);
            return Err(e);
        }
        self.note_write();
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
        Ok(path.with_extension(format!("part{}-{}", std::process::id(), stamp)))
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
        if let Err(e) = fs::rename(temp, path) {
            let _ = fs::remove_file(temp);
            return Err(e);
        }
        self.note_write();
        Ok(())
    }

    fn note_write(&self) {
        let writes = self.writes.fetch_add(1, Ordering::Relaxed) + 1;
        if writes % SWEEP_INTERVAL == 0 {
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
        Ok(())
    }

    /// Delete the oldest entries until the cache fits in `max_bytes`.
    pub fn enforce_limit(&self, max_bytes: u64) -> io::Result<u64> {
        let mut entries = Vec::new();
        collect(&self.root, &mut entries)?;
        let mut total: u64 = entries.iter().map(|(_, _, size)| *size).sum();
        if total <= max_bytes {
            return Ok(total);
        }
        entries.sort_by_key(|(modified, _, _)| *modified);
        for (_, path, size) in entries {
            if total <= max_bytes {
                break;
            }
            if fs::remove_file(&path).is_ok() {
                total = total.saturating_sub(size);
            }
        }
        Ok(total)
    }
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
    fn detects_image_mime_from_magic_bytes() {
        assert_eq!(image_mime(&[0xFF, 0xD8, 0xFF, 0xE0]), Some("image/jpeg"));
        assert_eq!(image_mime(b"\x89PNG\r\n\x1a\n1234"), Some("image/png"));
        assert_eq!(image_mime(b"GIF89a"), Some("image/gif"));
        assert_eq!(image_mime(b"not an image"), None);
    }
}
