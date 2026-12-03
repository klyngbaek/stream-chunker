# Changelog

## 2.0.0

### Breaking changes

- Requires Node.js 22 or later. Use 1.x for older versions.
- `chunkSize` must be a positive integer. Invalid values (`0`, negative
  numbers, `NaN`, non-integers, strings) now throw a `RangeError` instead of
  silently buffering all input forever.
- `align: true` now implies `flush: true`. Previously `align` was silently
  ignored unless `flush` was also set.
- `opts` must be an object or `undefined`; passing `null` now throws a
  `TypeError`.
- The package has an `exports` map, so only the entry point (and
  `package.json`) can be imported.

### Other changes

- No runtime dependencies: built on Node's own `stream.Transform` instead of
  `through2`. The returned stream is a real `stream.Transform`.
- TypeScript declarations included.
- No more `new Buffer()` deprecation warning.
- The npm package contains only the files needed at runtime.

## 1.2.8

- Don't emit an extra padding chunk with `align` when the data is already
  aligned.
