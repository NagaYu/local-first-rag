import { expect, test } from '@playwright/test';

/**
 * Confirms the whole point of local-first persistence: a page reload does not lose the
 * index. Re-creates `createLocalIndex` with the same name after reload (a fresh embedder
 * load + a fresh IndexedDB open, exactly like a real page load) and checks the previously
 * added document is still searchable without being re-added.
 */
test('survives a page reload without re-adding documents', async ({ page }) => {
  const indexName = `persistence-${Math.random().toString(36).slice(2)}`;

  await page.goto('/test/browser/fixtures/index.html');
  await page.waitForFunction(() => window.__ready === true);

  await page.evaluate(async (name) => {
    const index = await window.createLocalIndex({ name });
    await index.add({
      id: 'kyoto-trip',
      text: 'Our trip to Kyoto was full of bamboo forests, old temples, and quiet gardens.',
    });
    await index.close();
  }, indexName);

  await page.reload();
  await page.waitForFunction(() => window.__ready === true);

  const results = await page.evaluate(async (name) => {
    const index = await window.createLocalIndex({ name });
    return index.search('trip to Kyoto', { topK: 1 });
  }, indexName);

  expect(results).toHaveLength(1);
  expect(results[0]?.id).toBe('kyoto-trip');
});
