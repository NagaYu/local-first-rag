import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmbedder, DEFAULT_DTYPE, DEFAULT_MODEL_ID } from '../../src/embed/model.js';
import type { CapabilityProvider } from '../../src/types.js';

// createEmbedder loads the real Transformers.js pipeline — mocked here so device-selection
// and fallback logic can be tested fast, without downloading a model or a real browser.
// This is the ONLY place that logic is exercised; orchestrate.test.ts uses a fixture
// embedder that bypasses this module entirely, and the real pipeline is only exercised for
// real in the Playwright browser suite.
const pipelineMock = vi.fn();
vi.mock('@huggingface/transformers', () => ({
  pipeline: (...args: unknown[]) => pipelineMock(...args),
}));

function fakeExtractor() {
  return vi.fn(async (texts: string[]) => ({
    tolist: () => texts.map((text) => [text.length]),
  }));
}

function providerFor(tier: string): CapabilityProvider {
  return { probe: async () => ({ tier, reasons: [] }) };
}

beforeEach(() => {
  pipelineMock.mockReset();
});

describe('createEmbedder', () => {
  it('uses WASM when the capability provider reports a non-webgpu tier', async () => {
    pipelineMock.mockResolvedValueOnce(fakeExtractor());

    const embedder = await createEmbedder({ capabilityProvider: providerFor('wasm-basic') });

    expect(embedder.executionPath).toBe('wasm');
    expect(pipelineMock).toHaveBeenCalledTimes(1);
    expect(pipelineMock).toHaveBeenCalledWith('feature-extraction', DEFAULT_MODEL_ID, {
      device: 'wasm',
      dtype: DEFAULT_DTYPE,
    });
  });

  it('uses WebGPU when the capability provider reports a webgpu tier and loading succeeds', async () => {
    pipelineMock.mockResolvedValueOnce(fakeExtractor());

    const embedder = await createEmbedder({ capabilityProvider: providerFor('webgpu-full') });

    expect(embedder.executionPath).toBe('webgpu');
    expect(pipelineMock).toHaveBeenCalledTimes(1);
    expect(pipelineMock).toHaveBeenCalledWith('feature-extraction', DEFAULT_MODEL_ID, {
      device: 'webgpu',
      dtype: DEFAULT_DTYPE,
    });
  });

  it('falls back to WASM when a WebGPU load throws, instead of failing outright', async () => {
    pipelineMock.mockRejectedValueOnce(new Error('no WebGPU adapter in this environment'));
    pipelineMock.mockResolvedValueOnce(fakeExtractor());

    const embedder = await createEmbedder({ capabilityProvider: providerFor('webgpu-full') });

    expect(embedder.executionPath).toBe('wasm');
    expect(pipelineMock).toHaveBeenCalledTimes(2);
    expect(pipelineMock).toHaveBeenNthCalledWith(1, 'feature-extraction', DEFAULT_MODEL_ID, {
      device: 'webgpu',
      dtype: DEFAULT_DTYPE,
    });
    expect(pipelineMock).toHaveBeenNthCalledWith(2, 'feature-extraction', DEFAULT_MODEL_ID, {
      device: 'wasm',
      dtype: DEFAULT_DTYPE,
    });
  });

  it('never even attempts WebGPU when the capability provider reports a non-webgpu tier', async () => {
    pipelineMock.mockResolvedValueOnce(fakeExtractor());

    await createEmbedder({ capabilityProvider: providerFor('wasm-simd') });

    expect(pipelineMock).toHaveBeenCalledTimes(1);
    expect(pipelineMock).not.toHaveBeenCalledWith(
      'feature-extraction',
      DEFAULT_MODEL_ID,
      expect.objectContaining({ device: 'webgpu' }),
    );
  });

  it('pins dtype to q8 by default so WebGPU and WASM download the same size', async () => {
    pipelineMock.mockResolvedValueOnce(fakeExtractor());
    await createEmbedder({ capabilityProvider: providerFor('webgpu-full') });
    expect(DEFAULT_DTYPE).toBe('q8');
    expect(pipelineMock).toHaveBeenCalledWith(
      'feature-extraction',
      DEFAULT_MODEL_ID,
      expect.objectContaining({ dtype: 'q8' }),
    );
  });

  it('respects a custom dtype override', async () => {
    pipelineMock.mockResolvedValueOnce(fakeExtractor());
    await createEmbedder({ dtype: 'fp16', capabilityProvider: providerFor('wasm-basic') });
    expect(pipelineMock).toHaveBeenCalledWith('feature-extraction', DEFAULT_MODEL_ID, {
      device: 'wasm',
      dtype: 'fp16',
    });
  });

  it('respects a custom model id', async () => {
    pipelineMock.mockResolvedValueOnce(fakeExtractor());
    await createEmbedder({
      model: 'Xenova/bge-small-en-v1.5',
      capabilityProvider: providerFor('wasm-basic'),
    });
    expect(pipelineMock).toHaveBeenCalledWith(
      'feature-extraction',
      'Xenova/bge-small-en-v1.5',
      expect.anything(),
    );
  });

  it('embeds documents one call at a time in quick mode', async () => {
    const extractor = fakeExtractor();
    pipelineMock.mockResolvedValueOnce(extractor);
    const embedder = await createEmbedder({ capabilityProvider: providerFor('wasm-basic') });

    await embedder.embedDocuments(['a', 'bb', 'ccc'], 'quick');

    expect(extractor).toHaveBeenCalledTimes(3);
    expect(extractor).toHaveBeenNthCalledWith(1, ['a'], { pooling: 'mean', normalize: true });
    expect(extractor).toHaveBeenNthCalledWith(3, ['ccc'], { pooling: 'mean', normalize: true });
  });

  it('batches documents up to 32 per call in full mode', async () => {
    const extractor = fakeExtractor();
    pipelineMock.mockResolvedValueOnce(extractor);
    const embedder = await createEmbedder({ capabilityProvider: providerFor('wasm-basic') });

    const texts = Array.from({ length: 70 }, (_, i) => `text-${i}`);
    await embedder.embedDocuments(texts, 'full');

    expect(extractor).toHaveBeenCalledTimes(3);
    expect(extractor.mock.calls[0]?.[0]).toHaveLength(32);
    expect(extractor.mock.calls[1]?.[0]).toHaveLength(32);
    expect(extractor.mock.calls[2]?.[0]).toHaveLength(6);
  });

  it('applies documentPrefix and queryPrefix before embedding', async () => {
    const extractor = fakeExtractor();
    pipelineMock.mockResolvedValueOnce(extractor);
    const embedder = await createEmbedder({
      documentPrefix: 'doc: ',
      queryPrefix: 'query: ',
      capabilityProvider: providerFor('wasm-basic'),
    });

    await embedder.embedDocuments(['hello']);
    await embedder.embedQuery('world');

    expect(extractor).toHaveBeenNthCalledWith(1, ['doc: hello'], {
      pooling: 'mean',
      normalize: true,
    });
    expect(extractor).toHaveBeenNthCalledWith(2, ['query: world'], {
      pooling: 'mean',
      normalize: true,
    });
  });
});
