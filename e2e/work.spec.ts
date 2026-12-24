import { type Page } from '@playwright/test';
import { test, expect } from './telemetry';

// Counts executed code, not time. V8 stops counting optimised code, hence the flags.
test.use({
  launchOptions: { args: ['--js-flags=--no-opt --no-maglev --no-sparkplug'] },
});

async function openListOf(page: Page, n: number): Promise<void> {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Groceries' })).toBeVisible();
  await page.evaluate(
    (count) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('react-mobx-mvvm');
        open.onerror = () => reject(open.error!);
        open.onsuccess = () => {
          const tx = open.result.transaction(['lists', 'items'], 'readwrite');
          tx.objectStore('lists').put({ id: 'big', name: 'Big' }, 'big');
          for (let i = 0; i < count; i++) {
            const id = `i${i}`;
            tx.objectStore('items').put({ id, listId: 'big', label: id, done: false }, id);
          }
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
        };
      }),
    n,
  );
  await page.goto('/list/big');
  await expect(page.getByText(`${n} remaining`)).toBeVisible();
}

async function work(page: Page, act: () => Promise<void>): Promise<number> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.startPreciseCoverage', { callCount: true, detailed: true });
  await act();
  const { result } = await cdp.send('Profiler.takePreciseCoverage');
  await cdp.detach();
  return result
    .filter((r) => r.url.includes('/assets/'))
    .flatMap((r) => r.functions.flatMap((f) => f.ranges))
    .reduce((sum, r) => sum + r.count, 0);
}

async function measure(page: Page, n: number) {
  await openListOf(page, n);
  const blink = await work(page, () => page.waitForTimeout(50));
  const pause = await work(page, () => page.waitForTimeout(600));
  const keystroke = await work(page, async () => {
    await page.getByPlaceholder('Add an item…').press('a');
    await page.waitForTimeout(100);
  });
  const toggle = await work(page, async () => {
    await page.getByRole('checkbox').first().click();
    await expect(page.getByText(`${n - 1} remaining`)).toBeVisible();
    await expect(page.getByText('saving…')).toBeHidden();
  });
  return { idle: pause - blink, keystroke, toggle };
}

test('an idle page does nothing, and one action does not redo every row', async ({ page }) => {
  const small = await measure(page, 100);
  const large = await measure(page, 400);
  const perRow = (key: 'keystroke' | 'toggle') => (large[key] - small[key]) / 300;
  const seen = JSON.stringify({ small, large });
  expect(large.idle, `idle work ${seen}`).toBeLessThan(100);
  expect(perRow('keystroke'), `keystroke work ${seen}`).toBeLessThan(10);
  // The remaining count reads every row once; rendering every row costs about 400 each.
  expect(perRow('toggle'), `toggle work ${seen}`).toBeLessThan(200);
});
