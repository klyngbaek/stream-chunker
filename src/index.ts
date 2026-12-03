import { Transform } from 'node:stream';

/** Options for {@link createChunker}. */
export interface ChunkerOptions {
    /**
     * Emit the incomplete final chunk when the stream ends.
     * @defaultValue false
     */
    flush?: boolean;
    /**
     * Zero-pad the final chunk to `chunkSize` bytes. Implies `flush`.
     * @defaultValue false
     */
    align?: boolean;
    /** Emit strings in this encoding instead of Buffers. */
    encoding?: BufferEncoding;
}

/**
 * Returns a transform stream which chunks incoming data into `chunkSize`
 * byte chunks.
 *
 * Whole chunks are emitted as views of the written Buffer, sharing its
 * memory: don't modify a buffer after writing it until consumers are done
 * with its chunks.
 *
 * @param chunkSize - Size of chunks in bytes.
 * @param options - See {@link ChunkerOptions}.
 * @returns A Transform stream that emits `chunkSize`-byte chunks, as Buffers
 * or as strings when `encoding` is set.
 * @throws {@link RangeError} if `chunkSize` is not a positive integer.
 */
export function createChunker(
    chunkSize: number,
    options: ChunkerOptions = {},
): Transform {
    if (!Number.isSafeInteger(chunkSize) || chunkSize <= 0) {
        throw new RangeError(
            `chunkSize must be a positive integer, got ${String(chunkSize)}`,
        );
    }

    const { flush = false, align = false, encoding } = options;

    // padding only makes sense if the final chunk is emitted, so align
    // implies flush
    const emitFinalChunk = flush || align;

    // Bytes left over from earlier writes that did not fill a whole chunk.
    // They are copied into a chunk-sized buffer the chunker owns, because the
    // caller may reuse its buffer once a write's callback has been called.
    // Allocated with allocUnsafe: bytes past pendingLength are never emitted
    // without being overwritten or zero-filled first.
    // pending is only set while at least one byte is pending.
    let pending: Buffer | undefined;
    let pendingLength = 0;

    return new Transform({
        encoding,

        transform(data: Buffer, _encoding, callback) {
            let offset = 0;

            // complete the pending chunk first, if there is one
            if (pending) {
                const copied = data.copy(
                    pending,
                    pendingLength,
                    0,
                    chunkSize - pendingLength,
                );
                pendingLength += copied;
                offset = copied;
                if (pendingLength < chunkSize) {
                    callback();
                    return;
                }
                this.push(pending);
                pending = undefined;
                pendingLength = 0;
            }

            // Zero-copy: whole chunks are pushed as views of the written data,
            // like most transform streams do. See "Buffer reuse" in README.md.
            const cutoff = data.length - ((data.length - offset) % chunkSize);
            for (let i = offset; i < cutoff; i += chunkSize) {
                this.push(data.subarray(i, i + chunkSize));
            }

            if (cutoff < data.length) {
                pending = Buffer.allocUnsafe(chunkSize);
                pendingLength = data.copy(pending, 0, cutoff);
            }
            callback();
        },

        flush(callback) {
            if (emitFinalChunk && pending) {
                if (align) {
                    pending.fill(0, pendingLength);
                    this.push(pending);
                } else {
                    this.push(pending.subarray(0, pendingLength));
                }
            }
            callback();
        },
    });
}

export default createChunker;

// Lets CommonJS code use `require('stream-chunker')` as the function itself
// (Node's require(esm) returns this export instead of the module namespace).
export { createChunker as 'module.exports' };
