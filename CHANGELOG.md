# Changelog

## 2.0.0

### Breaking changes

- Requires Node.js 22.12 or later. Use 1.x for older versions.
- The package is an ES module. CommonJS `require('stream-chunker')` still
  returns the chunker function, through Node's `require()` support for ES
  modules.
- `chunkSize` must be a positive integer. Invalid values (`0`, negative
  numbers, `NaN`, non-integers, strings) now throw a `RangeError` instead of
  silently buffering all input forever.
- `align: true` now implies `flush: true`. Previously `align` was silently
  ignored unless `flush` was also set.
- `options` must be an object or `undefined`; passing `null` now throws a
  `TypeError`.
- The package has an `exports` map, so only the entry point (and
  `package.json`) can be imported.

### Other changes

- No runtime dependencies: built on Node's own `stream.Transform` instead of
  `through2`. The returned stream is a real `stream.Transform`.
- Faster: data is no longer re-copied on every write; each written byte is
  copied once. Many small writes into a large `chunkSize` were quadratic and
  are now linear (over 200 times faster with 100 byte writes into 1 MB
  chunks). As before, chunks never share memory with the data you write.
- Written in TypeScript; type declarations are included, generated from the
  source, with an exported `ChunkerOptions` type. Their documentation shows
  up in editor tooltips.
- Also exported by name: `import { createChunker } from 'stream-chunker'`.
- Documented support for writing TypedArrays and `DataView`, when async
  iteration can join chunks, and how `encoding` affects chunk sizes.
- No more `new Buffer()` deprecation warning.
- The npm package contains only the compiled code, type declarations, source
  maps and TypeScript source, and is marked side-effect free
  (`sideEffects: false`) for bundlers.

## 1.2.8

- Don't emit an extra padding chunk with `align` when the data is already
  aligned.

## Earlier versions

Changes before 1.2.8 are in the
[git history](https://github.com/klyngbaek/stream-chunker/commits/master).
