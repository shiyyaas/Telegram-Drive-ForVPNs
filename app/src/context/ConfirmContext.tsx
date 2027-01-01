import { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';

interface ConfirmOptions {
    title: string;
    message: string;
    confirmText?: string;
    cancelText?: string;
    variant?: 'danger' | 'info';
}

interface ConfirmContextType {
    confirm: (options: ConfirmOptions) => Promise<boolean>;
}

const ConfirmContext = createContext<ConfirmContextType | undefined>(undefined);

export function ConfirmProvider({ children }: { children: ReactNode }) {
    const [isOpen, setIsOpen] = useState(false);
    const [options, setOptions] = useState<ConfirmOptions>({ title: '', message: '' });
    const [resolveRef, setResolveRef] = useState<((value: boolean) => void) | null>(null);

    const confirm = (opts: ConfirmOptions) => {
        setOptions(opts);
        setIsOpen(true);
        return new Promise<boolean>((resolve) => {
            setResolveRef(() => resolve);
        });
    };

    const handleConfirm = useCallback(() => {
        setIsOpen(false);
        if (resolveRef) resolveRef(true);
    }, [resolveRef]);

    const handleCancel = useCallback(() => {
        setIsOpen(false);
        if (resolveRef) resolveRef(false);
    }, [resolveRef]);

    useEffect(() => {
        if (!isOpen) return;
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                handleCancel();
            }
        };
        window.addEventListener('keydown', handleKeyDown, true);
        return () => window.removeEventListener('keydown', handleKeyDown, true);
    }, [isOpen, handleCancel]);

    const isDanger = options.variant === 'danger';

    return (
        <ConfirmContext.Provider value={{ confirm }}>
            {children}
            {isOpen && (
                <div
                    className="fixed inset-0 z-[220] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
                    onClick={handleCancel}
                >
                    <div
                        role="alertdialog"
                        aria-modal="true"
                        aria-labelledby="confirm-dialog-title"
                        aria-describedby="confirm-dialog-message"
                        className="bg-telegram-surface border border-telegram-border rounded-xl p-5 w-full max-w-sm shadow-2xl"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-start gap-3 mb-4">
                            {isDanger && (
                                <div className="w-9 h-9 rounded-lg bg-telegram-danger/10 text-telegram-danger flex items-center justify-center shrink-0">
                                    <AlertTriangle className="w-4 h-4" />
                                </div>
                            )}
                            <div className="min-w-0">
                                <h3 id="confirm-dialog-title" className="text-sm font-semibold text-telegram-text">
                                    {options.title}
                                </h3>
                                <p id="confirm-dialog-message" className="text-xs text-telegram-subtext mt-1 whitespace-pre-line leading-relaxed">
                                    {options.message}
                                </p>
                            </div>
                        </div>
                        <div className="flex justify-end gap-2">
                            <button
                                type="button"
                                autoFocus={isDanger}
                                onClick={handleCancel}
                                className="h-8 px-3.5 rounded-md text-xs font-medium bg-telegram-elevated hover:bg-telegram-hover border border-telegram-border text-telegram-text transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-telegram-focus"
                            >
                                {options.cancelText || 'Cancel'}
                            </button>
                            <button
                                type="button"
                                autoFocus={!isDanger}
                                onClick={handleConfirm}
                                className={`h-8 px-3.5 rounded-md text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 ${
                                    isDanger
                                        ? 'bg-telegram-danger hover:bg-telegram-danger/90 text-white focus-visible:ring-telegram-danger'
                                        : 'btn-primary focus-visible:ring-telegram-focus'
                                }`}
                            >
                                {options.confirmText || 'Confirm'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </ConfirmContext.Provider>
    );
}

export const useConfirm = () => {
    const context = useContext(ConfirmContext);
    if (!context) throw new Error('useConfirm must be used within a ConfirmProvider');
    return context;
};
