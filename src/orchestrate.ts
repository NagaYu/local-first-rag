import { chunkText } from './chunk/chunker.js';
import type { StoredChunk, VectorStore } from './store/vector-store.js';
import type { ChunkerOptions, Document, EmbedMode, ExecutionPath, LocalIndex } from './types.js';

/** The subset of `Embedder` the orchestration logic needs — kept minimal and separate from
 * `embed/model.ts` so tests can supply a small deterministic fixture embedder instead of
 * loading the real Transformers.js pipeline. */
export interface EmbedderLike {
  readonly executionPath: ExecutionPath;
  embedDocuments(texts: string[], mode?: EmbedMode): Promise<Float32Array[]>;
  embedQuery(text: string): Promise<Float32Array>;
  dispose(): Promise<void>;
}

function toChunkId(docId: string, index: number): string {
  return `${docId}::${index}`;
}

/**
 * Builds the public `LocalIndex` surface on top of an already-constructed embedder and
 * store. This is the seam that keeps `createLocalIndex` (which always loads the real
 * embedding model over the network) separate from the orchestration logic itself — chunk
 * flattening, quick/full batching, and result mapping are all real business logic that unit
 * tests exercise directly against a fixture embedder, with no model download involved.
 */
export function createIndexFromDeps(
  name: string,
  embedder: EmbedderLike,
  store: VectorStore,
  chunking?: ChunkerOptions,
): LocalIndex {
  async function indexDocuments(docs: Document[], mode: EmbedMode): Promise<void> {
    const withChunks = docs.map((doc) => ({
      doc,
      pieces: chunkText(doc.text, chunking),
    }));

    // Chunks are flattened across every document in this call before embedding, so a
    // `full`-mode addBatch() genuinely batches across documents (not just within one),
    // which is where the throughput win over `quick` mode actually comes from.
    const allPieces = withChunks.flatMap(({ pieces }) => pieces);
    const allVectors = allPieces.length > 0 ? await embedder.embedDocuments(allPieces, mode) : [];

    let cursor = 0;
    for (const { doc, pieces } of withChunks) {
      const vectors = allVectors.slice(cursor, cursor + pieces.length);
      cursor += pieces.length;

      if (pieces.length === 0) {
        // Empty text after trimming: treat as "nothing to index" and drop any prior
        // version of this document rather than leaving stale chunks behind.
        await store.removeDocument(doc.id);
        continue;
      }

      const storedChunks: StoredChunk[] = pieces.map((text, i) => ({
        chunkId: toChunkId(doc.id, i),
        docId: doc.id,
        text,
        vector: vectors[i] as Float32Array,
        ...(doc.metadata !== undefined ? { metadata: doc.metadata } : {}),
      }));
      await store.upsertDocument(doc.id, storedChunks);
    }
  }

  return {
    name,
    executionPath: embedder.executionPath,

    async add(doc, addOptions) {
      await indexDocuments([doc], addOptions?.mode ?? 'quick');
    },

    async addBatch(docs, addOptions) {
      await indexDocuments(docs, addOptions?.mode ?? 'full');
    },

    async remove(id) {
      await store.removeDocument(id);
    },

    async search(query, searchOptions) {
      const topK = searchOptions?.topK ?? 5;
      const queryVector = await embedder.embedQuery(query);
      const results = await store.search(queryVector, topK);
      return results.map((result) => ({
        id: result.docId,
        chunkId: result.chunkId,
        score: result.score,
        text: result.text,
        ...(result.metadata !== undefined ? { metadata: result.metadata } : {}),
      }));
    },

    async clear() {
      await store.clear();
    },

    async close() {
      store.close();
      await embedder.dispose();
    },
  };
}
