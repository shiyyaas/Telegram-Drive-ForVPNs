//! Durable, verified transfers.
//!
//! Downloads are written to a partial file, resumed at chunk boundaries, size
//! checked against Telegram's declared size, and only then moved to their
//! destination. A failed transfer therefore leaves a resumable partial instead of
//! a truncated file that looks complete.

use std::fs::{self, File, OpenOptions};
use std::io::{self, Seek, SeekFrom, Write};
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

/// Truncates an existing partial to `keep_bytes` and opens it for appending at
/// that offset.
///
/// `set_len` does not move the file cursor, so the seek is not optional: without
/// it the next chunk would be written at offset 0 and silently overwrite the
/// bytes the resume was meant to keep.
pub fn open_partial_for_resume(path: &Path, keep_bytes: u64) -> io::Result<File> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let mut file = OpenOptions::new().create(true).read(true).write(true).open(path)?;
    file.set_len(keep_bytes)?;
    file.seek(SeekFrom::Start(keep_bytes))?;
    Ok(file)
}

/// Appends `bytes` and flushes them to the operating system.
///
/// `flush` is not a durability barrier on its own; [`sync_partial`] is called
/// before a transfer is verified so at least the completed file is on disk.
pub fn append_chunk(file: &mut File, bytes: &[u8]) -> io::Result<()> {
    file.write_all(bytes)?;
    file.flush()
}

/// Flushes the partial's data to disk before it is verified and published.
pub fn sync_partial(file: &mut File) -> io::Result<()> {
    file.sync_data()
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
///
/// A same-volume rename replaces the destination in one step (Rust's
/// `fs::rename` uses `MoveFileEx` with replace semantics on Windows), so there is
/// no window in which the destination is missing. Across volumes the bytes are
/// copied to a temporary file *in the destination directory* and renamed from
/// there, which keeps the final step atomic as well.
pub fn publish(partial: &Path, destination: &Path) -> Result<(), String> {
    if let Some(parent) = destination.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|e| format!("Cannot create {}: {}", parent.display(), e))?;
        }
    }

    if fs::rename(partial, destination).is_ok() {
        return Ok(());
    }

    let staging = staging_path(destination);
    copy_verified(partial, &staging)?;
    fs::rename(&staging, destination).map_err(|e| {
        let _ = fs::remove_file(&staging);
        format!("Cannot replace {}: {}", destination.display(), e)
    })?;
    let _ = fs::remove_file(partial);
    Ok(())
}

/// Temporary name used for a publication, next to the destination.
///
/// The process ID alone is not enough: two downloads of different files into the
/// same name, or two saves of the same inventory, would share a staging path and
/// could publish each other's bytes. A process-wide counter makes it unique.
fn staging_path(destination: &Path) -> PathBuf {
    static COUNTER: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let sequence = COUNTER.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let name = destination
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("download");
    destination.with_file_name(format!(
        ".{}.{}-{}.tdpart",
        name,
        std::process::id(),
        sequence
    ))
}

fn copy_verified(source: &Path, staging: &Path) -> Result<(), String> {
    if let Err(e) = fs::copy(source, staging) {
        // A disk-full or interrupted copy must not leave a staging file behind:
        // it would consume destination space and make the retry fail again.
        let _ = fs::remove_file(staging);
        return Err(format!("Cannot copy to {}: {}", staging.display(), e));
    }
    let copied = fs::metadata(staging).map(|m| m.len()).unwrap_or(0);
    let expected = fs::metadata(source).map(|m| m.len()).unwrap_or(0);
    if copied != expected {
        let _ = fs::remove_file(staging);
        return Err(format!(
            "Copy to {} is incomplete: {} of {} bytes",
            staging.display(),
            copied,
            expected
        ));
    }
    // Make the copied bytes durable before the rename publishes them; otherwise a
    // power loss could leave a destination whose content never reached the disk.
    match File::open(staging) {
        Ok(file) => {
            if let Err(e) = file.sync_all() {
                let _ = fs::remove_file(staging);
                return Err(format!("Cannot flush {}: {}", staging.display(), e));
            }
        }
        Err(e) => {
            let _ = fs::remove_file(staging);
            return Err(format!("Cannot reopen {}: {}", staging.display(), e));
        }
    }
    Ok(())
}

/// Writes `bytes` to `path` atomically: temporary file in the same directory,
/// then a single rename. The previous file stays in place until the new one is
/// committed, so a crash cannot leave the path empty.
pub fn atomic_write(path: &Path, bytes: &[u8]) -> io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let tmp = staging_path(path);
    {
        let mut file = File::create(&tmp)?;
        file.write_all(bytes)?;
        file.sync_all()?;
    }
    fs::rename(&tmp, path).inspect_err(|_| {
        let _ = fs::remove_file(&tmp);
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn staging_files(dir: &Path) -> usize {
        fs::read_dir(dir)
            .map(|entries| {
                entries
                    .filter_map(|entry| entry.ok())
                    .filter(|entry| entry.file_name().to_string_lossy().ends_with(".tdpart"))
                    .count()
            })
            .unwrap_or(0)
    }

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
    fn resume_appends_after_the_retained_bytes() {
        let dir = std::env::temp_dir().join(format!("td-resume-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let partial = dir.join("x.part");
        fs::write(&partial, vec![1u8; TRANSFER_CHUNK_SIZE + 100]).unwrap();

        let point = resume_point(fs::metadata(&partial).unwrap().len(), TRANSFER_CHUNK_SIZE);
        let mut file = open_partial_for_resume(&partial, point.keep_bytes).unwrap();
        append_chunk(&mut file, &[2u8; 10]).unwrap();
        sync_partial(&mut file).unwrap();
        drop(file);

        let bytes = fs::read(&partial).unwrap();
        assert_eq!(bytes.len(), TRANSFER_CHUNK_SIZE + 10);
        assert!(
            bytes[..TRANSFER_CHUNK_SIZE].iter().all(|b| *b == 1),
            "retained chunks must not be overwritten"
        );
        assert!(bytes[TRANSFER_CHUNK_SIZE..].iter().all(|b| *b == 2));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn publish_keeps_the_destination_until_the_replacement_is_ready() {
        let dir = std::env::temp_dir().join(format!("td-publish-gap-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let partial = dir.join("ready.part");
        let dest = dir.join("out.bin");
        fs::write(&dest, b"old").unwrap();
        fs::write(&partial, b"new").unwrap();

        publish(&partial, &dest).unwrap();

        assert_eq!(fs::read(&dest).unwrap(), b"new");
        assert_eq!(staging_files(&dir), 0, "staging file must be cleaned up");
        let _ = fs::remove_dir_all(&dir);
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
        assert_eq!(staging_files(&dir), 0, "no staging file may be left behind");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_failed_publish_leaves_no_staging_file() {
        let dir = std::env::temp_dir().join(format!("td-staging-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let missing = dir.join("missing.part");
        let destination = dir.join("out.bin");

        assert!(publish(&missing, &destination).is_err());
        assert_eq!(staging_files(&dir), 0, "a failed copy must not leave staging files");
        let _ = fs::remove_dir_all(&dir);
    }
}
