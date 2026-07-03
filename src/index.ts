import { chunkText, DEFAULT_CHUNK_OVERLAP, DEFAULT_CHUNK_SIZE } from './chunk/chunker.js';
import { defaultCapabilityProvider } from './embed/capability.js';
import { createEmbedder, DEFAULT_DTYPE, DEFAULT_MODEL_ID } from './embed/model.js';
import { createIndexFromDeps } from './orchestrate.js';
import { openVectorStore } from './store/vector-store.js';
import type { CreateLocalIndexOptions, LocalIndex } from './types.js';

export const VERSION = '0.1.0';

export type {
  AddOptions,
  CapabilityProvider,
  ChunkerOptions,
  CreateLocalIndexOptions,
  Document,
  EmbeddingDtype,
  EmbeddingModelConfig,
  EmbedMode,
  ExecutionPath,
  LocalIndex,
  SearchOptions,
  SearchResult,
} from './types.js';
export {
  chunkText,
  DEFAULT_CHUNK_OVERLAP,
  DEFAULT_CHUNK_SIZE,
  DEFAULT_DTYPE,
  DEFAULT_MODEL_ID,
  defaultCapabilityProvider,
};

/**
 * Creates a local, persistent semantic index. Loads the embedding model (resolving
 * WebGPU-vs-WASM once via the capability hook) and opens its IndexedDB-backed store in
 * parallel, so a fresh page load pays both costs concurrently rather than back to back.
 */
export async function createLocalIndex(options: CreateLocalIndexOptions): Promise<LocalIndex> {
  const [embedder, store] = await Promise.all([
    createEmbedder(options.embedding),
    openVectorStore(options.name),
  ]);

  return createIndexFromDeps(options.name, embedder, store, options.chunking);
}
