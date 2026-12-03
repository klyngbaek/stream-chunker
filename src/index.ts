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
 * Emitted chunks never share memory with the written data: a buffer can be
 * reused as soon as its write callback has been called.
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

    // The chunker never keeps or emits references to the written data, because
    // the caller may reuse its buffer once a write's callback has been called.
    // Each written byte is copied once: into pending, or into a per-write
    // copy that whole chunks are views of.
    //
    // Bytes left over from earlier writes that did not fill a whole chunk.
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

            // whole chunks: copy them all at once, then push views of the copy
            const cutoff = data.length - ((data.length - offset) % chunkSize);
            if (cutoff > offset) {
                const owned = Buffer.from(data.subarray(offset, cutoff));
                for (let i = 0; i < owned.length; i += chunkSize) {
                    this.push(owned.subarray(i, i + chunkSize));
                }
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
