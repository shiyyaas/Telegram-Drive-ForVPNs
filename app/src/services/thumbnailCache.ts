import { api } from '../services/api';

const MAX_CACHE_ENTRIES = 500;
const MAX_CONCURRENT_FETCHES = 4;

interface ImageDimensions {
    width: number;
    height: number;
    aspectRatio: number;
}

const thumbnailStore = new Map<string, string>();
const dimensionStore = new Map<string, ImageDimensions>();
const inFlightRequests = new Map<string, Promise<string | null>>();

interface QueueTask {
    key: string;
    messageId: number;
    folderId: number | null;
    resolve: (value: string | null) => void;
    reject: (reason?: unknown) => void;
    signal?: AbortSignal;
}

const fetchQueue: QueueTask[] = [];
let activeFetches = 0;

function makeKey(messageId: number, folderId: number | null): string {
    return `${folderId ?? 'home'}:${messageId}`;
}

function evictIfNeeded() {
    while (thumbnailStore.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = thumbnailStore.keys().next().value;
        if (oldestKey === undefined) break;
        thumbnailStore.delete(oldestKey);
    }
}

function processQueue() {
    while (activeFetches < MAX_CONCURRENT_FETCHES && fetchQueue.length > 0) {
        const task = fetchQueue.shift();
        if (!task) break;

        if (task.signal?.aborted) {
            inFlightRequests.delete(task.key);
            task.resolve(null);
            continue;
        }

        activeFetches++;
        api.getThumbnail(task.messageId, task.folderId)
            .then((result) => {
                if (result) {
                    evictIfNeeded();
                    thumbnailStore.set(task.key, result);
                }
                task.resolve(result || null);
            })
            .catch((err) => {
                task.reject(err);
            })
            .finally(() => {
                activeFetches--;
                inFlightRequests.delete(task.key);
                processQueue();
            });
    }
}

export const thumbnailCache = {
    getCached(messageId: number, folderId: number | null): string | null {
        const key = makeKey(messageId, folderId);
        const val = thumbnailStore.get(key);
        if (val !== undefined) {
            // Refresh LRU position
            thumbnailStore.delete(key);
            thumbnailStore.set(key, val);
            return val;
        }
        return null;
    },

    getDimensions(messageId: number, folderId: number | null): ImageDimensions | null {
        return dimensionStore.get(makeKey(messageId, folderId)) ?? null;
    },

    setDimensions(messageId: number, folderId: number | null, width: number, height: number) {
        if (width <= 0 || height <= 0) return;
        const key = makeKey(messageId, folderId);
        dimensionStore.set(key, {
            width,
            height,
            aspectRatio: width / height,
        });
    },

    fetch(messageId: number, folderId: number | null, signal?: AbortSignal): Promise<string | null> {
        const key = makeKey(messageId, folderId);
        const cached = this.getCached(messageId, folderId);
        if (cached !== null) {
            return Promise.resolve(cached);
        }

        const existing = inFlightRequests.get(key);
        if (existing) {
            return existing;
        }

        const promise = new Promise<string | null>((resolve, reject) => {
            if (signal?.aborted) {
                resolve(null);
                return;
            }
            fetchQueue.push({ key, messageId, folderId, resolve, reject, signal });
            processQueue();
        });

        inFlightRequests.set(key, promise);
        return promise;
    },

    clear() {
        thumbnailStore.clear();
        dimensionStore.clear();
        fetchQueue.length = 0;
        inFlightRequests.clear();
    },
};
