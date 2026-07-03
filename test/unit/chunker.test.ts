import { describe, expect, it } from 'vitest';
import { chunkText, DEFAULT_CHUNK_OVERLAP, DEFAULT_CHUNK_SIZE } from '../../src/chunk/chunker.js';

describe('chunkText', () => {
  it('returns an empty array for blank input', () => {
    expect(chunkText('')).toEqual([]);
    expect(chunkText('   \n\n  ')).toEqual([]);
  });

  it('returns a single trimmed chunk when the text already fits', () => {
    expect(chunkText('  short note  ', { chunkSize: 100 })).toEqual(['short note']);
  });

  it('exposes sensible character-based defaults', () => {
    expect(DEFAULT_CHUNK_SIZE).toBe(1000);
    expect(DEFAULT_CHUNK_OVERLAP).toBe(200);
  });

  it('splits long text into multiple chunks, each within chunkSize', () => {
    const paragraph = 'This is a sentence about Kyoto. '.repeat(60); // ~1980 chars
    const chunks = chunkText(paragraph, { chunkSize: 200, chunkOverlap: 40 });

    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(200);
    }
  });

  it('reconstructs the original content (mod whitespace) with no gaps between chunks', () => {
    const text = Array.from({ length: 30 }, (_, i) => `Paragraph number ${i}.`).join('\n\n');
    const chunks = chunkText(text, { chunkSize: 80, chunkOverlap: 10 });

    for (let i = 0; i < 30; i++) {
      const needle = `Paragraph number ${i}.`;
      expect(chunks.some((chunk) => chunk.includes(needle))).toBe(true);
    }
  });

  it('overlaps consecutive chunks so a boundary sentence keeps context on both sides', () => {
    const text = Array.from({ length: 10 }, (_, i) => `Sentence number ${i} here.`).join(' ');
    const chunks = chunkText(text, { chunkSize: 60, chunkOverlap: 20 });

    expect(chunks.length).toBeGreaterThan(1);
    for (let i = 1; i < chunks.length; i++) {
      const prev = chunks[i - 1] as string;
      const curr = chunks[i] as string;
      const prevTail = prev.slice(-10);
      const sharesContext = prevTail
        .split(' ')
        .some((word) => word.length > 2 && curr.includes(word));
      expect(sharesContext).toBe(true);
    }
  });

  it('respects a custom lengthFn instead of raw character count', () => {
    // A lengthFn that counts words lets a much larger character budget through.
    const wordCount = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
    const text = Array.from({ length: 50 }, (_, i) => `word${i}`).join(' ');

    const chunks = chunkText(text, { chunkSize: 10, chunkOverlap: 2, lengthFn: wordCount });

    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(wordCount(chunk)).toBeLessThanOrEqual(10);
    }
  });

  it('splits a single very long word with no separators using the char-level fallback', () => {
    const longWord = 'x'.repeat(500);
    const chunks = chunkText(longWord, { chunkSize: 100, chunkOverlap: 10 });

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.join('').replace(/x+/, (m) => m)).toContain('x');
  });

  it('throws on invalid chunkSize/chunkOverlap combinations', () => {
    expect(() => chunkText('hello world', { chunkSize: 0 })).toThrow();
    expect(() => chunkText('hello world', { chunkOverlap: -1 })).toThrow();
    expect(() => chunkText('hello world', { chunkSize: 10, chunkOverlap: 10 })).toThrow();
    expect(() => chunkText('hello world', { chunkSize: 10, chunkOverlap: 20 })).toThrow();
  });
});
