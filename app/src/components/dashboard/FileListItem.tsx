import { useState, memo } from 'react';
import { Folder, Eye, Download, Trash2 } from 'lucide-react';
import { TelegramFile, getFileKey } from '../../types';
import { FileTypeIcon } from '../FileTypeIcon';

interface FileListItemProps {
    file: TelegramFile;
    isSelected: boolean;
    onFileClick: (e: React.MouseEvent, file: TelegramFile) => void;
    handleContextMenu: (e: React.MouseEvent, file: TelegramFile) => void;
    onDragStart?: (file: TelegramFile) => void;
    onDragEnd?: () => void;
    onDrop?: (e: React.DragEvent, folderId: number) => void;
    onPreview: (file: TelegramFile) => void;
    onDownload: (file: TelegramFile) => void;
    onDelete: (file: TelegramFile) => void;
}

function formatShortDate(raw?: string): string {
    if (!raw) return '—';
    const num = Number(raw);
    const d = !Number.isNaN(num) && num > 1_000_000_000 ? new Date(num * 1000) : new Date(raw);
    if (Number.isNaN(d.getTime())) return raw;
    return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

export const FileListItem = memo(function FileListItem({
    file,
    isSelected,
    onFileClick,
    handleContextMenu,
    onDragStart,
    onDragEnd,
    onDrop,
    onPreview,
    onDownload,
    onDelete,
}: FileListItemProps) {
    const [isDragOver, setIsDragOver] = useState(false);
    const isFolder = file.type === 'folder';
    const fileKey = getFileKey(file);
    const extLabel = (file.file_ext || file.name.split('.').pop() || '—').toUpperCase();

    return (
        <div
            data-file-key={fileKey}
            onClick={(e) => onFileClick(e, file)}
            onDoubleClick={(e) => {
                e.stopPropagation();
                onPreview(file);
            }}
            onContextMenu={(e) => handleContextMenu(e, file)}
            draggable={!isFolder}
            onDragStart={(e) => {
                onDragStart?.(file);
                e.dataTransfer.setData('application/x-telegram-file-id', file.id.toString());
                e.dataTransfer.setData('application/x-telegram-file-key', fileKey);
                e.dataTransfer.effectAllowed = 'move';
            }}
            onDragEnd={() => onDragEnd?.()}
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
            className={`group h-[40px] grid grid-cols-[28px_minmax(0,1fr)_64px_84px_112px] gap-3 items-center px-3 rounded-md cursor-pointer border transition-colors ${
                isSelected
                    ? 'bg-telegram-primary-soft border-telegram-primary/50'
                    : isDragOver
                        ? 'bg-telegram-primary-soft border-telegram-primary ring-1 ring-telegram-primary'
                        : 'border-transparent hover:bg-telegram-hover'
            }`}
        >
            <div className="flex justify-center">
                {isFolder ? (
                    <Folder className="w-4 h-4 text-telegram-primary" />
                ) : (
                    <FileTypeIcon filename={file.name} className="w-4 h-4" />
                )}
            </div>

            <div className="min-w-0 flex items-center justify-between gap-2">
                <span className="truncate text-[13px] text-telegram-text font-medium" title={file.name}>
                    {file.name}
                </span>
                <div className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 flex items-center gap-0.5 shrink-0 bg-telegram-elevated border border-telegram-border rounded px-1 py-0.5">
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            onPreview(file);
                        }}
                        className="w-6 h-6 flex items-center justify-center text-telegram-subtext hover:text-telegram-text rounded focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-telegram-focus"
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
                        className="w-6 h-6 flex items-center justify-center text-telegram-subtext hover:text-telegram-success rounded focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-telegram-focus"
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
                        className="w-6 h-6 flex items-center justify-center text-telegram-subtext hover:text-telegram-danger rounded focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-telegram-danger"
                        title="Delete"
                        aria-label={`Delete ${file.name}`}
                    >
                        <Trash2 className="w-3.5 h-3.5" />
                    </button>
                </div>
            </div>

            <div className="text-right text-[11px] font-mono text-telegram-muted truncate">
                {extLabel}
            </div>
            <div className="text-right text-[11px] font-mono text-telegram-subtext truncate">
                {file.sizeStr}
            </div>
            <div className="text-right text-[11px] text-telegram-muted truncate">
                {formatShortDate(file.created_at)}
            </div>
        </div>
    );
});
