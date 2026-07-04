import { defineConfig } from '@playwright/test';

// E2E smoke: the production bundle in a real Chromium. This is the one oracle that exercises the
// real Dom* wrappers and real IndexedDB; every other test swaps those for fakes. It is CI-run and
// pass/fail-readable by an agent; it is NOT a substitute for store tests (INVARIANTS rule 18).
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'pnpm build && pnpm preview --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
