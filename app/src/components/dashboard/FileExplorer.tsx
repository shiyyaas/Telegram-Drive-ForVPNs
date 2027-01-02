import { useState, useMemo, useCallback, useRef, useEffect, memo } from 'react';
import {
    Plus, ArrowUp, ArrowDown, LayoutGrid, List, Rows3, Columns3,
    AlertCircle, RefreshCw, SearchX, FilterX
} from 'lucide-react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { FileCard } from './FileCard';
import { EmptyState } from './EmptyState';
import {
    TelegramFile, GalleryLayout, SortField, SortDirection, MediaFilter,
    getFileKey, resolveFileFolderId
} from '../../types';
import { ContextMenu } from './ContextMenu';
import { FileListItem } from './FileListItem';
import { COMMON_EXTENSION_SETS } from '../../utils/fileExtensions';
import { thumbnailCache } from '../../services/thumbnailCache';

const GAP = 10;
const FOOTER_HEIGHT = 48;
const DEFAULT_RATIO = 4 / 3;
const MIN_RATIO = 0.45;
const MAX_RATIO = 2.6;
const WATERFALL_OVERSCAN = 320;

interface FileExplorerProps {
    files: TelegramFile[];
    loading: boolean;
    error: Error | null;
    viewMode: GalleryLayout;
    onViewModeChange: (mode: GalleryLayout) => void;
    thumbSize: number;
    onThumbSizeChange: (size: number) => void;
    sortField: SortField;
    sortDirection: SortDirection;
    onSortChange: (field: SortField, direction: SortDirection) => void;
    selectedKeys: string[];
    activeFolderId: number | null;
    currentFolderName: string;
    isGlobalSearch: boolean;
    searchTerm: string;
    onClearSearch: () => void;
    onRetry: () => void;
    onFileClick: (e: React.MouseEvent, file: TelegramFile) => void;
    onDelete: (file: TelegramFile) => void;
    onDownload: (file: TelegramFile) => void;
    onMoveSingle: (file: TelegramFile) => void;
    onPreview: (file: TelegramFile) => void;
    onManualUpload: () => void;
    onSelectionClear: () => void;
    onToggleSelection?: (file: TelegramFile) => void;
    onDrop?: (e: React.DragEvent, folderId: number) => void;
    onDragStart?: (file: TelegramFile) => void;
    onDragEnd?: () => void;
    onDisplayedFilesChange?: (files: TelegramFile[]) => void;
    onColumnsChange?: (columns: number) => void;
}

interface JustifiedItem {
    file: TelegramFile;
    key: string;
    width: number;
}

interface JustifiedRow {
    items: JustifiedItem[];
    mediaHeight: number;
    rowHeight: number;
}

interface WaterfallItem {
    file: TelegramFile;
    key: string;
    x: number;
    y: number;
    width: number;
    mediaHeight: number;
    height: number;
}

function clampRatio(r: number): number {
    return Math.min(MAX_RATIO, Math.max(MIN_RATIO, r));
}

function useContainerMetrics(containerRef: React.RefObject<HTMLDivElement | null>) {
    const [width, setWidth] = useState(800);
    const [height, setHeight] = useState(600);

    useEffect(() => {
        const el = containerRef.current;
        if (!el) return;

        const measure = () => {
            // Subtract horizontal padding (p-4 => 16px each side)
            const nextW = Math.max(240, el.clientWidth - 32);
            const nextH = Math.max(200, el.clientHeight);
            setWidth(nextW);
            setHeight(nextH);
        };

        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(el);
        return () => observer.disconnect();
    }, [containerRef]);

    return { containerWidth: width, containerHeight: height };
}

