# Inventory and transfer-queue research

**Date:** 2027-01-02
**Status:** Research complete. The inventory is implemented in this pull request; the persistent transfer queue is designed and deferred with reasons.
**Scope:** Stop re-reading Telegram history on every folder navigation, and decide how much of a durable transfer queue we need.
**Related:** [TELEGRAM-ECOSYSTEM-RESEARCH.md](TELEGRAM-ECOSYSTEM-RESEARCH.md), [MEDIA-CACHE-RESEARCH.md](MEDIA-CACHE-RESEARCH.md), [AI-SEARCH-RESEARCH.md](AI-SEARCH-RESEARCH.md).

## Contents

- [1. The measured problem](#1-the-measured-problem)
- [2. How other implementations solve it](#2-how-other-implementations-solve-it)
- [3. Options for us](#3-options-for-us)
- [4. Inventory design chosen](#4-inventory-design-chosen)
- [5. Transfer queue: design and deferral](#5-transfer-queue-design-and-deferral)
- [6. Correctness rules](#6-correctness-rules)
- [7. Acceptance criteria](#7-acceptance-criteria)
- [8. Sources](#8-sources)

## 1. The measured problem

**Baseline (v1.3.0).** `cmd_get_files` in `app/src-tauri/src/commands/fs.rs` built
every page straight from `client.iter_messages(&peer)`. Consequences, all visible
in the code at that time:

- Leaving a folder and coming back re-issues the same `messages.getHistory`
  calls. A user browsing twenty folders re-reads twenty histories.
- The frontend fetches 50 items first and then 200-item pages; each page is a
  fresh server round trip even when the folder has not changed.
- There is no local list to search, sort, group or index, so every future feature
  (offline browsing, AI catalog, "recently added") would start by re-reading
  Telegram.
- Photos are reported as `"Photo.jpg"` with `size: 0`, which makes bandwidth
  accounting and the UI both wrong.

The cost is round trips, not bandwidth: `getHistory` returns metadata only, but
on a 300 ms link a folder switch costs a second of latency and burns flood-limit
budget that uploads and downloads also need.

## 2. How other implementations solve it

| Implementation | Approach | Lesson |
|---|---|---|
| Upstream `caamer20/Telegram-Drive` (`file_inventory.rs`, ~1 600 lines) | SQLite table per account, high-water message IDs, `changed(ids)` feed consumed by sync and search | A local inventory is the foundation for everything else |
| Upstream (`transfer_engine.rs`, ~3 100 lines) | SQLite-backed durable queue with explicit states, resume by byte offset, restart recovery | Persistence matters, but it is a large subsystem |
| TeleDrive (`Mahmud0808`) | Server-side browsing without a local index; relies on Telegram paging | Simple, but no offline or fast navigation |
| Immich | Local Postgres catalog with incremental asset sync and change detection | Server-grade; far too heavy for a desktop file manager |
| Eagle | Local SQLite library with thumbnails on disk | Right shape for a desktop app |

We cannot adopt upstream's SQLite design directly. Upstream is GPL-3.0, so reusing
its code would put this project under GPL-3.0's distribution obligations, which
the owner has not chosen; the analysis is in
[TELEGRAM-ECOSYSTEM-RESEARCH.md](TELEGRAM-ECOSYSTEM-RESEARCH.md#10-licensing-the-blocking-facts).
Adding `rusqlite` plus migrations to a 6 MiB installer is also a larger change
than the problem requires today.

## 3. Options for us

| Option | Complexity | Speed of navigation | Risk |
|---|---|---|---|
| A. Keep re-reading Telegram | none | poor | none |
| B. In-memory page cache (session only) | low | good until restart | stale after restart, memory growth |
| C. Disk JSON inventory per folder, delta catch-up at the head, rebuild on demand | medium | good, survives restart | JSON parse cost for very large folders |
| D. SQLite inventory (upstream shape) | high | best | new dependency, migrations, more code to maintain |

Option C is the smallest design that delivers the observable improvement, keeps
the installer small, needs no migration framework (a corrupt file is simply
discarded and rebuilt), and gives the AI catalog a data source later. Option D
becomes attractive only when the inventory has to be queried by content, which
is exactly when the AI work starts.

## 4. Inventory design chosen

File layout, all under `DATA_DIR` so existing installs keep working:

```
inventory/<account_id>/<folder-or-saved>.json
```

Each file holds:

```json
{
  "version": 1,
  "folder_id": null,
  "highest_id": 10512,
  "complete": true,
  "scan_cursor": 412,
  "synced_at": 1767225600,
  "items": [ { "id": 10512, "name": "a.jpg", "size": 1234, "mime_type": "image/jpeg",
               "file_ext": "jpg", "created_at": "1767225500", "kind": "image" } ]
}
```

Behaviour of `GET /api/files`:

1. Load the inventory for (account, folder). Missing or corrupt → treat as absent.
2. **Delta catch-up**: read only messages with an ID above `highest_id`
   (`iter_messages(...).limit(N)`), merge them, update `highest_id`. One request
   per navigation in the normal case, and often none.
3. If `complete` is false, or the requested page runs past the stored items,
   continue reading `getHistory` from `scan_cursor` — the lowest message ID we
   have *scanned*, whether or not it carried media — until the page is filled.
   Reading from the last stored media would rescan the same page forever in a
   folder that contains service messages. The walk stops after 20 batches of 200
   messages per call and reports `has_more`, so one slow folder cannot hold a
   request open indefinitely.
4. Serve pages from the array: `items[start .. start+limit]`, `has_more`,
   `next_offset`, `next_cursor` = the last served ID. `start` is the offset, or
   the position of the caller's `next_cursor` when one is supplied, so an upload
   between two requests cannot duplicate or skip a page. The HTTP contract does
   not change, so the frontend needed no rewrite.
5. Save atomically (staging file plus one rename) and never on a read failure.
6. Serialize the read-modify-write per (account, folder) with a lock, so two
   listings cannot overwrite each other's fetched items.
7. If the account ID cannot be resolved, skip the inventory entirely and serve
   from Telegram: no shared bucket, and nothing persisted.

Mutations keep the inventory honest without a full rebuild:

| Mutation | Effect |
|---|---|
| Upload succeeded | Insert the new message at the head |
| Delete succeeded | Remove the IDs |
| Move succeeded | Remove from source, drop the target inventory |
| Target after move | Rebuilt on next visit, because forwarding assigns new message IDs |
| Folder deleted | Delete that inventory file |
| Logout / account switch | Inventories are per account ID, so they simply stop being used |

## 5. Transfer queue: design and deferral

What we fix now, inside the download path:

- Bytes land in a **partial file**
  (`<DATA_DIR>/transfers/partial/<account>/<folder>/<message>.part`).
- Download resumes from the partial on retry, at 512 KiB chunk boundaries. The
  open path truncates to the retained length **and seeks to it**: `set_len` alone
  leaves the cursor at zero, which would rewrite the retained bytes.
- The file is published only after the byte count matches Telegram's declared
  size and the data is flushed. Publication is a same-volume rename, or — across
  volumes — a copy into a staging file beside the destination followed by a
  rename, so the destination is never missing or half-written.
- A network or write failure leaves the partial in place and reports its path. A
  size mismatch instead deletes it: those bytes are known to be wrong, so
  resuming from them would publish corruption.

What we deliberately do not build yet:

- A durable queue that survives application restart with per-item state, retry
  counters and scheduling. That needs a persistent store, a scheduler and UI, and
  it cannot be validated without a live account. The design is recorded here so
  it can be picked up with the inventory as its storage layer.

## 6. Correctness rules

1. The inventory is a cache with a delta check, never the source of truth for a
   destructive action. A delete first fetches the message from the named folder
   and returns 404 when it is not there, so a stale or forged ID cannot remove an
   unrelated message. It does not additionally prove the channel is
   Drive-managed; that check lives in the folder resolution the request already
   went through.
2. Composite identity is `(source folder, message id)`; inventories are keyed by
   the same pair, so a message moving between folders cannot collide.
3. A stale inventory can never hide a newer message: catch-up reads above the
   last *scanned* message (`head_id`, which advances for text and service messages
   too, not only media) and continues until it reaches that mark instead of
   stopping after one batch. Scanning 2 000 messages without reaching the mark
   triggers a full rebuild, because advancing it over unread messages would drop
   them.
4. A corrupt inventory is rebuilt, and a rebuild never blocks the request beyond
   the normal `getHistory` cost.
5. Account scoping protects privacy: another account's inventory is never read,
   and an unresolved account disables the cache instead of falling back to a
   shared bucket.
6. Removals made outside this application are not detected by the head check.
   They surface after `?refresh=1` or a folder rebuild; a TTL sweep was rejected
   as too expensive for the benefit (it would need a verifying pass per folder).

## 7. Acceptance criteria and status

| Criterion | Status | Evidence |
|---|---|---|
| Browsing an unchanged folder needs one catch-up request, or zero | Implemented, **not measured live** | Requires a Telegram account; the code path reads `limit(200)` above `highest_id` |
| A page slice comes from the inventory, not from a history walk | Implemented and unit-tested | `serving_a_page_from_a_large_inventory_is_cheap`: 2 000 items from a 5 000-item inventory in 439.53 µs (debug build, this machine). One bounded head request still runs per listing, and pages beyond the cached range fetch older history lazily |
| Uploads, deletes and moves appear on the next load | Implemented, **not measured live** | `insert_item`, `remove_items`, target invalidation |
| Existing data directories keep working | Implemented | Additive `inventory/`, `transfers/`, `tmp/` directories only |
| The inventory file is never partially written | Implemented and unit-tested | `atomic_write_leaves_previous_content_on_success_only` |
| A corrupt inventory is rebuilt, not fatal | Implemented and unit-tested | `store_round_trips_and_discards_corrupt_files` |
| A folder of service messages still advances | Implemented and unit-tested | `scan_cursor`, `older_inventory_files_load_with_a_default_scan_cursor` |

The two unmeasured rows need an interactive Telegram login, which CI cannot
provide. They are structural guarantees (fewer requests, updated records), not
claimed throughput numbers.

## 8. Sources

- Our code: `app/src-tauri/src/commands/fs.rs` (`cmd_get_files`), `app/src/services/api.ts`.
- Upstream `caamer20/Telegram-Drive`: `file_inventory.rs`, `transfer_engine.rs`,
  `atomic_fs.rs` — designs read at `main` during
  [ecosystem analysis](TELEGRAM-ECOSYSTEM-RESEARCH.md); no code copied.
- [AI-SEARCH-RESEARCH.md](AI-SEARCH-RESEARCH.md) — why the inventory is the
  prerequisite for the local catalog.
