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
- **Chunks share memory with the buffers you write.** If you reuse buffers
  after writing them, see [Buffer reuse](#buffer-reuse).

The full list is in the [changelog](CHANGELOG.md).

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
import { createChunker, type ChunkerOptions } from 'stream-chunker';
```

## API

#### `chunker(chunkSize, [options])`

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
      Buffers. Must be a valid Buffer encoding, such as `utf8` or `ascii`.

How `flush` and `align` handle an incomplete final chunk, for example writing
`'12345'` with a `chunkSize` of 4:

| `flush` | `align` | Chunks emitted              |
| ------- | ------- | --------------------------- |
| `false` | `false` | `'1234'` (`'5'` is dropped) |
| `true`  | `false` | `'1234'`, `'5'`             |
| any     | `true`  | `'1234'`, `'5\0\0\0'`       |

If the input divides evenly into chunks, no extra chunk is emitted in any case.

When `encoding` is set, multi-byte characters that straddle a chunk boundary
are emitted with the chunk where they end, so string chunks are not always
exactly `chunkSize` bytes.

Reading with async iteration (`for await`) or `read()` returns whatever is
waiting in the stream, which can join several chunks into one: strings on
every Node.js version, and Buffers on some versions, such as 22. To get exactly
one chunk at a time, listen for `'data'` events, or `pipe()` or `pipeline()`
the chunker into a `Writable` stream.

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

Typed arrays are not copied either; see [Buffer reuse](#buffer-reuse).

## Buffer reuse

For speed, stream-chunker avoids copying data. Like Node's own `PassThrough`
and most transform streams, it emits whole chunks as views
([`subarray`](https://nodejs.org/api/buffer.html#bufsubarraystart-end)) of the
`Buffer`, TypedArray or `DataView` you wrote, sharing its memory. Only bytes
that make up a chunk spanning several writes are copied.

This means:

- **Don't modify a buffer after writing it** until every consumer is done with
  the chunks made from it. A write's callback only means the chunker has
  accepted the data, not that downstream has read it. If you reuse buffers,
  for example by calling `fs.read()` into the same buffer in a loop, write a
  copy instead: `chunker.write(Buffer.from(buf))`.
- **Modifying an emitted chunk modifies the buffer you wrote**, and vice versa.
- **A chunk keeps the whole written buffer in memory.** If you keep a small
  chunk from a large write for a long time, store a copy of it with
  `Buffer.from(chunk)`.

Strings you write are converted to new Buffers first, so none of this applies
to them.

Version 1.x copied all data, so none of this applied there.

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

This example is in [`example/lorem.ts`](example/lorem.ts); run it from a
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

The source is in `src/index.ts`; it's compiled to `dist/` for publishing.
Use the Node.js version in `.nvmrc` (`nvm use`), then `npm install`.

| Script                 | What it does                                        |
| ---------------------- | --------------------------------------------------- |
| `npm test`             | Run the tests (TypeScript, run directly by Node.js) |
| `npm run check`        | Everything CI checks: lint, format, types and tests |
| `npm run build`        | Compile `src/` to `dist/`                           |
| `npm run test:package` | Build, then test the package the way users load it  |
| `npm run typecheck`    | Type-check source, tests and example                |
| `npm run lint`         | ESLint with typescript-eslint, plus TSDoc syntax    |
| `npm run format`       | Format everything with Prettier                     |
| `npm run format:check` | Check formatting without changing files             |
| `npm run coverage`     | Run the tests with a coverage report                |

Coding agents and contributors: [AGENTS.md](AGENTS.md) explains the
project's conventions and the behavior that must not change.

### Testing

The tests use Node's built-in test runner (`node:test`) and
`node:assert/strict`, with no test framework. Node runs the TypeScript test
files directly, without a build step; type errors are caught separately by
`npm run typecheck`. The unit tests are in
[`test/chunker.test.ts`](test/chunker.test.ts); they collect chunks through
`'data'` events, because async iteration can join chunks (see [API](#api)). `test/package/` is plain
JavaScript that loads the built package by name, through both `import` and
`require()`, the way users do.

CI runs lint, format and type checks once, and the tests on Node.js 22.12,
22, 24 and 26. To run the tests on another Node.js version locally, install
it with nvm and run `nvm exec 22 npm test`. Node.js 22.12 needs
`NODE_OPTIONS=--experimental-strip-types` to run the TypeScript tests.

Dependabot opens monthly pull requests to update dev dependencies and GitHub
Actions.

### Releasing

Releases are published by hand, from `master`, after CI passes there.

1. Add the release notes to `CHANGELOG.md` and commit.
2. `npm run check`, and optionally `npm pack --dry-run` to preview the
   published files.
3. `npm version <major|minor|patch>`: updates `package.json`, commits and
   tags.
4. `git push --follow-tags`
5. `npm publish`: builds `dist/` first, automatically. npm will ask you to
   confirm with two-factor authentication.
6. Optionally, create a GitHub release from the tag with the changelog
   entry.

A published version can never be changed or reused: fix mistakes with a
new patch release.

## License

MIT
