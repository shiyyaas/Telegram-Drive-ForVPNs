//! Durable, verified transfers.
//!
//! Downloads are written to a partial file, resumed at chunk boundaries, size
//! checked against Telegram's declared size, and only then moved to their
//! destination. A failed transfer therefore leaves a resumable partial instead of
//! a truncated file that looks complete.

use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};

/// Telegram serves files in chunks; a resume must land on a chunk boundary.
pub const TRANSFER_CHUNK_SIZE: usize = 512 * 1024;

/// Where a resumed transfer should start.
#[derive(Debug, PartialEq, Eq)]
pub struct ResumePoint {
    /// Whole chunks already on disk.
    pub skip_chunks: i32,
    /// Bytes to keep; the partial is truncated back to this if it is ahead.
    pub keep_bytes: u64,
}

/// Computes the resume point for a partial file of `written` bytes.
///
/// Only whole chunks count, because `upload.getFile` can only start at a chunk
/// boundary. A partial chunk at the end of an interrupted write is discarded and
/// fetched again rather than trusted.
pub fn resume_point(written: u64, chunk_size: usize) -> ResumePoint {
    let chunk = chunk_size as u64;
    let keep_bytes = (written / chunk) * chunk;
    ResumePoint {
        skip_chunks: (keep_bytes / chunk) as i32,
        keep_bytes,
    }
}

/// Partial files live outside the destination directory so a cancelled download
/// never leaves clutter (or a half-written file) next to the user's documents.
pub fn partial_path(root: &Path, account: Option<i64>, folder: Option<i64>, message_id: i32) -> PathBuf {
    let account_part = match account {
        Some(id) => id.to_string(),
        None => "local".to_string(),
    };
    let folder_part = match folder {
        Some(id) => id.to_string(),
        None => "saved".to_string(),
    };
    root.join("partial")
        .join(account_part)
        .join(folder_part)
        .join(format!("{}.part", message_id))
}

/// Truncates an existing partial to `keep_bytes` and opens it for appending.
pub fn open_partial_for_resume(path: &Path, keep_bytes: u64) -> io::Result<File> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let file = OpenOptions::new().create(true).read(true).write(true).open(path)?;
    file.set_len(keep_bytes)?;
    Ok(file)
}

/// Appends `bytes` and flushes, so an abrupt shutdown keeps what was written.
pub fn append_chunk(file: &mut File, bytes: &[u8]) -> io::Result<()> {
    file.write_all(bytes)?;
    file.flush()
}

/// Removes a partial file if it exists.
pub fn discard_partial(path: &Path) {
    let _ = fs::remove_file(path);
}

/// Checks the finished size against Telegram's declared size.
///
/// A mismatch means the transfer was truncated or the metadata changed; both are
/// errors, because publishing a wrong-sized file is worse than failing.
pub fn verify_size(actual: u64, declared: Option<u64>) -> Result<(), String> {
    match declared {
        Some(expected) if expected > 0 && actual != expected => Err(format!(
            "Size mismatch: received {} bytes, Telegram declared {} bytes",
            actual, expected
        )),
        _ => Ok(()),
    }
}

/// Moves a finished partial into place, replacing any previous file.
pub fn publish(partial: &Path, destination: &Path) -> Result<(), String> {
    if let Some(parent) = destination.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|e| format!("Cannot create {}: {}", parent.display(), e))?;
        }
    }
    if destination.exists() {
        // Windows rename fails on an existing destination; the replacement is
        // deliberate, because the user asked for this download to that path.
        fs::remove_file(destination)
            .map_err(|e| format!("Cannot replace {}: {}", destination.display(), e))?;
    }
    match fs::rename(partial, destination) {
        Ok(()) => Ok(()),
        Err(_) => {
            // Different volumes cannot be renamed across; copy then remove.
            fs::copy(partial, destination)
                .map_err(|e| format!("Cannot write {}: {}", destination.display(), e))?;
            let _ = fs::remove_file(partial);
            Ok(())
        }
    }
}

/// Writes `bytes` to `path` atomically: temporary file in the same directory,
/// then rename. Readers never observe a half-written file.
pub fn atomic_write(path: &Path, bytes: &[u8]) -> io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let tmp = path.with_extension(format!(
        "{}.tmp",
        path.extension().and_then(|e| e.to_str()).unwrap_or("json")
    ));
    {
        let mut file = File::create(&tmp)?;
        file.write_all(bytes)?;
        file.sync_all()?;
    }
    if path.exists() {
        let _ = fs::remove_file(path);
    }
    fs::rename(&tmp, path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resume_point_keeps_only_whole_chunks() {
        let p = resume_point(1_500_000, TRANSFER_CHUNK_SIZE);
        assert_eq!(p.skip_chunks, 2);
        assert_eq!(p.keep_bytes, 1_048_576);
    }

    #[test]
    fn resume_point_is_zero_for_small_partials() {
        let p = resume_point(700, TRANSFER_CHUNK_SIZE);
        assert_eq!(p.skip_chunks, 0);
        assert_eq!(p.keep_bytes, 0);
    }

    #[test]
    fn resume_point_handles_empty_file() {
        assert_eq!(resume_point(0, TRANSFER_CHUNK_SIZE).skip_chunks, 0);
    }

    #[test]
    fn verify_size_rejects_truncation() {
        assert!(verify_size(10, Some(11)).is_err());
        assert!(verify_size(11, Some(11)).is_ok());
        // Photos have no declared size; absence is not a mismatch.
        assert!(verify_size(1234, None).is_ok());
        assert!(verify_size(1234, Some(0)).is_ok());
    }

    #[test]
    fn partial_paths_are_scoped_by_account_and_folder() {
        let root = Path::new("/data");
        assert_eq!(
            partial_path(root, Some(9), Some(-100123), 42),
            PathBuf::from("/data/partial/9/-100123/42.part")
        );
        assert_eq!(
            partial_path(root, None, None, 7),
            PathBuf::from("/data/partial/local/saved/7.part")
        );
    }

    #[test]
    fn publish_replaces_an_existing_destination() {
        let dir = std::env::temp_dir().join(format!("td-publish-{}", std::process::id()));
        let _ = fs::create_dir_all(&dir);
        let partial = dir.join("file.part");
        let dest = dir.join("nested/file.bin");
        fs::create_dir_all(dest.parent().unwrap()).unwrap();
        fs::write(&partial, b"new").unwrap();
        fs::write(&dest, b"old").unwrap();

        publish(&partial, &dest).unwrap();

        assert_eq!(fs::read(&dest).unwrap(), b"new");
        assert!(!partial.exists());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn atomic_write_leaves_previous_content_on_success_only() {
        let dir = std::env::temp_dir().join(format!("td-atomic-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("inventory.json");
        fs::write(&path, b"{}").unwrap();

        atomic_write(&path, b"{\"a\":1}").unwrap();

        assert_eq!(fs::read(&path).unwrap(), b"{\"a\":1}");
        assert!(!path.with_extension("json.tmp").exists());
        let _ = fs::remove_dir_all(&dir);
    }
}
