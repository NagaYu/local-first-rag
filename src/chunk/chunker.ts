import type { ChunkerOptions } from '../types.js';

/**
 * Default chunk size/overlap are measured in characters, not tokens, so chunking stays
 * synchronous and can be unit-tested without loading a real tokenizer. At roughly 4
 * characters per token for English text, 1000 characters is ~250 tokens: comfortably under
 * the default embedding model's 512-token limit (leaving headroom for other models with
 * shorter limits), while still small enough to keep retrieval granularity useful — a chunk
 * that spans an entire long note would blur together unrelated sentences and hurt ranking.
 * The 200-character (20%) overlap keeps a sentence that lands on a chunk boundary from being
 * orphaned without context in either neighboring chunk.
 */
export const DEFAULT_CHUNK_SIZE = 1000;
export const DEFAULT_CHUNK_OVERLAP = 200;

/**
 * Tried largest structural unit first. '' (split anywhere) is last and guarantees the
 * recursion terminates even for pathological input (e.g. one very long word).
 */
const DEFAULT_SEPARATORS = ['\n\n', '\n', '. ', ' ', ''];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Splits on `separator` but keeps it attached to the preceding piece, so re-joining the
 * returned pieces with '' reconstructs the original string exactly. */
function splitKeepingDelimiter(text: string, separator: string): string[] {
  if (separator === '') return Array.from(text);
  const pattern = new RegExp(`(?<=${escapeRegExp(separator)})`);
  return text.split(pattern).filter((piece) => piece.length > 0);
}

function recursiveSplit(
  text: string,
  separators: readonly string[],
  chunkSize: number,
  lengthFn: (text: string) => number,
): string[] {
  if (lengthFn(text) <= chunkSize || separators.length === 0) return [text];

  const [separator, ...rest] = separators;
  const parts = splitKeepingDelimiter(text, separator as string);
  const pieces: string[] = [];
  for (const part of parts) {
    if (lengthFn(part) > chunkSize) {
      pieces.push(...recursiveSplit(part, rest, chunkSize, lengthFn));
    } else {
      pieces.push(part);
    }
  }
  return pieces;
}

/** Greedily packs atomic pieces (each already <= chunkSize) into chunks, carrying trailing
 * pieces from the previous chunk forward as overlap. */
function mergePieces(
  pieces: readonly string[],
  chunkSize: number,
  chunkOverlap: number,
  lengthFn: (text: string) => number,
): string[] {
  const chunks: string[] = [];
  let buffer: string[] = [];
  let bufferLength = 0;

  const flush = () => {
    if (buffer.length === 0) return;
    const chunk = buffer.join('').trim();
    if (chunk.length > 0) chunks.push(chunk);
  };

  for (const piece of pieces) {
    const pieceLength = lengthFn(piece);
    if (bufferLength + pieceLength > chunkSize && buffer.length > 0) {
      flush();

      const overlap: string[] = [];
      let overlapLength = 0;
      for (let i = buffer.length - 1; i >= 0; i--) {
        const candidate = buffer[i] as string;
        const candidateLength = lengthFn(candidate);
        if (overlapLength + candidateLength > chunkOverlap) break;
        overlap.unshift(candidate);
        overlapLength += candidateLength;
      }
      buffer = overlap;
      bufferLength = overlapLength;
    }
    buffer.push(piece);
    bufferLength += pieceLength;
  }
  flush();

  return chunks;
}

/** Splits `text` into overlapping chunks ready for embedding. Returns an empty array for
 * blank input, and a single chunk (verbatim, trimmed) when the whole text already fits. */
export function chunkText(text: string, options: ChunkerOptions = {}): string[] {
  const chunkSize = options.chunkSize ?? DEFAULT_CHUNK_SIZE;
  // When only chunkSize is customized, scale the default overlap with it (capped at the
  // usual 200) instead of blindly applying the size-1000 default, which could otherwise
  // exceed a much smaller custom chunkSize and trip the validation below for no reason.
  const chunkOverlap =
    options.chunkOverlap ?? Math.min(DEFAULT_CHUNK_OVERLAP, Math.floor(chunkSize * 0.2));
  const lengthFn = options.lengthFn ?? ((s: string) => s.length);
  const separators = options.separators ?? DEFAULT_SEPARATORS;

  if (chunkSize <= 0) throw new Error('chunkSize must be greater than 0');
  if (chunkOverlap < 0) throw new Error('chunkOverlap must be greater than or equal to 0');
  if (chunkOverlap >= chunkSize) throw new Error('chunkOverlap must be smaller than chunkSize');

  const trimmed = text.trim();
  if (trimmed.length === 0) return [];
  if (lengthFn(trimmed) <= chunkSize) return [trimmed];

  const pieces = recursiveSplit(trimmed, separators, chunkSize, lengthFn);
  return mergePieces(pieces, chunkSize, chunkOverlap, lengthFn);
}
