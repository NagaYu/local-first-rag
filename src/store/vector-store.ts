export interface StoredChunk {
  chunkId: string;
  docId: string;
  text: string;
  vector: Float32Array;
  metadata?: Record<string, unknown>;
}

export interface ScoredChunk {
  chunkId: string;
  docId: string;
  text: string;
  metadata?: Record<string, unknown>;
  score: number;
}

export interface VectorStore {
  /** Replaces all chunks belonging to `docId` with `chunks` in one transaction — this is the
   * incremental add/update path, no full-index rebuild. */
  upsertDocument(docId: string, chunks: StoredChunk[]): Promise<void>;
  /** Removes every chunk belonging to `docId`. No-op if the id isn't present. */
  removeDocument(docId: string): Promise<void>;
  /** Brute-force cosine similarity search (embeddings are unit-normalized by the embedder,
   * so this is a plain dot product). Adequate at personal-notes-app scale — see README for
   * why this store exists instead of sqlite-vec. */
  search(queryVector: Float32Array, topK: number): Promise<ScoredChunk[]>;
  clear(): Promise<void>;
  close(): void;
}

const DB_NAME_PREFIX = 'local-first-rag:';
const STORE_NAME = 'chunks';
const DOC_ID_INDEX = 'docId';

function promisify<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

function openDatabase(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(`${DB_NAME_PREFIX}${name}`, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'chunkId' });
        store.createIndex(DOC_ID_INDEX, 'docId', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function dotProduct(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    sum += (a[i] as number) * (b[i] as number);
  }
  return sum;
}

/**
 * Opens (creating if necessary) a persistent vector store backed by IndexedDB. All chunks
 * are loaded into an in-memory Map on open for fast brute-force search; every mutation
 * writes through to IndexedDB first so the in-memory copy and the persisted copy never
 * diverge, and a page reload just re-hydrates the same Map from what was written.
 */
export async function openVectorStore(name: string): Promise<VectorStore> {
  const db = await openDatabase(name);
  const cache = new Map<string, StoredChunk>();

  {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const all = await promisify(tx.objectStore(STORE_NAME).getAll());
    for (const chunk of all as StoredChunk[]) cache.set(chunk.chunkId, chunk);
  }

  async function deleteByDocId(docId: string): Promise<void> {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const index = tx.objectStore(STORE_NAME).index(DOC_ID_INDEX);
    const keys = await promisify(index.getAllKeys(IDBKeyRange.only(docId)));
    for (const key of keys) tx.objectStore(STORE_NAME).delete(key);
    await transactionDone(tx);
    for (const [chunkId, chunk] of cache) {
      if (chunk.docId === docId) cache.delete(chunkId);
    }
  }

  return {
    async upsertDocument(docId, chunks) {
      await deleteByDocId(docId);
      if (chunks.length === 0) return;

      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const chunk of chunks) store.put(chunk);
      await transactionDone(tx);

      for (const chunk of chunks) cache.set(chunk.chunkId, chunk);
    },

    async removeDocument(docId) {
      await deleteByDocId(docId);
    },

    async search(queryVector, topK) {
      const scored: ScoredChunk[] = [];
      for (const chunk of cache.values()) {
        scored.push({
          chunkId: chunk.chunkId,
          docId: chunk.docId,
          text: chunk.text,
          ...(chunk.metadata !== undefined ? { metadata: chunk.metadata } : {}),
          score: dotProduct(queryVector, chunk.vector),
        });
      }
      scored.sort((a, b) => b.score - a.score);
      return scored.slice(0, topK);
    },

    async clear() {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      await transactionDone(tx);
      cache.clear();
    },

    close() {
      db.close();
    },
  };
}
