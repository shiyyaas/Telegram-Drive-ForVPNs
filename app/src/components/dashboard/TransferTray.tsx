import { useState } from 'react';
import { Upload, Download, Check, X, AlertCircle, XCircle, ChevronDown, ChevronUp } from 'lucide-react';
import { QueueItem, DownloadItem } from '../../types';

interface TransferTrayProps {
    uploads: QueueItem[];
    downloads: DownloadItem[];
    onClearUploads: () => void;
    onCancelUploads: () => void;
    onClearDownloads: () => void;
    onCancelDownloads: () => void;
}

export function TransferTray({
    uploads,
    downloads,
    onClearUploads,
    onCancelUploads,
    onClearDownloads,
    onCancelDownloads,
}: TransferTrayProps) {
    const [collapsed, setCollapsed] = useState(false);

    if (uploads.length === 0 && downloads.length === 0) return null;

    const activeUploads = uploads.filter(i => i.status === 'pending' || i.status === 'uploading').length;
    const activeDownloads = downloads.filter(i => i.status === 'pending' || i.status === 'downloading').length;
    const totalActive = activeUploads + activeDownloads;
    const queued = uploads.filter(i => i.status === 'pending').length + downloads.filter(i => i.status === 'pending').length;
    const totalItems = uploads.length + downloads.length;

    const handleClearAll = () => {
        onClearUploads();
        onClearDownloads();
    };

    const handleCancelAll = () => {
        if (activeUploads > 0) onCancelUploads();
        if (activeDownloads > 0) onCancelDownloads();
    };

    return (
        <section
            role="region"
            aria-label="Transfer queue"
            className="fixed bottom-4 right-4 w-80 bg-telegram-surface border border-telegram-border rounded-xl shadow-2xl overflow-hidden z-[90]"
        >
            <div className="px-3 py-2.5 border-b border-telegram-border bg-telegram-elevated flex items-center justify-between gap-2">
                <button
                    type="button"
                    onClick={() => setCollapsed(c => !c)}
                    className="flex items-center gap-2 text-xs font-semibold text-telegram-text hover:text-telegram-primary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-telegram-focus rounded"
                >
                    {collapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    <span>Transfers</span>
                    <span className="px-1.5 py-0.5 rounded-full bg-telegram-primary-soft text-telegram-primary font-mono text-[10px]">
                        {totalActive > 0 ? `${totalActive} active` : totalItems}
                    </span>
                </button>
                <div className="flex items-center gap-2">
                    {queued > 0 && (
                        <button
                            type="button"
                            onClick={handleCancelAll}
                            aria-label="Cancel queued transfers" title="Cancel queued transfers; already running transfers will finish"
                            className="text-[11px] text-telegram-danger hover:underline flex items-center gap-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-telegram-danger rounded px-1"
                        >
                            <XCircle className="w-3 h-3" />
                            Cancel queued
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={handleClearAll}
                        aria-label="Clear finished transfers"
                        className="text-[11px] text-telegram-subtext hover:text-telegram-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-telegram-focus rounded px-1"
                    >
                        Clear
                    </button>
                </div>
            </div>

            {!collapsed && (
                <div className="max-h-64 overflow-y-auto p-2 space-y-1.5">
                    {uploads.map((item) => {
                        const filename = item.path.split(/[/\\]/).pop() || item.path;
                        return (
                            <div key={`up-${item.id}`} className="p-2 rounded-md bg-telegram-elevated/70 border border-telegram-border/60 space-y-1">
                                <div className="flex items-center gap-2 text-xs">
                                    <Upload className="w-3.5 h-3.5 text-telegram-primary shrink-0" />
                                    <span className="flex-1 truncate text-telegram-text" title={item.path}>
                                        {filename}
                                    </span>
                                    {item.status === 'pending' && <span className="text-[10px] text-telegram-warning font-mono">Queued</span>}
                                    {item.status === 'uploading' && <span className="text-[10px] text-telegram-primary font-mono">Uploading</span>}
                                    {item.status === 'success' && <Check className="w-3.5 h-3.5 text-telegram-success shrink-0" />}
                                    {item.status === 'error' && <X className="w-3.5 h-3.5 text-telegram-danger shrink-0" />}
                                </div>
                                {item.status === 'uploading' && (
                                    <div className="w-full h-1 bg-telegram-border rounded-full overflow-hidden">
                                        <div className="h-full w-full bg-telegram-primary animate-progress-indeterminate" />
                                    </div>
                                )}
                                {item.status === 'error' && item.error && (
                                    <div className="flex items-center gap-1 text-[11px] text-telegram-danger">
                                        <AlertCircle className="w-3 h-3 shrink-0" />
                                        <span className="truncate">{item.error}</span>
                                    </div>
                                )}
                            </div>
                        );
                    })}

                    {downloads.map((item) => (
                        <div key={`dl-${item.id}`} className="p-2 rounded-md bg-telegram-elevated/70 border border-telegram-border/60 space-y-1">
                            <div className="flex items-center gap-2 text-xs">
                                <Download className="w-3.5 h-3.5 text-telegram-secondary shrink-0" />
                                <span className="flex-1 truncate text-telegram-text" title={item.filename}>
                                    {item.filename}
                                </span>
                                {item.status === 'pending' && <span className="text-[10px] text-telegram-warning font-mono">Queued</span>}
                                {item.status === 'downloading' && <span className="text-[10px] text-telegram-secondary font-mono">Saving</span>}
                                {item.status === 'success' && <Check className="w-3.5 h-3.5 text-telegram-success shrink-0" />}
                                {item.status === 'error' && <X className="w-3.5 h-3.5 text-telegram-danger shrink-0" />}
                            </div>
                            {item.status === 'downloading' && (
                                <div className="w-full h-1 bg-telegram-border rounded-full overflow-hidden">
                                    <div className="h-full w-full bg-telegram-secondary animate-progress-indeterminate" />
                                </div>
                            )}
                            {item.status === 'error' && item.error && (
                                <div className="flex items-center gap-1 text-[11px] text-telegram-danger">
                                    <AlertCircle className="w-3 h-3 shrink-0" />
                                    <span className="truncate">{item.error}</span>
                                </div>
                            )}
                        </div>
                    ))}
                </div>
            )}
        </section>
    );
}
