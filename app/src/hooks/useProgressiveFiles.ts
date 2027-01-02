import { useState, useEffect, useCallback, useRef } from 'react';
import { api } from '../services/api';
import { TelegramFile, FilePage, getFileKey } from '../types';
import { formatBytes } from '../utils';

const FIRST_PAGE_SIZE = 50;   // Fast first paint, even on slow links
const NEXT_PAGE_SIZE = 200;   // Larger chunks for background loading

/** Transform raw backend file metadata into frontend TelegramFile */
function transformFile(f: FilePage['files'][0]): TelegramFile {
    return {
        ...f,
        folder_id: f.folder_id ?? null,
        sizeStr: formatBytes(f.size),
        type: f.icon_type === 'folder' ? 'folder' : 'file',
    };
}

/**
 * Progressive file loading hook for slow or high-latency links.
 *
 * Strategy:
 * 1. Fetch first 50 files immediately so the gallery paints before the rest arrives
 * 2. Continue loading 200 at a time in the background using the message-ID
 *    cursor returned by the backend, so each page costs one history request
 *    instead of re-walking every earlier message
 * 3. Files accumulate as they arrive — no UI blocking
 * 4. Folder switch cancels in-flight loads and starts fresh
 */
export function useProgressiveFiles(folderId: number | null, enabled: boolean) {
    const [files, setFiles] = useState<TelegramFile[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [isLoadingMore, setIsLoadingMore] = useState(false);
    const [error, setError] = useState<Error | null>(null);
    // A failed background page must not replace the files already on screen.
    const [pagingError, setPagingError] = useState<string | null>(null);

    // Track the current load session & AbortController so we cancel stale requests on folder switch
    const sessionRef = useRef(0);
    const abortRef = useRef<AbortController | null>(null);

    const loadFiles = useCallback(async () => {
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;
        const session = ++sessionRef.current;
        setFiles([]);
        setError(null);
        setPagingError(null);
        setIsLoading(true);
        setIsLoadingMore(false);

        try {
            // Page 1: Fast initial load (50 files)
            const firstPage = await api.getFiles(folderId, 0, FIRST_PAGE_SIZE, controller.signal);

            // Check if folder changed while we were fetching
            if (session !== sessionRef.current || controller.signal.aborted) return;

            const firstFiles = firstPage.files.map(transformFile);
            setFiles(firstFiles);
            setIsLoading(false);

            // If there's more, start background loading
            if (firstPage.has_more) {
                setIsLoadingMore(true);
                let offset = firstPage.next_offset;
                let cursor = firstPage.next_cursor ?? null;
                let hasMore = true;

                while (hasMore) {
                    if (session !== sessionRef.current || controller.signal.aborted) return; // Cancelled

                    let page: FilePage;
                    try {
                        page = await api.getFiles(folderId, offset, NEXT_PAGE_SIZE, controller.signal, cursor);
                    } catch (pageError) {
                        if (controller.signal.aborted || session !== sessionRef.current) return;
                        // Keep the pages already loaded and let the user retry.
                        setPagingError(
                            pageError instanceof Error ? pageError.message : String(pageError),
                        );
                        break;
                    }

                    if (session !== sessionRef.current || controller.signal.aborted) return; // Cancelled

                    if (page.files.length > 0) {
                        const newFiles = page.files.map(transformFile);
                        setFiles(prev => [...prev, ...newFiles]);
                    }

                    hasMore = page.has_more;
                    offset = page.next_offset;
                    cursor = page.next_cursor ?? null;
                    if (cursor === null && page.files.length === 0) break;
                }

                if (session === sessionRef.current) {
                    setIsLoadingMore(false);
                }
            }
        } catch (err) {
            if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
                return;
            }
            if (session === sessionRef.current) {
                setError(err instanceof Error ? err : new Error(String(err)));
                setIsLoading(false);
                setIsLoadingMore(false);
            }
        }
    }, [folderId]);

    // Trigger load when folder changes
    useEffect(() => {
        if (!enabled) return;
        loadFiles();

        // Cleanup: abort in-flight request & bump session
        return () => {
            abortRef.current?.abort();
            sessionRef.current++;
        };
    }, [folderId, enabled, loadFiles]);

    /** Force refresh (e.g. after an upload adds new messages) */
    const refetch = useCallback(() => {
        if (enabled) loadFiles();
    }, [enabled, loadFiles]);

    /** Drop files that no longer exist without reloading the whole folder. */
    const removeFiles = useCallback((keys: string[]) => {
        if (keys.length === 0) return;
        const removing = new Set(keys);
        setFiles(prev => prev.filter(file => !removing.has(getFileKey(file))));
    }, []);

    return {
        files,
        isLoading,      // True only during first page load
        isLoadingMore,  // True while background pages are loading
        error,
        pagingError,    // Background page failure; loaded files stay usable
        refetch,
        removeFiles,
    };
}
