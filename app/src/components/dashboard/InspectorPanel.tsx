import { useState, useEffect, memo } from 'react';
import {
    X, Eye, Play, Download, FolderInput, Trash2, HardDrive, Folder, Layers, Info
} from 'lucide-react';
import { TelegramFile, TelegramFolder, resolveFileFolderId, isVerifiedDriveSource } from '../../types';
import { COMMON_EXTENSION_SETS } from '../../utils/fileExtensions';
import { thumbnailCache } from '../../services/thumbnailCache';
import { FileTypeIcon } from '../FileTypeIcon';
import { formatBytes } from '../../utils';

interface InspectorPanelProps {
    selectedFiles: TelegramFile[];
    activeFolderId: number | null;
    folders: TelegramFolder[];
    totalLoadedCount: number;
    isLoadingMore: boolean;
    isGlobalSearch: boolean;
    onPreview: (file: TelegramFile) => void;
    onDownload: (file: TelegramFile) => void;
    onDelete: (file: TelegramFile) => void;
    onMoveSelected: () => void;
    onBulkDownload: () => void;
    onBulkDelete: () => void;
    onClose?: () => void;
    width?: number;
}

function isImageFile(filename: string): boolean {
    const ext = filename.split('.').pop()?.toLowerCase() || '';
    return COMMON_EXTENSION_SETS.IMAGES.has(ext);
}

function isMediaFile(filename: string): boolean {
    const ext = filename.split('.').pop()?.toLowerCase() || '';
    return COMMON_EXTENSION_SETS.VIDEOS.has(ext) || COMMON_EXTENSION_SETS.AUDIO.has(ext);
}

function formatCreatedAt(raw?: string): string {
    if (!raw) return '—';
    const num = Number(raw);
    if (!Number.isNaN(num) && num > 1_000_000_000) {
        const d = new Date(num * 1000);
        if (!Number.isNaN(d.getTime())) {
            return d.toLocaleString(undefined, {
                year: 'numeric', month: 'short', day: 'numeric',
                hour: '2-digit', minute: '2-digit'
            });
        }
    }
    const d = new Date(raw);
    if (!Number.isNaN(d.getTime())) {
        return d.toLocaleString(undefined, {
            year: 'numeric', month: 'short', day: 'numeric',
            hour: '2-digit', minute: '2-digit'
        });
    }
    return raw;
}

function resolveFolderLabel(folderId: number | null, folders: TelegramFolder[]): string {
    if (folderId === null) return 'Saved Messages';
    const match = folders.find(f => f.id === folderId);
    return match ? match.name : `Channel #${folderId}`;
}

