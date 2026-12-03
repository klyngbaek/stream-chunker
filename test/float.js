'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Chunker = require('../index.js');
const { collect } = require('./helpers/collect.js');

// split a buffer into randomly sized pieces to simulate arbitrary writes
function splitRandomly(buffer) {
    const pieces = [];
    for (let i = 0; i < buffer.length;) {
        const size = 1 + Math.floor(Math.random() * 40);
        pieces.push(buffer.subarray(i, i + size));
        i += size;
    }
    return pieces;
}

test('back-to-back floats survive arbitrary write boundaries', async () => {
    const input = Buffer.alloc(16 * 100);
    for (let i = 0; i < 100; i++) {
        input.writeFloatBE(i / 8, i * 16 + 0);
        input.writeFloatBE(-i * 4, i * 16 + 4);
        input.writeFloatBE(i * 2, i * 16 + 8);
        input.writeFloatBE(-i, i * 16 + 12);
    }

    const chunker = Chunker(16);
    const result = collect(chunker);
    for (const piece of splitRandomly(input)) {
        chunker.write(piece);
    }
    chunker.end();

    const chunks = await result;
    assert.equal(chunks.length, 100);
    chunks.forEach((data, k) => {
        assert.equal(data.length, 16, 'chunk size');
        assert.equal(data.readFloatBE(0), k / 8, 'first float');
        assert.equal(data.readFloatBE(4), -k * 4, 'second float');
        assert.equal(data.readFloatBE(8), k * 2, 'third float');
        assert.equal(data.readFloatBE(12), -k, 'fourth float');
    });
});
