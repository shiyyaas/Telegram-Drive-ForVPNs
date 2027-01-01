import { Upload, FolderOpen } from 'lucide-react';

interface EmptyStateProps {
    onUpload: () => void;
    folderName?: string;
}

export function EmptyState({ onUpload, folderName }: EmptyStateProps) {
    return (
        <div className="flex flex-col items-center justify-center py-20 px-6 text-center">
            <div className="w-14 h-14 rounded-xl bg-telegram-elevated border border-telegram-border flex items-center justify-center mb-4">
                <FolderOpen className="w-7 h-7 text-telegram-primary" />
            </div>

            <h3 className="text-base font-semibold text-telegram-text mb-1.5">
                {folderName ? `${folderName} is empty` : 'This folder is empty'}
            </h3>
            <p className="text-telegram-subtext text-xs mb-5 max-w-xs leading-relaxed">
                Upload files from your computer to store them in this Telegram folder.
            </p>

            <button
                type="button"
                onClick={onUpload}
                className="btn-primary h-9 px-4 rounded-md text-xs font-medium inline-flex items-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-telegram-focus"
            >
                <Upload className="w-4 h-4" />
                Upload Files
            </button>

            <p className="text-[11px] text-telegram-muted mt-5">
                Tip: Press <kbd className="px-1.5 py-0.5 rounded bg-telegram-elevated border border-telegram-border font-mono text-[10px]">Ctrl + F</kbd> to search
            </p>
        </div>
    );
}
