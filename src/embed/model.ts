import { pipeline } from '@huggingface/transformers';
import type { EmbeddingModelConfig, EmbedMode, ExecutionPath } from '../types.js';
import { defaultCapabilityProvider } from './capability.js';

/**
 * Supabase/gte-small: MIT-licensed, 384-dim, 512-token context, ~34MB quantized ONNX.
 * Chosen over the more common Xenova/all-MiniLM-L6-v2 default because it scores higher on
 * MTEB retrieval tasks at a comparable size, and over BGE/E5-style alternatives (which score
 * similarly or slightly better) because it needs no query/document instruction prefix — the
 * add()/search() API stays exactly as simple as the README's quickstart with no hidden
 * prompt-engineering baked in. It's also already proven at effectively this exact workload:
 * Supabase ships it for their own edge-function embedding pipeline. See README for the full
 * comparison against Xenova/bge-small-en-v1.5 and Snowflake/snowflake-arctic-embed-s, which
 * are documented, swappable alternatives via `embedding.model` for callers who do want
 * retrieval-tuned quality and don't mind the prefix + slightly larger download.
 */
export const DEFAULT_MODEL_ID = 'Supabase/gte-small';

/**
 * Transformers.js defaults to `fp32` weights unless the resolved device is `wasm` (which
 * defaults to `q8`) — left alone, that means the WebGPU path silently downloads ~4x more
 * data (133MB vs 34MB for the default model) than the WASM path. Pinning `q8` explicitly
 * keeps the download small and identical regardless of which execution path gets chosen.
 */
export const DEFAULT_DTYPE = 'q8';

/** Full-mode batches are capped so one very large bulk import doesn't hold the entire
 * corpus's tensors in memory at once; still far more batched than quick mode's batch-of-1. */
const FULL_MODE_BATCH_SIZE = 32;

export interface Embedder {
  readonly executionPath: ExecutionPath;
  readonly modelId: string;
  embedDocuments(texts: string[], mode?: EmbedMode): Promise<Float32Array[]>;
  embedQuery(text: string): Promise<Float32Array>;
  dispose(): Promise<void>;
}

interface FeatureExtractor {
  (
    texts: string[],
    options: { pooling: 'mean'; normalize: true },
  ): Promise<{ tolist(): number[][] }>;
  dispose?: () => Promise<void>;
}

async function loadExtractor(
  modelId: string,
  dtype: string,
  device: 'webgpu' | 'wasm',
): Promise<FeatureExtractor> {
  return (await pipeline('feature-extraction', modelId, {
    device,
    dtype: dtype as never,
  })) as unknown as FeatureExtractor;
}

/**
 * Creates an embedder for `config`, resolving the execution path once up front: the
 * capability provider (or the built-in navigator.gpu check) is consulted, and if it
 * indicates WebGPU, loading is attempted there first with a real fallback to WASM if that
 * load throws — so a stale/overly-optimistic capability signal degrades gracefully instead
 * of failing outright.
 */
export async function createEmbedder(config: EmbeddingModelConfig = {}): Promise<Embedder> {
  const modelId = config.model ?? DEFAULT_MODEL_ID;
  const dtype = config.dtype ?? DEFAULT_DTYPE;
  const documentPrefix = config.documentPrefix ?? '';
  const queryPrefix = config.queryPrefix ?? '';
  const capabilityProvider = config.capabilityProvider ?? defaultCapabilityProvider;

  const probeResult = await capabilityProvider.probe({ mode: 'quick' });
  const shouldTryWebGpu = probeResult.tier.startsWith('webgpu');

  let executionPath: ExecutionPath;
  let extractor: FeatureExtractor;
  if (shouldTryWebGpu) {
    try {
      extractor = await loadExtractor(modelId, dtype, 'webgpu');
      executionPath = 'webgpu';
    } catch {
      extractor = await loadExtractor(modelId, dtype, 'wasm');
      executionPath = 'wasm';
    }
  } else {
    extractor = await loadExtractor(modelId, dtype, 'wasm');
    executionPath = 'wasm';
  }

  async function runExtraction(texts: string[]): Promise<Float32Array[]> {
    if (texts.length === 0) return [];
    const output = await extractor(texts, { pooling: 'mean', normalize: true });
    return output.tolist().map((row) => Float32Array.from(row));
  }

  return {
    executionPath,
    modelId,
    async embedDocuments(texts, mode = 'full') {
      const prefixed = texts.map((text) => documentPrefix + text);
      if (mode === 'quick') {
        const results: Float32Array[] = [];
        for (const text of prefixed) {
          const [vector] = await runExtraction([text]);
          if (vector) results.push(vector);
        }
        return results;
      }
      const results: Float32Array[] = [];
      for (let i = 0; i < prefixed.length; i += FULL_MODE_BATCH_SIZE) {
        const batch = prefixed.slice(i, i + FULL_MODE_BATCH_SIZE);
        results.push(...(await runExtraction(batch)));
      }
      return results;
    },
    async embedQuery(text) {
      const [vector] = await runExtraction([queryPrefix + text]);
      if (!vector) throw new Error('Failed to embed query: model returned no output');
      return vector;
    },
    async dispose() {
      await extractor.dispose?.();
    },
  };
}
