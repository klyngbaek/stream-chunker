// Smoke test of the built package (dist/), loaded by its package name the way
// users load it. Run with `npm run test:package`, which builds first.
// Plain JavaScript on purpose: it checks the published files, not src/.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { createRequire } from 'node:module';
import chunker, { createChunker } from 'stream-chunker';

const require = createRequire(import.meta.url);

function chunksOf(stream, input) {
    const chunks = [];
    stream.on('data', (chunk) => chunks.push(chunk.toString()));
    stream.end(Buffer.from(input));
    return chunks;
}

test('import: default and named exports are the chunker', () => {
    assert.equal(typeof chunker, 'function');
    assert.equal(chunker, createChunker);
    assert.deepEqual(chunksOf(chunker(2), 'abcd'), ['ab', 'cd']);
});

test('require: returns the chunker function itself', () => {
    const required = require('stream-chunker');
    assert.equal(required, createChunker);
    assert.deepEqual(chunksOf(required(2), 'abcd'), ['ab', 'cd']);
});

test('package.json is importable through the exports map', () => {
    assert.equal(require('stream-chunker/package.json').name, 'stream-chunker');
});

test('files outside the exports map are not importable', () => {
    assert.throws(() => require('stream-chunker/src/index.ts'), {
        code: 'ERR_PACKAGE_PATH_NOT_EXPORTED',
    });
});
