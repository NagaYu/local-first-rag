/** A caller-supplied piece of text to index, identified by an id that's stable across updates. */
export interface Document {
  id: string;
  text: string;
  metadata?: Record<string, unknown>;
}

/** Execution mode for embedding work, mirroring the quick/full vocabulary used elsewhere
 * in this portfolio (e.g. webgpu-radar's `probe()`): `quick` favors low latency to the
 * first result (a single note as the user types), `full` favors throughput by batching
 * many chunks into larger inference calls (bulk import). */
export type EmbedMode = 'quick' | 'full';

export interface AddOptions {
  mode?: EmbedMode;
}

export interface SearchOptions {
  /** Number of ranked results to return. */
  topK?: number;
}

export interface SearchResult {
  /** id of the source document this chunk came from. */
  id: string;
  /** id of the specific chunk that matched. */
  chunkId: string;
  /** Cosine similarity in [-1, 1] (in practice [0, 1] for normalized text embeddings). */
  score: number;
  /** The matched chunk's text, for display/snippeting. */
  text: string;
  metadata?: Record<string, unknown>;
}

/**
 * Which backend actually ran the embedding model. Surfaced so a consuming app can tell
 * the user "indexing is slower on this device" instead of the degradation being silent.
 */
export type ExecutionPath = 'webgpu' | 'wasm';

/**
 * Generic, structural capability-detection hook. Deliberately NOT importing `webgpu-radar` —
 * any object shaped like this works, including `{ probe: webgpuRadarInstance.probe }` passed
 * straight through, since `webgpu-radar`'s real `ProbeResult` is a structural superset of the
 * shape required here (it has `tier: string` and `reasons: string[]` plus more fields, and its
 * `probe(options?)` accepts an optional options object). If nothing is supplied, a basic
 * `navigator.gpu`-presence check is used (see `embed/capability.ts`).
 */
export interface CapabilityProvider {
  probe(options?: { mode?: EmbedMode }): Promise<{ tier: string; reasons?: string[] }>;
}

/** Transformers.js quantization levels supported by feature-extraction ONNX exports. */
export type EmbeddingDtype = 'fp32' | 'fp16' | 'q8' | 'int8' | 'uint8' | 'q4';

export interface EmbeddingModelConfig {
  /** Hugging Face model id. Defaults to `Supabase/gte-small` — see embed/model.ts for why. */
  model?: string;
  /** Weight quantization. Defaults to `q8` for a small, predictable download on every path. */
  dtype?: EmbeddingDtype;
  /** Prepended to documents before embedding, for models trained with asymmetric instructions
   * (e.g. BGE/E5-style models). The default model needs neither prefix. */
  documentPrefix?: string;
  /** Prepended to search queries before embedding. See `documentPrefix`. */
  queryPrefix?: string;
  capabilityProvider?: CapabilityProvider;
}

export interface ChunkerOptions {
  /** Target maximum chunk length, as measured by `lengthFn`. Default 1000 (characters). */
  chunkSize?: number;
  /** Overlap between consecutive chunks, as measured by `lengthFn`. Default 200 (characters). */
  chunkOverlap?: number;
  /** Length measure used against `chunkSize`/`chunkOverlap`. Defaults to `string.length`
   * (character count) so chunking stays synchronous and testable without loading a model.
   * Pass a tokenizer-based function for token-accurate chunking against a specific model. */
  lengthFn?: (text: string) => number;
  /** Ordered separators tried from largest to smallest structural unit; '' means "split
   * anywhere" and guarantees termination. Rarely needs overriding. */
  separators?: string[];
}

export interface CreateLocalIndexOptions {
  /** Used as the persistence key (e.g. IndexedDB database name) so multiple indexes can
   * coexist in the same origin. */
  name: string;
  chunking?: ChunkerOptions;
  embedding?: EmbeddingModelConfig;
}

export interface LocalIndex {
  readonly name: string;
  /** Which backend the embedding model actually runs on, resolved once at creation time. */
  readonly executionPath: ExecutionPath;
  /** Add or replace (by id) a single document. Chunks, embeds, and persists it. */
  add(doc: Document, options?: AddOptions): Promise<void>;
  /** Add or replace many documents. Defaults to `mode: 'full'` (batched) for throughput. */
  addBatch(docs: Document[], options?: AddOptions): Promise<void>;
  /** Remove a document (and all of its chunks) by id. No-op if the id isn't present. */
  remove(id: string): Promise<void>;
  search(query: string, options?: SearchOptions): Promise<SearchResult[]>;
  /** Remove every document from the index. */
  clear(): Promise<void>;
  /** Release the underlying storage connection. The persisted data itself is untouched. */
  close(): Promise<void>;
}
