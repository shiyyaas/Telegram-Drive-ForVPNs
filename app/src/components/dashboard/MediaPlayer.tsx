import { useState, useEffect } from 'react';
import { X, Loader2, Music, AlertCircle, ChevronLeft, ChevronRight } from 'lucide-react';
import { api } from '../../services/api';
import { TelegramFile } from '../../types';
import { COMMON_EXTENSION_SETS } from '../../utils/fileExtensions';

interface MediaPlayerProps {
    file: TelegramFile;
    onClose: () => void;
    activeFolderId: number | null;
    onPrev?: () => void;
    onNext?: () => void;
    position?: { index: number; total: number } | null;
}

export function MediaPlayer({ file, onClose, activeFolderId, onPrev, onNext, position }: MediaPlayerProps) {
    const folderIdParam = activeFolderId !== null ? activeFolderId.toString() : 'home';
    const [streamPort, setStreamPort] = useState<number>(14201);
    const [isBuffering, setIsBuffering] = useState(true);
    const [streamError, setStreamError] = useState(false);

    useEffect(() => {
        api.getStreamPort()
            .then(setStreamPort)
            .catch(() => { /* keep default */ });
    }, []);

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                onClose();
                return;
            }
            // Native media controls own the arrow keys while they are focused.
            const tag = (e.target as HTMLElement | null)?.tagName;
            if (tag === 'VIDEO' || tag === 'AUDIO' || tag === 'INPUT') return;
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
    }, [onClose, onPrev, onNext]);

    const streamUrl = `http://localhost:${streamPort}/stream/${folderIdParam}/${file.id}`;
    const ext = file.name.toLowerCase().split('.').pop() || '';
    const isVideo = COMMON_EXTENSION_SETS.VIDEOS.has(ext);
    const isAudio = COMMON_EXTENSION_SETS.AUDIO.has(ext);

    return (
        <div
            role="dialog"
            aria-modal="true"
            aria-label={`Playing: ${file.name}`}
            className="fixed inset-0 z-[200] bg-black/92 flex flex-col backdrop-blur-sm"
            onClick={onClose}
        >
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
                    {onPrev && (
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
                    {onNext && (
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
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close player"
                        title="Close player (Esc)"
                        className="w-8 h-8 rounded-md text-zinc-300 hover:text-white hover:bg-white/10 flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>
            </div>

            <div className="flex-1 flex items-center justify-center p-4" onClick={onClose}>
                <div
                    className="w-full max-w-5xl aspect-video bg-[#0c0c0e] border border-white/10 rounded-xl overflow-hidden shadow-2xl flex items-center justify-center relative"
                    onClick={(e) => e.stopPropagation()}
                >
                    {streamError ? (
                        <div className="text-center space-y-2 p-6">
                            <AlertCircle className="w-8 h-8 text-red-400 mx-auto" />
                            <p className="text-sm font-medium text-white">Unable to stream media</p>
                            <p className="text-xs text-zinc-400">
                                Check that the local streaming server is reachable on port {streamPort}.
                            </p>
                        </div>
                    ) : isVideo ? (
                        <>
                            {isBuffering && (
                                <div className="absolute inset-0 flex items-center justify-center z-10 bg-black/50 pointer-events-none">
                                    <div className="flex flex-col items-center gap-2">
                                        <Loader2 className="w-8 h-8 text-telegram-primary animate-spin" />
                                        <span className="text-xs text-zinc-300">Buffering stream…</span>
                                    </div>
                                </div>
                            )}
                            <video
                                src={streamUrl}
                                controls
                                autoPlay
                                preload="metadata"
                                className="w-full h-full object-contain"
                                onWaiting={() => setIsBuffering(true)}
                                onPlaying={() => setIsBuffering(false)}
                                onCanPlay={() => setIsBuffering(false)}
                                onError={() => {
                                    setIsBuffering(false);
                                    setStreamError(true);
                                }}
                            />
                        </>
                    ) : isAudio ? (
                        <div className="w-full h-full flex flex-col items-center justify-center gap-6 p-6 bg-[#18181b]">
                            <div className="w-20 h-20 rounded-2xl bg-telegram-primary/15 text-telegram-primary flex items-center justify-center">
                                <Music className="w-10 h-10" />
                            </div>
                            <div className="text-center">
                                <div className="text-sm font-medium text-white">{file.name}</div>
                                <div className="text-xs text-zinc-400 mt-0.5">Audio stream</div>
                            </div>
                            <audio
                                src={streamUrl}
                                controls
                                autoPlay
                                preload="metadata"
                                className="w-full max-w-md"
                                onError={() => setStreamError(true)}
                            />
                        </div>
                    ) : (
                        <div className="text-sm text-zinc-300">Unsupported media format</div>
                    )}
                </div>
            </div>
        </div>
    );
}
