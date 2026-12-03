'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Chunker = require('../index.js');
const { collect } = require('./helpers/collect.js');

function write(stream, data) {
    return new Promise((resolve) => stream.write(data, resolve));
}

test('whole chunks are views of the written buffer (zero-copy)', async () => {
    const input = Buffer.from('abcdefgh');
    const chunker = Chunker(4);
    const result = collect(chunker);
    chunker.end(input);
    const chunks = await result;
    assert.equal(chunks.length, 2);
    for (const chunk of chunks) {
        assert.equal(chunk.buffer, input.buffer, 'shares memory with input');
    }
});

test('leftover bytes are copied, so the caller may reuse its buffer', async () => {
    const chunker = Chunker(4, { flush: true });
    // collect() consumes immediately, so only the chunker's own leftover
    // copy is tested
    const result = collect(chunker);
    const reused = Buffer.alloc(3);
    for (const text of ['abc', 'def', 'ghi']) {
        reused.write(text);
        await write(chunker, reused);
    }
    chunker.end();
    const chunks = await result;
    assert.deepEqual(chunks.map(String), ['abcd', 'efgh', 'i']);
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
