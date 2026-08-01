---
name: testing-viewmodel
description: How to test a ViewModel (a *Store.ts class) in this repo. Use whenever adding or changing a store, or when a test feels like it needs the DOM (it doesn't). Encodes the invariants for tests.
---

# Testing a ViewModel

Construct the class with mocked dependencies. Call methods. Assert on observable state and getters. Done. No container, no DOM, no render.

**For agents:** this is the entire reason the architecture exists in a form you can usefully work in. You have no browser. You cannot click. You cannot see rendered output. A ViewModel test is the closest thing to "running the app" you get, and it is enough. Every behaviour that matters lives in a store, every store gets a test, the test is the evidence. See [`agent-workflow`](../agent-workflow/SKILL.md) for the workflow loop. **If you cannot write a test for a piece of code, you wrote it in the wrong layer. Move it.**

The rules are INVARIANTS.md rules 11 and 18. This skill makes them operational.

## The three layers

Pick the cheapest layer that can catch the failure, then stop.

| Layer          | Runs                           | Catches                                                                         | Where                                                |
| -------------- | ------------------------------ | ------------------------------------------------------------------------------- | ---------------------------------------------------- |
| Unit (default) | `pnpm test`, milliseconds      | Store and service logic                                                         | `*Store.test.ts` next to the store                   |
| Integration    | `pnpm test`, same run          | Container wiring, boot order, cross-store choreography through the bus          | `src/app/di.test.ts`, `src/app/app.scenario.test.ts` |
| E2E            | `pnpm test:e2e`, real Chromium | The production bundle booting, real `Dom*` wrappers, real IndexedDB persistence | the `e2e/` suite (smoke + telemetry), runs in CI     |

Nothing in any layer verifies look and feel. Layout, colour, spacing, animation stay human-review-only; flag them.

## The shape

```ts
import { describe, expect, it, vi } from 'vitest';
import { FooStore } from './FooStore';
import { AppBus } from '@/services/AppBus';
import { SilentLogger } from '@/services/Logger';
import { NoopMetrics } from '@/services/Metrics';
import { type ILocalData, InMemoryLocalData } from '@/services/LocalData';

describe('FooStore', () => {
  it('does the thing', async () => {
    // Arrange
    const bus = new AppBus(new SilentLogger(), new NoopMetrics());
    const data: ILocalData = new InMemoryLocalData();
    const store = new FooStore(bus, data);

    // Act
    await store.doTheThing();

    // Assert
    expect(store.count).toBe(1);
    expect(await data.get('counters', 'foo')).toBeDefined();
  });
});
```

Three blocks: arrange, act, assert. Visible at a glance. No test-specific setup file.

This skill is for per-store unit tests. They build their own bus and fakes and never touch the container. The one exception is the scenario test (`src/app/app.scenario.test.ts`), which boots the real graph through the container on purpose to exercise cross-store choreography. Use it second, after the unit test, when a change spans stores. See the `agent-workflow` skill for that loop.

## Banned in a \*Store.test.ts

| Banned                                                    | Why                                                 | Do this instead                                                          |
| --------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------ |
| `container.resolve(...)`                                  | Production wiring leaks into the test.              | `new FooStore(...mocks)`                                                 |
| `@testing-library/react`, `render`, `renderHook`, `act()` | If you need these, the logic is in the wrong layer. | Move the logic into a store                                              |
| `jest.mock` / `vi.mock` to replace modules globally       | Hides dependencies.                                 | Pass a plain object matching the interface                               |
| Reaching into private fields                              | Tests the implementation, not the contract.         | Assert on getters and method return values                               |
| Real `setTimeout` waits longer than ~10ms                 | Slow, flaky.                                        | Use a tiny delay or inject a `Clock` fake                                |
| Tests that import a view                                  | A store test pulls in JSX = wrong layer.            | Test only the store                                                      |
| One giant `beforeEach` setting up the world               | Hides what the test is actually about.              | Inline the arrange block in each test or in a small `function arrange()` |

## Choosing fakes

| Dependency type                                                   | Fake                                                                                                                                     |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Pure-data interface (`IClock`, `IIdGen`)                          | Plain object literal                                                                                                                     |
| Has methods you want to assert call counts on                     | `vi.fn()`-backed object                                                                                                                  |
| Small pure service (`AppBus`)                                     | Real instance (`new AppBus(new SilentLogger(), new NoopMetrics())`). The bus is small; mocking it is more work than constructing it.     |
| `ILogger`                                                         | `new SilentLogger()` from `@/services/Logger`. Use a real `new Logger()` with `setLevel('debug')` when you genuinely need to see output. |
| Has DOM or platform side-effects (`DomNavigation`, `DomKeyboard`) | Plain object literal stub of the interface                                                                                               |
| Transient locator                                                 | A plain object whose `resolve` hand-constructs the expected class                                                                        |

Reach for a mocking library only when you need call assertion. A plain object is enough most of the time.

## Async tests

- Async store methods are auto-wrapped as MobX flows (Babel transform). You can `await store.doIt()` and assert immediately afterwards; no `runInAction` needed.
- For awaited bus events: subscribe in the test, publish via `bus.publishAndWait(...)`, await the returned promise. The handler will have run by the time the await resolves.
- For thrown `DomainError` subclasses: `await expect(store.doIt()).rejects.toBeInstanceOf(ValidationError)`. Cleanest discrimination available, and it works exactly the way it reads.

### Work the constructor started

A store that loads at construction (`void this.hydrate()`) hands you no promise to await. Expose the
in-flight state as an observable flag the view already needs, then poll it in the test:

```ts
async function waitForHydration(store: XStore): Promise<void> {
  for (let i = 0; i < 50 && store.isHydrating; i++) {
    await new Promise((r) => setTimeout(r, 0));
  }
  if (store.isHydrating) throw new Error('hydration did not finish');
}
```

Three rules. The flag is real state the view binds to, not a test hook. The loop has a bound and
throws when it runs out, so a store that never settles fails loudly instead of hanging. Fakes are
instant, so the loop almost always exits on the first pass; the bound is there for the failure case.

Do not reach for fake timers, and do not export the promise just for the test. See
`src/views/TodoListsStore.test.ts`.

## When the test is hard

Three possible diagnoses:

1. **The store does too much.** Split it.
2. **The store reaches past its dependencies.** It calls `Date.now()` directly, or `window.location`. Hide the platform behind a service, inject the service, substitute a fake.
3. **The store has a hidden coupling.** It imports another store directly. Switch to constructor injection or the bus, depending on the relationship.

A hard test is the design talking back to you.

## What we do not test

- **Views.** They read observables and bind handlers; there is almost nothing in one that is not better tested at the store. A rare render smoke test with `@testing-library/react` is tolerated, once, and must not grow into a habit.
- **Tailwind classes, layout, colour.** Not the architecture's job. Human eyes.
- **The bus's internal queue mechanics.** `EventBus.test.ts` and `OrderedEventBus.test.ts` cover the contract; that is enough.

## Checklist for a new store test

1. Create `src/views/<Area>Store.test.ts` (mirror the store's path).
2. One `describe` per class, one `it` per behaviour. Name the invariant the test proves.
3. Three to six tests per store is typical. Thirty means the store is doing thirty things. Refactor.
4. Deterministic inputs come from the shipped fakes: `FakeClock` (`Clock.ts`), `SequentialIdGen` (`IdGen.ts`), `InMemoryLocalData` / `FailingLocalData` (`LocalData.ts`).
5. Run `pnpm test` and watch it pass.

## Reference

- Service-shape test: `src/services/AppBus.test.ts`
- Singleton store reacting to the bus: `src/views/ThemeStore.test.ts`
- Awaited bus consumer: `src/views/AuditLogStore.test.ts`
- Transient with rollback path: `src/views/transient/TodoItemStore.test.ts`
- Singleton coordinating transients: `src/views/TodoListsStore.test.ts`
- Cross-store choreography (integration): `src/app/app.scenario.test.ts`
- Real graph resolution + deep-link boot (integration): `src/app/di.test.ts`
- Real browser + real IndexedDB (e2e, CI): `e2e/smoke.spec.ts` and `e2e/telemetry.spec.ts`; adding to that layer: [writing-e2e-journeys](../writing-e2e-journeys/SKILL.md)
