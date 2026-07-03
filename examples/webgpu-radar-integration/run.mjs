// Demonstrates the optional CapabilityProvider hook: local-first-rag never imports
// webgpu-radar itself, but a consuming app can pass its probe() straight through, since
// webgpu-radar's real ProbeResult shape (`{ tier, reasons, ... }`) already satisfies
// local-first-rag's CapabilityProvider interface structurally — no adapter code required.
//
// webgpu-radar isn't published to npm yet, so this script stands in a `fakeProbe` that
// matches its real, documented return shape, rather than adding a dependency that would
// break `pnpm install` for anyone who clones this repo. In a real app, replace this with
// `import { probe } from 'webgpu-radar'` and pass it the same way.
import 'fake-indexeddb/auto'; // Node has no IndexedDB; a real browser provides one natively.
import { createLocalIndex } from 'local-first-rag';

async function fakeProbe() {
  return {
    tier: 'webgpu-full',
    reasons: ['stand-in for webgpu-radar — replace with the real package in a real app'],
  };
}

// This is the entire integration — no wrapper, no mapping function.
const capabilityProvider = { probe: fakeProbe };

const index = await createLocalIndex({
  name: 'webgpu-radar-integration-example',
  embedding: { capabilityProvider },
});

console.log('capability provider reported tier: webgpu-full');
console.log(`local-first-rag resolved executionPath: ${index.executionPath}`);
console.log(
  index.executionPath === 'webgpu'
    ? '-> WebGPU was actually usable in this environment.'
    : "-> WebGPU wasn't actually usable here (e.g. no GPU access in this environment), so " +
        'local-first-rag fell back to WASM automatically instead of failing outright — the ' +
        'capability provider only ever gets to suggest a path, never to force a broken one.',
);

await index.close();
