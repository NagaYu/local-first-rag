import { beforeEach, describe, expect, it } from 'vitest';
import type { StoredChunk } from '../../src/store/vector-store.js';
import { openVectorStore } from '../../src/store/vector-store.js';

function vec(...values: number[]): Float32Array {
  return Float32Array.from(values);
}

function chunk(
  overrides: Partial<StoredChunk> & Pick<StoredChunk, 'chunkId' | 'docId'>,
): StoredChunk {
  return {
    text: overrides.chunkId,
    vector: vec(1, 0, 0),
    ...overrides,
  };
}

// Each test gets a fresh IndexedDB database name so fake-indexeddb's persistent in-memory
// registry doesn't leak state between tests (it otherwise persists across `open()` calls
// within a process, same as a real browser origin would across reloads).
let dbCounter = 0;
function freshName(): string {
  dbCounter += 1;
  return `test-${dbCounter}`;
}

describe('openVectorStore', () => {
  it('returns no results when empty', async () => {
    const store = await openVectorStore(freshName());
    expect(await store.search(vec(1, 0, 0), 5)).toEqual([]);
    store.close();
  });

  it('adds a document and finds it by nearest-vector search', async () => {
    const store = await openVectorStore(freshName());
    await store.upsertDocument('doc-1', [
      chunk({ chunkId: 'doc-1::0', docId: 'doc-1', vector: vec(1, 0, 0), text: 'about cats' }),
    ]);

    const results = await store.search(vec(1, 0, 0), 5);
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ chunkId: 'doc-1::0', docId: 'doc-1', text: 'about cats' });
    expect(results[0]?.score).toBeCloseTo(1, 5);
    store.close();
  });

  it('ranks closer vectors above farther ones and respects topK', async () => {
    const store = await openVectorStore(freshName());
    await store.upsertDocument('doc-a', [
      chunk({ chunkId: 'doc-a::0', docId: 'doc-a', vector: vec(1, 0, 0), text: 'exact match' }),
    ]);
    await store.upsertDocument('doc-b', [
      chunk({
        chunkId: 'doc-b::0',
        docId: 'doc-b',
        vector: vec(0.7, 0.7, 0),
        text: 'somewhat related',
      }),
    ]);
    await store.upsertDocument('doc-c', [
      chunk({ chunkId: 'doc-c::0', docId: 'doc-c', vector: vec(0, 0, 1), text: 'unrelated' }),
    ]);

    const results = await store.search(vec(1, 0, 0), 2);
    expect(results).toHaveLength(2);
    expect(results.map((r) => r.chunkId)).toEqual(['doc-a::0', 'doc-b::0']);
    expect(results[0]?.score).toBeGreaterThan(results[1]?.score ?? Number.POSITIVE_INFINITY);
  });

  it("replaces all of a document's chunks on re-add (update semantics, no stale chunks)", async () => {
    const store = await openVectorStore(freshName());
    await store.upsertDocument('doc-1', [
      chunk({ chunkId: 'doc-1::0', docId: 'doc-1', vector: vec(1, 0, 0), text: 'old version' }),
      chunk({
        chunkId: 'doc-1::1',
        docId: 'doc-1',
        vector: vec(0, 1, 0),
        text: 'old version part 2',
      }),
    ]);

    // New version has only one, differently-keyed chunk.
    await store.upsertDocument('doc-1', [
      chunk({ chunkId: 'doc-1::0', docId: 'doc-1', vector: vec(0, 0, 1), text: 'new version' }),
    ]);

    const results = await store.search(vec(0, 0, 1), 10);
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ chunkId: 'doc-1::0', text: 'new version' });
  });

  it('removes a document and all of its chunks', async () => {
    const store = await openVectorStore(freshName());
    await store.upsertDocument('doc-1', [
      chunk({ chunkId: 'doc-1::0', docId: 'doc-1', vector: vec(1, 0, 0) }),
      chunk({ chunkId: 'doc-1::1', docId: 'doc-1', vector: vec(0, 1, 0) }),
    ]);
    await store.upsertDocument('doc-2', [
      chunk({ chunkId: 'doc-2::0', docId: 'doc-2', vector: vec(0, 0, 1) }),
    ]);

    await store.removeDocument('doc-1');

    const results = await store.search(vec(1, 1, 1), 10);
    expect(results.map((r) => r.docId)).toEqual(['doc-2']);
  });

  it('is a no-op to remove a document id that was never added', async () => {
    const store = await openVectorStore(freshName());
    await expect(store.removeDocument('does-not-exist')).resolves.not.toThrow();
  });

  it('clears every document', async () => {
    const store = await openVectorStore(freshName());
    await store.upsertDocument('doc-1', [chunk({ chunkId: 'doc-1::0', docId: 'doc-1' })]);
    await store.upsertDocument('doc-2', [chunk({ chunkId: 'doc-2::0', docId: 'doc-2' })]);

    await store.clear();

    expect(await store.search(vec(1, 0, 0), 10)).toEqual([]);
  });

  it('carries metadata through to search results', async () => {
    const store = await openVectorStore(freshName());
    await store.upsertDocument('doc-1', [
      chunk({
        chunkId: 'doc-1::0',
        docId: 'doc-1',
        vector: vec(1, 0, 0),
        metadata: { title: 'Kyoto trip' },
      }),
    ]);

    const [result] = await store.search(vec(1, 0, 0), 1);
    expect(result?.metadata).toEqual({ title: 'Kyoto trip' });
  });

  it('persists data across reopening the same named store (simulated reload)', async () => {
    const name = freshName();
    const store = await openVectorStore(name);
    await store.upsertDocument('doc-1', [
      chunk({ chunkId: 'doc-1::0', docId: 'doc-1', vector: vec(1, 0, 0), text: 'survives reload' }),
    ]);
    store.close();

    const reopened = await openVectorStore(name);
    const results = await reopened.search(vec(1, 0, 0), 1);
    expect(results[0]).toMatchObject({ chunkId: 'doc-1::0', text: 'survives reload' });
    reopened.close();
  });
});

describe('openVectorStore isolation', () => {
  beforeEach(() => {
    dbCounter += 1000;
  });

  it('does not mix chunks between differently-named stores', async () => {
    const storeA = await openVectorStore(freshName());
    const storeB = await openVectorStore(freshName());

    await storeA.upsertDocument('doc-1', [
      chunk({ chunkId: 'doc-1::0', docId: 'doc-1', vector: vec(1, 0, 0) }),
    ]);

    expect(await storeB.search(vec(1, 0, 0), 10)).toEqual([]);
    storeA.close();
    storeB.close();
  });
});
