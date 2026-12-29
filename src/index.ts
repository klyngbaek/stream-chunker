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
    /**
     * Emit strings in this encoding instead of Buffers. Same as calling
     * `setEncoding()` on the returned stream. With multi-byte encodings such
     * as `utf8`, string chunks aren't always exactly `chunkSize` bytes: a
     * character split across chunks is emitted with the chunk where it ends
     * (see "Encodings and chunk sizes" in the README).
     */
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
 * @returns A Transform stream that emits `chunkSize`-byte Buffers, or strings
 * when `encoding` is set.
 * @throws {@link RangeError} if `chunkSize` is not a positive integer.
 */
export function createChunker(
    chunkSize: number,
    options: ChunkerOptions = {},
): Transform {
    // Validated at runtime because JavaScript callers can pass anything.
    // isSafeInteger also rejects NaN, Infinity, fractions and non-numbers;
    // without this check, a chunkSize of 0 or NaN would never complete a
    // chunk and would buffer all input forever.
    if (!Number.isSafeInteger(chunkSize) || chunkSize <= 0) {
        throw new RangeError(
            `chunkSize must be a positive integer, got ${String(chunkSize)}`,
        );
    }

    const { flush = false, align = false, encoding } = options;

    // The chunker never keeps or emits references to the written data, because
    // the caller may reuse its buffer once a write's callback has been called.
    // Each written byte is copied once during writes: into pending, or into a
    // per-write copy that whole chunks are views of. (A chunk made of bytes
    // from several writes has to be copied anyway: a Buffer is a view of one
    // contiguous block of memory.) Only an unaligned final partial chunk
    // emitted by flush is copied once more so it doesn't pin a full chunkSize
    // buffer.
    //
    // Bytes left over from earlier writes that did not fill a whole chunk.
    // Allocated with allocUnsafe: bytes past pendingLength are never emitted
    // without being overwritten or zero-filled first.
    // pending is only set while at least one byte is pending.
    let pending: Buffer | undefined;
    let pendingLength = 0;

    return new Transform({
        // With an encoding, the readable side decodes each pushed Buffer to a
        // string. Node's decoder holds back a multi-byte character split
        // across chunks until its last byte arrives, so with utf8 or utf16le
        // string chunks can be a few bytes shorter or longer than chunkSize.
        // Single-byte encodings (hex, latin1, ascii) keep exact sizes.
        encoding,

        // Called once per write, one write at a time. The writable side has
        // already turned strings (decodeStrings, on by default), TypedArrays
        // and DataViews into a Buffer, so data is always a Buffer and the
        // encoding argument is always 'buffer'.
        //
        // Each write is split into up to three parts:
        //   [ head: completes pending | whole chunks | tail: new pending ]
        // For example, with a chunkSize of 4, 2 bytes pending and a 9-byte
        // write: 2 bytes complete pending, 4 bytes make a whole chunk, and
        // the last 3 bytes become the new pending.
        transform(data: Buffer, _encoding, callback) {
            // where the not-yet-consumed part of data starts
            let offset = 0;

            // head: complete the pending chunk first, if there is one
            if (pending) {
                // Copy the start of data into the free end of pending:
                // data.copy(target, targetStart, sourceStart, sourceEnd)
                // - target: pending, the chunk being assembled
                // - targetStart: pendingLength, right after the bytes it
                //   already holds
                // - sourceStart: 0, the start of this write
                // - sourceEnd: chunkSize - pendingLength, exactly the number
                //   of bytes pending still needs (copying more would overflow
                //   the chunk; copy() would also just truncate at the end of
                //   pending)
                // copy() stops at the end of data too, and returns how many
                // bytes it copied: fewer than needed when the write is too
                // small to complete the chunk. For example, with a chunkSize
                // of 4 and 1 byte pending, a 2-byte write copies 2 bytes
                // (pending now holds 3) and a 5-byte write copies 3 (pending
                // is complete, and offset 3 is where the rest of data starts).
                const copied = data.copy(
                    pending,
                    pendingLength,
                    0,
                    chunkSize - pendingLength,
                );
                pendingLength += copied;
                offset = copied;
                if (pendingLength < chunkSize) {
                    // the whole write went into pending; wait for more data
                    callback();
                    return;
                }
                // pending is complete: emit it, and hand the buffer over to
                // the consumer (a new one is allocated for the next leftover)
                this.push(pending);
                pending = undefined;
                pendingLength = 0;
            }

            // whole chunks: copy them all at once, then push views of the copy
            // (one allocation per write instead of one per chunk).
            // cutoff is where the whole chunks end: everything from offset up
            // to it is a multiple of chunkSize bytes, and the rest, fewer than
            // chunkSize bytes, is the tail.
            const cutoff = data.length - ((data.length - offset) % chunkSize);
            if (cutoff > offset) {
                const owned = Buffer.from(data.subarray(offset, cutoff));
                for (let i = 0; i < owned.length; i += chunkSize) {
                    this.push(owned.subarray(i, i + chunkSize));
                }
            }

            // tail: keep the leftover bytes for the next write
            if (cutoff < data.length) {
                pending = Buffer.allocUnsafe(chunkSize);
                pendingLength = data.copy(pending, 0, cutoff);
            }

            // Tells the writable side this write is done: the caller may now
            // reuse its buffer, and the next write can be processed.
            callback();
        },

        // Called once, when the writable side ends, before the readable side
        // emits 'end'. Only the incomplete final chunk can be left.
        flush(callback) {
            // padding only makes sense if the final chunk is emitted, so
            // align implies flush
            if ((flush || align) && pending) {
                if (align) {
                    // zero the unused end, which allocUnsafe left
                    // uninitialized, and emit a full-size chunk
                    pending.fill(0, pendingLength);
                    this.push(pending);
                } else {
                    // copy only the written bytes so the final chunk doesn't
                    // pin the full chunkSize buffer or expose uninitialized
                    // memory from allocUnsafe in its underlying ArrayBuffer
                    this.push(Buffer.from(pending.subarray(0, pendingLength)));
                }
            }
            pending = undefined;
            pendingLength = 0;
            callback();
        },
    });
}

export default createChunker;

// Lets CommonJS code use `require('stream-chunker')` as the function itself
// (Node's require(esm) returns this export instead of the module namespace).
export { createChunker as 'module.exports' };
