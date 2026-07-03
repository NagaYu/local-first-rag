import type { CapabilityProvider } from '../types.js';

/**
 * Built-in default: a cheap `navigator.gpu` presence check, deliberately not a full
 * adapter/device request (that's a heavier async round trip better suited to a real probe
 * library). This is enough to pick an execution path without adding latency before the
 * embedding model even starts loading.
 *
 * If `webgpu-radar` (or any equivalent) is installed in the consuming app, pass its `probe`
 * function directly — `{ probe: webgpuRadar.probe }` already satisfies `CapabilityProvider`
 * structurally, no adapter code required.
 */
export const defaultCapabilityProvider: CapabilityProvider = {
  async probe() {
    const hasWebGpu =
      typeof navigator !== 'undefined' &&
      'gpu' in navigator &&
      (navigator as Navigator & { gpu?: unknown }).gpu != null;

    return {
      tier: hasWebGpu ? 'webgpu-full' : 'wasm-basic',
      reasons: [hasWebGpu ? 'navigator.gpu is present' : 'navigator.gpu is not present'],
    };
  },
};
