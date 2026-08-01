import { test, expect, scrapeMetrics, dumpTrace } from './telemetry';

// Proves the telemetry extraction contract against the production bundle: the page arms
// window.__metrics / window.__telemetry under Playwright (navigator.webdriver), and a real
// journey converges into the prometheus exposition and the trace ring buffer.
//
// POLL RULE: the DOM is optimistic and leads the persistence effects, so a read-once scrape
// under-counts. Every metric assertion goes through expect.poll(() => scrapeMetrics(page)).
//
// Needles carry the trailing newline render() guarantees per line, so "} 2" cannot
// substring-match a "} 20".

test('add + toggle journey converges in metrics and narrates on the trace ring buffer', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Groceries' }).click();

  await page.getByPlaceholder('Add an item…').fill('Milk');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Milk' })).toBeVisible();

  await page.getByRole('checkbox').check();
  await expect(page.getByText('0 remaining')).toBeVisible();

  // One bus publish per persisted mutation: add + toggle.
  await expect
    .poll(() => scrapeMetrics(page))
    .toContain('app_bus_published_total{event="TODO_PERSISTED"} 2\n');

  // Both mutations went through the real IndexedDB wrapper as puts on the items store.
  await expect
    .poll(() => scrapeMetrics(page))
    .toContain('local_data_ops_total{op="put",store="items"} 2\n');

  // The simulated ~220ms latency lands past the 100ms bucket: nothing under 100, all under +Inf.
  await expect
    .poll(() => scrapeMetrics(page))
    .toContain('local_data_op_duration_ms_bucket{op="put",store="items",le="100"} 0\n');
  await expect
    .poll(() => scrapeMetrics(page))
    .toContain('local_data_op_duration_ms_bucket{op="put",store="items",le="+Inf"} 2\n');

  // The metric catalog renders into the exposition.
  await expect.poll(() => scrapeMetrics(page)).toContain('# HELP app_bus_published_total');

  // The production BusNarrator narrating in a real browser: the ring buffer carries the journey.
  await expect.poll(() => dumpTrace(page)).toContain('bus.TODO_PERSISTED');

  // Agents read the run, not the browser: leave the converged exposition on stdout.
  console.log(
    `\n=== final metrics scrape (telemetry journey) ===\n${await scrapeMetrics(page)}\n===`,
  );
});

test('real visitors get a disarmed page: no telemetry surface without webdriver', async ({
  page,
}) => {
  // Playwright always sets navigator.webdriver true; shadow it to impersonate a real visitor.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => false, configurable: true });
  });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Groceries' })).toBeVisible();

  const armed = await page.evaluate(() => ({
    telemetry: typeof (window as { __telemetry?: unknown }).__telemetry,
    metrics: typeof (window as { __metrics?: unknown }).__metrics,
  }));
  expect(armed).toEqual({ telemetry: 'undefined', metrics: 'undefined' });
});
