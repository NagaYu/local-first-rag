# local-first-rag

> Member of the local-first suite: an in-browser semantic search library. See the suite core ([local-first-llm](https://github.com/NagaYu/local-first-llm)) for the suite map.

[![CI](https://github.com/NagaYu/local-first-rag/actions/workflows/ci.yml/badge.svg)](https://github.com/NagaYu/local-first-rag/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/local-first-rag.svg)](https://www.npmjs.com/package/local-first-rag)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)

Semantic search over your own text, entirely inside the browser. No server, no accounts, no network calls once the embedding model is cached.

## The problem this solves

The pieces for fully local, in-browser semantic search already exist and are individually solid: [Transformers.js](https://github.com/huggingface/transformers.js) can generate text embeddings client-side (with a WebGPU backend), and IndexedDB can persist vectors client-side. What's missing is the layer that wires them together with sensible defaults — chunk size, embedding model choice, index persistence, incremental updates — so you don't have to hand-assemble that pipeline and make a dozen small decisions before you can build a notes app, a journaling app, or a personal knowledge base with working search.

`local-first-rag` is that layer: three operations — **embed**, **index**, **search** — with defaults you can use as-is or override.

## Quickstart

```bash
npm install local-first-rag
```

```ts
import { createLocalIndex } from 'local-first-rag';

const index = await createLocalIndex({ name: 'my-notes' });

await index.add({ id: 'note-1', text: 'Long note content here...' }); // chunked internally
await index.add({ id: 'note-2', text: '...' });

const results = await index.search('what did I write about the trip to Kyoto?', { topK: 5 });
// results: ranked matches with score, source id, and matched chunk text
```

That's it — no backend, no API key. The index persists across page reloads (IndexedDB), and survives a reload without re-adding anything.

See [`examples/notes-app`](./examples/notes-app) for a small, complete app built on this.

## How it works

### Chunking

Long text is split before embedding so a single note doesn't get squashed into one vector that blurs together unrelated sentences. The default splits on paragraph → sentence → word boundaries (falling back to a hard character split only for pathological input like one very long word), targeting **1000 characters per chunk with 200 characters of overlap** — roughly 250 tokens at ~4 characters/token, comfortably under the default model's 512-token limit while keeping chunks small enough for precise retrieval. The overlap keeps a sentence that lands on a chunk boundary from losing context on either side.

Both numbers, and the length function itself, are configurable:

```ts
await createLocalIndex({
  name: 'my-notes',
  chunking: { chunkSize: 500, chunkOverlap: 50 },
});
```

### Embedding model

Default: [`Supabase/gte-small`](https://huggingface.co/Supabase/gte-small) — MIT-licensed, 384 dimensions, ~34MB quantized ONNX weights, 512-token context.

This was picked over the more commonly-defaulted `Xenova/all-MiniLM-L6-v2` because it scores higher on MTEB retrieval benchmarks at a comparable size and download cost — MiniLM is a 2021 model, and several current sources now specifically advise against it as a default for new projects. `gte-small` was chosen over BGE/E5-style alternatives (`Xenova/bge-small-en-v1.5`, `Snowflake/snowflake-arctic-embed-s`), which score similarly or slightly better, because those require prepending a query-side instruction string for good results (asymmetric embeddings) — `gte-small` needs no prefix, so `add()`/`search()` stay exactly as simple as the quickstart above with no hidden prompt-engineering baked in. It's also already proven at effectively this exact workload: Supabase ships this model for their own edge-function embedding pipeline.

Swap it for anything Transformers.js supports:

```ts
await createLocalIndex({
  name: 'my-notes',
  embedding: {
    model: 'Xenova/bge-small-en-v1.5',
    queryPrefix: 'Represent this sentence for searching relevant passages: ',
  },
});
```

Transformers.js also quietly defaults to `fp32` weights on WebGPU but `q8` on WASM — left alone, that means the WebGPU path would download ~4x more data than the WASM path for the same model. `local-first-rag` pins `dtype: 'q8'` by default so the download is small and identical either way; override it via `embedding.dtype` if you want the fp16/fp32 quality tradeoff.

### Quick vs. full embedding mode

- `index.add(doc)` defaults to **quick** mode: embeds a document's chunks immediately, optimized for low latency to the first result — the right choice for a single note as the user finishes typing.
- `index.addBatch(docs)` defaults to **full** mode: flattens chunks across every document in the batch and embeds them together in larger batches, optimized for throughput — the right choice for bulk import.

Either method accepts an explicit `{ mode }` override if you want the other tradeoff.

### WebGPU, WASM, and the capability hook

Embeddings run on WebGPU when it's available and fall back to WASM otherwise — including a genuine runtime fallback (not just a capability guess) if a WebGPU load actually throws. Which path got used is exposed as `index.executionPath` (`'webgpu' | 'wasm'`), so your app can surface something honest to the user instead of silently going slower:

```ts
if (index.executionPath === 'wasm') {
  showBanner('Indexing is slower on this device.');
}
```

By default, the decision is a cheap `navigator.gpu`-presence check. If [`webgpu-radar`](https://github.com/NagaYu/webgpu-radar) happens to be installed in your app, you can pass its `probe` straight through — no adapter code needed, since its real result shape is a structural superset of what `local-first-rag` reads:

```ts
import { probe } from 'webgpu-radar';

await createLocalIndex({
  name: 'my-notes',
  embedding: { capabilityProvider: { probe } },
});
```

`local-first-rag` has zero dependency on `webgpu-radar` — it's not even listed as an optional peer dependency. See [`examples/webgpu-radar-integration`](./examples/webgpu-radar-integration) for a runnable demonstration of this hook.

### Persistence

Chunks and their vectors are stored in IndexedDB, loaded into memory on open, and searched by brute-force cosine similarity (embeddings are unit-normalized, so it's a plain dot product). Adding, updating, or removing a document only ever touches that document's own chunks — never a full-index rebuild.

This is a deliberate choice over `sqlite-vec` in the browser: as of this writing, running `sqlite-vec` client-side means statically compiling it into a custom SQLite WASM binary yourself (there's no turnkey, actively-maintained npm package for it yet — `sqlite-vec`'s own browser/WASM support is still alpha, and the community forks either only target Node or haven't been updated in months). A flat, IndexedDB-backed vector store with brute-force search is simple, has no cross-origin-isolation requirements, and is fully adequate at the scale this library targets — a personal notes app with hundreds to low-thousands of chunks, not a server-side index over millions of vectors.

## Prior art and differentiation

This package doesn't replace [Transformers.js](https://github.com/huggingface/transformers.js) or [`sqlite-vec`](https://github.com/asg017/sqlite-vec) — it's the integration and defaults layer built on top of the idea both pioneered (running real ML inference and vector search entirely client-side). Full credit to both projects for the underlying primitives that make this possible.

General-purpose vector databases (Pinecone, Weaviate, Qdrant, Faiss) solve a different problem: server-side vector search at large scale, for many users' data. `local-first-rag` is specifically for the case where all of that runs inside one user's browser, over their own data, with no server involved — different scale, different deployment model, not a competing product.

## Testing

- Fast unit tests (`pnpm test`) cover chunking, index add/update/remove semantics, and search ranking against small fixture vectors — no model download, safe to run on every commit.
- A real browser suite (`pnpm test:browser`, via Playwright) downloads the actual default embedding model, indexes real documents, and verifies both search quality and that the index survives a page reload. This is slow by nature and runs on a separate, less frequent CI trigger — see [`.github/workflows/browser.yml`](./.github/workflows/browser.yml).

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md).

## Local-first suite

This repository is a member of the local-first suite.

- Suite core: [local-first-llm](https://github.com/NagaYu/local-first-llm)
- Full list of suite repositories and their roles: [Suite map](https://github.com/NagaYu/local-first-llm#suite-map)

Related (not part of the suite):

- [local-first-rag-apple](https://github.com/NagaYu/local-first-rag-apple) — a derivative of this library for Apple platforms.
- [local-rag-packer-demo](https://github.com/NagaYu/local-rag-packer-demo) — a companion demo.

## License

MIT — see [LICENSE](./LICENSE).
