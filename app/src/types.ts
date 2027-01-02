/** Raw file metadata as returned by the Rust backend */
export interface FileMetadataRaw {
    id: number;
    folder_id: number | null;
    name: string;
    size: number;
    mime_type: string | null;
    file_ext: string | null;
    created_at: string;
    icon_type: string;
}

export type FileMetadata = FileMetadataRaw;

export interface TelegramFile extends FileMetadataRaw {
    sizeStr: string;
    type: 'folder' | 'file';
}

/** Paginated response from cmd_get_files */
export interface FilePage {
    files: FileMetadataRaw[];
    has_more: boolean;
    next_offset: number;
    total_fetched: number;
    /**
     * Cursor for the next page. Telegram history is fetched by message ID, so a
     * later page never re-walks the messages already returned.
     */
    next_cursor?: number | null;
}

export interface TelegramFolder {
    id: number;
    name: string;
    parent_id?: number;
}

export type FolderMetadata = TelegramFolder;

export interface QueueItem {
    id: string;
    path: string;
    folderId: number | null;
    status: 'pending' | 'uploading' | 'success' | 'error';
    error?: string;
}

export interface BandwidthStats {
    up_bytes: number;
    down_bytes: number;
}

export interface DownloadItem {
    id: string;
    messageId: number;
    filename: string;
    folderId: number | null;
    status: 'pending' | 'downloading' | 'success' | 'error';
    error?: string;
}

export type GalleryLayout = 'grid' | 'list' | 'justified' | 'waterfall';
export type SortField = 'name' | 'size' | 'date';
export type SortDirection = 'asc' | 'desc';
export type MediaFilter = 'all' | 'photo' | 'video';

/**
 * Composite identity key for a Telegram file.
 * Message IDs are only unique within a single chat/channel, so folder_id + id is required.
 */
export function getFileKey(file: { id: number; folder_id?: number | null }): string {
    return `${file.folder_id ?? 'home'}:${file.id}`;
}

export function resolveFileFolderId(
    file: { folder_id?: number | null },
    fallbackFolderId: number | null
): number | null {
    return file.folder_id !== undefined ? file.folder_id : fallbackFolderId;
}

/**
 * Returns true if the file belongs to Saved Messages (null) or a known app-managed Telegram folder.
 * Global Telegram document search can return messages from external chats/users whose folder_id
 * does not match any app-managed folder; mutating those results is unsafe.
 */
export function isVerifiedDriveSource(
    file: { folder_id?: number | null },
    folders: TelegramFolder[],
    fallbackFolderId: number | null
): boolean {
    if (file.folder_id === undefined) return false;
    const resolved = resolveFileFolderId(file, fallbackFolderId);
    if (resolved === null) return true;
    return folders.some((f) => f.id === resolved);
}

export function cancelQueuedTransfers<T extends { status: string; error?: string }>(items: T[]): T[] {
    return items.map(item => item.status === 'pending' ? { ...item, status: 'error', error: 'Cancelled before starting' } : item);
}
