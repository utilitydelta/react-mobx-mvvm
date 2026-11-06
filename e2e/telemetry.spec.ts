import { test, expect, scrapeMetrics, dumpTrace } from './telemetry';

// Poll every metric read (expect.poll): the DOM is optimistic and leads persistence.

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

  await expect
    .poll(() => scrapeMetrics(page))
    .toContain('app_bus_published_total{event="TODO_PERSISTED"} 2\n');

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

  await expect.poll(() => scrapeMetrics(page)).toContain('# HELP app_bus_published_total');

  await expect.poll(() => dumpTrace(page)).toContain('bus.TODO_PERSISTED');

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
