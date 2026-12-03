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

    // bytes left over from the last write that did not fill a whole chunk
    let pending = Buffer.alloc(0);

    return new Transform({
        encoding,

        transform(data, _encoding, callback) {
            const allData = Buffer.concat([pending, data]);
            const cutoff = allData.length - (allData.length % chunkSize);
            for (let i = 0; i < cutoff; i += chunkSize) {
                this.push(allData.subarray(i, i + chunkSize));
            }
            pending = allData.subarray(cutoff);
            callback();
        },

        flush(callback) {
            if (emitFinalChunk && pending.length > 0) {
                if (align) {
                    const padded = Buffer.alloc(chunkSize);
                    pending.copy(padded);
                    this.push(padded);
                } else {
                    this.push(pending);
                }
            }
            callback();
        }
    });

}

module.exports = createChunker;
