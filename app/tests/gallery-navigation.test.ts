import test from 'node:test';
import assert from 'node:assert/strict';
import { stepIndex, findFileIndex, neighbourFile } from '../src/utils/galleryNavigation.ts';

const gallery = [
    { id: 7, folder_id: 10 },
    { id: 8, folder_id: 10 },
    { id: 9, folder_id: 11 },
];

test('preview navigation wraps at both ends', () => {
    assert.equal(stepIndex(0, 3, 1), 1);
    assert.equal(stepIndex(2, 3, 1), 0);
    assert.equal(stepIndex(0, 3, -1), 2);
    assert.equal(stepIndex(0, 0, 1), -1);
});

test('preview navigation matches composite identity, not message ids', () => {
    const key = '10:8';
    assert.equal(findFileIndex(gallery, key), 1);
    assert.equal(findFileIndex(gallery, '10:9'), -1, 'same id in another folder must not match');
    // 9 exists twice in a mixed list, but only the folder-scoped entry matches
    assert.equal(findFileIndex([...gallery, { id: 9, folder_id: 10 }], '10:9'), 3);
});

test('neighbour lookups never return the current file', () => {
    assert.deepEqual(neighbourFile(gallery, '10:7', 1), gallery[1]);
    assert.deepEqual(neighbourFile(gallery, '10:7', -1), gallery[2]);
    assert.equal(neighbourFile(gallery, '99:1', 1), null, 'unknown key');
    assert.equal(neighbourFile([gallery[0]], '10:7', 1), null, 'single file list');
    assert.equal(neighbourFile([], '10:7', 1), null, 'empty list');
});
