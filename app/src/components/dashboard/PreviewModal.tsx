import { useState, useEffect, useCallback, lazy, Suspense } from 'react';
import { X, File, Download, RefreshCw, AlertCircle, ChevronLeft, ChevronRight } from 'lucide-react';
import { api } from '../../services/api';
import { TelegramFile } from '../../types';
import { COMMON_EXTENSION_SETS } from '../../utils/fileExtensions';

const PdfViewer = lazy(() => import('./PdfViewer'));

interface PreviewModalProps {
    file: TelegramFile;
    onClose: () => void;
    onDownload?: () => void;
    activeFolderId: number | null;
    onPrev?: () => void;
    onNext?: () => void;
    position?: { index: number; total: number } | null;
}

function getExtension(filename: string): string {
    return filename.toLowerCase().split('.').pop() || '';
}

export function PreviewModal({ file, onClose, onDownload, activeFolderId, onPrev, onNext, position }: PreviewModalProps) {
    const [src, setSrc] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [retryCount, setRetryCount] = useState(0);

    const ext = getExtension(file.name);
    const isPdf = COMMON_EXTENSION_SETS.PDFS.has(ext);
    const isImage = COMMON_EXTENSION_SETS.IMAGES.has(ext);

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                onClose();
                return;
            }
            // PDF navigation keeps its own arrow-key handling.
            if (isPdf) return;
            if (e.key === 'ArrowLeft' && onPrev) {
                e.preventDefault();
                e.stopPropagation();
                onPrev();
            } else if (e.key === 'ArrowRight' && onNext) {
                e.preventDefault();
                e.stopPropagation();
                onNext();
            }
        };
        window.addEventListener('keydown', handleKeyDown, true);
        return () => window.removeEventListener('keydown', handleKeyDown, true);
    }, [onClose, onPrev, onNext, isPdf]);

    const loadPreview = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const path = await api.getPreview(file.id, activeFolderId);
            if (path) {
                setSrc(path);
            } else {
                setError('Preview not available for this file.');
            }
        } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
        } finally {
            setLoading(false);
        }
    }, [file.id, activeFolderId]);

    useEffect(() => {
        loadPreview();
    }, [loadPreview, retryCount]);

    if (isPdf && !loading && !error && src) {
        return (
            <Suspense
                fallback={
                    <div className="fixed inset-0 bg-[#141416] flex items-center justify-center z-[150]">
                        <div className="flex flex-col items-center gap-3 text-white">
                            <div className="w-8 h-8 border-2 border-telegram-primary border-t-transparent rounded-full animate-spin" />
                            <p className="text-xs text-zinc-400">Loading PDF viewer…</p>
                        </div>
                    </div>
                }
            >
                <PdfViewer url={src} fileName={file.name} onClose={onClose} />
            </Suspense>
        );
    }

    return (
        <div
            role="dialog"
            aria-modal="true"
            aria-label={`Preview: ${file.name}`}
            className="fixed inset-0 z-[150] bg-black/90 flex flex-col backdrop-blur-sm"
            onClick={onClose}
        >
            {/* Header Bar */}
            <div
                className="h-12 px-4 border-b border-white/10 bg-[#1B1B1E]/95 flex items-center justify-between gap-3 shrink-0"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="min-w-0 flex items-center gap-2.5">
                    <span className="text-sm font-medium text-white truncate" title={file.name}>
                        {file.name}
                    </span>
                    <span className="text-[11px] font-mono text-zinc-400 shrink-0">
                        {file.sizeStr}
                    </span>
                    {position && (
                        <span className="text-[11px] font-mono text-zinc-500 shrink-0">
                            {position.index + 1} / {position.total}
                        </span>
                    )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                    {!isPdf && onPrev && (
                        <button
                            type="button"
                            onClick={onPrev}
                            aria-label="Previous file"
                            title="Previous file (Left arrow)"
                            className="w-8 h-8 rounded-md text-zinc-300 hover:text-white hover:bg-white/10 flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                        >
                            <ChevronLeft className="w-4 h-4" />
                        </button>
                    )}
                    {!isPdf && onNext && (
                        <button
                            type="button"
                            onClick={onNext}
                            aria-label="Next file"
                            title="Next file (Right arrow)"
                            className="w-8 h-8 rounded-md text-zinc-300 hover:text-white hover:bg-white/10 flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                        >
                            <ChevronRight className="w-4 h-4" />
                        </button>
                    )}
                    {onDownload && (
                        <button
                            type="button"
                            onClick={onDownload}
                            className="h-8 px-2.5 rounded-md bg-white/10 hover:bg-white/20 text-white text-xs font-medium flex items-center gap-1.5 transition-colors"
                        >
                            <Download className="w-3.5 h-3.5" />
                            Download
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close preview"
                        title="Close preview (Esc)"
                        className="w-8 h-8 rounded-md text-zinc-300 hover:text-white hover:bg-white/10 flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>
            </div>

            {/* Viewport */}
            <div className="flex-1 flex items-center justify-center p-4 overflow-hidden" onClick={onClose}>
                <div onClick={(e) => e.stopPropagation()} className="max-w-full max-h-full flex items-center justify-center">
                    {loading && (
                        <div className="flex flex-col items-center gap-3 text-white">
                            <div className="w-8 h-8 border-2 border-telegram-primary border-t-transparent rounded-full animate-spin" />
                            <p className="text-sm font-medium">Loading preview…</p>
                            <p className="text-xs text-zinc-400">Fetching from Telegram cache</p>
                        </div>
                    )}

                    {!loading && error && (
                        <div className="bg-[#1B1B1E] border border-white/10 rounded-xl p-6 max-w-sm text-center space-y-3">
                            <div className="w-10 h-10 rounded-lg bg-red-500/15 text-red-400 flex items-center justify-center mx-auto">
                                <AlertCircle className="w-5 h-5" />
                            </div>
                            <div>
                                <h3 className="text-sm font-semibold text-white">Preview failed</h3>
                                <p className="text-xs text-zinc-400 mt-1 break-words">{error}</p>
                            </div>
                            <div className="flex items-center justify-center gap-2 pt-1">
                                <button
                                    type="button"
                                    onClick={() => setRetryCount((c) => c + 1)}
                                    className="btn-primary h-8 px-3 rounded-md text-xs font-medium inline-flex items-center gap-1.5"
                                >
                                    <RefreshCw className="w-3.5 h-3.5" />
                                    Retry
                                </button>
                                {onDownload && (
                                    <button
                                        type="button"
                                        onClick={onDownload}
                                        className="h-8 px-3 rounded-md bg-white/10 hover:bg-white/20 text-white text-xs font-medium inline-flex items-center gap-1.5"
                                    >
                                        <Download className="w-3.5 h-3.5" />
                                        Download
                                    </button>
                                )}
                            </div>
                        </div>
                    )}

                    {!loading && !error && src && (
                        isImage ? (
                            <img
                                src={src.startsWith('data:') ? src : `${src}?t=${Date.now()}`}
                                className="max-w-[92vw] max-h-[82vh] object-contain rounded-lg shadow-2xl"
                                alt={file.name}
                            />
                        ) : (
                            <div className="bg-[#1B1B1E] border border-white/10 p-7 rounded-xl text-center space-y-3 max-w-sm">
                                <File className="w-12 h-12 text-telegram-primary mx-auto" />
                                <div>
                                    <h3 className="text-sm font-semibold text-white break-words">{file.name}</h3>
                                    <p className="text-xs text-zinc-400 mt-1">
                                        In-app preview is not supported for .{ext || 'unknown'} files.
                                    </p>
                                </div>
                                {onDownload && (
                                    <button
                                        type="button"
                                        onClick={onDownload}
                                        className="btn-primary h-8 px-4 rounded-md text-xs font-medium inline-flex items-center gap-1.5"
                                    >
                                        <Download className="w-3.5 h-3.5" />
                                        Download File
                                    </button>
                                )}
                            </div>
                        )
                    )}
                </div>
            </div>
        </div>
    );
}
