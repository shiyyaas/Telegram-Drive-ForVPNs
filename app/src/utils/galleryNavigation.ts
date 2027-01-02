import { getFileKey, type TelegramFile } from '../types.ts';

/** Wraps an index into `[0, total)` so preview navigation loops at both ends. */
export function stepIndex(index: number, total: number, delta: number): number {
    if (total <= 0) return -1;
    return ((index + delta) % total + total) % total;
}

/**
 * Index of a file inside the ordered gallery list, matched by composite key so
 * two folders holding the same message ID never collide.
 */
export function findFileIndex(files: Pick<TelegramFile, 'id' | 'folder_id'>[], key: string): number {
    return files.findIndex((file) => getFileKey(file) === key);
}

/** Returns the neighbouring file, or null when the list has no other entry. */
export function neighbourFile<T extends Pick<TelegramFile, 'id' | 'folder_id'>>(
    files: T[],
    currentKey: string,
    delta: number,
): T | null {
    if (files.length < 2) return null;
    const index = files.findIndex((file) => getFileKey(file) === currentKey);
    if (index === -1) return null;
    const nextIndex = stepIndex(index, files.length, delta);
    if (nextIndex === index) return null;
    return files[nextIndex] ?? null;
}
