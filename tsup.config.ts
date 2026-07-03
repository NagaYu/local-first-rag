import { defineConfig } from 'tsup';

/**
 * Single entry point — the whole pipeline (chunk, embed, store) is small
 * enough that splitting it into subpath exports would just add import-graph
 * complexity without a real tree-shaking win. @huggingface/transformers stays
 * external since it's a real (not bundled) dependency the consumer installs.
 */
export default defineConfig({
  entry: {
    index: 'src/index.ts',
  },
  format: ['esm', 'cjs'],
  dts: true,
  sourcemap: true,
  clean: true,
  target: 'es2022',
  treeshake: true,
  external: ['@huggingface/transformers'],
});
