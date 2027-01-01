import { motion } from 'framer-motion';
import { UploadCloud } from 'lucide-react';

export function DragDropOverlay() {
    return (
        <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.12 }}
            className="fixed inset-0 z-[130] bg-black/60 backdrop-blur-sm flex items-center justify-center pointer-events-none"
        >
            <div className="bg-telegram-surface border-2 border-dashed border-telegram-primary rounded-xl px-10 py-8 flex flex-col items-center gap-3 shadow-2xl">
                <div className="w-12 h-12 rounded-xl bg-telegram-primary-soft text-telegram-primary flex items-center justify-center">
                    <UploadCloud className="w-6 h-6" />
                </div>
                <div className="text-center">
                    <h3 className="text-sm font-semibold text-telegram-text">Drop files to upload</h3>
                    <p className="text-xs text-telegram-subtext mt-0.5">Added to the active folder</p>
                </div>
            </div>
        </motion.div>
    );
}
