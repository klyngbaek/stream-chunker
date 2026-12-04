import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable, Transform, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import chunker, { createChunker } from '../src/index.ts';
import { collect } from './helpers/collect.ts';

test('default and named exports are the same function', () => {
    assert.equal(chunker, createChunker);
});

test('returns a stream.Transform', () => {
    assert.ok(createChunker(4) instanceof Transform);
});

test('rejects invalid chunk sizes', () => {
    // JavaScript callers can pass anything, so check the runtime validation
    const sizes = [
        0,
        -1,
        2.5,
        NaN,
        Infinity,
        '16',
        undefined,
        null,
    ] as unknown as number[];
    for (const size of sizes) {
        assert.throws(
            () => createChunker(size),
            RangeError,
            `chunkSize ${String(size)}`,
        );
    }
});

test('types reject invalid arguments', () => {
    // Never called: these lines only need to fail type checking
    // (`npm run typecheck`), which fails if any error disappears.
    const typeChecks = (): void => {
        // @ts-expect-error chunkSize must be a number
        createChunker('16');
        // @ts-expect-error unknown encoding
        createChunker(4, { encoding: 'nope' });
        // @ts-expect-error objectMode is not an option
        createChunker(4, { objectMode: true });
    };
    assert.equal(typeof typeChecks, 'function');
});

test('works with stream.pipeline', async () => {
    const chunks: string[] = [];
    await pipeline(
        Readable.from([Buffer.from('abc'), Buffer.from('defg')]),
        createChunker(2, { flush: true }),
        new Writable({
            write(chunk: Buffer, _encoding, callback) {
                chunks.push(chunk.toString());
                callback();
            },
        }),
    );
    assert.deepEqual(chunks, ['ab', 'cd', 'ef', 'g']);
});

test('accepts Uint8Array input', async () => {
    const stream = createChunker(2);
    const result = collect(stream);
    stream.end(new Uint8Array([1, 2, 3, 4]));
    const chunks = await result;
    assert.deepEqual(
        chunks.map((c) => [...c]),
        [
            [1, 2],
            [3, 4],
        ],
    );
});

test('chunks TypedArrays and DataViews by their raw bytes', async () => {
    // a plain Uint8Array owns exactly these 6 bytes (unlike a Buffer, which
    // may be a slice of a larger shared pool)
    const bytes = new Uint8Array([1, 2, 3, 4, 5, 6]);
    const inputs = [new Uint16Array(bytes.buffer), new DataView(bytes.buffer)];
    for (const input of inputs) {
        const stream = createChunker(4, { flush: true });
        const result = collect(stream);
        stream.end(input);
        const chunks = await result;
        assert.deepEqual(
            chunks.map((c) => [...c]),
            [
                [1, 2, 3, 4],
                [5, 6],
            ],
            input.constructor.name,
        );
    }
});

test('rejects non-byte input', () => {
    for (const value of [{ a: 1 }, 42, new ArrayBuffer(4)]) {
        assert.throws(() => createChunker(4).write(value), {
            code: 'ERR_INVALID_ARG_TYPE',
        });
    }
});

test('multi-byte characters survive string encoding', async () => {
    const input = 'ærø åbø ✓ 🎉';
    const stream = createChunker(3, { flush: true, encoding: 'utf8' });
    const result = collect<string>(stream);
    // write one byte at a time so characters are split across writes
    for (const byte of Buffer.from(input)) {
        stream.write(Buffer.of(byte));
    }
    stream.end();
    const chunks = await result;
    assert.equal(chunks.join(''), input);
});
