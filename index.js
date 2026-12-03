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
 * @param  {number}  chunkSize        Size of chunks in bytes
 * @param  {object}  [opts]
 * @param  {boolean} [opts.flush]     Flush incomplete chunk data on stream end
 * @param  {boolean} [opts.align]     Zero-pad the flushed chunk to chunkSize.
 *                                    Implies flush.
 * @param  {string}  [opts.encoding]  Emit strings in this encoding
 * @return {Transform}                A transform stream
 * @throws {RangeError}               If chunkSize is not a positive integer
 */
module.exports = function (chunkSize, opts) {

    if (!Number.isSafeInteger(chunkSize) || chunkSize <= 0) {
        throw new RangeError(
            'chunkSize must be a positive integer, got ' + String(chunkSize));
    }

    if (!opts) opts = {};
    // padding only makes sense if the final chunk is emitted, so align
    // implies flush
    const align = Boolean(opts.align);
    const flush = Boolean(opts.flush) || align;

    // bytes left over from the last write that did not fill a whole chunk
    let buffer = Buffer.alloc(0);

    return new Transform({
        encoding: opts.encoding,

        transform(data, enc, next) {
            const allData = Buffer.concat([buffer, data]);
            const totalLength = allData.length;
            const cutoff = totalLength - (totalLength % chunkSize);
            for (let i = 0; i < cutoff; i += chunkSize) {
                this.push(allData.subarray(i, i + chunkSize));
            }
            buffer = allData.subarray(cutoff, totalLength);
            next();
        },

        flush(next) {
            if (flush && buffer.length > 0) {
                if (align) {
                    const remaining = Buffer.alloc(chunkSize - buffer.length);
                    buffer = Buffer.concat([buffer, remaining], chunkSize);
                }
                this.push(buffer);
            }
            next();
        }
    });

};
