'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Readable, Transform, Writable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const Chunker = require('../index.js');
const { collect } = require('./helpers/collect.js');

test('returns a stream.Transform', () => {
    assert.ok(Chunker(4) instanceof Transform);
});

test('rejects invalid chunk sizes', () => {
    for (const size of [0, -1, 2.5, NaN, Infinity, '16', undefined, null]) {
        assert.throws(() => Chunker(size), RangeError, `chunkSize ${String(size)}`);
    }
});

test('works with stream.pipeline', async () => {
    const chunks = [];
    await pipeline(
        Readable.from([Buffer.from('abc'), Buffer.from('defg')]),
        Chunker(2, { flush: true }),
        new Writable({
            write(chunk, _encoding, callback) {
                chunks.push(chunk.toString());
                callback();
            }
        })
    );
    assert.deepEqual(chunks, ['ab', 'cd', 'ef', 'g']);
});

test('accepts Uint8Array input', async () => {
    const chunker = Chunker(2);
    const result = collect(chunker);
    chunker.end(new Uint8Array([1, 2, 3, 4]));
    const chunks = await result;
    assert.deepEqual(chunks.map((c) => [...c]), [[1, 2], [3, 4]]);
});

test('multi-byte characters survive string encoding', async () => {
    const input = 'ærø åbø ✓ 🎉';
    const chunker = Chunker(3, { flush: true, encoding: 'utf8' });
    const result = collect(chunker);
    // write one byte at a time so characters are split across writes
    for (const byte of Buffer.from(input)) {
        chunker.write(Buffer.of(byte));
    }
    chunker.end();
    const chunks = await result;
    assert.equal(chunks.join(''), input);
});
