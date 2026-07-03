import { expect, test } from '@playwright/test';

/**
 * The one real, end-to-end test the brief calls for: downloads the actual default embedding
 * model over the network, indexes a handful of real documents, and checks that a natural-
 * language query returns the topically-matching document first. Slow by nature (model
 * download + WASM/WebGPU init) — kept off the fast per-PR unit suite, see .github/workflows.
 */
test('indexes real documents and returns sensible ranked search results', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  await page.goto('/test/browser/fixtures/index.html');
  await page.waitForFunction(() => window.__ready === true);

  const outcome = await page.evaluate(async () => {
    const index = await window.createLocalIndex({
      name: `e2e-${Math.random().toString(36).slice(2)}`,
    });

    await index.addBatch([
      {
        id: 'kyoto-trip',
        text: 'Our trip to Kyoto was full of bamboo forests, old temples, and quiet gardens. We spent an afternoon wandering Arashiyama and drinking matcha.',
      },
      {
        id: 'pasta-recipe',
        text: 'A simple weeknight pasta: garlic, olive oil, chili flakes, and a handful of parmesan. Ready in fifteen minutes.',
      },
      {
        id: 'standup-notes',
        text: 'Monday engineering standup: the sprint backlog is on track, and the on-call rotation starts next week.',
      },
    ]);

    const results = await index.search('what did I write about my trip to Japan?', { topK: 3 });
    return { executionPath: index.executionPath, results };
  });

  expect(pageErrors).toEqual([]);
  expect(['webgpu', 'wasm']).toContain(outcome.executionPath);
  expect(outcome.results.length).toBeGreaterThan(0);
  expect(outcome.results[0]?.id).toBe('kyoto-trip');

  // The topically unrelated document should rank behind the match, not above it.
  const kyotoScore = outcome.results.find((r) => r.id === 'kyoto-trip')?.score ?? -1;
  const pastaScore = outcome.results.find((r) => r.id === 'pasta-recipe')?.score ?? -1;
  expect(kyotoScore).toBeGreaterThan(pastaScore);
});
