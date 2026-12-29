import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Readable, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createChunker, type ChunkerOptions } from '../src/index.ts';

// Collect every chunk a stream emits, one entry per 'data' event.
// Don't use async iteration or Array.fromAsync() to check chunk boundaries:
// they use read(), which may join chunks waiting in the stream's buffer
// (strings on every Node version, Buffers on some versions such as 22).
function collect<Chunk = Buffer>(stream: Readable): Promise<Chunk[]> {
    return new Promise((resolve, reject) => {
        const chunks: Chunk[] = [];
        stream.on('data', (chunk: Chunk) => chunks.push(chunk));
        stream.on('end', () => resolve(chunks));
        stream.on('error', reject);
    });
}

// Write and wait until the chunker has accepted the data.
function write(stream: Writable, data: Buffer): Promise<void> {
    return new Promise((resolve) => stream.write(data, () => resolve()));
}

// Most tests turn on flush so the final chunk is visible; only the flush/align
// table tests the options themselves.

describe('arguments and input', () => {
    test('rejects invalid chunk sizes', () => {
        // Checks: runtime validation for JavaScript callers. Anything but a
        // positive integer throws a RangeError.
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

    test('rejects null options', () => {
        // Checks: runtime validation for JavaScript callers. Passing null for
        // options throws a TypeError.
        assert.throws(
            () => createChunker(4, null as unknown as ChunkerOptions),
            TypeError,
        );
    });

    test('types reject invalid arguments', () => {
        // Checks: compile-time errors for TypeScript users.
        // Never called: `npm run typecheck` fails if any of these lines stops
        // being a type error.
        const typeChecks = (): void => {
            // @ts-expect-error chunkSize must be a number
            createChunker('16');
            // @ts-expect-error options cannot be null
            createChunker(4, null);
            // @ts-expect-error unknown encoding
            createChunker(4, { encoding: 'nope' });
            // @ts-expect-error objectMode is not an option
            createChunker(4, { objectMode: true });
        };
        assert.equal(typeof typeChecks, 'function');
    });

    test('works with stream.pipeline', async () => {
        // Checks: the chunker works inside pipeline(), piped into a Writable,
        // and the pipeline finishes.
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

    test('chunks Uint8Arrays, other TypedArrays and DataViews by their raw bytes', async () => {
        // Checks: non-Buffer input is chunked by raw bytes, not by elements.
        // A plain Uint8Array owns exactly these 6 bytes (a Buffer may be a
        // slice of a larger shared pool).
        const bytes = new Uint8Array([1, 2, 3, 4, 5, 6]);
        const inputs = [
            bytes,
            new Uint16Array(bytes.buffer),
            new DataView(bytes.buffer),
        ];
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
        // Checks: the documented ERR_INVALID_ARG_TYPE for objects, numbers and
        // a bare ArrayBuffer.
        for (const value of [{ a: 1 }, 42, new ArrayBuffer(4)]) {
            assert.throws(() => createChunker(4).write(value), {
                code: 'ERR_INVALID_ARG_TYPE',
            });
        }
    });

    test('encoding: decoded chunk sizes', async () => {
        // Checks: the README's "Encodings and chunk sizes". Single-byte
        // encodings keep exact chunk sizes; utf8 moves a character split
        // across chunks to the chunk where it ends, and decodes it correctly.
        // Input is written one byte at a time, so characters are also split
        // across writes.
        async function decode(
            text: string,
            chunkSize: number,
            options: ChunkerOptions,
        ): Promise<string[]> {
            const stream = createChunker(chunkSize, options);
            const result = collect<string>(stream);
            for (const byte of Buffer.from(text)) {
                stream.write(Buffer.of(byte));
            }
            stream.end();
            return result;
        }
        const text = 'ærø åbø ✓ 🎉'; // 20 bytes: 2-, 3- and 4-byte characters
        const sizes = (chunks: string[], encoding: BufferEncoding): number[] =>
            chunks.map((s) => Buffer.byteLength(s, encoding));

        // exact sizes
        const hex = await decode(text, 4, { flush: true, encoding: 'hex' });
        assert.deepEqual(sizes(hex, 'hex'), [4, 4, 4, 4, 4]);
        const b64 = await decode(text, 3, { flush: true, encoding: 'base64' });
        assert.deepEqual(sizes(b64, 'base64'), [3, 3, 3, 3, 3, 3, 2]);

        // utf8: sizes shift, the text survives
        const utf8 = await decode(text, 4, { flush: true, encoding: 'utf8' });
        assert.deepEqual(sizes(utf8, 'utf8'), [3, 5, 4, 4, 4]);
        assert.equal(utf8.join(''), text);

        // without flush, a character cut off by the dropped final chunk
        // becomes the replacement character
        assert.deepEqual(await decode('abcé', 4, { encoding: 'utf8' }), [
            'abc',
            '\ufffd',
        ]);
    });
});

describe('incomplete final chunk (flush and align)', () => {
    // Checks: every flush/align combination (the README table), with a
    // chunkSize of 4. Each case writes `writes` and expects `expected`.
    const cases: {
        options: ChunkerOptions;
        writes: string[];
        expected: string[];
    }[] = [
        // neither: the incomplete final chunk is dropped
        { options: {}, writes: ['12', '34', '56'], expected: ['1234'] },
        // flush: it's emitted as is
        {
            options: { flush: true },
            writes: ['12', '34', '56'],
            expected: ['1234', '56'],
        },
        // align: it's zero-padded to chunkSize
        {
            options: { flush: true, align: true },
            writes: ['12', '34', '5'],
            expected: ['1234', '5\0\0\0'],
        },
        // align alone implies flush
        {
            options: { align: true },
            writes: ['12345'],
            expected: ['1234', '5\0\0\0'],
        },
        // input that divides evenly gets no extra chunk
        { options: { flush: true }, writes: ['12', '34'], expected: ['1234'] },
        { options: { align: true }, writes: ['12', '34'], expected: ['1234'] },
        // empty input emits nothing
        { options: {}, writes: [], expected: [] },
        { options: { flush: true }, writes: [], expected: [] },
        { options: { align: true }, writes: [], expected: [] },
    ];

    for (const { options, writes, expected } of cases) {
        test(`${JSON.stringify(options)} writing ${JSON.stringify(writes)}`, async () => {
            const chunker = createChunker(4, options);
            const result = collect(chunker);
            for (const data of writes) {
                chunker.write(data);
            }
            chunker.end();
            assert.deepEqual((await result).map(String), expected);
        });
    }
});

describe('buffer handling', () => {
    test('the caller may reuse its buffer after the write callback', async () => {
        // Checks: chunks don't share memory with a buffer the caller reuses,
        // like an fs.read() loop. One 6-byte buffer is overwritten for each
        // write; with a chunkSize of 4:
        //   write 1: 'abcd' whole chunk, 'ef' left over
        //   write 2: 'gh' completes 'efgh', 'ijkl' whole chunk
        //   write 3: 'mnop' whole chunk, 'qr' left over (flushed)
        const chunker = createChunker(4, { flush: true });
        const result = collect(chunker);
        const reused = Buffer.alloc(6);
        for (const text of ['abcdef', 'ghijkl', 'mnopqr']) {
            reused.write(text);
            await write(chunker, reused);
        }
        chunker.end();
        const chunks = await result;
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

    test('chunks are reassembled exactly, whatever the write sizes', async () => {
        // Checks: any write sizes give the same chunks, byte for byte,
        // including the large-chunk case that used to be quadratic.
        const cases = [
            // writes smaller than, equal to and larger than a chunk
            { chunkSize: 16, chunks: 10, writeSizes: [1, 7, 16, 33, 3, 50] },
            // many small writes into a large chunk
            { chunkSize: 1 << 20, chunks: 2, writeSizes: [100] },
        ];
        for (const { chunkSize, chunks: count, writeSizes } of cases) {
            // `count` whole chunks plus a 3-byte final chunk; the i % 251
            // pattern makes misplaced or repeated bytes show up
            const input = Buffer.alloc(count * chunkSize + 3);
            for (let i = 0; i < input.length; i++) {
                input[i] = i % 251;
            }
            const chunker = createChunker(chunkSize, { flush: true });
            const result = collect(chunker);
            // cycle through writeSizes until all input is written
            for (let i = 0, w = 0; i < input.length; w++) {
                const size = writeSizes[w % writeSizes.length] ?? 1;
                await write(chunker, input.subarray(i, i + size));
                i += size;
            }
            chunker.end();
            const chunks = await result;
            assert.deepEqual(
                chunks.map((c) => c.length),
                [...Array<number>(count).fill(chunkSize), 3],
                `chunkSize ${String(chunkSize)}`,
            );
            assert.ok(Buffer.concat(chunks).equals(input));
        }
    });

    test('flushed final chunk does not retain a full chunkSize buffer', async () => {
        // Checks: flushing a small final chunk from a large chunkSize copies
        // just the written bytes instead of pinning the full pending buffer.
        const chunkSize = 1 << 20;
        const chunker = createChunker(chunkSize, { flush: true });
        const result = collect(chunker);
        chunker.end('abc');
        const chunks = await result;
        assert.equal(chunks.length, 1);
        const [chunk] = chunks;
        assert.ok(chunk);
        assert.equal(chunk.toString(), 'abc');
        assert.ok(chunk.buffer.byteLength < chunkSize);
    });
});
