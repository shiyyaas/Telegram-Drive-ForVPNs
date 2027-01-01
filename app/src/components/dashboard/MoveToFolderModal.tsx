import { useEffect } from 'react';
import { X, HardDrive, Folder } from 'lucide-react';
import { TelegramFolder } from '../../types';

interface MoveToFolderModalProps {
    folders: TelegramFolder[];
    onClose: () => void;
    onSelect: (id: number | null) => void;
    activeFolderId?: number | null;
}

export function MoveToFolderModal({ folders, onClose, onSelect, activeFolderId }: MoveToFolderModalProps) {
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                onClose();
            }
        };
        window.addEventListener('keydown', handleKeyDown, true);
        return () => window.removeEventListener('keydown', handleKeyDown, true);
    }, [onClose]);

    const showSavedMessages = activeFolderId === undefined || activeFolderId !== null;
    const availableFolders = activeFolderId === undefined
        ? folders
        : folders.filter((f) => f.id !== activeFolderId);

    return (
        <div
            className="fixed inset-0 z-[140] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
            onClick={onClose}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="move-to-folder-title"
                className="bg-telegram-surface border border-telegram-border rounded-xl w-full max-w-xs shadow-2xl overflow-hidden flex flex-col max-h-[75vh]"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="px-4 py-3 border-b border-telegram-border flex justify-between items-center">
                    <h3 id="move-to-folder-title" className="text-sm font-semibold text-telegram-text">
                        Move to Folder
                    </h3>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close modal"
                        title="Close"
                        className="w-7 h-7 flex items-center justify-center rounded-md text-telegram-subtext hover:text-telegram-text hover:bg-telegram-hover transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-telegram-focus"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                <div className="p-2 text-[11px] text-telegram-muted border-b border-telegram-border/60 bg-telegram-elevated/40 px-4">
                    Moving forwards files to the destination channel and deletes the originals.
                </div>

                <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
                    {showSavedMessages && (
                        <button
                            type="button"
                            onClick={() => onSelect(null)}
                            className="w-full h-9 flex items-center gap-2.5 px-2.5 rounded-md text-xs font-medium text-left text-telegram-text hover:bg-telegram-hover transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-telegram-focus"
                        >
                            <HardDrive className="w-4 h-4 text-telegram-primary shrink-0" />
                            <span className="truncate">Saved Messages</span>
                        </button>
                    )}

                    {availableFolders.map((f) => (
                        <button
                            key={f.id}
                            type="button"
                            onClick={() => onSelect(f.id)}
                            className="w-full h-9 flex items-center gap-2.5 px-2.5 rounded-md text-xs font-medium text-left text-telegram-text hover:bg-telegram-hover transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-telegram-focus"
                        >
                            <Folder className="w-4 h-4 text-telegram-subtext shrink-0" />
                            <span className="truncate">{f.name}</span>
                        </button>
                    ))}

                    {availableFolders.length === 0 && !showSavedMessages && (
                        <div className="p-4 text-center text-xs text-telegram-muted">
                            No other folders available. Create one first.
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
