//! Local, account-scoped folder inventory.
//!
//! Telegram history is the source of truth; the inventory is a cache that makes
//! navigation cheap. Every read reconciles the head of the folder (messages above
//! the stored high-water ID), so a newer upload can never hide behind a stale
//! cache, while an unchanged folder costs at most one metadata request.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use tokio::sync::Mutex;

use crate::transfer::atomic_write;

pub const INVENTORY_VERSION: u32 = 1;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct InventoryItem {
    pub id: i32,
    pub name: String,
    pub size: u64,
    pub mime_type: Option<String>,
    pub file_ext: Option<String>,
    pub created_at: String,
    #[serde(default)]
    pub kind: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Inventory {
    pub version: u32,
    pub folder_id: Option<i64>,
    /// Highest message ID we have seen; new messages are always above it.
    pub highest_id: i32,
    /// Highest message ID ever *scanned*, media or not. Head reconciliation reads
    /// above this, so a folder whose recent messages carry no media still catches
    /// up instead of being re-walked or ignored.
    #[serde(default)]
    pub head_id: i32,
    /// True once we have walked the folder to its beginning.
    pub complete: bool,
    /// Lowest message ID we have scanned. Every message at or below it has been
    /// looked at, including ones that carry no media, so a folder full of service
    /// messages still advances instead of rescanning the same page.
    #[serde(default)]
    pub scan_cursor: i32,
    pub synced_at: i64,
    pub items: Vec<InventoryItem>,
}

impl Inventory {
    pub fn new(folder_id: Option<i64>) -> Self {
        Self {
            version: INVENTORY_VERSION,
            folder_id,
            highest_id: 0,
            head_id: 0,
            complete: false,
            scan_cursor: 0,
            synced_at: 0,
            items: Vec::new(),
        }
    }
}

/// Records that `id` has been scanned, whichever direction the walk went.
pub fn note_scanned(inventory: &mut Inventory, id: i32) {
    if id > inventory.head_id {
        inventory.head_id = id;
    }
    if inventory.scan_cursor == 0 || id < inventory.scan_cursor {
        inventory.scan_cursor = id;
    }
}

/// Merges items fetched from the head of a folder.
///
/// Newest first, de-duplicated by message ID, high-water mark advanced to the
/// highest ID seen. Returns how many items were actually new.
pub fn merge_head(inventory: &mut Inventory, incoming: Vec<InventoryItem>) -> usize {
    // One index and one sort for the whole batch: a per-item linear scan made an
    // initial walk of a large folder quadratic.
    let mut seen: HashSet<i32> = inventory.items.iter().map(|item| item.id).collect();
    let mut added = 0;
    for item in incoming {
        if item.id > inventory.highest_id {
            inventory.highest_id = item.id;
        }
        if seen.insert(item.id) {
            inventory.items.push(item);
            added += 1;
        }
    }
    if added > 0 {
        inventory.items.sort_by(|a, b| b.id.cmp(&a.id));
    }
    added
}

/// Serves one page from the inventory without touching the network.
pub fn page(inventory: &Inventory, offset: usize, limit: usize) -> (Vec<InventoryItem>, bool, Option<i32>) {
    if offset >= inventory.items.len() {
        return (Vec::new(), false, None);
    }
    let end = (offset + limit).min(inventory.items.len());
    let items = inventory.items[offset..end].to_vec();
    let has_more = end < inventory.items.len();
    let next_cursor = items.last().map(|item| item.id);
    (items, has_more, next_cursor)
}

/// Inserts one item (for example after a successful upload).
pub fn insert_item(inventory: &mut Inventory, item: InventoryItem) {
    if item.id > inventory.highest_id {
        inventory.highest_id = item.id;
    }
    inventory.items.retain(|existing| existing.id != item.id);
    // Items are kept newest-first, so the insertion point is a binary search
    // instead of a re-sort of the whole vector.
    let position = inventory
        .items
        .partition_point(|existing| existing.id > item.id);
    inventory.items.insert(position, item);
}

/// Removes items by message ID and reports how many were present.
pub fn remove_items(inventory: &mut Inventory, ids: &[i32]) -> usize {
    let before = inventory.items.len();
    inventory.items.retain(|item| !ids.contains(&item.id));
    before - inventory.items.len()
}

/// Serializes the read-modify-write cycle of one inventory file.
///
/// Two handlers listing the same folder used to load the same snapshot and the
/// second save silently discarded the first one's new items. The lock is per
/// (account, folder), so different folders still proceed in parallel.
pub struct InventoryLocks {
    inner: Mutex<std::collections::HashMap<(i64, Option<i64>), std::sync::Weak<Mutex<()>>>>,
}

impl InventoryLocks {
    pub fn new() -> Self {
        Self {
            inner: Mutex::new(std::collections::HashMap::new()),
        }
    }

    /// Returns the lock for a folder, creating it on first use. Entries are held
    /// weakly and dropped once no request is using them, so browsing many folders
    /// or accounts does not grow this registry forever.
    pub async fn for_folder(&self, account: i64, folder: Option<i64>) -> Arc<Mutex<()>> {
        let mut guard = self.inner.lock().await;
        guard.retain(|_, weak| weak.strong_count() > 0);
        if let Some(existing) = guard.get(&(account, folder)).and_then(|w| w.upgrade()) {
            return existing;
        }
        let lock = Arc::new(Mutex::new(()));
        guard.insert((account, folder), Arc::downgrade(&lock));
        lock
    }
}

impl Default for InventoryLocks {
    fn default() -> Self {
        Self::new()
    }
}

/// Disk-backed store: one JSON file per (account, folder).
pub struct InventoryStore {
    root: PathBuf,
}

impl InventoryStore {
    pub fn new(root: impl Into<PathBuf>) -> Self {
        Self { root: root.into() }
    }

    fn path_for(&self, account: i64, folder: Option<i64>) -> PathBuf {
        let folder_part = match folder {
            Some(id) => id.to_string(),
            None => "saved".to_string(),
        };
        self.root.join(account.to_string()).join(format!("{}.json", folder_part))
    }

    /// Loads an inventory, treating a corrupt file as absent so it is rebuilt.
    pub fn load(&self, account: i64, folder: Option<i64>) -> Option<Inventory> {
        let path = self.path_for(account, folder);
        let content = std::fs::read_to_string(&path).ok()?;
        match serde_json::from_str::<Inventory>(&content) {
            // `head_id` arrived after the first release of this cache, so an older
            // record would look never-scanned and keep serving a stale listing.
            // Seeding it from the media high-water mark costs one catch-up pass.
            Ok(mut inventory) if inventory.version == INVENTORY_VERSION => {
                if inventory.head_id == 0 {
                    inventory.head_id = inventory.highest_id;
                }
                Some(inventory)
            }
            _ => {
                log::warn!("Discarding unreadable inventory at {}", path.display());
                None
            }
        }
    }

    pub fn save(&self, account: i64, inventory: &mut Inventory) -> std::io::Result<()> {
        inventory.synced_at = chrono::Utc::now().timestamp();
        let path = self.path_for(account, inventory.folder_id);
        let json = serde_json::to_vec(inventory)
            .map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))?;
        atomic_write(&path, &json)
    }

    pub fn remove(&self, account: i64, folder: Option<i64>) {
        let _ = std::fs::remove_file(self.path_for(account, folder));
    }

    pub fn root(&self) -> &Path {
        &self.root
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(id: i32, name: &str) -> InventoryItem {
        InventoryItem {
            id,
            name: name.to_string(),
            size: 10,
            mime_type: Some("image/jpeg".into()),
            file_ext: Some("jpg".into()),
            created_at: "1767225500".into(),
            kind: "photo".into(),
        }
    }

    #[test]
    fn merge_head_advances_the_high_water_mark_and_sorts() {
        let mut inventory = Inventory::new(Some(1));
        merge_head(&mut inventory, vec![item(5, "a"), item(9, "b")]);
        assert_eq!(inventory.highest_id, 9);

        merge_head(&mut inventory, vec![item(11, "c"), item(9, "b")]);

        assert_eq!(inventory.highest_id, 11);
        assert_eq!(
            inventory.items.iter().map(|i| i.id).collect::<Vec<_>>(),
            vec![11, 9, 5]
        );
    }

    #[test]
    fn merge_head_reports_only_new_items() {
        let mut inventory = Inventory::new(None);
        assert_eq!(merge_head(&mut inventory, vec![item(1, "a")]), 1);
        assert_eq!(merge_head(&mut inventory, vec![item(1, "a")]), 0);
    }

    #[test]
    fn page_reports_more_pages_correctly() {
        let mut inventory = Inventory::new(None);
        merge_head(&mut inventory, (1..=5).map(|i| item(i, "x")).collect());

        let (first, more, cursor) = page(&inventory, 0, 3);
        assert_eq!(first.len(), 3);
        assert!(more);
        assert_eq!(cursor, Some(3));

        let (second, more, cursor) = page(&inventory, 3, 3);
        assert_eq!(second.len(), 2);
        assert!(!more);
        assert_eq!(cursor, Some(1));

        let (_, more, cursor) = page(&inventory, 9, 3);
        assert!(page(&inventory, 9, 3).0.is_empty());
        assert!(!more);
        assert_eq!(cursor, None, "past-the-end pages carry no cursor");
    }

    #[test]
    fn insert_and_remove_keep_the_inventory_consistent() {
        let mut inventory = Inventory::new(None);
        merge_head(&mut inventory, vec![item(2, "a"), item(1, "b")]);

        insert_item(&mut inventory, item(7, "upload"));
        assert_eq!(inventory.highest_id, 7);
        assert_eq!(inventory.items[0].id, 7);

        assert_eq!(remove_items(&mut inventory, &[7, 99]), 1);
        assert_eq!(inventory.items.len(), 2);
    }

    #[test]
    fn store_round_trips_and_discards_corrupt_files() {
        let root = std::env::temp_dir().join(format!("td-inventory-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let store = InventoryStore::new(&root);

        let mut inventory = Inventory::new(Some(-100));
        merge_head(&mut inventory, vec![item(3, "a")]);
        store.save(42, &mut inventory).unwrap();

        let loaded = store.load(42, Some(-100)).expect("inventory should load");
        assert_eq!(loaded.items.len(), 1);
        assert!(loaded.synced_at > 0, "save stamps the sync time");

        let path = root.join("42").join("-100.json");
        std::fs::write(&path, b"{not json").unwrap();
        assert!(store.load(42, Some(-100)).is_none());

        store.remove(42, Some(-100));
        assert!(!path.exists());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn older_inventory_files_load_with_a_default_scan_cursor() {
        let json = r#"{"version":1,"folder_id":null,"highest_id":7,"complete":false,"synced_at":1,"items":[]}"#;
        let inventory: Inventory = serde_json::from_str(json).expect("legacy inventory must load");
        assert_eq!(inventory.scan_cursor, 0);
        assert_eq!(inventory.highest_id, 7);
    }

    #[test]
    fn serving_a_page_from_a_large_inventory_is_cheap() {
        // 5 000 items is a large folder; serving one page must not scale with the
        // network, which is the cost the inventory replaces.
        let mut inventory = Inventory::new(None);
        merge_head(
            &mut inventory,
            (1..=5_000).rev().map(|i| item(i, "file")).collect(),
        );

        let start = std::time::Instant::now();
        let mut served = 0;
        for page_index in 0..10 {
            let (items, _, _) = page(&inventory, page_index * 200, 200);
            served += items.len();
        }
        let elapsed = start.elapsed();
        // Printed rather than asserted: this is a cost report, and a wall-clock
        // threshold would fail on a loaded CI host for reasons unrelated to the code.
        println!("served {} items from a 5000-item inventory in {:?}", served, elapsed);

        assert_eq!(served, 2_000);
    }

    #[test]
    fn an_inventory_written_before_head_id_still_catches_up() {
        let root = std::env::temp_dir().join(format!("td-migrate-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let store = InventoryStore::new(&root);
        let mut fresh = Inventory::new(None);
        note_scanned(&mut fresh, 300);
        insert_item(&mut fresh, item(300, "a"));
        store.save(5, &mut fresh).unwrap();

        let path = root.join("5").join("saved.json");
        let legacy = std::fs::read_to_string(&path)
            .unwrap()
            .replace("\"head_id\":300,", "");
        std::fs::write(&path, legacy).unwrap();

        let loaded = store.load(5, None).expect("legacy inventory must load");
        assert_eq!(loaded.head_id, 300, "old records adopt the media high-water mark");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn scanning_text_messages_advances_the_head_without_storing_items() {
        // A folder whose newest messages are text must still record how far it has
        // read, otherwise the next listing has no mark to catch up from.
        let mut inventory = Inventory::new(Some(7));
        assert_eq!(inventory.head_id, 0);

        note_scanned(&mut inventory, 900);
        note_scanned(&mut inventory, 950);

        assert_eq!(inventory.head_id, 950);
        assert_eq!(inventory.scan_cursor, 900);
        assert_eq!(inventory.highest_id, 0);
        assert!(inventory.items.is_empty());
    }

    #[test]
    fn merging_a_large_batch_deduplicates() {
        let mut inventory = Inventory::new(None);
        merge_head(&mut inventory, (1..=2_000).rev().map(|i| item(i, "a")).collect());

        let added = merge_head(&mut inventory, (1..=2_000).rev().map(|i| item(i, "a")).collect());

        assert_eq!(added, 0);
        assert_eq!(inventory.items.len(), 2_000);
        assert!(inventory.items[0].id > inventory.items[1].id);
    }

    #[test]
    fn different_accounts_never_share_a_file() {
        let store = InventoryStore::new("/data/inventory");
        assert_ne!(
            store.path_for(1, Some(2)),
            store.path_for(3, Some(2)),
            "account scoping keeps caches private"
        );
    }
}
