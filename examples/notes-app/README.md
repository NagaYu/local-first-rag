# local-first-rag notes-app example

A minimal notes app demonstrating `local-first-rag`: add notes, then semantically search them. Everything — chunking, embedding, and the vector index — runs in this browser tab. No server, no account.

## Run it

From the repo root:

```bash
pnpm install
pnpm build              # builds the library this example depends on
pnpm example:notes-app  # or: pnpm --filter local-first-rag-notes-app-example dev
```

Then open the printed local URL. The first load downloads the embedding model (~34MB); after that it's cached by the browser.

## What to look at

- [`src/main.ts`](./src/main.ts) — the entire integration: `createLocalIndex`, `add`, `search`, and reading `executionPath` to show a WebGPU/WASM status message.
- Add a couple of notes, then reload the page and search again — no re-adding required. The semantic index persisted itself via IndexedDB; this app's own `localStorage` list of notes is only used to render the "All notes" UI, not to feed the index.
