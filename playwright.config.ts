import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;

/**
 * Real-browser tests live in test/browser. They download the actual
 * embedding model and need WebGPU, so Chromium is launched with the flags
 * that enable it in headless CI environments, and the timeout is generous
 * to allow for a cold model download on the first run.
 *
 * The test harness page (test/browser/fixtures/index.html) loads the built
 * library from /dist and @huggingface/transformers' browser build from
 * /node_modules via an import map — `webServer` serves the repo root so both
 * are reachable without a bundler in the harness itself. Run `pnpm build`
 * before `pnpm test:browser` so /dist exists.
 */
export default defineConfig({
  testDir: 'test/browser',
  timeout: 300_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  webServer: {
    command: 'node scripts/serve-static.mjs',
    port: PORT,
    reuseExistingServer: !process.env.CI,
  },
  use: {
    ...devices['Desktop Chrome'],
    baseURL: `http://localhost:${PORT}`,
    launchOptions: {
      args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan'],
    },
  },
});
