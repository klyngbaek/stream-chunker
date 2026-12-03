# stream-chunker

A transform stream which chunks incoming data into `chunkSize` byte chunks.

[![npm version](https://img.shields.io/npm/v/stream-chunker.svg)](https://www.npmjs.com/package/stream-chunker)
[![npm downloads](https://img.shields.io/npm/dm/stream-chunker.svg)](https://www.npmjs.com/package/stream-chunker)
[![CI](https://github.com/klyngbaek/stream-chunker/actions/workflows/ci.yml/badge.svg)](https://github.com/klyngbaek/stream-chunker/actions/workflows/ci.yml)

## Install

```sh
npm install stream-chunker
```

Requires Node.js 22 or later. Version 1.x supports older Node.js versions.
TypeScript declarations are included.

## API

#### `const chunker = require('stream-chunker')(chunkSize, [opts])`

Also available as `import chunker from 'stream-chunker'`.

Returns a new chunker, a [`stream.Transform`](https://nodejs.org/api/stream.html#class-streamtransform).
You can write data into the chunker, and regardless of how the incoming data is
split, the readable side will emit data in `chunkSize` byte chunks. This module
has no notion of `objectMode`: everything written to this stream must be a
`string`, `Buffer` or `Uint8Array`.

- `chunkSize`: `number` - Size in bytes of the desired chunks. Must be a
  positive integer, otherwise a `RangeError` is thrown.
- `opts`
  - `flush`: `boolean` - Optional. Emit the incomplete final chunk when the
    stream ends. Default is `false`, which drops it.
  - `align`: `boolean` - Optional. Zero-pad the incomplete final chunk to
    `chunkSize` bytes. Implies `flush`. Default is `false`.
  - `encoding`: `string` - Optional. Emit strings in this encoding instead of
    Buffers. Must be a valid Buffer encoding, such as `utf8` or `ascii`.

How `flush` and `align` handle an incomplete final chunk, for example writing
`'12345'` with a `chunkSize` of 4:

| `flush` | `align` | Chunks emitted              |
|---------|---------|-----------------------------|
| `false` | `false` | `'1234'` (`'5'` is dropped) |
| `true`  | `false` | `'1234'`, `'5'`             |
| any     | `true`  | `'1234'`, `'5\0\0\0'`       |

If the input divides evenly into chunks, no extra chunk is emitted in any case.

When `encoding` is set, multi-byte characters that straddle a chunk boundary
are emitted with the chunk where they end, so string chunks are not always
exactly `chunkSize` bytes. Also, reading with async iteration or `read()` may
join buffered string chunks together; listen for `'data'` events if you need
each chunk separately. Buffer chunks always keep their boundaries.

## Buffer reuse

Emitted chunks never share memory with the data you write: the chunker copies
each written byte once. You can reuse or modify a `Buffer`, TypedArray or
`DataView` as soon as its write's callback has been called, for example when
calling `fs.read()` into the same buffer in a loop. Before the callback, the
stream may still be holding the data in its queue.

## Simple Example

```javascript
import fs from 'node:fs';
import { pipeline } from 'node:stream/promises';
import chunker from 'stream-chunker';

await pipeline(
    fs.createReadStream('/someFile'),
    chunker(16),
    somethingThatExpects16ByteChunks()
);
```

## Full Working Example

```javascript
const { Readable } = require('node:stream');
const chunker = require('stream-chunker');

// Create a sample input stream which emits 10 byte pieces
const text = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit.';
const input = Readable.from(text.match(/.{1,10}/g));

// Create a chunker which emits 16 byte chunks, including the final
// incomplete one
const chunks = chunker(16, { flush: true });

chunks.on('data', (chunk) => {
    // notice the last chunk is the flushed data
    console.log('Chunk: ' + chunk);
});

input.pipe(chunks);
```

## License
MIT
