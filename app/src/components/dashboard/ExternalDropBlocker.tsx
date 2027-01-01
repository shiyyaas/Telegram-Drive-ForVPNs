import { useState, useEffect } from 'react';
import { Upload } from 'lucide-react';

export function ExternalDropBlocker({ onUploadClick }: { onUploadClick: () => void }) {
    const [showMessage, setShowMessage] = useState(false);

    useEffect(() => {
        let hideTimeout: ReturnType<typeof setTimeout>;

        const handleDragOver = (e: DragEvent) => {
            if (e.dataTransfer?.types.includes('Files')) {
                e.preventDefault();
                e.stopPropagation();
                setShowMessage(true);
                clearTimeout(hideTimeout);
            }
        };

        const handleDragLeave = (e: DragEvent) => {
            if (
                e.clientX <= 0 || e.clientY <= 0 ||
                e.clientX >= window.innerWidth || e.clientY >= window.innerHeight
            ) {
                hideTimeout = setTimeout(() => setShowMessage(false), 100);
            }
        };

        const handleDrop = (e: DragEvent) => {
            if (e.dataTransfer?.types.includes('Files')) {
                e.preventDefault();
                e.stopPropagation();
                setTimeout(() => setShowMessage(false), 1800);
            }
        };

        document.addEventListener('dragover', handleDragOver, true);
        document.addEventListener('dragleave', handleDragLeave, true);
        document.addEventListener('drop', handleDrop, true);

        return () => {
            document.removeEventListener('dragover', handleDragOver, true);
            document.removeEventListener('dragleave', handleDragLeave, true);
            document.removeEventListener('drop', handleDrop, true);
            clearTimeout(hideTimeout);
        };
    }, []);

    if (!showMessage) return null;

    return (
        <div className="fixed inset-0 z-[130] bg-black/60 backdrop-blur-sm flex items-center justify-center pointer-events-none p-4">
            <div className="bg-telegram-surface border border-telegram-border rounded-xl p-6 max-w-sm w-full shadow-2xl pointer-events-auto text-center space-y-3">
                <div className="w-12 h-12 rounded-xl bg-telegram-primary-soft text-telegram-primary flex items-center justify-center mx-auto">
                    <Upload className="w-6 h-6" />
                </div>
                <div>
                    <h3 className="text-sm font-semibold text-telegram-text">Use the Upload button</h3>
                    <p className="text-xs text-telegram-subtext mt-1 leading-relaxed">
                        External browser drag-and-drop is restricted in this mode. Open the upload picker instead.
                    </p>
                </div>
                <button
                    type="button"
                    onClick={() => {
                        setShowMessage(false);
                        onUploadClick();
                    }}
                    className="btn-primary h-8 px-4 rounded-md text-xs font-medium"
                >
                    Select Files
                </button>
            </div>
        </div>
    );
}
