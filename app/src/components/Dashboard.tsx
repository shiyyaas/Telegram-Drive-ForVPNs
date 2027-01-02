import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { AnimatePresence } from 'framer-motion';
import { useQuery } from '@tanstack/react-query';
import { api } from '../services/api';
import { toast } from 'sonner';
import { AlertCircle } from 'lucide-react';

import {
    TelegramFile, GalleryLayout, SortField, SortDirection,
    getFileKey, resolveFileFolderId, isVerifiedDriveSource, cancelQueuedTransfers
} from '../types';
import { COMMON_EXTENSION_SETS } from '../utils/fileExtensions';
import { neighbourFile } from '../utils/galleryNavigation';

// Components
import { Sidebar } from './dashboard/Sidebar';
import { TopBar } from './dashboard/TopBar';
import { FileExplorer } from './dashboard/FileExplorer';
import { InspectorPanel } from './dashboard/InspectorPanel';
import { TransferTray } from './dashboard/TransferTray';
import { MoveToFolderModal } from './dashboard/MoveToFolderModal';
import { PreviewModal } from './dashboard/PreviewModal';
import { MediaPlayer } from './dashboard/MediaPlayer';
import { SettingsModal } from './dashboard/SettingsModal';
import { ShortcutHelp } from './dashboard/ShortcutHelp';
import { DragDropOverlay } from './dashboard/DragDropOverlay';
import { ExternalDropBlocker } from './dashboard/ExternalDropBlocker';

// Hooks
import { useTelegramConnection } from '../hooks/useTelegramConnection';
import { useFileOperations } from '../hooks/useFileOperations';
import { useFileUpload } from '../hooks/useFileUpload';
import { useFileDownload } from '../hooks/useFileDownload';
import { useKeyboardShortcuts } from '../hooks/useKeyboardShortcuts';
import { useProgressiveFiles } from '../hooks/useProgressiveFiles';

const PREF_KEY = 'tdrive_workspace_prefs_v1';

interface WorkspacePrefs {
    viewMode: GalleryLayout;
    thumbSize: number;
    sidebarWidth: number;
    sidebarCollapsed: boolean;
    inspectorWidth: number;
    inspectorOpen: boolean;
    sortField: SortField;
    sortDirection: SortDirection;
}

const DEFAULT_PREFS: WorkspacePrefs = {
    viewMode: 'grid',
    thumbSize: 210,
    sidebarWidth: 224,
    sidebarCollapsed: false,
    inspectorWidth: 280,
    inspectorOpen: true,
    sortField: 'name',
    sortDirection: 'asc',
};

function loadPrefs(): WorkspacePrefs {
    try {
        const raw = localStorage.getItem(PREF_KEY);
        if (!raw) return DEFAULT_PREFS;
        const parsed = JSON.parse(raw) as Partial<WorkspacePrefs>;
        return {
            viewMode: (['grid', 'list', 'justified', 'waterfall'] as GalleryLayout[]).includes(parsed.viewMode as GalleryLayout)
                ? (parsed.viewMode as GalleryLayout)
                : DEFAULT_PREFS.viewMode,
            thumbSize: typeof parsed.thumbSize === 'number' ? Math.min(320, Math.max(140, parsed.thumbSize)) : DEFAULT_PREFS.thumbSize,
            sidebarWidth: typeof parsed.sidebarWidth === 'number' ? Math.min(300, Math.max(180, parsed.sidebarWidth)) : DEFAULT_PREFS.sidebarWidth,
            sidebarCollapsed: typeof parsed.sidebarCollapsed === 'boolean' ? parsed.sidebarCollapsed : DEFAULT_PREFS.sidebarCollapsed,
            inspectorWidth: typeof parsed.inspectorWidth === 'number' ? Math.min(320, Math.max(240, parsed.inspectorWidth)) : DEFAULT_PREFS.inspectorWidth,
            inspectorOpen: typeof parsed.inspectorOpen === 'boolean' ? parsed.inspectorOpen : DEFAULT_PREFS.inspectorOpen,
            sortField: (['name', 'size', 'date'] as SortField[]).includes(parsed.sortField as SortField)
                ? (parsed.sortField as SortField)
                : DEFAULT_PREFS.sortField,
            sortDirection: parsed.sortDirection === 'desc' ? 'desc' : 'asc',
        };
    } catch {
        return DEFAULT_PREFS;
    }
}

