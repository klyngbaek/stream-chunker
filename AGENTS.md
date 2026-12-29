# AGENTS.md

Guidance for coding agents and contributors working on stream-chunker.

## Project

- One exported function, `createChunker(chunkSize, options)` (also the
  default export), returning a Node.js `stream.Transform` that re-chunks
  bytes into `chunkSize`-byte chunks. Everything is in `src/index.ts`.
- **Zero runtime dependencies.** Keep it that way.
- Supports Node.js 22.12+ (`engines`). ESM-only. CommonJS `require()` works
  through Node's `require(esm)` because of
  `export { createChunker as 'module.exports' }` in `src/index.ts`, which
  makes `require()` return the function itself. Don't remove it.
- The `encoding` option is kept on purpose (1.x compatibility). It's passed
  straight to `Transform`, so it's the same as `setEncoding()`. With
  multi-byte encodings, string chunks aren't exactly `chunkSize` bytes; the
  README's "Encodings and chunk sizes" documents this. Don't block
  `setEncoding()`, and don't give `encoding` chunker-specific behavior.

## Setup and commands

Use the Node.js version in `.nvmrc` (`nvm use`), then `npm install`.
Development needs a newer Node than users do (ESLint, and running `.ts`
files without flags).

- `npm run check` runs everything CI runs. It must pass before every commit.
  CI (`.github/workflows/ci.yml`) runs the same scripts as separate steps:
  when you add a script to `check`, add it to the workflow too.
- `npm test`: unit tests (`node --test test/*.test.ts`, no build step).
  Doesn't include `test/package/`.
- `npm run test:package`: builds, then tests the built package by name.
- `npm run coverage`: the unit tests, failing below 100% line, branch or
  function coverage.
- `npm run typecheck`, `npm run lint`, `npm run format:check`,
  `npm run format`, `npm run build`.

`dist/` is build output: never edit it, and don't commit it (it's
git-ignored).

## Layout

- `src/index.ts`: the source, compiled to `dist/` for publishing.
- `test/chunker.test.ts`: unit tests, grouped with `describe`.
- `test/package/*.test.js`: plain JavaScript on purpose, so it tests the
  published `dist/` files the way users load them, not `src/`.
- `example/lorem.ts`: runnable example (`node example/lorem.ts`).
- `tsconfig.json` type-checks src, tests and example without emitting;
  `tsconfig.build.json` emits `src/` to `dist/`.

## TypeScript rules

- **Erasable syntax only** (`erasableSyntaxOnly`): no `enum`, `namespace`,
  parameter properties or `export =`. Node runs the `.ts` tests and example
  directly by stripping types, and rejects anything else.
- Relative imports include the `.ts` extension (`'../src/index.ts'`).
- Type-only imports are marked with `type` (`verbatimModuleSyntax`).
- Exported functions declare their return type (`isolatedDeclarations`).
- `types: ["node"]` in `tsconfig.json` is required: since TypeScript 6,
  `@types` packages aren't included automatically.

## Packaging

- `exports` lists `types` before `default`; TypeScript requires `types`
  first. Only `.` and `./package.json` are exported.
- `files` publishes `dist/` and `src/`. `src/` is included so the
  declaration maps (`dist/*.d.ts.map`) can take editors to the TypeScript
  source.
- `prepack` builds `dist/` before every `npm pack` and `npm publish`;
  `prepublishOnly` runs `npm run check` before `npm publish`.
- Check the published contents with `npm pack --dry-run`: only `dist/`,
  `src/index.ts`, README, license and package.json.

## Doc comments

Write TSDoc, not JSDoc: `@param name - text`, `@returns`, `@defaultValue`,
`@throws {@link SomeError} ...`, `{@link X}`. Don't put types in tags or use
JSDoc-only tags (`@author`, `@module`, ...). The comments ship in
`dist/index.d.ts` and appear in users' editors. `tsdoc/syntax` lint enforces
the syntax.

## Behavior that must not change silently

Each of these is documented in the README; changing any of them is a
breaking change (major version):

