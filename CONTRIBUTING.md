# Contributing

## Setup

```bash
pnpm install
pnpm build
```

## Everyday workflow

```bash
pnpm lint       # biome check .
pnpm typecheck  # tsc --noEmit
pnpm test       # fast unit tests (Vitest), fixture embeddings, no model download
pnpm build      # tsup — must pass before publishing or running the browser suite
```

`pnpm lint:fix` applies safe formatting/lint fixes.

## Browser tests

`pnpm test:browser` runs the real, slow Playwright suite: it downloads the actual default embedding model, indexes real documents, and verifies both search quality and reload-persistence in a real Chromium instance. It rebuilds the library first (`pretest:browser`) since the test harness page loads from `dist/`. This is intentionally not part of the fast `pnpm test` suite — see [`.github/workflows/browser.yml`](./.github/workflows/browser.yml) for why it runs on a separate CI trigger instead of every PR.

The harness page is at `test/browser/fixtures/index.html`; it's served by `scripts/serve-static.mjs`, which dynamically resolves an import map for `@huggingface/transformers`'s nested dependencies (`onnxruntime-web`, `onnxruntime-common`) so the harness doesn't need a bundler. If you bump `@huggingface/transformers` and the browser suite starts failing to load the page at all (rather than a test assertion failing), check `scripts/resolve-import-map.mjs` first.

## Examples

`examples/notes-app` and `examples/webgpu-radar-integration` are pnpm workspace packages that depend on this library via `workspace:*`, so they always exercise your local changes — run `pnpm build` first, then:

```bash
pnpm --filter local-first-rag-notes-app-example dev
pnpm --filter local-first-rag-webgpu-radar-integration-example start
```

## Code style

- No comments explaining *what* code does — only *why*, when it's non-obvious (a constraint, an invariant, a workaround). Biome enforces formatting; there's no separate style guide beyond `biome.json`.
- Keep the chunk/embed/store layers independently testable: chunking is a pure function, the vector store is tested against `fake-indexeddb`, and `src/orchestrate.ts` is tested against a fixture embedder — none of the fast unit tests should need a real model download or a real browser.

## Releasing

Releases are tag-triggered (`.github/workflows/release.yml`): pushing a `v*` tag runs the full check suite, builds, and publishes to npm with provenance. Bump `version` in `package.json`, update `CHANGELOG.md`, then tag and push.