function useIsWide(minWidth: number): boolean {
    const [matches, setMatches] = useState(() =>
        typeof window !== 'undefined' ? window.innerWidth >= minWidth : true
    );
    useEffect(() => {
        const mq = window.matchMedia(`(min-width: ${minWidth}px)`);
        const onChange = (e: MediaQueryListEvent) => setMatches(e.matches);
        setMatches(mq.matches);
        mq.addEventListener('change', onChange);
        return () => mq.removeEventListener('change', onChange);
    }, [minWidth]);
    return matches;
}

export function Dashboard({ onLogout }: { onLogout: () => void }) {
    const isMdUp = useIsWide(768);
    const isLgUp = useIsWide(1024);
    const {
        store, folders, activeFolderId, setActiveFolderId, isSyncing, isConnected,
        handleLogout, handleSyncFolders, handleCreateFolder, handleFolderDelete
    } = useTelegramConnection(onLogout);

    const initialPrefs = useMemo(() => loadPrefs(), []);
    const [viewMode, setViewMode] = useState<GalleryLayout>(initialPrefs.viewMode);
    const [thumbSize, setThumbSize] = useState<number>(initialPrefs.thumbSize);
    const [sidebarWidth, setSidebarWidth] = useState<number>(initialPrefs.sidebarWidth);
    const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(initialPrefs.sidebarCollapsed);
    const [inspectorWidth, setInspectorWidth] = useState<number>(initialPrefs.inspectorWidth);
    const [inspectorOpen, setInspectorOpen] = useState<boolean>(initialPrefs.inspectorOpen);
    const [sortField, setSortField] = useState<SortField>(initialPrefs.sortField);
    const [sortDirection, setSortDirection] = useState<SortDirection>(initialPrefs.sortDirection);

    const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
    const [showSettings, setShowSettings] = useState(false);
    const [showShortcuts, setShowShortcuts] = useState(false);
    const [previewFile, setPreviewFile] = useState<TelegramFile | null>(null);
    const [playingFile, setPlayingFile] = useState<TelegramFile | null>(null);
    const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
    const [showMoveModal, setShowMoveModal] = useState(false);

    const [searchTerm, setSearchTerm] = useState('');
    const [searchResults, setSearchResults] = useState<TelegramFile[]>([]);
    const [searchError, setSearchError] = useState<Error | null>(null);
    const [searchRetryTick, setSearchRetryTick] = useState(0);
    const [isSearching, setIsSearching] = useState(false);
    const searchSeqRef = useRef(0);
    const searchAbortRef = useRef<AbortController | null>(null);

    const [orderedFiles, setOrderedFiles] = useState<TelegramFile[]>([]);
    const columnsRef = useRef(4);

    const [internalDragFile, _setInternalDragFile] = useState<TelegramFile | null>(null);
    const internalDragRef = useRef<TelegramFile | null>(null);

    const setInternalDragFile = useCallback((file: TelegramFile | null) => {
        internalDragRef.current = file;
        _setInternalDragFile(file);
    }, []);

    // Persist workspace preferences locally
    useEffect(() => {
        try {
            const prefs: WorkspacePrefs = {
                viewMode, thumbSize, sidebarWidth, sidebarCollapsed,
                inspectorWidth, inspectorOpen, sortField, sortDirection,
            };
            localStorage.setItem(PREF_KEY, JSON.stringify(prefs));
        } catch {
            // ignore storage errors
        }
    }, [viewMode, thumbSize, sidebarWidth, sidebarCollapsed, inspectorWidth, inspectorOpen, sortField, sortDirection]);

    // Resize handlers for sidebar and inspector
    const startResize = useCallback((edge: 'sidebar' | 'inspector', e: React.MouseEvent) => {
        e.preventDefault();
        const startX = e.clientX;
        const startW = edge === 'sidebar' ? sidebarWidth : inspectorWidth;

        const onMove = (moveEvent: MouseEvent) => {
            const delta = moveEvent.clientX - startX;
            if (edge === 'sidebar') {
                setSidebarWidth(Math.min(300, Math.max(180, startW + delta)));
            } else {
                setInspectorWidth(Math.min(320, Math.max(240, startW - delta)));
            }
        };

        const onUp = () => {
            window.removeEventListener('mousemove', onMove);
            window.removeEventListener('mouseup', onUp);
        };

        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
    }, [sidebarWidth, inspectorWidth]);

    // Progressive file loading
    const { files: allFiles, isLoading, isLoadingMore, error: filesError, pagingError, refetch, removeFiles } = useProgressiveFiles(
        activeFolderId, !!store
    );
    const isGlobalSearch = searchTerm.trim().length > 2;
    const error = isGlobalSearch ? searchError : (filesError ?? null);

    const displayedFiles = useMemo<TelegramFile[]>(() => {
        if (isGlobalSearch) return isSearching ? [] : searchResults.filter(f => isVerifiedDriveSource(f, folders, null));
        const trimmed = searchTerm.trim().toLowerCase();
        if (!trimmed) return allFiles;
        return allFiles.filter((f) => f.name.toLowerCase().includes(trimmed));
    }, [isGlobalSearch, searchTerm, searchResults, allFiles, folders, isSearching]);

    const displayedFileKeys = useMemo(() => new Set(displayedFiles.map(getFileKey)), [displayedFiles]);

    const { data: bandwidth } = useQuery({
        queryKey: ['bandwidth'],
        queryFn: () => api.getBandwidth(),
        refetchInterval: 30000,
        enabled: !!store,
    });

    const { uploadQueue, setUploadQueue, handleManualUpload, isDragging } = useFileUpload(activeFolderId, store, refetch);
    const { downloadQueue, queueDownload, clearFinished: clearDownloads, cancelAll: cancelAllDownloads } = useFileDownload(store);

    const {
        handleDelete, handleBulkDelete, handleDownload, handleBulkDownload,
        handleBulkMove, handleDownloadFolder, handleGlobalSearch,
    } = useFileOperations(
        activeFolderId,
        selectedKeys,
        setSelectedKeys,
        displayedFiles,
        refetch,
        folders,
        {
            enqueueDownload: (file, folderId) => queueDownload(file.id, file.name, folderId),
            onRemoveLocal: removeFiles,
        },
    );

    const handleCancelAllUploads = useCallback(() => {
        setUploadQueue(cancelQueuedTransfers);
    }, [setUploadQueue]);

    const selectedFiles = useMemo(() => {
        const keySet = new Set(selectedKeys);
        return displayedFiles.filter((f) => keySet.has(getFileKey(f)));
    }, [selectedKeys, displayedFiles]);

    // Clear selection & search when changing active folder
    useEffect(() => {
        setSelectedKeys([]);
        setShowMoveModal(false);
        setSearchTerm('');
        setSearchResults([]);
        setSearchError(null);
        searchAbortRef.current?.abort();
        searchSeqRef.current++;
        setIsSearching(false);
        setMobileSidebarOpen(false);
    }, [activeFolderId]);

    // Debounced global search with AbortController & stale-response protection
    useEffect(() => {
        const trimmed = searchTerm.trim();
        if (trimmed.length <= 2) {
            searchAbortRef.current?.abort();
            searchSeqRef.current++;
            setSearchResults([]);
            setSearchError(null);
            setIsSearching(false);
            return;
        }

        searchAbortRef.current?.abort();
        const controller = new AbortController();
        searchAbortRef.current = controller;
        const seq = ++searchSeqRef.current;
        setIsSearching(true);
        setSearchResults([]);
        setSelectedKeys([]);
        setSearchError(null);
        const timer = setTimeout(async () => {
            try {
                const results = await handleGlobalSearch(trimmed, controller.signal);
                if (seq === searchSeqRef.current && !controller.signal.aborted) {
                    setSearchResults(results);
                    setIsSearching(false);
                }
            } catch (err) {
                if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
                    return;
                }
                if (seq === searchSeqRef.current) {
                    setSearchResults([]);
                    setSearchError(err instanceof Error ? err : new Error(String(err)));
                    setIsSearching(false);
                }
            }
        }, 420);

        return () => {
            clearTimeout(timer);
            controller.abort();
        };
    }, [searchTerm, searchRetryTick, handleGlobalSearch]);

    const handleSortChange = useCallback((field: SortField, direction: SortDirection) => {
        setSortField(field);
        setSortDirection(direction);
    }, []);

    const handleColumnsChange = useCallback((cols: number) => {
        columnsRef.current = Math.max(1, cols);
    }, []);

    const handlePreview = useCallback((file: TelegramFile) => {
        const ext = (file.file_ext || file.name.toLowerCase().split('.').pop() || '').toLowerCase();
        const isMedia = COMMON_EXTENSION_SETS.VIDEOS.has(ext) || COMMON_EXTENSION_SETS.AUDIO.has(ext);
        if (isMedia) {
            setPreviewFile(null);
            setPlayingFile(file);
        } else {
            setPlayingFile(null);
            setPreviewFile(file);
        }
    }, []);

    const handleSelectAll = useCallback(() => {
        const list = orderedFiles.filter(file => displayedFileKeys.has(getFileKey(file)));
        setSelectedKeys(list.map(getFileKey));
    }, [orderedFiles, displayedFileKeys]);

    const handleKeyboardDelete = useCallback(() => {
        if (selectedKeys.length > 0) handleBulkDelete();
    }, [selectedKeys.length, handleBulkDelete]);

    const handleEscape = useCallback(() => {
        if (previewFile) {
            setPreviewFile(null);
            return;
        }
        if (playingFile) {
            setPlayingFile(null);
            return;
        }
        if (showSettings) {
            setShowSettings(false);
            return;
        }
        if (showShortcuts) {
            setShowShortcuts(false);
            return;
        }
        if (showMoveModal) {
            setShowMoveModal(false);
            return;
        }
        if (selectedKeys.length > 0) {
            setSelectedKeys([]);
            return;
        }
        if (searchTerm) {
            setSearchTerm('');
        }
    }, [previewFile, playingFile, showSettings, showShortcuts, showMoveModal, selectedKeys.length, searchTerm]);

    const handleFocusSearch = useCallback(() => {
        const input = document.querySelector('input[aria-label="Search files"]') as HTMLInputElement | null;
        if (input) {
            input.focus();
            input.select();
        }
    }, []);

    const handleEnterOrSpace = useCallback(() => {
        if (selectedFiles.length === 1) {
            const target = selectedFiles[0];
            if (target.type === 'folder') {
                setActiveFolderId(target.id);
            } else {
                handlePreview(target);
            }
        }
    }, [selectedFiles, setActiveFolderId, handlePreview]);

    const moveSelection = useCallback((delta: number) => {
        const list = orderedFiles.filter(file => displayedFileKeys.has(getFileKey(file)));
        if (list.length === 0) return;
        if (selectedKeys.length === 0) {
            setSelectedKeys([getFileKey(list[0])]);
            return;
        }
        const currentKey = selectedKeys[selectedKeys.length - 1];
        const idx = list.findIndex((f) => getFileKey(f) === currentKey);
        const nextIdx = idx === -1 ? 0 : Math.min(list.length - 1, Math.max(0, idx + delta));
        setSelectedKeys([getFileKey(list[nextIdx])]);
    }, [orderedFiles, displayedFileKeys, selectedKeys]);

    useKeyboardShortcuts({
        onSelectAll: handleSelectAll,
        onDelete: handleKeyboardDelete,
        onEscape: handleEscape,
        onSearch: handleFocusSearch,
        onEnter: handleEnterOrSpace,
        onSpace: handleEnterOrSpace,
        onArrowUp: () => moveSelection(viewMode === 'list' ? -1 : -columnsRef.current),
        onArrowDown: () => moveSelection(viewMode === 'list' ? 1 : columnsRef.current),
        onArrowLeft: () => moveSelection(-1),
        onArrowRight: () => moveSelection(1),
        onHelp: () => setShowShortcuts((open) => !open),
        enabled: !previewFile && !playingFile && !showMoveModal && !showSettings && !showShortcuts,
    });

    /** The ordered files currently reachable by preview navigation. */
    const previewList = useMemo(() => {
        if (orderedFiles.length > 0) return orderedFiles;
        return displayedFiles;
    }, [orderedFiles, displayedFiles]);

    const previewPosition = useMemo(() => {
        const active = previewFile ?? playingFile;
        if (!active || previewList.length === 0) return null;
        const index = previewList.findIndex((f) => getFileKey(f) === getFileKey(active));
        return index === -1 ? null : { index, total: previewList.length };
    }, [previewFile, playingFile, previewList]);

    const stepPreview = useCallback((delta: number) => {
        const active = previewFile ?? playingFile;
        if (!active) return;
        const next = neighbourFile(previewList, getFileKey(active), delta);
        if (next) handlePreview(next);
    }, [previewFile, playingFile, previewList, handlePreview]);

    const handleFileClick = useCallback((e: React.MouseEvent, file: TelegramFile) => {
        e.stopPropagation();
        const key = getFileKey(file);
        e.currentTarget.closest<HTMLElement>('[data-gallery-viewport]')?.focus({ preventScroll: true });
        if (e.shiftKey) {
            setSelectedKeys(keys => {
                const start = orderedFiles.findIndex(f => getFileKey(f) === keys[keys.length - 1]);
                const end = orderedFiles.findIndex(f => getFileKey(f) === key);
                return start < 0 || end < 0 ? [key] : orderedFiles.slice(Math.min(start, end), Math.max(start, end) + 1).map(getFileKey);
            });
        } else if (e.metaKey || e.ctrlKey) {
            setSelectedKeys((keys) => keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key]);
        } else {
            setSelectedKeys([key]);
        }
    }, [orderedFiles]);

    const handleToggleSelection = useCallback((file: TelegramFile) => {
        const key = getFileKey(file);
        setSelectedKeys((keys) => keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key]);
    }, []);

    const handleClearSelection = useCallback(() => {
        setSelectedKeys([]);
    }, []);

    const handleMoveSingle = useCallback((file: TelegramFile) => {
        const key = getFileKey(file);
        setSelectedKeys((keys) => (keys.includes(key) ? keys : [key]));
        setShowMoveModal(true);
    }, []);

    const handleDropOnFolder = useCallback(async (e: React.DragEvent, targetFolderId: number | null) => {
        e.preventDefault();
        e.stopPropagation();

        const dragged = internalDragRef.current;
        if (!dragged || isSearching || (targetFolderId !== null && !folders.some(f => f.id === targetFolderId))) return;
        const activeKey = getFileKey(dragged);

        const keysToMove = activeKey && selectedKeys.includes(activeKey)
            ? selectedKeys
            : activeKey
                ? [activeKey]
                : [];

        if (keysToMove.length === 0) return;

        const keySet = new Set(keysToMove);
        const filesToMove = displayedFiles.filter((f) => keySet.has(getFileKey(f)));
        if (filesToMove.length !== keysToMove.length || filesToMove.some(f => !isVerifiedDriveSource(f, folders, activeFolderId))) {
            toast.error('Only files from verified Drive folders can be moved.');
            setInternalDragFile(null);
            return;
        }

        const grouped = new Map<number | null, number[]>();
        for (const f of filesToMove) {
            const sourceId = resolveFileFolderId(f, activeFolderId);
            if (sourceId === targetFolderId) continue;
            const list = grouped.get(sourceId) || [];
            list.push(f.id);
            grouped.set(sourceId, list);
        }

        if (grouped.size === 0) return;

        try {
            let moved = 0;
            for (const [sourceId, ids] of grouped.entries()) {
                await api.moveFiles(ids, sourceId, targetFolderId);
                moved += ids.length;
            }
            refetch();
            setSelectedKeys([]);
            toast.success(`Moved ${moved} file(s).`);
        } catch {
            toast.error('Failed to move file(s).');
        } finally {
            setInternalDragFile(null);
        }
    }, [activeFolderId, displayedFiles, selectedKeys, refetch, setInternalDragFile, folders, isSearching]);

    const currentFolderName = activeFolderId === null
        ? 'Saved Messages'
        : folders.find((f) => f.id === activeFolderId)?.name || 'Folder';

    const previewFolderId = previewFile ? resolveFileFolderId(previewFile, activeFolderId) : activeFolderId;
    const playingFolderId = playingFile ? resolveFileFolderId(playingFile, activeFolderId) : activeFolderId;

    return (
        <div
            className="flex h-screen w-full overflow-hidden bg-telegram-bg text-telegram-text relative"
            onClick={() => setSelectedKeys([])}
            onDragOver={(e) => {
                if (internalDragRef.current) {
                    e.preventDefault();
                    e.stopPropagation();
                    e.dataTransfer.dropEffect = 'move';
                }
            }}
        >
            <ExternalDropBlocker onUploadClick={handleManualUpload} />

            {/* Desktop Sidebar */}
            {isMdUp && (
                <div className="flex h-full shrink-0">
                    <Sidebar
                        folders={folders}
                        activeFolderId={activeFolderId}
                        setActiveFolderId={setActiveFolderId}
                        onDrop={handleDropOnFolder}
                        onDelete={handleFolderDelete}
                        onCreate={handleCreateFolder}
                        isSyncing={isSyncing}
                        isConnected={isConnected}
                        onSync={handleSyncFolders}
                        onLogout={handleLogout}
                        onOpenSettings={() => setShowSettings(true)}
                        bandwidth={bandwidth || null}
                        width={sidebarWidth}
                        collapsed={sidebarCollapsed}
                        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
                    />
                    {!sidebarCollapsed && (
                        <div
                            role="separator"
                            aria-orientation="vertical"
                            aria-label="Resize sidebar"
                            tabIndex={0}
                            aria-valuemin={180}
                            aria-valuemax={300}
                            aria-valuenow={sidebarWidth}
                            onKeyDown={(e) => {
                                if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
                                e.preventDefault();
                                e.stopPropagation();
                                setSidebarWidth(w => Math.min(300, Math.max(180, w + (e.key === 'ArrowRight' ? 10 : -10))));
                            }}
                            onMouseDown={(e) => startResize('sidebar', e)}
                            className="w-1 h-full cursor-col-resize hover:bg-telegram-primary/60 transition-colors shrink-0 -ml-0.5 z-10"
                        />
                    )}
                </div>
            )}

            {/* Mobile Sidebar Drawer */}
            {!isMdUp && mobileSidebarOpen && (
                <div
                    className="fixed inset-0 z-[120] bg-black/60 backdrop-blur-xs flex"
                    onClick={() => setMobileSidebarOpen(false)}
                >
                    <Sidebar
                        folders={folders}
                        activeFolderId={activeFolderId}
                        setActiveFolderId={setActiveFolderId}
                        onDrop={handleDropOnFolder}
                        onDelete={handleFolderDelete}
                        onCreate={handleCreateFolder}
                        isSyncing={isSyncing}
                        isConnected={isConnected}
                        onSync={handleSyncFolders}
                        onLogout={handleLogout}
                        onOpenSettings={() => {
                            setMobileSidebarOpen(false);
                            setShowSettings(true);
                        }}
                        bandwidth={bandwidth || null}
                        width={240}
                        collapsed={false}
                        onToggleCollapse={() => setMobileSidebarOpen(false)}
                    />
                </div>
            )}

            {/* Center Workspace */}
            <main className="flex-1 flex flex-col min-w-0 min-h-0">
                <TopBar
                    currentFolderName={currentFolderName}
                    loadedCount={displayedFiles.length}
                    isLoadingMore={isLoadingMore}
                    selectedCount={selectedKeys.length}
                    onShowMoveModal={() => setShowMoveModal(true)}
                    onBulkDownload={handleBulkDownload}
                    onBulkDelete={handleBulkDelete}
                    onClearSelection={handleClearSelection}
                    onDownloadFolder={handleDownloadFolder}
                    onUploadClick={handleManualUpload}
                    searchTerm={searchTerm}
                    onSearchChange={(term) => {
                        setSearchTerm(term);
                        setSearchResults([]);
                        setSelectedKeys([]);
                        setOrderedFiles([]);
                        setShowMoveModal(false);
                        setInternalDragFile(null);
                    }}
                    isGlobalSearch={isGlobalSearch}
                    isSearching={isSearching}
                    inspectorOpen={inspectorOpen}
                    onToggleInspector={() => setInspectorOpen((o) => !o)}
                    onShowShortcuts={() => setShowShortcuts(true)}
                    onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
                />

                <FileExplorer
                    files={displayedFiles}
                    loading={isLoading || isSearching}
                    error={error}
                    viewMode={viewMode}
                    onViewModeChange={setViewMode}
                    thumbSize={thumbSize}
                    onThumbSizeChange={setThumbSize}
                    sortField={sortField}
                    sortDirection={sortDirection}
                    onSortChange={handleSortChange}
                    selectedKeys={selectedKeys}
                    activeFolderId={activeFolderId}
                    currentFolderName={currentFolderName}
                    isGlobalSearch={isGlobalSearch}
                    searchTerm={searchTerm}
                    onClearSearch={() => setSearchTerm('')}
                    onRetry={() => {
                        if (isGlobalSearch) setSearchRetryTick((t) => t + 1);
                        else refetch();
                    }}
                    onFileClick={handleFileClick}
                    onDelete={handleDelete}
                    onDownload={handleDownload}
                    onMoveSingle={handleMoveSingle}
                    onPreview={handlePreview}
                    onManualUpload={handleManualUpload}
                    onSelectionClear={handleClearSelection}
                    onToggleSelection={handleToggleSelection}
                    onDrop={handleDropOnFolder}
                    onDragStart={setInternalDragFile}
                    onDragEnd={() => setTimeout(() => setInternalDragFile(null), 50)}
                    onDisplayedFilesChange={setOrderedFiles}
                    onColumnsChange={handleColumnsChange}
                />

                {isLoadingMore && (
                    <div className="h-7 px-3.5 border-t border-telegram-border bg-telegram-surface text-[11px] text-telegram-subtext flex items-center gap-2 shrink-0">
                        <div className="w-3 h-3 border-2 border-telegram-primary border-t-transparent rounded-full animate-spin" />
                        <span>Loading more items… ({allFiles.length} loaded)</span>
                    </div>
                )}

                {pagingError && !isLoadingMore && (
                    <div
                        role="status"
                        className="h-7 px-3.5 border-t border-telegram-border bg-telegram-surface text-[11px] text-telegram-subtext flex items-center gap-2 shrink-0"
                        title={pagingError}
                    >
                        <AlertCircle className="w-3.5 h-3.5 text-telegram-danger shrink-0" />
                        <span className="truncate">Stopped loading more items. {allFiles.length} item(s) shown.</span>
                        <button
                            type="button"
                            onClick={refetch}
                            className="ml-auto h-5 px-2 rounded text-[11px] font-medium text-telegram-primary hover:bg-telegram-primary-soft transition-colors shrink-0"
                        >
                            Reload folder
                        </button>
                    </div>
                )}
            </main>

            {/* Desktop Inspector */}
            {inspectorOpen && isLgUp && (
                <div className="flex h-full shrink-0">
                    <div
                        role="separator"
                        aria-orientation="vertical"
                        aria-label="Resize inspector"
                            tabIndex={0}
                            aria-valuemin={240}
                            aria-valuemax={320}
                            aria-valuenow={inspectorWidth}
                            onKeyDown={(e) => {
                                if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
                                e.preventDefault();
                                e.stopPropagation();
                                setInspectorWidth(w => Math.min(320, Math.max(240, w + (e.key === 'ArrowRight' ? -10 : 10))));
                            }}
                            onMouseDown={(e) => startResize('inspector', e)}
                        className="w-1 h-full cursor-col-resize hover:bg-telegram-primary/60 transition-colors shrink-0 -mr-0.5 z-10"
                    />
                    <InspectorPanel
                        selectedFiles={selectedFiles}
                        activeFolderId={activeFolderId}
                        folders={folders}
                        totalLoadedCount={displayedFiles.length}
                        isLoadingMore={isLoadingMore}
                        isGlobalSearch={isGlobalSearch}
                        onPreview={handlePreview}
                        onDownload={handleDownload}
                        onDelete={handleDelete}
                        onMoveSelected={() => setShowMoveModal(true)}
                        onBulkDownload={handleBulkDownload}
                        onBulkDelete={handleBulkDelete}
                        onClose={() => setInspectorOpen(false)}
                        width={inspectorWidth}
                    />
                </div>
            )}

            {/* Narrow-Screen Inspector Overlay */}
            {inspectorOpen && !isLgUp && (
                <div
                    className="fixed inset-0 z-[110] bg-black/50 backdrop-blur-xs flex justify-end"
                    onClick={() => setInspectorOpen(false)}
                >
                    <InspectorPanel
                        selectedFiles={selectedFiles}
                        activeFolderId={activeFolderId}
                        folders={folders}
                        totalLoadedCount={displayedFiles.length}
                        isLoadingMore={isLoadingMore}
                        isGlobalSearch={isGlobalSearch}
                        onPreview={handlePreview}
                        onDownload={handleDownload}
                        onDelete={handleDelete}
                        onMoveSelected={() => setShowMoveModal(true)}
                        onBulkDownload={handleBulkDownload}
                        onBulkDelete={handleBulkDelete}
                        onClose={() => setInspectorOpen(false)}
                        width={Math.min(300, typeof window !== 'undefined' ? window.innerWidth - 32 : 280)}
                    />
                </div>
            )}

            {/* Modals & Overlays */}
            <AnimatePresence>
                {showMoveModal && (
                    <MoveToFolderModal
                        folders={folders}
                        onClose={() => setShowMoveModal(false)}
                        onSelect={(targetId) => handleBulkMove(targetId, () => setShowMoveModal(false))}
                        activeFolderId={isGlobalSearch ? undefined : activeFolderId}
                        key="move-modal"
                    />
                )}
                {playingFile && (
                    <MediaPlayer
                        file={playingFile}
                        onClose={() => setPlayingFile(null)}
                        activeFolderId={playingFolderId}
                        onPrev={() => stepPreview(-1)}
                        onNext={() => stepPreview(1)}
                        position={previewPosition}
                        key="media-player"
                    />
                )}
                {isDragging && internalDragFile === null && <DragDropOverlay key="drag-drop-overlay" />}
            </AnimatePresence>

            {previewFile && (
                <PreviewModal
                    file={previewFile}
                    activeFolderId={previewFolderId}
                    onDownload={() => handleDownload(previewFile)}
                    onClose={() => setPreviewFile(null)}
                    onPrev={() => stepPreview(-1)}
                    onNext={() => stepPreview(1)}
                    position={previewPosition}
                />
            )}

            {showShortcuts && <ShortcutHelp onClose={() => setShowShortcuts(false)} />}

            {showSettings && (
                <SettingsModal
                    isConnected={isConnected}
                    onClose={() => setShowSettings(false)}
                    onLogout={handleLogout}
                />
            )}

            <TransferTray
                uploads={uploadQueue}
                downloads={downloadQueue}
                onClearUploads={() => setUploadQueue((q) => q.filter((i) => i.status !== 'success' && i.status !== 'error'))}
                onCancelUploads={handleCancelAllUploads}
                onClearDownloads={clearDownloads}
                onCancelDownloads={cancelAllDownloads}
            />
        </div>
    );
}
