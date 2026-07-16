import { test as base, expect, type Page } from '@playwright/test';

// The e2e telemetry surface. main.tsx arms these on window when navigator.webdriver is true
// (always, under Playwright) or ?telemetry=1. See .claude/skills/telemetry-as-oracle.
interface TelemetryWindow {
  __telemetry?: { dump(): string };
  __metrics?: { render(): string };
}

/**
 * Drop-in for @playwright/test's `test`: on failure it pulls the trace ring buffer out of the
 * page onto stdout, so a failing spec leaves the agent an event timeline, not just a DOM assertion.
 */
export const test = base.extend({
  page: async ({ page }, use, testInfo) => {
    await use(page);
    if (testInfo.status !== testInfo.expectedStatus) {
      const dump = await page
        .evaluate(() => (window as TelemetryWindow).__telemetry?.dump() ?? '(no __telemetry)')
        .catch(() => '(page unreachable: no telemetry dump)');
      console.log(`\n=== telemetry timeline (${testInfo.title}) ===\n${dump}\n===`);
    }
  },
});

export { expect };

/**
 * One prometheus scrape of the page. The DOM is optimistic and leads the effects, so a single
 * scrape under-counts: always assert via `expect.poll(() => scrapeMetrics(page))`.
 */
export function scrapeMetrics(page: Page): Promise<string> {
  return page.evaluate(
    () => (window as TelemetryWindow).__metrics?.render() ?? '(no __metrics)',
  );
}

/** The trace ring buffer, one line per event. Same optimism caveat as scrapeMetrics. */
export function dumpTrace(page: Page): Promise<string> {
  return page.evaluate(
    () => (window as TelemetryWindow).__telemetry?.dump() ?? '(no __telemetry)',
  );
}