- **Never shares memory with the caller:** callers may reuse a buffer once
  its write callback has been called. Each written byte is copied once during
  writes: the whole-chunk part of a write into one buffer whose `subarray`
  views are pushed, and leftovers into `pending` (an unaligned flushed final
  chunk is copied once more on end so it doesn't pin the full `chunkSize`
  buffer). Never push or keep views of the written data. Don't copy per chunk
  or concatenate buffers per write (the old, quadratic implementation). See
  README "Buffer reuse".
- **Byte-only chunking.** No `objectMode`. TypedArrays and DataViews are
  chunked by raw bytes, not elements.
- `align` implies `flush`. Without `flush`/`align` the incomplete final chunk
  is dropped.
- `chunkSize` must be a positive safe integer, otherwise `RangeError`.

## Testing

- Use Node's built-in `node:test` and `node:assert/strict`. No test
  framework.
- To check chunk boundaries, collect chunks with the `collect()` helper in
  `test/chunker.test.ts` (`'data'` events). Never use `for await` or
  `Array.fromAsync`: they use `read()`, which joins buffered chunks (strings
  on every Node version, Buffers on some, such as 22).
- Type-level checks use `// @ts-expect-error` lines in tests;
  `npm run typecheck` fails if an expected error disappears.
- Coverage of `src/index.ts` must stay at 100%: `npm run coverage` (part
  of `check` and CI) fails otherwise. Cover new code with tests rather than
  lowering the thresholds.
- Behavior must hold on every Node version in the CI matrix: 22.12, 22, 24
  and 26. Install other versions with nvm, and run with
  `nvm exec <version> npm test` (22.12 needs
  `NODE_OPTIONS=--experimental-strip-types`).

## Dependencies

- `@types/node` stays on the oldest supported major (^22), so APIs newer
  than Node 22.12 can't creep in. Don't bump its major unless `engines`
  changes.
- `typescript` is pinned to ~6.0 because typescript-eslint doesn't support
  TypeScript 7 yet. Upgrade both together once it does.
- The `overrides` entry in package.json points eslint-plugin-tsdoc at the
  same `@typescript-eslint/utils` typescript-eslint uses (the plugin pins an
  old one with a vulnerable dependency). Remove it once the plugin drops the
  pin. After changing overrides, reinstall the affected package; npm doesn't
  re-resolve existing lockfile entries.
- Dependabot opens monthly update PRs for npm and GitHub Actions.

## Changing the minimum Node.js version

It's a breaking change (major version). Update together:

- `engines` in package.json
- the `@types/node` major
- the CI matrix in `.github/workflows/ci.yml`
- the README ("Install", "Upgrading", "Usage") and `CHANGELOG.md`
- the versions named in this file

## Conventions

- Prettier formats everything (`npm run format`); don't hand-format. Keep
  large formatting-only changes in a commit of their own.
- Small, focused commits. Every commit passes `npm run check` and the tests
  on every Node version in the CI matrix, so `git bisect` works.
- Record user-visible changes in `CHANGELOG.md` and the README. Changelog
  entries go under the version heading, split into "Breaking changes" and
  "Other changes", written for users rather than as commit messages.
- The README's "Full Working Example" mirrors `example/lorem.ts`; change
  them together.
- Follow semver: dropping a Node version or changing documented behavior is
  a major release.

## Releasing

Releases are published by hand, from `master`, after CI passes there.

1. Add the release notes to `CHANGELOG.md` and commit.
2. `npm run check`, and optionally `npm pack --dry-run` to preview the
   published files.
3. `npm version <major|minor|patch>`: updates `package.json`, commits and
   tags.
4. `git push --follow-tags`
5. `npm publish`: runs `npm run check` (`prepublishOnly`) and builds `dist/`
   (`prepack`) automatically. npm will ask you to confirm with two-factor
   authentication.
6. Optionally, create a GitHub release from the tag with the changelog
   entry.

A published version can never be changed or reused: fix mistakes with a
new patch release.

## Don't, unless the maintainer asks

- Bump the version, publish to npm, push, or create tags. Releases are
  manual (see "Releasing" above).
- Rewrite history that has been pushed.
- Add runtime dependencies.