export const InspectorPanel = memo(function InspectorPanel({
    selectedFiles,
    activeFolderId,
    folders,
    totalLoadedCount,
    isLoadingMore,
    isGlobalSearch,
    onPreview,
    onDownload,
    onDelete,
    onMoveSelected,
    onBulkDownload,
    onBulkDelete,
    onClose,
    width = 280,
}: InspectorPanelProps) {
    const singleFile = selectedFiles.length === 1 ? selectedFiles[0] : null;
    const singleFolderId = singleFile ? resolveFileFolderId(singleFile, activeFolderId) : null;
    const singleVerified = singleFile ? isVerifiedDriveSource(singleFile, folders, activeFolderId) : true;
    const allSelectedVerified = selectedFiles.every((f) => isVerifiedDriveSource(f, folders, activeFolderId));
    const [thumb, setThumb] = useState<string | null>(null);

    useEffect(() => {
        if (!singleFile || singleFile.type === 'folder' || !isImageFile(singleFile.name)) {
            setThumb(null);
            return;
        }
        const cached = thumbnailCache.getCached(singleFile.id, singleFolderId);
        if (cached) {
            setThumb(cached);
            return;
        }
        const controller = new AbortController();
        setThumb(null);
        thumbnailCache.fetch(singleFile.id, singleFolderId, controller.signal)
            .then((res) => {
                if (!controller.signal.aborted) setThumb(res);
            })
            .catch(() => {
                if (!controller.signal.aborted) setThumb(null);
            });
        return () => controller.abort();
    }, [singleFile?.id, singleFile?.name, singleFile?.type, singleFolderId]);

    const currentFolderName = resolveFolderLabel(activeFolderId, folders);

    return (
        <aside
            aria-label="File details inspector"
            style={{ width }}
            className="h-full bg-telegram-inspector border-l border-telegram-border flex flex-col shrink-0 select-text"
            onClick={(e) => e.stopPropagation()}
        >
            {/* Header */}
            <div className="h-12 px-3.5 border-b border-telegram-border flex items-center justify-between shrink-0">
                <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-telegram-subtext">
                    Inspector
                </span>
                {onClose && (
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close inspector"
                        title="Close inspector"
                        className="w-7 h-7 flex items-center justify-center rounded-md text-telegram-subtext hover:text-telegram-text hover:bg-telegram-hover transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-telegram-focus"
                    >
                        <X className="w-4 h-4" />
                    </button>
                )}
            </div>

            <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
                {selectedFiles.length === 0 && (
                    <div className="space-y-4">
                        <div className="p-3 rounded-lg bg-telegram-elevated border border-telegram-border flex items-center gap-3">
                            <div className="w-9 h-9 rounded-md bg-telegram-primary-soft text-telegram-primary flex items-center justify-center shrink-0">
                                {activeFolderId === null ? <HardDrive className="w-4 h-4" /> : <Folder className="w-4 h-4" />}
                            </div>
                            <div className="min-w-0">
                                <div className="text-[13px] font-medium text-telegram-text truncate" title={currentFolderName}>
                                    {isGlobalSearch ? 'Global Search' : currentFolderName}
                                </div>
                                <div className="text-[11px] text-telegram-subtext">
                                    {isGlobalSearch ? 'Across Telegram (up to 50)' : activeFolderId === null ? 'Saved Messages' : 'Telegram Channel'}
                                </div>
                            </div>
                        </div>

                        <div className="space-y-2 text-xs">
                            <div className="flex items-center justify-between py-1.5 border-b border-telegram-border">
                                <span className="text-telegram-subtext">Loaded items</span>
                                <span className="font-mono text-[11px] text-telegram-text">
                                    {totalLoadedCount}{isLoadingMore ? '+' : ''}
                                </span>
                            </div>
                            <div className="flex items-center justify-between py-1.5 border-b border-telegram-border">
                                <span className="text-telegram-subtext">Status</span>
                                <span className="text-telegram-text">
                                    {isLoadingMore ? 'Loading more…' : 'Ready'}
                                </span>
                            </div>
                        </div>

                        <div className="p-3 rounded-lg bg-telegram-surface border border-telegram-border/70 flex items-start gap-2.5 text-xs text-telegram-subtext">
                            <Info className="w-4 h-4 text-telegram-primary shrink-0 mt-0.5" />
                            <p className="leading-relaxed">
                                Select a file to inspect its metadata and actions, or press <kbd className="px-1 py-0.5 rounded bg-telegram-elevated border border-telegram-border font-mono text-[10px]">Space</kbd> / <kbd className="px-1 py-0.5 rounded bg-telegram-elevated border border-telegram-border font-mono text-[10px]">Enter</kbd> to preview.
                            </p>
                        </div>
                    </div>
                )}

                {singleFile && (
                    <div className="space-y-4">
                        {/* Thumbnail / Icon Preview */}
                        <div className="w-full aspect-[4/3] rounded-lg bg-telegram-elevated border border-telegram-border overflow-hidden flex items-center justify-center p-2">
                            {thumb ? (
                                <img
                                    src={thumb}
                                    alt={singleFile.name}
                                    className="w-full h-full object-contain rounded"
                                />
                            ) : singleFile.type === 'folder' ? (
                                <Folder className="w-12 h-12 text-telegram-primary" />
                            ) : (
                                <FileTypeIcon filename={singleFile.name} size="lg" />
                            )}
                        </div>

                        {/* File Name & Format */}
                        <div className="space-y-1">
                            <h3 className="text-[13px] font-semibold text-telegram-text break-words leading-snug">
                                {singleFile.name}
                            </h3>
                            <div className="flex items-center gap-2 text-[11px] text-telegram-subtext">
                                <span className="px-1.5 py-0.5 rounded bg-telegram-elevated border border-telegram-border font-mono uppercase text-[10px]">
                                    {singleFile.file_ext || singleFile.name.split('.').pop() || 'FILE'}
                                </span>
                                <span>{singleFile.sizeStr}</span>
                            </div>
                        </div>

                        {/* Actions */}
                        {!singleVerified && (
                            <div className="p-2 rounded-md bg-telegram-warning/10 border border-telegram-warning/25 text-[11px] text-telegram-warning">
                                External Telegram source. Move and delete are disabled for safety.
                            </div>
                        )}
                        <div className="grid grid-cols-2 gap-2">
                            <button
                                type="button"
                                onClick={() => onPreview(singleFile)}
                                className="btn-primary h-8 px-2.5 rounded-md text-xs font-medium flex items-center justify-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-telegram-focus"
                            >
                                {isMediaFile(singleFile.name) ? <Play className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                                {isMediaFile(singleFile.name) ? 'Play' : 'Preview'}
                            </button>
                            <button
                                type="button"
                                onClick={() => onDownload(singleFile)}
                                className="h-8 px-2.5 rounded-md text-xs font-medium bg-telegram-elevated hover:bg-telegram-hover border border-telegram-border text-telegram-text flex items-center justify-center gap-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-telegram-focus"
                            >
                                <Download className="w-3.5 h-3.5" />
                                Download
                            </button>
                            <button
                                type="button"
                                onClick={onMoveSelected}
                                disabled={!singleVerified}
                                className="h-8 px-2.5 rounded-md text-xs font-medium bg-telegram-elevated hover:bg-telegram-hover border border-telegram-border text-telegram-text flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-telegram-focus"
                            >
                                <FolderInput className="w-3.5 h-3.5" />
                                Move to…
                            </button>
                            <button
                                type="button"
                                onClick={() => onDelete(singleFile)}
                                disabled={!singleVerified}
                                className="h-8 px-2.5 rounded-md text-xs font-medium bg-telegram-danger/10 hover:bg-telegram-danger/20 border border-telegram-danger/20 text-telegram-danger flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-telegram-danger"
                            >
                                <Trash2 className="w-3.5 h-3.5" />
                                Delete
                            </button>
                        </div>

                        {/* Metadata */}
                        <div className="pt-2 border-t border-telegram-border space-y-2 text-xs">
                            <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-telegram-subtext mb-1">
                                Details
                            </div>
                            <div className="flex items-center justify-between gap-2 py-1 border-b border-telegram-border/60">
                                <span className="text-telegram-subtext shrink-0">Size</span>
                                <span className="text-telegram-text font-mono text-[11px] truncate">{singleFile.sizeStr}</span>
                            </div>
                            <div className="flex items-center justify-between gap-2 py-1 border-b border-telegram-border/60">
                                <span className="text-telegram-subtext shrink-0">MIME Type</span>
                                <span className="text-telegram-text font-mono text-[11px] truncate" title={singleFile.mime_type || undefined}>
                                    {singleFile.mime_type || '—'}
                                </span>
                            </div>
                            <div className="flex items-center justify-between gap-2 py-1 border-b border-telegram-border/60">
                                <span className="text-telegram-subtext shrink-0">Source</span>
                                <span className="text-telegram-text truncate" title={resolveFolderLabel(singleFolderId, folders)}>
                                    {resolveFolderLabel(singleFolderId, folders)}
                                </span>
                            </div>
                            <div className="flex items-center justify-between gap-2 py-1 border-b border-telegram-border/60">
                                <span className="text-telegram-subtext shrink-0">Created</span>
                                <span className="text-telegram-text text-[11px] truncate">{formatCreatedAt(singleFile.created_at)}</span>
                            </div>
                            <div className="flex items-center justify-between gap-2 py-1">
                                <span className="text-telegram-subtext shrink-0">Message ID</span>
                                <span className="text-telegram-muted font-mono text-[11px]">#{singleFile.id}</span>
                            </div>
                        </div>
                    </div>
                )}

                {selectedFiles.length > 1 && (
                    <div className="space-y-4">
                        <div className="p-4 rounded-lg bg-telegram-elevated border border-telegram-border flex items-center gap-3">
                            <div className="w-10 h-10 rounded-lg bg-telegram-primary-soft text-telegram-primary flex items-center justify-center shrink-0">
                                <Layers className="w-5 h-5" />
                            </div>
                            <div>
                                <div className="text-sm font-semibold text-telegram-text">
                                    {selectedFiles.length} items selected
                                </div>
                                <div className="text-xs text-telegram-subtext font-mono">
                                    {formatBytes(selectedFiles.reduce((acc, f) => acc + (f.size || 0), 0))} total
                                </div>
                            </div>
                        </div>

                        <div className="space-y-1.5">
                            {!allSelectedVerified && (
                                <div className="p-2 rounded-md bg-telegram-warning/10 border border-telegram-warning/25 text-[11px] text-telegram-warning">
                                    Selection includes external Telegram sources. Bulk move and delete are disabled.
                                </div>
                            )}
                            <button
                                type="button"
                                onClick={onMoveSelected}
                                disabled={!allSelectedVerified}
                                className="w-full h-8 px-3 rounded-md text-xs font-medium bg-telegram-elevated hover:bg-telegram-hover border border-telegram-border text-telegram-text flex items-center gap-2 transition-colors disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-telegram-focus"
                            >
                                <FolderInput className="w-3.5 h-3.5 text-telegram-primary" />
                                Move {selectedFiles.length} items to…
                            </button>
                            <button
                                type="button"
                                onClick={onBulkDownload}
                                className="w-full h-8 px-3 rounded-md text-xs font-medium bg-telegram-elevated hover:bg-telegram-hover border border-telegram-border text-telegram-text flex items-center gap-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-telegram-focus"
                            >
                                <Download className="w-3.5 h-3.5 text-telegram-success" />
                                Download selected
                            </button>
                            <button
                                type="button"
                                onClick={onBulkDelete}
                                disabled={!allSelectedVerified}
                                className="w-full h-8 px-3 rounded-md text-xs font-medium bg-telegram-danger/10 hover:bg-telegram-danger/20 border border-telegram-danger/20 text-telegram-danger flex items-center gap-2 transition-colors disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-telegram-danger"
                            >
                                <Trash2 className="w-3.5 h-3.5" />
                                Delete selected
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </aside>
    );
});
