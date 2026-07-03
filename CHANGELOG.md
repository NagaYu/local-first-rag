# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-07-03

### Added

- Initial release: `createLocalIndex()` with `add`, `addBatch`, `remove`, `search`, `clear`, and `close`.
- Chunking (`chunk/chunker.ts`) with configurable size/overlap and an injectable length function.
- Embedding (`embed/model.ts`) via Transformers.js, defaulting to `Supabase/gte-small`, with quick/full modes and a WebGPU-with-WASM-fallback execution path reported via `index.executionPath`.
- Optional, structural `CapabilityProvider` hook (`embed/capability.ts`) with a built-in `navigator.gpu`-presence default — no dependency on `webgpu-radar`.
- IndexedDB-backed vector store (`store/vector-store.ts`) with incremental add/update/remove and brute-force cosine search.
- `examples/notes-app` and `examples/webgpu-radar-integration`.
