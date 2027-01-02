import { useEffect } from 'react';
import { X, Keyboard } from 'lucide-react';

interface ShortcutHelpProps {
    onClose: () => void;
}

const GROUPS: { title: string; items: { keys: string[]; label: string }[] }[] = [
    {
        title: 'Selection',
        items: [
            { keys: ['Ctrl', 'A'], label: 'Select every file in the current view' },
            { keys: ['Shift', 'Click'], label: 'Select a range of files' },
            { keys: ['Ctrl', 'Click'], label: 'Add or remove a single file' },
            { keys: ['Click'], label: 'Select one file; click empty space to clear' },
        ],
    },
    {
        title: 'Navigation',
        items: [
            { keys: ['↑', '↓', '←', '→'], label: 'Move the selection through the gallery' },
            { keys: ['Enter'], label: 'Open the selected file' },
            { keys: ['Space'], label: 'Preview the selected file' },
            { keys: ['Esc'], label: 'Close a dialog, preview, or clear the selection' },
        ],
    },
    {
        title: 'Actions',
        items: [
            { keys: ['Ctrl', 'F'], label: 'Focus search' },
            { keys: ['Delete'], label: 'Delete the selected files after confirmation' },
            { keys: ['?'], label: 'Show or hide this list' },
        ],
    },
];

export function ShortcutHelp({ onClose }: ShortcutHelpProps) {
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape' || (e.key === '?' && !e.ctrlKey && !e.metaKey)) {
                e.preventDefault();
                e.stopPropagation();
                onClose();
            }
        };
        window.addEventListener('keydown', handleKeyDown, true);
        return () => window.removeEventListener('keydown', handleKeyDown, true);
    }, [onClose]);

    return (
        <div
            className="fixed inset-0 z-[150] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={onClose}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="shortcuts-title"
                className="w-full max-w-lg bg-telegram-surface border border-telegram-border rounded-xl shadow-2xl overflow-hidden"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="h-12 px-4 border-b border-telegram-border flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                        <Keyboard className="w-4 h-4 text-telegram-primary" />
                        <h2 id="shortcuts-title" className="text-[14px] font-semibold text-telegram-text">
                            Keyboard shortcuts
                        </h2>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close keyboard shortcuts"
                        className="w-7 h-7 flex items-center justify-center rounded-md text-telegram-subtext hover:text-telegram-text hover:bg-telegram-hover transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-telegram-focus"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                <div className="p-4 space-y-4 max-h-[70vh] overflow-y-auto">
                    {GROUPS.map((group) => (
                        <section key={group.title} className="space-y-1.5">
                            <h3 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-telegram-muted">
                                {group.title}
                            </h3>
                            <ul className="space-y-1">
                                {group.items.map((item) => (
                                    <li
                                        key={item.label}
                                        className="flex items-center justify-between gap-3 py-1.5 border-b border-telegram-border/60 last:border-b-0"
                                    >
                                        <span className="text-xs text-telegram-subtext leading-snug">{item.label}</span>
                                        <span className="flex items-center gap-1 shrink-0">
                                            {item.keys.map((key) => (
                                                <kbd
                                                    key={key}
                                                    className="px-1.5 py-0.5 rounded bg-telegram-elevated border border-telegram-border font-mono text-[10px] text-telegram-text"
                                                >
                                                    {key}
                                                </kbd>
                                            ))}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    ))}
                    <p className="text-[11px] text-telegram-muted leading-relaxed">
                        Shortcuts stay inactive while a dialog is open or while typing in a text field.
                    </p>
                </div>
            </div>
        </div>
    );
}