export const FileExplorer = memo(function FileExplorer({
    files,
    loading,
    error,
    viewMode,
    onViewModeChange,
    thumbSize,
    onThumbSizeChange,
    sortField,
    sortDirection,
    onSortChange,
    selectedKeys,
    activeFolderId,
    currentFolderName,
    isGlobalSearch,
    searchTerm,
    onClearSearch,
    onRetry,
    onFileClick,
    onDelete,
    onDownload,
    onMoveSingle,
    onPreview,
    onManualUpload,
    onSelectionClear,
    onToggleSelection,
    onDrop,
    onDragStart,
    onDragEnd,
    onDisplayedFilesChange,
    onColumnsChange,
}: FileExplorerProps) {
    const [mediaFilter, setMediaFilter] = useState<MediaFilter>('all');
    const [contextMenu, setContextMenu] = useState<{ x: number; y: number; file: TelegramFile } | null>(null);
    const [aspectMap, setAspectMap] = useState<Record<string, number>>({});
    const pendingAspectsRef = useRef<Record<string, number>>({});
    const rafRef = useRef<number | null>(null);

    const parentRef = useRef<HTMLDivElement>(null);
    const [scrollTop, setScrollTop] = useState(0);
    const { containerWidth, containerHeight } = useContainerMetrics(parentRef);

    // Track scroll position cleanly for waterfall windowing
    const handleScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
        if (viewMode === 'waterfall') {
            setScrollTop(e.currentTarget.scrollTop);
        }
    }, [viewMode]);

    // Sync scrollTop when switching to waterfall
    useEffect(() => {
        if (viewMode === 'waterfall' && parentRef.current) {
            setScrollTop(parentRef.current.scrollTop);
        }
    }, [viewMode]);

    // Batch discovered image aspect ratios via rAF to avoid thrashing layout
    const handleImageDimensions = useCallback((key: string, ratio: number) => {
        const clamped = clampRatio(ratio);
        const existing = aspectMap[key] ?? pendingAspectsRef.current[key];
        if (existing !== undefined && Math.abs(existing - clamped) < 0.03) return;

        pendingAspectsRef.current[key] = clamped;
        if (rafRef.current === null) {
            rafRef.current = window.requestAnimationFrame(() => {
                rafRef.current = null;
                const batch = pendingAspectsRef.current;
                pendingAspectsRef.current = {};
                if (Object.keys(batch).length > 0) {
                    setAspectMap((prev) => ({ ...prev, ...batch }));
                }
            });
        }
    }, [aspectMap]);

    useEffect(() => {
        return () => {
            if (rafRef.current !== null) {
                window.cancelAnimationFrame(rafRef.current);
            }
        };
    }, []);

    const getRatio = useCallback((file: TelegramFile): number => {
        const key = getFileKey(file);
        if (aspectMap[key]) return aspectMap[key];
        const cached = thumbnailCache.getDimensions(file.id, resolveFileFolderId(file, activeFolderId));
        if (cached) return clampRatio(cached.aspectRatio);
        return DEFAULT_RATIO;
    }, [aspectMap, activeFolderId]);

    const handleContextMenu = useCallback((e: React.MouseEvent, file: TelegramFile) => {
        e.preventDefault();
        e.stopPropagation();
        setContextMenu({ x: e.clientX, y: e.clientY, file });
    }, []);

    const selectedSet = useMemo(() => new Set(selectedKeys), [selectedKeys]);

    const filteredFiles = useMemo(() => {
        if (mediaFilter === 'all') return files;
        return files.filter((file) => {
            const ext = (file.file_ext || file.name.split('.').pop() || '').toLowerCase();
            if (mediaFilter === 'video') return COMMON_EXTENSION_SETS.VIDEOS.has(ext);
            if (mediaFilter === 'photo') return COMMON_EXTENSION_SETS.IMAGES.has(ext);
            return true;
        });
    }, [files, mediaFilter]);

    const sortedFiles = useMemo(() => {
        return [...filteredFiles].sort((a, b) => {
            let comparison = 0;
            switch (sortField) {
                case 'name':
                    comparison = a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
                    break;
                case 'size':
                    comparison = (a.size || 0) - (b.size || 0);
                    break;
                case 'date':
                    comparison = (a.created_at || '').localeCompare(b.created_at || '');
                    break;
            }
            return sortDirection === 'asc' ? comparison : -comparison;
        });
    }, [filteredFiles, sortField, sortDirection]);

    useEffect(() => {
        onDisplayedFilesChange?.(sortedFiles);
    }, [sortedFiles, onDisplayedFilesChange]);

    // Grid metrics
    const gridColumns = useMemo(() => {
        return Math.max(2, Math.floor((containerWidth + GAP) / (thumbSize + GAP)));
    }, [containerWidth, thumbSize]);

    useEffect(() => {
        onColumnsChange?.(viewMode === 'list' ? 1 : gridColumns);
    }, [viewMode, gridColumns, onColumnsChange]);

    const gridCardWidth = (containerWidth - GAP * (gridColumns - 1)) / gridColumns;
    const gridMediaHeight = Math.max(88, Math.round(gridCardWidth * 0.72));
    const gridCardHeight = gridMediaHeight + FOOTER_HEIGHT;

    const gridRows = useMemo(() => {
        const rows: (TelegramFile | 'upload')[][] = [];
        const items: (TelegramFile | 'upload')[] = isGlobalSearch ? sortedFiles : [...sortedFiles, 'upload'];
        for (let i = 0; i < items.length; i += gridColumns) {
            rows.push(items.slice(i, i + gridColumns));
        }
        return rows;
    }, [sortedFiles, gridColumns, isGlobalSearch]);

    const listItems = useMemo(() => {
        return isGlobalSearch ? sortedFiles : [...sortedFiles, 'upload' as const];
    }, [sortedFiles, isGlobalSearch]);

    // Justified layout rows
    const justifiedRows = useMemo<JustifiedRow[]>(() => {
        if (viewMode !== 'justified') return [];
        const targetMediaH = Math.max(100, Math.min(260, Math.round(thumbSize * 0.78)));
        const rows: JustifiedRow[] = [];
        let current: { file: TelegramFile; key: string; ratio: number }[] = [];
        let ratioSum = 0;

        for (const file of sortedFiles) {
            const ratio = getRatio(file);
            current.push({ file, key: getFileKey(file), ratio });
            ratioSum += ratio;
            const gaps = GAP * Math.max(0, current.length - 1);
            const expectedWidth = ratioSum * targetMediaH + gaps;

            if (expectedWidth >= containerWidth) {
                const avail = Math.max(100, containerWidth - gaps);
                const mediaH = Math.max(80, Math.min(targetMediaH * 1.6, Math.round(avail / ratioSum)));
                const items: JustifiedItem[] = [];
                let used = 0;
                current.forEach((entry, idx) => {
                    const isLast = idx === current.length - 1;
                    const w = isLast
                        ? Math.max(60, containerWidth - gaps - used)
                        : Math.max(60, Math.round(entry.ratio * mediaH));
                    used += w;
                    items.push({ file: entry.file, key: entry.key, width: w });
                });
                rows.push({ items, mediaHeight: mediaH, rowHeight: mediaH + FOOTER_HEIGHT });
                current = [];
                ratioSum = 0;
            }
        }

        if (current.length > 0) {
            const items = current.map((entry) => ({
                file: entry.file,
                key: entry.key,
                width: Math.max(80, Math.round(entry.ratio * targetMediaH)),
            }));
            rows.push({ items, mediaHeight: targetMediaH, rowHeight: targetMediaH + FOOTER_HEIGHT });
        }

        return rows;
    }, [viewMode, sortedFiles, thumbSize, containerWidth, getRatio]);

    // Waterfall layout positions
    const waterfallLayout = useMemo(() => {
        if (viewMode !== 'waterfall') return { items: [] as WaterfallItem[], totalHeight: 0 };
        const cols = gridColumns;
        const colW = (containerWidth - GAP * (cols - 1)) / cols;
        const colHeights = new Array<number>(cols).fill(0);
        const items: WaterfallItem[] = [];

        for (const file of sortedFiles) {
            let shortest = 0;
            for (let i = 1; i < cols; i++) {
                if (colHeights[i] < colHeights[shortest]) shortest = i;
            }
            const ratio = getRatio(file);
            const mediaH = Math.max(80, Math.min(480, Math.round(colW / ratio)));
            const totalH = mediaH + FOOTER_HEIGHT;
            const x = shortest * (colW + GAP);
            const y = colHeights[shortest];
            items.push({
                file,
                key: getFileKey(file),
                x,
                y,
                width: colW,
                mediaHeight: mediaH,
                height: totalH,
            });
            colHeights[shortest] = y + totalH + GAP;
        }

        const totalHeight = colHeights.length ? Math.max(...colHeights) : 0;
        return { items, totalHeight };
    }, [viewMode, gridColumns, containerWidth, sortedFiles, getRatio]);

    const visibleWaterfallItems = useMemo(() => {
        if (viewMode !== 'waterfall') return [];
        const minY = Math.max(0, scrollTop - WATERFALL_OVERSCAN);
        const maxY = scrollTop + containerHeight + WATERFALL_OVERSCAN;
        return waterfallLayout.items.filter((item) => item.y + item.height >= minY && item.y <= maxY);
    }, [viewMode, waterfallLayout.items, scrollTop, containerHeight]);

    // Virtualizers
    const gridVirtualizer = useVirtualizer({
        count: viewMode === 'grid' ? gridRows.length : 0,
        getScrollElement: () => parentRef.current,
        estimateSize: useCallback(() => gridCardHeight, [gridCardHeight]),
        overscan: 2,
        gap: GAP,
    });

    const justifiedVirtualizer = useVirtualizer({
        count: viewMode === 'justified' ? justifiedRows.length : 0,
        getScrollElement: () => parentRef.current,
        estimateSize: useCallback((idx: number) => justifiedRows[idx]?.rowHeight ?? 200, [justifiedRows]),
        overscan: 2,
        gap: GAP,
    });

    const listVirtualizer = useVirtualizer({
        count: viewMode === 'list' ? listItems.length : 0,
        getScrollElement: () => parentRef.current,
        estimateSize: () => 42,
        overscan: 6,
    });

    useEffect(() => {
        if (viewMode === 'grid') gridVirtualizer.measure();
    }, [gridCardHeight, viewMode, gridVirtualizer]);

    useEffect(() => {
        if (viewMode === 'justified') justifiedVirtualizer.measure();
    }, [justifiedRows, viewMode, justifiedVirtualizer]);

    const handleSortClick = (field: SortField) => {
        if (sortField === field) {
            onSortChange(field, sortDirection === 'asc' ? 'desc' : 'asc');
        } else {
            onSortChange(field, 'asc');
        }
    };

    const layoutOptions: { id: GalleryLayout; label: string; icon: typeof LayoutGrid }[] = [
        { id: 'grid', label: 'Grid', icon: LayoutGrid },
        { id: 'justified', label: 'Justified', icon: Rows3 },
        { id: 'waterfall', label: 'Waterfall', icon: Columns3 },
        { id: 'list', label: 'List', icon: List },
    ];

    const sortDirIcon = sortDirection === 'asc'
        ? <ArrowUp className="w-3.5 h-3.5" />
        : <ArrowDown className="w-3.5 h-3.5" />;

    return (
        <div className="flex-1 flex flex-col min-h-0 min-w-0 bg-telegram-bg">
            {/* Compact View Toolbar */}
            <div
                className="h-10 px-3.5 border-b border-telegram-border bg-telegram-surface/60 flex items-center justify-between gap-2 shrink-0 select-none overflow-x-auto"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Left: Media Filters */}
                <div className="flex items-center gap-1" role="group" aria-label="Media filter">
                    {(['all', 'photo', 'video'] as MediaFilter[]).map((filter) => {
                        const label = filter === 'all' ? 'All' : filter === 'photo' ? 'Photos' : 'Videos';
                        const active = mediaFilter === filter;
                        return (
                            <button
                                key={filter}
                                type="button"
                                aria-pressed={active}
                                onClick={() => setMediaFilter(filter)}
                                className={`h-7 px-2.5 rounded-md text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-telegram-focus ${
                                    active
                                        ? 'bg-telegram-primary-soft text-telegram-primary'
                                        : 'text-telegram-subtext hover:text-telegram-text hover:bg-telegram-hover'
                                }`}
                            >
                                {label}
                            </button>
                        );
                    })}
                </div>

                {/* Right: Sort + Thumbnail Size + Layout Switcher */}
                <div className="flex items-center gap-2 shrink-0">
                    <div className="flex items-center gap-1">
                        <label htmlFor="sort-select" className="sr-only">Sort by</label>
                        <select
                            id="sort-select"
                            value={sortField}
                            onChange={(e) => onSortChange(e.target.value as SortField, sortDirection)}
                            className="h-7 px-2 rounded-md bg-telegram-elevated border border-telegram-border text-xs text-telegram-text focus:outline-none focus:border-telegram-focus cursor-pointer"
                        >
                            <option value="name">Name</option>
                            <option value="size">Size</option>
                            <option value="date">Date</option>
                        </select>
                        <button
                            type="button"
                            onClick={() => onSortChange(sortField, sortDirection === 'asc' ? 'desc' : 'asc')}
                            title={sortDirection === 'asc' ? 'Ascending (click for descending)' : 'Descending (click for ascending)'}
                            aria-label={sortDirection === 'asc' ? 'Sort ascending' : 'Sort descending'}
                            className="w-7 h-7 flex items-center justify-center rounded-md bg-telegram-elevated border border-telegram-border text-telegram-subtext hover:text-telegram-text transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-telegram-focus"
                        >
                            {sortDirIcon}
                        </button>
                    </div>

                    {viewMode !== 'list' && (
                        <div className="hidden sm:flex items-center gap-1.5 px-2 h-7 rounded-md bg-telegram-elevated border border-telegram-border">
                            <span className="text-[10px] text-telegram-muted font-mono">Size</span>
                            <input
                                type="range"
                                min={140}
                                max={320}
                                step={10}
                                value={thumbSize}
                                onChange={(e) => onThumbSizeChange(Number(e.target.value))}
                                aria-label="Thumbnail size"
                                className="w-20 accent-telegram-primary cursor-pointer"
                            />
                        </div>
                    )}

                    <div
                        className="inline-flex p-0.5 rounded-md bg-telegram-elevated border border-telegram-border"
                        role="group"
                        aria-label="Gallery layout"
                    >
                        {layoutOptions.map(({ id, label, icon: Icon }) => {
                            const active = viewMode === id;
                            return (
                                <button
                                    key={id}
                                    type="button"
                                    onClick={() => onViewModeChange(id)}
                                    title={label}
                                    aria-label={`${label} layout`}
                                    aria-pressed={active}
                                    className={`w-7 h-6 flex items-center justify-center rounded transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-telegram-focus ${
                                        active
                                            ? 'bg-telegram-surface text-telegram-primary shadow-sm'
                                            : 'text-telegram-subtext hover:text-telegram-text'
                                    }`}
                                >
                                    <Icon className="w-3.5 h-3.5" />
                                </button>
                            );
                        })}
                    </div>
                </div>
            </div>

            {/* Global Search Scope Banner */}
            {isGlobalSearch && (
                <div className="px-4 py-1.5 bg-telegram-elevated/70 border-b border-telegram-border flex items-center justify-between gap-2 text-[11px] text-telegram-subtext shrink-0">
                    <span>
                        Drive documents matching <strong className="text-telegram-text">"{searchTerm}"</strong> (filtered from up to 50 Telegram results)
                    </span>
                    <button
                        type="button"
                        onClick={onClearSearch}
                        className="text-telegram-primary hover:underline font-medium shrink-0"
                    >
                        Clear
                    </button>
                </div>
            )}

            {/* Main Scroll Viewport */}
            <div
                ref={parentRef}
                tabIndex={0}
                data-gallery-viewport="true"
                aria-label="File gallery"
                onScroll={handleScroll}
                className="flex-1 p-4 overflow-y-auto overflow-x-hidden min-h-0"
                onClick={(e) => {
                    if (e.target === e.currentTarget) onSelectionClear();
                }}
            >
                {loading ? (
                    viewMode === 'list' ? (
                        <div className="space-y-1.5 animate-pulse">
                            {Array.from({ length: 12 }).map((_, i) => (
                                <div key={i} className="h-10 rounded-md bg-telegram-surface border border-telegram-border/60" />
                            ))}
                        </div>
                    ) : (
                        <div
                            className="grid animate-pulse"
                            style={{
                                gridTemplateColumns: `repeat(${gridColumns}, minmax(0, 1fr))`,
                                gap: `${GAP}px`,
                            }}
                        >
                            {Array.from({ length: Math.min(18, gridColumns * 3) }).map((_, i) => (
                                <div
                                    key={i}
                                    className="rounded-lg bg-telegram-surface border border-telegram-border overflow-hidden"
                                    style={{ height: `${gridCardHeight}px` }}
                                >
                                    <div className="w-full bg-telegram-elevated" style={{ height: `${gridMediaHeight}px` }} />
                                    <div className="p-2.5 space-y-1.5">
                                        <div className="h-3 bg-telegram-elevated rounded w-3/4" />
                                        <div className="h-2 bg-telegram-elevated rounded w-1/3" />
                                    </div>
                                </div>
                            ))}
                        </div>
                    )
                ) : error && files.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-20 px-6 text-center">
                        <div className="w-12 h-12 rounded-xl bg-telegram-danger/10 border border-telegram-danger/20 flex items-center justify-center mb-3">
                            <AlertCircle className="w-6 h-6 text-telegram-danger" />
                        </div>
                        <h3 className="text-sm font-semibold text-telegram-text mb-1">
                            Failed to load files
                        </h3>
                        <p className="text-xs text-telegram-subtext max-w-sm mb-4">
                            {error.message || 'Check your Telegram connection or proxy settings and try again.'}
                        </p>
                        <button
                            type="button"
                            onClick={onRetry}
                            className="btn-primary h-8 px-3.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5"
                        >
                            <RefreshCw className="w-3.5 h-3.5" />
                            Retry
                        </button>
                    </div>
                ) : files.length === 0 ? (
                    searchTerm ? (
                        <div className="flex flex-col items-center justify-center py-20 px-6 text-center">
                            <div className="w-12 h-12 rounded-xl bg-telegram-elevated border border-telegram-border flex items-center justify-center mb-3">
                                <SearchX className="w-6 h-6 text-telegram-subtext" />
                            </div>
                            <h3 className="text-sm font-semibold text-telegram-text mb-1">
                                No matching files
                            </h3>
                            <p className="text-xs text-telegram-subtext mb-4">
                                No results found for "{searchTerm}".
                            </p>
                            <button
                                type="button"
                                onClick={onClearSearch}
                                className="h-8 px-3.5 rounded-md bg-telegram-elevated hover:bg-telegram-hover border border-telegram-border text-xs font-medium text-telegram-text"
                            >
                                Clear search
                            </button>
                        </div>
                    ) : (
                        <EmptyState onUpload={onManualUpload} folderName={currentFolderName} />
                    )
                ) : filteredFiles.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-20 px-6 text-center">
                        <div className="w-12 h-12 rounded-xl bg-telegram-elevated border border-telegram-border flex items-center justify-center mb-3">
                            <FilterX className="w-6 h-6 text-telegram-subtext" />
                        </div>
                        <h3 className="text-sm font-semibold text-telegram-text mb-1">
                            No {mediaFilter === 'photo' ? 'photos' : 'videos'} in loaded items
                        </h3>
                        <p className="text-xs text-telegram-subtext mb-4">
                            Switch back to All to see other file types.
                        </p>
                        <button
                            type="button"
                            onClick={() => setMediaFilter('all')}
                            className="h-8 px-3.5 rounded-md bg-telegram-elevated hover:bg-telegram-hover border border-telegram-border text-xs font-medium text-telegram-text"
                        >
                            Show all files
                        </button>
                    </div>
                ) : viewMode === 'grid' ? (
                    <div
                        className="relative w-full"
                        style={{ height: `${gridVirtualizer.getTotalSize()}px` }}
                    >
                        {gridVirtualizer.getVirtualItems().map((virtualRow) => {
                            const row = gridRows[virtualRow.index];
                            if (!row) return null;
                            return (
                                <div
                                    key={virtualRow.key}
                                    className="absolute top-0 left-0 w-full grid"
                                    style={{
                                        height: `${gridCardHeight}px`,
                                        transform: `translateY(${virtualRow.start}px)`,
                                        gridTemplateColumns: `repeat(${gridColumns}, minmax(0, 1fr))`,
                                        gap: `${GAP}px`,
                                    }}
                                >
                                    {row.map((item) => {
                                        if (item === 'upload') {
                                            return (
                                                <button
                                                    key="upload-tile"
                                                    type="button"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        onManualUpload();
                                                    }}
                                                    className="rounded-lg border border-dashed border-telegram-border hover:border-telegram-primary hover:bg-telegram-primary-soft/20 flex flex-col items-center justify-center gap-2 text-telegram-subtext hover:text-telegram-primary transition-colors"
                                                    style={{ height: `${gridCardHeight}px` }}
                                                >
                                                    <Plus className="w-6 h-6" />
                                                    <span className="text-xs font-medium">Upload File</span>
                                                </button>
                                            );
                                        }
                                        const key = getFileKey(item);
                                        return (
                                            <FileCard
                                                key={key}
                                                file={item}
                                                isSelected={selectedSet.has(key)}
                                                onClick={onFileClick}
                                                onContextMenu={handleContextMenu}
                                                onDelete={onDelete}
                                                onDownload={onDownload}
                                                onPreview={onPreview}
                                                onToggleSelection={onToggleSelection}
                                                onImageDimensions={handleImageDimensions}
                                                onDrop={onDrop}
                                                onDragStart={onDragStart}
                                                onDragEnd={onDragEnd}
                                                activeFolderId={activeFolderId}
                                                height={gridCardHeight}
                                                mediaHeight={gridMediaHeight}
                                            />
                                        );
                                    })}
                                </div>
                            );
                        })}
                    </div>
                ) : viewMode === 'justified' ? (
                    <div
                        className="relative w-full"
                        style={{ height: `${justifiedVirtualizer.getTotalSize()}px` }}
                    >
                        {justifiedVirtualizer.getVirtualItems().map((virtualRow) => {
                            const row = justifiedRows[virtualRow.index];
                            if (!row) return null;
                            return (
                                <div
                                    key={virtualRow.key}
                                    className="absolute top-0 left-0 w-full flex"
                                    style={{
                                        height: `${row.rowHeight}px`,
                                        transform: `translateY(${virtualRow.start}px)`,
                                        gap: `${GAP}px`,
                                    }}
                                >
                                    {row.items.map(({ file, key, width }) => (
                                        <FileCard
                                            key={key}
                                            file={file}
                                            isSelected={selectedSet.has(key)}
                                            onClick={onFileClick}
                                            onContextMenu={handleContextMenu}
                                            onDelete={onDelete}
                                            onDownload={onDownload}
                                            onPreview={onPreview}
                                            onToggleSelection={onToggleSelection}
                                            onImageDimensions={handleImageDimensions}
                                            onDrop={onDrop}
                                            onDragStart={onDragStart}
                                            onDragEnd={onDragEnd}
                                            activeFolderId={activeFolderId}
                                            width={width}
                                            height={row.rowHeight}
                                            mediaHeight={row.mediaHeight}
                                        />
                                    ))}
                                </div>
                            );
                        })}
                    </div>
                ) : viewMode === 'waterfall' ? (
                    <div
                        className="relative w-full"
                        style={{ height: `${waterfallLayout.totalHeight}px` }}
                    >
                        {visibleWaterfallItems.map((item) => (
                            <div
                                key={item.key}
                                className="absolute top-0 left-0"
                                style={{
                                    transform: `translate(${item.x}px, ${item.y}px)`,
                                    width: `${item.width}px`,
                                    height: `${item.height}px`,
                                }}
                            >
                                <FileCard
                                    file={item.file}
                                    isSelected={selectedSet.has(item.key)}
                                    onClick={onFileClick}
                                    onContextMenu={handleContextMenu}
                                    onDelete={onDelete}
                                    onDownload={onDownload}
                                    onPreview={onPreview}
                                    onToggleSelection={onToggleSelection}
                                    onImageDimensions={handleImageDimensions}
                                    onDrop={onDrop}
                                    onDragStart={onDragStart}
                                    onDragEnd={onDragEnd}
                                    activeFolderId={activeFolderId}
                                    width={item.width}
                                    height={item.height}
                                    mediaHeight={item.mediaHeight}
                                />
                            </div>
                        ))}
                    </div>
                ) : (
                    <div className="flex flex-col w-full">
                        {/* List Header */}
                        <div className="h-8 grid grid-cols-[28px_minmax(0,1fr)_64px_84px_112px] gap-3 px-3 text-[11px] font-semibold uppercase tracking-[0.05em] text-telegram-muted border-b border-telegram-border mb-1 select-none items-center">
                            <div className="text-center">#</div>
                            <button
                                type="button"
                                onClick={() => handleSortClick('name')}
                                className="flex items-center gap-1 hover:text-telegram-text text-left"
                            >
                                Name {sortField === 'name' && sortDirIcon}
                            </button>
                            <div className="text-right">Type</div>
                            <button
                                type="button"
                                onClick={() => handleSortClick('size')}
                                className="flex items-center justify-end gap-1 hover:text-telegram-text"
                            >
                                Size {sortField === 'size' && sortDirIcon}
                            </button>
                            <button
                                type="button"
                                onClick={() => handleSortClick('date')}
                                className="flex items-center justify-end gap-1 hover:text-telegram-text"
                            >
                                Date {sortField === 'date' && sortDirIcon}
                            </button>
                        </div>

                        <div
                            className="relative w-full"
                            style={{ height: `${listVirtualizer.getTotalSize()}px` }}
                        >
                            {listVirtualizer.getVirtualItems().map((virtualItem) => {
                                const item = listItems[virtualItem.index];
                                if (!item) return null;
                                if (item === 'upload') {
                                    return (
                                        <div
                                            key="upload-row"
                                            className="absolute top-0 left-0 w-full"
                                            style={{ transform: `translateY(${virtualItem.start}px)` }}
                                        >
                                            <button
                                                type="button"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    onManualUpload();
                                                }}
                                                className="h-[40px] w-full flex items-center gap-3 px-3 rounded-md border border-dashed border-telegram-border text-telegram-subtext hover:text-telegram-primary hover:border-telegram-primary transition-colors text-xs font-medium"
                                            >
                                                <Plus className="w-4 h-4" />
                                                <span>Upload file…</span>
                                            </button>
                                        </div>
                                    );
                                }
                                const key = getFileKey(item);
                                return (
                                    <div
                                        key={key}
                                        className="absolute top-0 left-0 w-full"
                                        style={{ transform: `translateY(${virtualItem.start}px)` }}
                                    >
                                        <FileListItem
                                            file={item}
                                            isSelected={selectedSet.has(key)}
                                            onFileClick={onFileClick}
                                            handleContextMenu={handleContextMenu}
                                            onDragStart={onDragStart}
                                            onDragEnd={onDragEnd}
                                            onDrop={onDrop}
                                            onPreview={onPreview}
                                            onDownload={onDownload}
                                            onDelete={onDelete}
                                        />
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                )}
            </div>

            {contextMenu && (
                <ContextMenu
                    x={contextMenu.x}
                    y={contextMenu.y}
                    file={contextMenu.file}
                    onClose={() => setContextMenu(null)}
                    onDownload={() => {
                        onDownload(contextMenu.file);
                        setContextMenu(null);
                    }}
                    onMove={() => {
                        onMoveSingle(contextMenu.file);
                        setContextMenu(null);
                    }}
                    onDelete={() => {
                        onDelete(contextMenu.file);
                        setContextMenu(null);
                    }}
                    onPreview={() => {
                        if (contextMenu.file.type === 'folder') {
                            onFileClick(
                                { preventDefault: () => { }, stopPropagation: () => { } } as React.MouseEvent,
                                contextMenu.file
                            );
                        } else {
                            onPreview(contextMenu.file);
                        }
                        setContextMenu(null);
                    }}
                />
            )}
        </div>
    );
});
