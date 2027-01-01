import { motion, AnimatePresence } from 'framer-motion';
import { Download, X, RefreshCw } from 'lucide-react';

interface UpdateBannerProps {
    available: boolean;
    version: string | null;
    downloading: boolean;
    progress: number;
    onUpdate: () => void;
    onDismiss: () => void;
}

export function UpdateBanner({
    available,
    version,
    downloading,
    progress,
    onUpdate,
    onDismiss,
}: UpdateBannerProps) {
    return (
        <AnimatePresence>
            {available && (
                <motion.div
                    initial={{ opacity: 0, y: -36 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -36 }}
                    className="fixed top-0 left-0 right-0 z-[160] h-9 px-4 bg-telegram-primary-btn text-white flex items-center justify-center gap-3 text-xs shadow-md"
                >
                    <span className="font-medium">
                        {downloading
                            ? `Downloading update… ${progress}%`
                            : `Update ${version} is available`}
                    </span>

                    {downloading ? (
                        <div className="flex items-center gap-2">
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            <div className="w-24 h-1.5 bg-white/30 rounded-full overflow-hidden">
                                <div className="h-full bg-white rounded-full" style={{ width: `${progress}%` }} />
                            </div>
                        </div>
                    ) : (
                        <>
                            <button
                                type="button"
                                onClick={onUpdate}
                                className="h-6 px-2.5 rounded bg-white text-telegram-primary-btn font-semibold text-[11px] flex items-center gap-1 hover:bg-zinc-100 transition-colors"
                            >
                                <Download className="w-3 h-3" />
                                Install
                            </button>
                            <button
                                type="button"
                                onClick={onDismiss}
                                aria-label="Dismiss update banner"
                                className="w-6 h-6 rounded hover:bg-white/15 flex items-center justify-center transition-colors"
                            >
                                <X className="w-3.5 h-3.5" />
                            </button>
                        </>
                    )}
                </motion.div>
            )}
        </AnimatePresence>
    );
}
