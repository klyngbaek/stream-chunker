/**
 * @copyright (c) 2014-2026 Kristian Lyngbaek
 * @author Kristian Lyngbaek
 * @module stream-chunker
 */
'use strict';

const { Transform } = require('node:stream');

/**
 * Returns a transform stream which chunks incoming data into chunkSize byte
 * chunks.
 * @param  {number}  chunkSize               Size of chunks in bytes
 * @param  {object}  [opts]
 * @param  {boolean} [opts.flush=false]      Emit the incomplete final chunk
 *                                           on stream end
 * @param  {boolean} [opts.align=false]      Zero-pad the final chunk to
 *                                           chunkSize. Implies flush.
 * @param  {string}  [opts.encoding]         Emit strings in this encoding
 * @return {Transform}                       A transform stream
 * @throws {RangeError}                      If chunkSize is not a positive
 *                                           integer
 */
function createChunker(chunkSize, { flush = false, align = false, encoding } = {}) {

    if (!Number.isSafeInteger(chunkSize) || chunkSize <= 0) {
        throw new RangeError(
            `chunkSize must be a positive integer, got ${String(chunkSize)}`);
    }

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
    let pending = null;
    let pendingLength = 0;

    return new Transform({
        encoding,

        transform(data, _encoding, callback) {
            let offset = 0;

            // complete the pending chunk first, if there is one
            if (pendingLength > 0) {
                const copied = data.copy(pending, pendingLength, 0, chunkSize - pendingLength);
                pendingLength += copied;
                offset = copied;
                if (pendingLength < chunkSize) {
                    callback();
                    return;
                }
                this.push(pending);
                pending = null;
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
            if (emitFinalChunk && pendingLength > 0) {
                if (align) {
                    pending.fill(0, pendingLength);
                    this.push(pending);
                } else {
                    this.push(pending.subarray(0, pendingLength));
                }
            }
            callback();
        }
    });

}

module.exports = createChunker;
