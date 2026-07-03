# local-first-rag + webgpu-radar integration example

Shows the one optional integration point `local-first-rag` exposes: a generic, structural `CapabilityProvider` hook that an app can use to tell the embedding step whether to try WebGPU or go straight to WASM.

`local-first-rag` never imports `webgpu-radar` — there's no dependency on it anywhere in `local-first-rag`'s own `package.json`. If an app happens to have `webgpu-radar` installed, its `probe()` function already matches the shape `local-first-rag` expects, so it can be passed straight through:

```ts
import { probe } from 'webgpu-radar';
import { createLocalIndex } from 'local-first-rag';

const index = await createLocalIndex({
  name: 'my-notes',
  embedding: { capabilityProvider: { probe } },
});
```

No adapter function, no mapping layer — `webgpu-radar`'s real `ProbeResult` (`{ tier, reasons, environment, gpu, benchmarks, ... }`) is a structural superset of what `local-first-rag` reads (`{ tier, reasons }`), so it satisfies the interface as-is.

## Running this example

`webgpu-radar` isn't published to npm yet, so [`run.mjs`](./run.mjs) stands in a `fakeProbe()` matching its documented shape instead of adding a real dependency that would break `pnpm install` for everyone who clones this repo. Swap it for the real import once `webgpu-radar` is available.

```bash
pnpm install
pnpm build
pnpm --filter local-first-rag-webgpu-radar-integration-example start
```

This actually loads the real embedding model and reports back which execution path `local-first-rag` resolved to — including the fallback-to-WASM case if WebGPU isn't really usable in whatever environment you run it in, which proves the capability provider only ever *suggests* a path rather than forcing a broken one.
