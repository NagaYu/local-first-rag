import { beforeEach, describe, expect, it } from 'vitest';
import { createIndexFromDeps, type EmbedderLike } from '../../src/orchestrate.js';
import { openVectorStore, type VectorStore } from '../../src/store/vector-store.js';
import type { EmbedMode } from '../../src/types.js';

/**
 * A tiny deterministic "embedding": one dimension per known keyword, 1 if the (lowercased)
 * text contains that keyword, normalized to unit length. Good enough to make search ranking
 * meaningfully assertable without loading a real model.
 */
const VOCAB = ['kyoto', 'trip', 'coffee', 'python', 'recipe', 'ocean'];

function fixtureVector(text: string): Float32Array {
  const lower = text.toLowerCase();
  const raw: number[] = VOCAB.map((word) => (lower.includes(word) ? 1 : 0));
  const norm = Math.sqrt(raw.reduce((sum, x) => sum + x * x, 0)) || 1;
  return Float32Array.from(raw.map((x) => x / norm));
}

interface FixtureEmbedder extends EmbedderLike {
  calls: Array<{ texts: string[]; mode: EmbedMode | undefined }>;
}

function createFixtureEmbedder(): FixtureEmbedder {
  const calls: FixtureEmbedder['calls'] = [];
  return {
    executionPath: 'wasm',
    calls,
    async embedDocuments(texts, mode) {
      calls.push({ texts, mode });
      return texts.map(fixtureVector);
    },
    async embedQuery(text) {
      return fixtureVector(text);
    },
    async dispose() {},
  };
}

let dbCounter = 0;
async function freshStore(): Promise<VectorStore> {
  dbCounter += 1;
  return openVectorStore(`orchestrate-test-${dbCounter}`);
}

describe('createIndexFromDeps', () => {
  let embedder: FixtureEmbedder;
  let store: VectorStore;

  beforeEach(async () => {
    embedder = createFixtureEmbedder();
    store = await freshStore();
  });

  it('exposes the embedder execution path', () => {
    const index = createIndexFromDeps('notes', embedder, store);
    expect(index.executionPath).toBe('wasm');
  });

  it('add() chunks, embeds, and stores a document, then search() finds it', async () => {
    const index = createIndexFromDeps('notes', embedder, store);
    await index.add({ id: 'note-1', text: 'Our Kyoto trip was full of coffee shops.' });

    const results = await index.search('kyoto trip');
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ id: 'note-1' });
  });

  it('ranks results by relevance and honors topK', async () => {
    const index = createIndexFromDeps('notes', embedder, store);
    await index.add({ id: 'kyoto-note', text: 'Notes about our Kyoto trip.' });
    await index.add({ id: 'python-note', text: 'A python recipe for a web scraper.' });
    await index.add({ id: 'ocean-note', text: 'The ocean was calm on the coffee break.' });

    const results = await index.search('kyoto trip', { topK: 2 });
    expect(results).toHaveLength(2);
    expect(results[0]?.id).toBe('kyoto-note');
  });

  it('defaults add() to quick mode and addBatch() to full mode', async () => {
    const index = createIndexFromDeps('notes', embedder, store);

    await index.add({ id: 'note-1', text: 'short kyoto note' });
    expect(embedder.calls.at(-1)?.mode).toBe('quick');

    await index.addBatch([
      { id: 'note-2', text: 'another kyoto note' },
      { id: 'note-3', text: 'a python note' },
    ]);
    expect(embedder.calls.at(-1)?.mode).toBe('full');
  });

  it('addBatch() batches chunks across documents in one embedDocuments call', async () => {
    const index = createIndexFromDeps('notes', embedder, store);

    await index.addBatch([
      { id: 'note-2', text: 'a kyoto note' },
      { id: 'note-3', text: 'a python note' },
    ]);

    const fullModeCalls = embedder.calls.filter((c) => c.mode === 'full');
    expect(fullModeCalls).toHaveLength(1);
    expect(fullModeCalls[0]?.texts).toHaveLength(2);
  });

  it('an explicit mode option overrides the add()/addBatch() default', async () => {
    const index = createIndexFromDeps('notes', embedder, store);
    await index.add({ id: 'note-1', text: 'kyoto note' }, { mode: 'full' });
    expect(embedder.calls.at(-1)?.mode).toBe('full');
  });

  it('remove() deletes a document so it no longer appears in search results', async () => {
    const index = createIndexFromDeps('notes', embedder, store);
    await index.add({ id: 'note-1', text: 'kyoto trip notes' });
    await index.add({ id: 'note-2', text: 'python recipe notes' });

    await index.remove('note-1');

    const results = await index.search('kyoto trip', { topK: 10 });
    expect(results.map((r) => r.id)).not.toContain('note-1');
  });

  it('re-adding a document under the same id replaces its content (update semantics)', async () => {
    const index = createIndexFromDeps('notes', embedder, store);
    await index.add({ id: 'note-1', text: 'kyoto trip notes' });
    await index.add({ id: 'note-1', text: 'python recipe notes' });

    // Only note-1 exists, so the old chunk is only truly gone if the sole remaining
    // chunk's text is the new content, not the old.
    const results = await index.search('kyoto trip', { topK: 10 });
    expect(results).toHaveLength(1);
    expect(results[0]?.text).toBe('python recipe notes');
  });

  it('adding an empty-text document removes any prior version of it', async () => {
    const index = createIndexFromDeps('notes', embedder, store);
    await index.add({ id: 'note-1', text: 'kyoto trip notes' });
    await index.add({ id: 'note-1', text: '   ' });

    expect(await index.search('kyoto trip', { topK: 10 })).toEqual([]);
  });

  it('clear() empties the index', async () => {
    const index = createIndexFromDeps('notes', embedder, store);
    await index.add({ id: 'note-1', text: 'kyoto trip notes' });
    await index.clear();

    expect(await index.search('kyoto trip')).toEqual([]);
  });

  it('carries document metadata through to search results', async () => {
    const index = createIndexFromDeps('notes', embedder, store);
    await index.add({ id: 'note-1', text: 'kyoto trip notes', metadata: { pinned: true } });

    const [result] = await index.search('kyoto trip');
    expect(result?.metadata).toEqual({ pinned: true });
  });
});
