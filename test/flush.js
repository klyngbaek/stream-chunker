'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Chunker = require('../index.js');
const { collect } = require('./helpers/collect.js');

// write each item to a new chunker, end it, and collect every emitted chunk
function run(chunkSize, opts, writes) {
    const chunker = Chunker(chunkSize, opts);
    const result = collect(chunker);
    for (const data of writes) {
        chunker.write(data);
    }
    chunker.end();
    return result;
}

test('without flush, incomplete trailing data is dropped', async () => {
    const chunks = await run(4, { encoding: 'utf8' }, ['12', '34', '56']);
    assert.deepEqual(chunks, ['1234']);
});

test('with flush, incomplete trailing data is emitted', async () => {
    const chunks = await run(4, { flush: true, encoding: 'utf8' }, ['12', '34', '56']);
    assert.deepEqual(chunks, ['1234', '56']);
});

test('with flush, aligned input emits no extra chunk', async () => {
    const chunks = await run(4, { flush: true }, ['12', '34']);
    assert.deepEqual(chunks.map(String), ['1234']);
});

test('align zero-pads the final chunk', async () => {
    const chunks = await run(4, { flush: true, align: true, encoding: 'utf8' }, ['12', '34', '5']);
    assert.deepEqual(chunks, ['1234', '5\0\0\0']);
});

test('align does not add a padding chunk when input is already aligned', async () => {
    const chunks = await run(4, { flush: true, align: true, encoding: 'utf8' }, ['12', '34']);
    assert.deepEqual(chunks, ['1234']);
});

test('align implies flush', async () => {
    const chunks = await run(4, { align: true, encoding: 'utf8' }, ['12345']);
    assert.deepEqual(chunks, ['1234', '5\0\0\0']);
});
