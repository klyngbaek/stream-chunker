import { Transform } from 'node:stream';

declare namespace createChunker {
    interface Options {
        /** Emit the incomplete final chunk when the stream ends. Default `false`. */
        flush?: boolean;
        /** Zero-pad the final chunk to `chunkSize` bytes. Implies `flush`. Default `false`. */
        align?: boolean;
        /** Emit strings in this encoding instead of Buffers. */
        encoding?: BufferEncoding;
    }
}

/**
 * Returns a transform stream which chunks incoming data into `chunkSize`
 * byte chunks.
 *
 * Whole chunks are emitted as views of the written Buffer, sharing its
 * memory: don't modify a buffer after writing it until consumers are done
 * with its chunks.
 * @throws {RangeError} If `chunkSize` is not a positive integer.
 */
declare function createChunker(chunkSize: number, opts?: createChunker.Options): Transform;

export = createChunker;
