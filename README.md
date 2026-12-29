# stream-chunker

A transform stream which chunks incoming data into `chunkSize` byte chunks.

[![npm version](https://img.shields.io/npm/v/stream-chunker.svg)](https://www.npmjs.com/package/stream-chunker)
[![npm downloads](https://img.shields.io/npm/dm/stream-chunker.svg)](https://www.npmjs.com/package/stream-chunker)
[![CI](https://github.com/klyngbaek/stream-chunker/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/klyngbaek/stream-chunker/actions/workflows/ci.yml?query=branch%3Amaster)

## Install

```sh
npm install stream-chunker
```

Requires Node.js 22.12 or later. Version 1.x supports older Node.js versions.

## Upgrading from 1.x

Most code keeps working unchanged, including `require('stream-chunker')`.
Check your code for these:

- **Node.js 22.12 or later** is required.
- **`align: true` now implies `flush: true`.** Before, `align` without
  `flush` was silently ignored and the final partial chunk was dropped.
- **Invalid `chunkSize` values throw a `RangeError`** (`0`, negative numbers,
  non-integers, strings) instead of buffering all input forever.
- **`null` options throw a `TypeError`.** Pass an object or nothing.
- **Only the package entry point can be imported.** Deep imports such as
  `stream-chunker/index.js` fail.

The full list is in the [changelog](https://github.com/klyngbaek/stream-chunker/blob/master/CHANGELOG.md).

## Usage

stream-chunker is an ES module, written in TypeScript. Type declarations are
included, so there's nothing extra to install for TypeScript.

```javascript
import chunker from 'stream-chunker';
// or by name:
import { createChunker } from 'stream-chunker';
```

CommonJS code can `require()` it too; Node.js loads ES modules from
`require()` since 22.12, and the function is returned directly:

```javascript
const chunker = require('stream-chunker');
```

Node.js 22.12 prints an "experimental feature" warning when you do this;
later 22.x releases don't.

In TypeScript, the options type is exported as `ChunkerOptions`:

```typescript
import chunker, { type ChunkerOptions } from 'stream-chunker';
```

The named `createChunker` export is for ES modules; CommonJS TypeScript files
should use the default import above or `import chunker = require('stream-chunker')`.

## API

### `chunker(chunkSize, [options])`

Returns a new chunker, a [`stream.Transform`](https://nodejs.org/api/stream.html#class-streamtransform).
You can write data into the chunker, and regardless of how the incoming data is
split, the readable side will emit data in `chunkSize` byte chunks. This module
has no notion of `objectMode`: everything written to this stream must be a
`string`, `Buffer`, other TypedArray or `DataView` (see
[Typed arrays and DataView](#typed-arrays-and-dataview)). Writing anything else
throws an `ERR_INVALID_ARG_TYPE` error.

- `chunkSize`: `number` - Size in bytes of the desired chunks. Must be a
  positive integer, otherwise a `RangeError` is thrown.
- `options`
    - `flush`: `boolean` - Optional. Emit the incomplete final chunk when the
      stream ends. Default is `false`, which drops it.
    - `align`: `boolean` - Optional. Zero-pad the incomplete final chunk to
      `chunkSize` bytes. Implies `flush`. Default is `false`.
    - `encoding`: `string` - Optional. Emit strings in this encoding instead of
      Buffers. Must be a valid Buffer encoding, such as `hex` or `utf8`. Same
      as calling `chunker.setEncoding(encoding)` on the returned stream.
      **With multi-byte encodings such as `utf8`, chunks are no longer exactly
      `chunkSize` bytes**; see [Encodings and chunk sizes](#encodings-and-chunk-sizes).

How `flush` and `align` handle an incomplete final chunk, for example writing
`'12345'` with a `chunkSize` of 4:

| `flush` | `align` | Chunks emitted              |
| ------- | ------- | --------------------------- |
| `false` | `false` | `'1234'` (`'5'` is dropped) |
| `true`  | `false` | `'1234'`, `'5'`             |
| any     | `true`  | `'1234'`, `'5\0\0\0'`       |

If the input divides evenly into chunks, no extra chunk is emitted in any case.

Reading with async iteration (`for await`) or `read()` returns whatever is
waiting in the stream, which can join several chunks into one: strings on
every Node.js version, and Buffers on some versions, such as 22. To get exactly
one chunk at a time, listen for `'data'` events, or `pipe()` or `pipeline()`
the chunker into a `Writable` stream.

### Encodings and chunk sizes

Buffer chunks, the default, are always exactly `chunkSize` bytes; only a
flushed final chunk can be shorter. With `encoding` (or `setEncoding()`), each
chunk is decoded to a string, and whether every string still holds exactly
`chunkSize` bytes depends on the encoding:

| Encoding                  | Exactly `chunkSize` bytes per chunk?        |
| ------------------------- | ------------------------------------------- |
| `hex`, `latin1`, `ascii`  | Yes                                         |
| `base64`                  | Only if `chunkSize` is a multiple of 3      |
| `utf8`, `utf16le`, others | No, when a character spans a chunk boundary |

A character split across a chunk boundary can't be decoded on its own, so it
is held back and emitted with the chunk where it ends. With `utf8`, `flush`
and a `chunkSize` of 4, `'abcé'` (5 bytes) becomes `'abc'` and `'é'`. Without
`flush` or `align`, a character cut off by the dropped final chunk is emitted
as the replacement character `'�'`.

If you need exact sizes, leave `encoding` unset and decode the Buffers
yourself, keeping in mind that a character can span two chunks.

## Typed arrays and DataView

Besides strings and Buffers, you can write any TypedArray (such as `Uint16Array`
or `Float32Array`) or a `DataView`. The chunker works on their raw bytes, in the
platform's byte order (little-endian on almost all machines), and emits
Buffers:

```javascript
const chunks = chunker(2);
chunks.on('data', (chunk) => console.log(chunk));
chunks.end(new Uint16Array([0x0201, 0x0403]));
// <Buffer 01 02>
// <Buffer 03 04>
```

Chunks are cut by byte count, not by element. If `chunkSize` is not a multiple
of the element size (2 bytes for `Uint16Array`, 4 for `Float32Array`, 8 for
`Float64Array`), elements are split across chunks. To keep elements whole, use
a `chunkSize` that is a multiple of the element size. Chunking stays byte-based
on purpose: like every Node.js stream without `objectMode`, the chunker sees
and emits bytes, not elements.

A plain `ArrayBuffer` can't be written directly. Wrap it first:
`chunker.write(new Uint8Array(arrayBuffer))`.

## Buffer reuse

Emitted chunks never share memory with the data you write: the chunker copies
incoming data into its own buffers (once per byte while writing, plus a final
trim copy if `flush` emits an incomplete chunk without `align`). You can reuse
or modify a `Buffer`, TypedArray or `DataView` as soon as its write's callback
has been called, for example when calling `fs.read()` into the same buffer in a
loop. Before the callback, the stream may still be holding the data in its
queue.

## Simple Example

```javascript
import fs from 'node:fs';
import { pipeline } from 'node:stream/promises';
import chunker from 'stream-chunker';

await pipeline(
    fs.createReadStream('/someFile'),
    chunker(16),
    somethingThatExpects16ByteChunks(),
);
```

## Full Working Example

This example is in [`example/lorem.ts`](https://github.com/klyngbaek/stream-chunker/blob/master/example/lorem.ts); run it from a
clone of this repository with `node example/lorem.ts`.

```javascript
import { Readable } from 'node:stream';
import chunker from 'stream-chunker';

// Create a sample input stream which emits 10 byte pieces
const text = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit.';
const input = Readable.from(text.match(/.{1,10}/g) ?? []);

// Create a chunker which emits 16 byte chunks, including the final
// incomplete one
const chunks = chunker(16, { flush: true });

chunks.on('data', (chunk) => {
    // notice the last chunk is the flushed data
    console.log(`Chunk: ${chunk.toString()}`);
});

input.pipe(chunks);
```

## Development

Use the Node.js version in `.nvmrc` (`nvm use`), then `npm install` and
`npm run check` to run linting, formatting, type-checking, tests, coverage and
package smoke tests.

See [AGENTS.md](https://github.com/klyngbaek/stream-chunker/blob/master/AGENTS.md)
for project conventions, scripts, testing details and the release process.

## License

MIT
