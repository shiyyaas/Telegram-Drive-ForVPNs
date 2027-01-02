import { useState, useEffect, memo } from 'react';
import { Folder, Eye, Download, Trash2, Check } from 'lucide-react';
import { TelegramFile, getFileKey, resolveFileFolderId } from '../../types';
import { FileTypeIcon } from '../FileTypeIcon';
import { COMMON_EXTENSION_SETS } from '../../utils/fileExtensions';
import { thumbnailCache } from '../../services/thumbnailCache';

interface FileCardProps {
    file: TelegramFile;
    onDelete: (file: TelegramFile) => void;
    onDownload: (file: TelegramFile) => void;
    onPreview?: (file: TelegramFile) => void;
    isSelected: boolean;
    onClick?: (e: React.MouseEvent, file: TelegramFile) => void;
    onContextMenu?: (e: React.MouseEvent, file: TelegramFile) => void;
    onDrop?: (e: React.DragEvent, folderId: number) => void;
    onDragStart?: (file: TelegramFile) => void;
    onDragEnd?: () => void;
    onToggleSelection?: (file: TelegramFile) => void;
    onImageDimensions?: (key: string, aspectRatio: number) => void;
    activeFolderId?: number | null;
    height?: number;
    width?: number;
    mediaHeight?: number;
}

function isImageFile(filename: string): boolean {
    const ext = filename.split('.').pop()?.toLowerCase() || '';
    return COMMON_EXTENSION_SETS.IMAGES.has(ext);
}

