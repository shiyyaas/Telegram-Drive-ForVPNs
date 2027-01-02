import test from 'node:test';
import assert from 'node:assert/strict';
import { createThumbnailCache } from '../src/services/thumbnailStore.ts';
import { getFileKey, isVerifiedDriveSource, cancelQueuedTransfers } from '../src/types.ts';

test('file identity and verified source are folder-specific and fail closed', () => {
    const folders = [{ id: 10, name: 'Fixture' }];
    assert.notEqual(getFileKey({ id: 1, folder_id: 10 }), getFileKey({ id: 1, folder_id: 11 }));
    assert.equal(isVerifiedDriveSource({ folder_id: 10 }, folders, null), true);
    assert.equal(isVerifiedDriveSource({ folder_id: 11 }, folders, 10), false);
    assert.equal(isVerifiedDriveSource({}, folders, 10), false);
    assert.equal(isVerifiedDriveSource({ folder_id: null }, folders, 10), true);
});

test('cancel affects queued but never active transfers', () => {
    const items = [{ status: 'pending' }, { status: 'uploading' }, { status: 'downloading' }, { status: 'success' }];
    assert.deepEqual(cancelQueuedTransfers(items).map(i => i.status), ['error', 'uploading', 'downloading', 'success']);
});

test('shared thumbnail survives one subscriber cancellation', async () => {
    let finish!: (v: string) => void;
    let calls = 0;
    const cache = createThumbnailCache(() => { calls++; return new Promise(resolve => { finish = resolve; }); });
    const controller = new AbortController();
    const a = cache.fetch(1, null, controller.signal);
    const b = cache.fetch(1, null);
    await Promise.resolve();
    controller.abort();
    assert.equal(await a, null);
    finish('fixture');
    assert.equal(await b, 'fixture');
    assert.equal(calls, 1);
    assert.equal(cache.getCached(1, null), 'fixture');
});

test('logout settles queued and active subscribers, never restores stale cached data', async () => {
    const finishes: ((v: string) => void)[] = [];
    const cache = createThumbnailCache(() => new Promise(resolve => finishes.push(resolve)));
    const pending = Array.from({ length: 5 }, (_, i) => cache.fetch(i, null));
    await Promise.resolve();
    assert.equal(finishes.length, 4);
    cache.clear();
    assert.deepEqual(await Promise.all(pending), [null, null, null, null, null]);
    finishes.forEach(resolve => resolve('old-account'));
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(cache.getCached(0, null), null);
    assert.equal(finishes.length, 4);
});
