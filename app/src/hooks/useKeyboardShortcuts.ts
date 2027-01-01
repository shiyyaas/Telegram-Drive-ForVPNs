import { useEffect, useCallback } from 'react';

interface UseKeyboardShortcutsProps {
    onSelectAll: () => void;
    onDelete: () => void;
    onEscape: () => void;
    onSearch: () => void;
    onEnter?: () => void;
    onSpace?: () => void;
    onArrowUp?: () => void;
    onArrowDown?: () => void;
    onArrowLeft?: () => void;
    onArrowRight?: () => void;
    enabled?: boolean;
}

export function useKeyboardShortcuts({
    onSelectAll,
    onDelete,
    onEscape,
    onSearch,
    onEnter,
    onSpace,
    onArrowUp,
    onArrowDown,
    onArrowLeft,
    onArrowRight,
    enabled = true
}: UseKeyboardShortcutsProps) {

    const handleKeyDown = useCallback((e: KeyboardEvent) => {
        if (!enabled) return;

        // Don't trigger shortcuts when typing in inputs
        const target = e.target as HTMLElement;
        if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable) {
            if (e.key === 'Escape') {
                (target as HTMLInputElement).blur();
                onEscape();
            }
            return;
        }

        const isMod = e.metaKey || e.ctrlKey;

        if (isMod && e.key.toLowerCase() === 'a') {
            e.preventDefault();
            onSelectAll();
            return;
        }

        if (isMod && e.key.toLowerCase() === 'f') {
            e.preventDefault();
            onSearch();
            return;
        }

        if (e.key === 'Delete' || e.key === 'Backspace') {
            e.preventDefault();
            onDelete();
            return;
        }

        if (e.key === 'Escape') {
            e.preventDefault();
            onEscape();
            return;
        }

        if (e.key === 'Enter') {
            e.preventDefault();
            onEnter?.();
            return;
        }

        if (e.key === ' ') {
            if (target.tagName === 'BUTTON' || target.tagName === 'A') return;
            e.preventDefault();
            onSpace?.();
            return;
        }

        if (e.key === 'ArrowUp') {
            e.preventDefault();
            onArrowUp?.();
            return;
        }

        if (e.key === 'ArrowDown') {
            e.preventDefault();
            onArrowDown?.();
            return;
        }

        if (e.key === 'ArrowLeft') {
            e.preventDefault();
            onArrowLeft?.();
            return;
        }

        if (e.key === 'ArrowRight') {
            e.preventDefault();
            onArrowRight?.();
            return;
        }
    }, [enabled, onSelectAll, onDelete, onEscape, onSearch, onEnter, onSpace, onArrowUp, onArrowDown, onArrowLeft, onArrowRight]);

    useEffect(() => {
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [handleKeyDown]);
}
