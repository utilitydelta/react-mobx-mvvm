---
name: mocking-and-fakes
description: How to mock services and fake platform dependencies (localStorage, IndexedDB, matchMedia, fetch, anything window.* or document.*) in this repo. Use whenever adding a service that wraps a platform API, or when a test feels like it needs a global stub.
---

# Mocking and fakes

The rule, in one line: **wrap the platform API in a small domain service, ship an in-memory fake next to the real implementation, never globally stub anything.**

Wrap at the smallest useful _domain_ interface, not the platform surface. IndexedDB is dozens of types; what a store needs is "save this, load these, delete that": the five methods of `ILocalData`. The real implementation hides the IDB machinery, the fake hides a `Map`, and no test ever sees IDB.

The tell that this is working: the repo has **no global test setup file**. `ThemeStore` once read `window.localStorage` directly and needed a global `matchMedia` stub; wrapping both as services deleted the stub and the setup file with it. If you find yourself adding a global stub, the code under test should grow a service dependency instead.

## Three tiers, in order of preference

1. **Plain object literal** that satisfies the interface. Default.
2. **In-memory class** shipped in the same file as the real implementation.
3. **Library-level mock** (`fake-indexeddb`, `msw`). Last resort, one file at most.

## When to ship an in-memory fake (tier 2)

You are adding a new service that wraps a platform API (`window.*`, `document.*`, IndexedDB, fetch, Notification, etc.). Two outputs every time, the real implementation and the fake, in the same file:

```ts
// src/services/Foo.ts
import { token } from '@/infrastructure/container';

export interface IFoo {
  // The SMALLEST useful domain surface. Not the raw platform API.
  get(key: string): Promise<X | undefined>;
  put(key: string, value: X): Promise<void>;
  // ...
}

export const TOKEN_IFoo = token<IFoo>('IFoo');

export class Foo implements IFoo {
  // Real impl. Wraps window.foo, idb, fetch, whatever.
}

/** In-memory fake. Shipped next to the real one on purpose. */
export class InMemoryFoo implements IFoo {
  private data = new Map<string, X>();
  async get(key: string): Promise<X | undefined> {
    return this.data.get(key);
  }
  async put(key: string, value: X): Promise<void> {
    this.data.set(key, value);
  }
}
```

The in-memory class is part of the contract. A consumer of `IFoo` picks either implementation without knowing the difference.

## When to use a literal (tier 1)

No shipped fake fits, and the test wants per-test setup or call assertions. Build it inline:

```ts
const localData: ILocalData = {
  get: async () => undefined,
  put: vi.fn(async () => {}),
  delete: async () => {},
  all: async () => [],
};
```

Promote to a class (tier 2) when the second test would copy the literal.

## When to reach for `fake-indexeddb` (tier 3)

Only when the **real wrapper itself** must construct in Node. Two files do, through `fake-indexeddb/auto`: `src/app/di.test.ts`, so the full production graph can resolve, and `src/services/LocalData.test.ts`, which proves a real IndexedDB failure arrives as `ServerError` (the wrapper translates; a store never sees a `DOMException`). Every other unit test uses `InMemoryLocalData`, and the real wrapper's actual behaviour against real IndexedDB is proven by the e2e smoke suite (`e2e/smoke.spec.ts`) in a real browser.

## Banned

| Banned                                                         | Why                                                          | Do this instead                                        |
| -------------------------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------ |
| `vi.mock('window', ...)` / `jest.mock` of a global             | Invisible at the test site; debugging is hell.               | Inject a service, fake the service.                    |
| Adding a global test setup file to stub a platform API         | The store has a hard dep on the platform. The smell is real. | Extract a `Dom*` service, fake it per test.            |
| `fake-indexeddb` / `msw` / similar in the default test setup   | Slow, indirect; tests the wrapper instead of the behaviour.  | In-memory class implementing the domain interface.     |
| Mocking the bus                                                | It is small and pure. A real instance is easier.             | `new AppBus(new SilentLogger(), new NoopMetrics())`.   |
| Mocking `Date.now()` / `crypto.randomUUID()` globally          | Brittle across timezones and runners.                        | Inject `IClock` / `IIdGen`, fake per test.             |
| Snapshot tests of rendered components                          | Tests the JSX, not the behaviour. Breaks on every CSS tweak. | Behaviour lives in stores; assert on observable state. |
| Mocking `import.meta.env` or other module-level globals        | Same problem as `vi.mock('window')`.                         | Inject a config service if you really need it.         |
| Setting test state via `--global-setup` files                  | Hidden coupling between tests.                               | Each test arranges what it needs explicitly.           |
| Using a real `localStorage`, `sessionStorage`, or IDB in tests | State leaks between tests.                                   | In-memory fake.                                        |

## The audit

If a test feels like it needs a library-level mock, stop and answer in order:

1. **Is the store doing this work itself?** If yes, the work belongs in a service. Extract.
2. **Should a `Dom*` service already exist for this?** Probably yes. Add it. Wrap the platform at the smallest useful interface.
3. **Do I need the real wrapper tested?** If yes, that is one integration test in one file using tier 3. Every other test stays on tier 1 or 2.

## The shipped fakes

Every platform-wrapping service exports its fake from the same file, never from `__mocks__/` or `test-helpers/`. Use these before writing a literal:

| Real                    | Fake                                                      | Notes                                                                                                                                                                                                                   |
| ----------------------- | --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `LocalData` (IndexedDB) | `InMemoryLocalData`, `FailingLocalData`, `GatedLocalData` | `FailingLocalData` rejects every write with `ServerError`; `GatedLocalData` holds each op until `release()` or `release(true)`, to pin an exact interleaving; reads block too, so read final state from the inner store |
| `Clock`                 | `FakeClock`                                               | Monotonic timestamps from a seed, zero latency                                                                                                                                                                          |
| `IdGen`                 | `SequentialIdGen`                                         | `id-1`, `id-2`, ... prefix configurable                                                                                                                                                                                 |
| `LocalStorage`          | `InMemoryLocalStorage`                                    | Map-backed                                                                                                                                                                                                              |
| `DomTheme`              | `InMemoryDomTheme`                                        | Includes a `triggerSystemChange` test helper                                                                                                                                                                            |
| `DomPrompt`             | `InMemoryDomPrompt`                                       | Set `next` to script the answer; `asked` records questions                                                                                                                                                              |
| `DomNavigation`         | `InMemoryDomNavigation`                                   | Construct with an initial path; publishes `URL_CHANGED` like the real one; counts `reloads`                                                                                                                             |
| `DomKeyboard`           | `InMemoryDomKeyboard`                                     | `press(key, mods)` publishes `KEY_DOWN` once `start()` ran                                                                                                                                                              |
| `DomUnhandledErrors`    | `InMemoryDomUnhandledErrors`                              | `report(error)` delivers an error like an unhandled rejection                                                                                                                                                           |
| `Logger`                | `SilentLogger`, `CaptureLogger`                           | `SilentLogger` discards; `CaptureLogger` records to `lines` and prints, so a red run shows the timeline                                                                                                                 |

## Reference

- `src/services/LocalStorage.ts`: minimal three-method service, two implementations, the pattern at its smallest
- `src/views/ThemeStore.test.ts`: uses three in-memory fakes, zero global stubs
- No global test setup. The repo deliberately has no `vitest.setup.ts`. If you need cross-file test infrastructure, ask why first.
- The worked IndexedDB example IS `src/services/LocalData.ts`: read the real file, not a transcription of it.
