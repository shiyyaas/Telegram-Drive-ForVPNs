const MAX_CACHE_ENTRIES = 128;
const MAX_CACHE_BYTES = 32 * 1024 * 1024;
const MAX_CONCURRENT_FETCHES = 4;

type Dimensions = { width: number; height: number; aspectRatio: number };
type Subscriber = (value: string | null, error?: unknown) => void;
type Task = {
    key: string;
    messageId: number;
    folderId: number | null;
    controller: AbortController;
    subscribers: Set<Subscriber>;
    started: boolean;
    generation: number;
};

export function createThumbnailCache(load: (id: number, folder: number | null, signal: AbortSignal) => Promise<string>) {
    const thumbnails = new Map<string, string>();
    const dimensions = new Map<string, Dimensions>();
    const tasks = new Map<string, Task>();
    const queue: Task[] = [];
    let active = 0;
    let bytes = 0;
    let generation = 0;
    const keyOf = (id: number, folder: number | null) => `${folder ?? 'home'}:${id}`;

    function evict() {
        while (thumbnails.size > MAX_CACHE_ENTRIES || bytes > MAX_CACHE_BYTES) {
            const first = thumbnails.keys().next().value;
            if (first === undefined) break;
            bytes -= thumbnails.get(first)!.length * 2;
            thumbnails.delete(first);
        }
    }

    function pump() {
        while (active < MAX_CONCURRENT_FETCHES && queue.length) {
            const task = queue.shift()!;
            if (task.controller.signal.aborted || task.generation !== generation) continue;
            task.started = true;
            active++;
            Promise.resolve().then(() => load(task.messageId, task.folderId, task.controller.signal))
                .then(value => {
                    if (task.generation !== generation || task.controller.signal.aborted) return;
                    if (value) {
                        bytes -= (thumbnails.get(task.key)?.length ?? 0) * 2;
                        thumbnails.delete(task.key);
                        thumbnails.set(task.key, value);
                        bytes += value.length * 2;
                        evict();
                    }
                    for (const settle of task.subscribers) settle(value || null);
                }, error => {
                    if (task.generation === generation && !task.controller.signal.aborted) {
                        for (const settle of task.subscribers) settle(null, error);
                    }
                })
                .finally(() => {
                    active--;
                    if (tasks.get(task.key) === task) tasks.delete(task.key);
                    task.subscribers.clear();
                    pump();
                });
        }
    }

    return {
        getCached(id: number, folder: number | null): string | null {
            const key = keyOf(id, folder);
            const value = thumbnails.get(key);
            if (value === undefined) return null;
            thumbnails.delete(key);
            thumbnails.set(key, value);
            return value;
        },
        getDimensions(id: number, folder: number | null): Dimensions | null {
            return dimensions.get(keyOf(id, folder)) ?? null;
        },
        setDimensions(id: number, folder: number | null, width: number, height: number) {
            if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return;
            const key = keyOf(id, folder);
            dimensions.delete(key);
            dimensions.set(key, { width, height, aspectRatio: width / height });
            while (dimensions.size > MAX_CACHE_ENTRIES) {
                const oldest = dimensions.keys().next().value;
                if (oldest === undefined) break;
                dimensions.delete(oldest);
            }
        },
        fetch(id: number, folder: number | null, signal?: AbortSignal): Promise<string | null> {
            if (signal?.aborted) return Promise.resolve(null);
            const cached = this.getCached(id, folder);
            if (cached !== null) return Promise.resolve(cached);
            const key = keyOf(id, folder);
            let task = tasks.get(key);
            if (!task || task.controller.signal.aborted) {
                task = { key, messageId: id, folderId: folder, generation, controller: new AbortController(), subscribers: new Set(), started: false };
                tasks.set(key, task);
                queue.push(task);
            }
            const current = task;
            const promise = new Promise<string | null>((resolve, reject) => {
                const settle: Subscriber = (value, error) => {
                    signal?.removeEventListener('abort', abort);
                    current.subscribers.delete(settle);
                    if (error !== undefined) reject(error);
                    else resolve(value);
                };
                const abort = () => {
                    settle(null);
                    if (current.subscribers.size === 0) {
                        current.controller.abort();
                        if (tasks.get(key) === current) tasks.delete(key);
                        if (!current.started) {
                            const index = queue.indexOf(current);
                            if (index >= 0) queue.splice(index, 1);
                        }
                    }
                };
                current.subscribers.add(settle);
                signal?.addEventListener('abort', abort, { once: true });
            });
            pump();
            return promise;
        },
        clear() {
            generation++;
            for (const task of tasks.values()) {
                task.controller.abort();
                for (const settle of task.subscribers) settle(null);
            }
            tasks.clear();
            queue.length = 0;
            thumbnails.clear();
            dimensions.clear();
            bytes = 0;
        },
    };
}
