import { useEffect, useRef, useState } from 'react';
import { Eye, Download, Trash2, FolderOpen, FolderInput, Play } from 'lucide-react';
import { TelegramFile } from '../../types';
import { COMMON_EXTENSION_SETS } from '../../utils/fileExtensions';

interface ContextMenuProps {
    x: number;
    y: number;
    file: TelegramFile;
    onClose: () => void;
    onDownload: () => void;
    onMove: () => void;
    onDelete: () => void;
    onPreview: () => void;
}

export function ContextMenu({
    x,
    y,
    file,
    onClose,
    onDownload,
    onMove,
    onDelete,
    onPreview,
}: ContextMenuProps) {
    const [adjustedPos, setAdjustedPos] = useState({ x, y });
    const menuRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (menuRef.current) {
            const rect = menuRef.current.getBoundingClientRect();
            let newX = x;
            let newY = y;
            if (x + rect.width > window.innerWidth) newX = Math.max(8, x - rect.width);
            if (y + rect.height > window.innerHeight) newY = Math.max(8, y - rect.height);
            setAdjustedPos({ x: newX, y: newY });
        }
    }, [x, y]);

    useEffect(() => {
        const handleClose = () => onClose();
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose();
        };
        window.addEventListener('click', handleClose);
        window.addEventListener('resize', handleClose);
        window.addEventListener('contextmenu', handleClose);
        window.addEventListener('keydown', handleKeyDown);
        return () => {
            window.removeEventListener('click', handleClose);
            window.removeEventListener('resize', handleClose);
            window.removeEventListener('contextmenu', handleClose);
            window.removeEventListener('keydown', handleKeyDown);
        };
    }, [onClose]);

    const ext = file.name.toLowerCase().split('.').pop() || '';
    const isMedia = COMMON_EXTENSION_SETS.VIDEOS.has(ext) || COMMON_EXTENSION_SETS.AUDIO.has(ext);

    return (
        <div
            ref={menuRef}
            role="menu"
            className="fixed z-50 min-w-[196px] bg-telegram-surface border border-telegram-border rounded-lg shadow-2xl p-1 flex flex-col gap-0.5"
            style={{ left: adjustedPos.x, top: adjustedPos.y }}
            onClick={(e) => e.stopPropagation()}
            onContextMenu={(e) => e.preventDefault()}
        >
            <div className="px-2.5 py-1.5 text-[11px] text-telegram-subtext font-medium truncate max-w-[184px] border-b border-telegram-border mb-0.5">
                {file.name}
            </div>

            {file.type !== 'folder' ? (
                <button
                    type="button"
                    role="menuitem"
                    onClick={onPreview}
                    className="flex items-center gap-2 px-2.5 py-1.5 text-xs text-telegram-text hover:bg-telegram-hover rounded-md transition-colors text-left w-full"
                >
                    {isMedia ? (
                        <>
                            <Play className="w-3.5 h-3.5 text-telegram-primary" />
                            <span>Play</span>
                        </>
                    ) : (
                        <>
                            <Eye className="w-3.5 h-3.5 text-telegram-primary" />
                            <span>Preview</span>
                        </>
                    )}
                </button>
            ) : (
                <button
                    type="button"
                    role="menuitem"
                    onClick={onPreview}
                    className="flex items-center gap-2 px-2.5 py-1.5 text-xs text-telegram-text hover:bg-telegram-hover rounded-md transition-colors text-left w-full"
                >
                    <FolderOpen className="w-3.5 h-3.5 text-telegram-primary" />
                    <span>Open</span>
                </button>
            )}

            <button
                type="button"
                role="menuitem"
                onClick={onDownload}
                className="flex items-center gap-2 px-2.5 py-1.5 text-xs text-telegram-text hover:bg-telegram-hover rounded-md transition-colors text-left w-full"
            >
                <Download className="w-3.5 h-3.5 text-telegram-success" />
                <span>Download</span>
            </button>

            <button
                type="button"
                role="menuitem"
                onClick={onMove}
                className="flex items-center gap-2 px-2.5 py-1.5 text-xs text-telegram-text hover:bg-telegram-hover rounded-md transition-colors text-left w-full"
            >
                <FolderInput className="w-3.5 h-3.5 text-telegram-subtext" />
                <span>Move to…</span>
            </button>

            <div className="h-px bg-telegram-border my-0.5" />

            <button
                type="button"
                role="menuitem"
                onClick={onDelete}
                className="flex items-center gap-2 px-2.5 py-1.5 text-xs text-telegram-danger hover:bg-telegram-danger/10 rounded-md transition-colors text-left w-full"
            >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete</span>
            </button>
        </div>
    );
}
