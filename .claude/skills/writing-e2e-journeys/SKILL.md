---
name: writing-e2e-journeys
description: How to add a step to the e2e suite (e2e/*.spec.ts) in this repo. Use whenever a change adds a user-visible journey, touches a Dom* service, boot wiring, or persistence. Encodes what belongs in e2e and what belongs in a store test.
---

# Writing an e2e journey

`pnpm test:e2e` is the only oracle that runs the production bundle in a real Chromium against real
IndexedDB and the real `Dom*` wrappers. Every other test swaps those for fakes. You cannot watch it.
You can read its pass/fail, and that is the whole point.

## What earns a step

A new user-visible journey. Boot, a keyboard path, a persistence round trip, a deep link, a reload.
Things a fake could lie about.

## What does not

Behaviour. Validation rules, computed values, error branches, ordering. Those are store tests
(INVARIANTS rule 18). If your journey reads like a store test with a browser attached, delete it and
write the store test.

The suite is a handful of journeys plus the telemetry pins, and it grows far slower than the app.

## Shape

```ts
test('persists through a reload and restores selection from the deep-link URL', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Groceries' })).toBeVisible();
  // ...act...
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Persist me' })).toBeVisible();
});
```

Rules:

- **Import `test` and `expect` from `./telemetry`, never from `@playwright/test` directly.** The
  wrapper is what pulls metrics and trace out of the page. A raw import silently opts out.
- **Name the test after the invariant it proves**, the way the store tests do. `boots: seeded lists
render and / selects nothing`, not `smoke test 3`.
- **Query by role and visible text.** `getByRole`, `getByPlaceholder`, `getByText`. No CSS selectors,
  no test ids. If a thing is hard to address, it is probably hard to use.
- **Assert with `expect(...).toBeVisible()` and let Playwright retry.** No `waitForTimeout`, no
  manual sleeps.
- **Each test gets a fresh browser context**, so a fresh IndexedDB. Journeys are independent and
  must not depend on each other's order.
- **Reloads race persistence.** The UI updates optimistically; the write lands later. Assert on
  something that only appears after the write before you reload, or you have written a flaky test.

## Before any input: wait for ready

Wait for a signal that the app is listening (a loading message gone, a ready attribute) before pressing anything. One build's "exit does not work in the browser" was its own e2e pressing a key before the game attached its listener.

Drive touch with real taps (`locator.tap()` in a project with `hasTouch`), not dispatched events: dispatching skips hit-testing and layout. For landscape phones, add a Playwright project from `devices['Pixel 7 landscape']`.

## Waiting for a write to land

The DOM updates before persistence does. Before a reload, wait for a signal that only appears after the write: the audit log counter (`Audit log (N)`) is one, because `TODO_PERSISTED` publishes after the put. See the reload journey in `e2e/smoke.spec.ts`.

## Adding one

1. Put the journey in `e2e/smoke.spec.ts`. New file only if you are adding a genuinely new surface.
2. Pull repeated setup into a local helper at the top of the file. See `createList`.
3. Run `pnpm test:e2e`. The `pretest:e2e` hook installs Chromium if it is missing.
4. Paste the result into the PR. It is a CI job too, so a red run blocks the merge either way.

## Reference

- Journeys: `e2e/smoke.spec.ts`
- Telemetry pins and the `test` / `expect` wrapper: `e2e/telemetry.spec.ts`, `e2e/telemetry.ts`
- Where e2e sits among the oracles: [agent-workflow](../agent-workflow/SKILL.md)
- Reading metrics and trace out of a run: [telemetry-as-oracle](../telemetry-as-oracle/SKILL.md)