export const FileCard = memo(function FileCard({
    file,
    onDelete,
    onDownload,
    onPreview,
    isSelected,
    onClick,
    onContextMenu,
    onDrop,
    onDragStart,
    onDragEnd,
    onToggleSelection,
    onImageDimensions,
    activeFolderId = null,
    height,
    width,
    mediaHeight,
}: FileCardProps) {
    const isFolder = file.type === 'folder';
    const targetFolderId = resolveFileFolderId(file, activeFolderId);
    const fileKey = getFileKey(file);
    const isImg = !isFolder && isImageFile(file.name);

    const [isDragOver, setIsDragOver] = useState(false);
    const [thumbnail, setThumbnail] = useState<string | null>(() =>
        isImg ? thumbnailCache.getCached(file.id, targetFolderId) : null
    );
    const [thumbnailLoading, setThumbnailLoading] = useState(false);

    useEffect(() => {
        if (!isImg) {
            setThumbnail(null);
            return;
        }
        const cached = thumbnailCache.getCached(file.id, targetFolderId);
        if (cached) {
            setThumbnail(cached);
            return;
        }

        const controller = new AbortController();
        setThumbnail(null);
        setThumbnailLoading(true);

        thumbnailCache.fetch(file.id, targetFolderId, controller.signal)
            .then((result) => {
                if (!controller.signal.aborted && result) {
                    setThumbnail(result);
                }
            })
            .catch(() => {
                // Fallback icon shown
            })
            .finally(() => {
                if (!controller.signal.aborted) {
                    setThumbnailLoading(false);
                }
            });

        return () => controller.abort();
    }, [file.id, targetFolderId, isImg]);

    const extLabel = (file.file_ext || file.name.split('.').pop() || '').toUpperCase();

    return (
        <div
            data-file-key={fileKey}
            className="relative select-none"
            style={{
                width: width ? `${width}px` : '100%',
                height: height ? `${height}px` : undefined,
            }}
            onContextMenu={(e) => onContextMenu?.(e, file)}
            onClick={(e) => onClick?.(e, file)}
            onDoubleClick={(e) => {
                e.stopPropagation();
                onPreview?.(file);
            }}
            onDragOver={(e) => {
                if (isFolder) {
                    e.preventDefault();
                    e.stopPropagation();
                    if (!isDragOver) setIsDragOver(true);
                }
            }}
            onDragLeave={(e) => {
                if (isFolder) {
                    e.preventDefault();
                    e.stopPropagation();
                    setIsDragOver(false);
                }
            }}
            onDrop={(e) => {
                if (isFolder && onDrop) {
                    e.preventDefault();
                    e.stopPropagation();
                    setIsDragOver(false);
                    onDrop(e, file.id);
                }
            }}
        >
            <div
                draggable={!isFolder}
                onDragStart={(e) => {
                    onDragStart?.(file);
                    e.dataTransfer.setData('application/x-telegram-file-id', file.id.toString());
                    e.dataTransfer.setData('application/x-telegram-file-key', fileKey);
                    e.dataTransfer.effectAllowed = 'move';
                }}
                onDragEnd={() => onDragEnd?.()}
                className={`group h-full w-full flex flex-col rounded-lg overflow-hidden border bg-telegram-surface transition-colors cursor-pointer ${
                    isSelected
                        ? 'border-telegram-primary ring-2 ring-telegram-primary/70 bg-telegram-primary-soft/30'
                        : isDragOver
                            ? 'border-telegram-primary ring-2 ring-telegram-primary bg-telegram-primary-soft'
                            : 'border-telegram-border hover:border-telegram-subtext/40 hover:bg-telegram-elevated/60'
                }`}
            >
                {/* Media / Icon Viewport */}
                <div
                    className="relative w-full bg-telegram-elevated/80 flex items-center justify-center overflow-hidden shrink-0"
                    style={mediaHeight ? { height: `${mediaHeight}px` } : { flex: '1 1 0%' }}
                >
                    {thumbnail ? (
                        <img
                            src={thumbnail}
                            alt={file.name}
                            loading="lazy"
                            decoding="async"
                            onLoad={(e) => {
                                const img = e.currentTarget;
                                if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                                    thumbnailCache.setDimensions(file.id, targetFolderId, img.naturalWidth, img.naturalHeight);
                                    onImageDimensions?.(fileKey, img.naturalWidth / img.naturalHeight);
                                }
                            }}
                            className="w-full h-full object-contain"
                        />
                    ) : isFolder ? (
                        <Folder className="w-10 h-10 text-telegram-primary" />
                    ) : thumbnailLoading && isImg ? (
                        <div className="w-6 h-6 border-2 border-telegram-primary/30 border-t-telegram-primary rounded-full animate-spin" />
                    ) : (
                        <FileTypeIcon filename={file.name} size="lg" />
                    )}

                    {/* Selection Checkbox */}
                    <button
                        type="button"
                        role="checkbox"
                        aria-checked={isSelected}
                        aria-label={`Select ${file.name}`}
                        onClick={(e) => {
                            e.stopPropagation();
                            onToggleSelection?.(file);
                        }}
                        className={`absolute top-1.5 left-1.5 w-5 h-5 rounded border flex items-center justify-center transition-opacity z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-telegram-focus ${
                            isSelected
                                ? 'bg-telegram-primary border-telegram-primary text-white opacity-100'
                                : 'bg-black/45 border-white/50 text-transparent opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
                        }`}
                    >
                        <Check className="w-3 h-3 stroke-[3]" />
                    </button>

                    {/* Quick Actions */}
                    <div className="absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity flex gap-1 z-10">
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                onPreview?.(file);
                            }}
                            className="w-6 h-6 rounded bg-black/65 hover:bg-telegram-primary text-white flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                            title="Preview"
                            aria-label={`Preview ${file.name}`}
                        >
                            <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                onDownload(file);
                            }}
                            className="w-6 h-6 rounded bg-black/65 hover:bg-telegram-success text-white flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                            title="Download"
                            aria-label={`Download ${file.name}`}
                        >
                            <Download className="w-3.5 h-3.5" />
                        </button>
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                onDelete(file);
                            }}
                            className="w-6 h-6 rounded bg-black/65 hover:bg-telegram-danger text-white flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                            title="Delete"
                            aria-label={`Delete ${file.name}`}
                        >
                            <Trash2 className="w-3.5 h-3.5" />
                        </button>
                    </div>
                </div>

                {/* Metadata Footer */}
                <div className="px-2.5 py-2 border-t border-telegram-border/60 bg-telegram-surface shrink-0">
                    <div className="text-[12px] font-medium text-telegram-text truncate leading-tight" title={file.name}>
                        {file.name}
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-0.5 text-[11px] text-telegram-subtext">
                        <span className="font-mono truncate">{file.sizeStr}</span>
                        {extLabel && (
                            <span className="font-mono text-[10px] text-telegram-muted shrink-0">
                                {extLabel}
                            </span>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
});
