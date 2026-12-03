import type { Readable } from 'node:stream';

/**
 * Collect every chunk a stream emits, one array entry per 'data' event.
 *
 * Don't use async iteration or Array.fromAsync() to check chunk boundaries:
 * they use read(), which may join chunks waiting in the stream's buffer
 * (strings on every Node version, Buffers on some versions such as 22).
 */
export function collect<Chunk = Buffer>(stream: Readable): Promise<Chunk[]> {
    return new Promise((resolve, reject) => {
        const chunks: Chunk[] = [];
        stream.on('data', (chunk: Chunk) => chunks.push(chunk));
        stream.on('end', () => resolve(chunks));
        stream.on('error', reject);
    });
}
