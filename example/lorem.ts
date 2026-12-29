// Run with: node example/lorem.ts
import { Readable } from 'node:stream';
import chunker from '../src/index.ts';

// Create a sample input stream which emits 10 byte pieces
const text = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit.';
const input = Readable.from(text.match(/.{1,10}/g) ?? []);

// Create a chunker which emits 16 byte chunks, including the final
// incomplete one
const chunks = chunker(16, { flush: true });

chunks.on('data', (chunk: Buffer) => {
    // notice the last chunk is the flushed data
    console.log(`Chunk: ${chunk.toString()}`);
});

input.pipe(chunks);
