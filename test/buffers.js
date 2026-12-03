'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Chunker = require('../index.js');
const { collect } = require('./helpers/collect.js');

function write(stream, data) {
    return new Promise((resolve) => stream.write(data, resolve));
}

test('the caller may reuse its buffer after the write callback', async () => {
    const chunker = Chunker(4, { flush: true });
    const result = collect(chunker);
    // collect() keeps every chunk, so a chunk that shares memory with the
    // reused buffer would change on the next write
    const reused = Buffer.alloc(6);
    for (const text of ['abcdef', 'ghijkl', 'mnopqr']) {
        reused.write(text);
        await write(chunker, reused);
    }
    chunker.end();
    const chunks = await result;
    // a whole chunk from one write, a chunk spanning two writes, and the
    // flushed leftover
    assert.deepEqual(chunks.map(String), [
        'abcd',
        'efgh',
        'ijkl',
        'mnop',
        'qr',
    ]);
    for (const chunk of chunks) {
        assert.notEqual(chunk.buffer, reused.buffer);
    }
});

test('many small writes into a large chunk are reassembled correctly', async () => {
    const chunkSize = 1 << 20;
    const input = Buffer.alloc(2 * chunkSize + 123);
    for (let i = 0; i < input.length; i++) {
        input[i] = i % 251;
    }
    const chunker = Chunker(chunkSize, { flush: true });
    const result = collect(chunker);
    for (let i = 0; i < input.length; i += 100) {
        await write(chunker, input.subarray(i, i + 100));
    }
    chunker.end();
    const chunks = await result;
    assert.deepEqual(chunks.map((c) => c.length), [chunkSize, chunkSize, 123]);
    assert.ok(Buffer.concat(chunks).equals(input));
});
