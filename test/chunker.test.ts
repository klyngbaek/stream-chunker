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

describe('arguments and input', () => {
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

    test('chunks Uint8Arrays, other TypedArrays and DataViews by their raw bytes', async () => {
        // a plain Uint8Array owns exactly these 6 bytes (unlike a Buffer, which
        // may be a slice of a larger shared pool)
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
});

describe('incomplete final chunk (flush and align)', () => {
    // the flush/align table in the README, with a chunkSize of 4
    const cases: {
        options: ChunkerOptions;
        writes: string[];
        expected: string[];
    }[] = [
        { options: {}, writes: ['12', '34', '56'], expected: ['1234'] },
        {
            options: { flush: true },
            writes: ['12', '34', '56'],
            expected: ['1234', '56'],
        },
        {
            options: { flush: true, align: true },
            writes: ['12', '34', '5'],
            expected: ['1234', '5\0\0\0'],
        },
        // align implies flush
        {
            options: { align: true },
            writes: ['12345'],
            expected: ['1234', '5\0\0\0'],
        },
        // input that divides evenly never gets an extra chunk
        { options: { flush: true }, writes: ['12', '34'], expected: ['1234'] },
        { options: { align: true }, writes: ['12', '34'], expected: ['1234'] },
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
    test('whole chunks are views of the written buffer (zero-copy)', async () => {
        const input = Buffer.from('abcdefgh');
        const chunker = createChunker(4);
        const result = collect(chunker);
        chunker.end(input);
        const chunks = await result;
        assert.equal(chunks.length, 2);
        for (const chunk of chunks) {
            assert.equal(
                chunk.buffer,
                input.buffer,
                'shares memory with input',
            );
        }
    });

    test('leftover bytes are copied, so the caller may reuse its buffer', async () => {
        const chunker = createChunker(4, { flush: true });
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
        const chunker = createChunker(chunkSize, { flush: true });
        const result = collect(chunker);
        for (let i = 0; i < input.length; i += 100) {
            await write(chunker, input.subarray(i, i + 100));
        }
        chunker.end();
        const chunks = await result;
        assert.deepEqual(
            chunks.map((c) => c.length),
            [chunkSize, chunkSize, 123],
        );
        assert.ok(Buffer.concat(chunks).equals(input));
    });

    test('back-to-back floats survive arbitrary write boundaries', async () => {
        const input = Buffer.alloc(16 * 100);
        for (let i = 0; i < 100; i++) {
            input.writeFloatBE(i / 8, i * 16 + 0);
            input.writeFloatBE(-i * 4, i * 16 + 4);
            input.writeFloatBE(i * 2, i * 16 + 8);
            input.writeFloatBE(-i, i * 16 + 12);
        }

        const chunker = createChunker(16);
        const result = collect(chunker);
        // write randomly sized pieces to simulate arbitrary writes
        for (let i = 0; i < input.length;) {
            const size = 1 + Math.floor(Math.random() * 40);
            chunker.write(input.subarray(i, i + size));
            i += size;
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
});
