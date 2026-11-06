# react-mobx-mvvm

[![ci](https://github.com/utilitydelta/react-mobx-mvvm/actions/workflows/ci.yml/badge.svg)](https://github.com/utilitydelta/react-mobx-mvvm/actions/workflows/ci.yml)

**React hooks were a mistake for application state. This repo is the off-ramp.**

MVVM the way WPF did it in 2006, minus the part WPF got wrong. React is the view layer and nothing more; JSX is the part WPF wished it had. A working showcase and a starting point: copy it, keep `src/infrastructure/`, replace the todo demo.

- ViewModels are plain TypeScript classes (`*Store.ts`). Private fields, public getters, methods that mutate. `makeAutoObservable(this)` and you're done.
- Views are short `observer()` components (the demo's run 30 to 60 lines). Resolve a store, read properties, bind methods. No `useCallback`, no `useMemo`, no `memo()`; MobX tracks exactly what each component reads.
- DI is a small hand-rolled factory container. No decorators, no `reflect-metadata`, no library. `src/app/di.ts` reads as the dependency graph.
- Browser APIs are injected services. `window.history` behind `DomNavigation`, `keydown` behind `DomKeyboard`, `window.prompt` behind `DomPrompt`. No router, no shortcut library, no toast library.
- Async is async/await. A Babel transform wraps async store methods as MobX flows. No thunks, no sagas, no query keys, no `runInAction` litter.
- Tests render nothing. Construct the store with fakes, call a method, assert. Milliseconds. No DOM, no `act()`, no `renderHook`.
- Telemetry is an oracle, not a dashboard. A hand-rolled metrics registry and a bus-fed trace timeline, both landing in ordinary test output with no extra tooling. Built for agents debugging without a browser.

## The code you actually write

A store owns the behaviour, optimistic update and rollback included:

```ts
// src/views/transient/TodoItemStore.ts (trimmed)
export class TodoItemStore {
  private _done = false;

  constructor(
    private bus: IAppBus,
    private localData: ILocalData,
  ) {
    makeAutoObservable(this);
  }

  get done(): boolean {
    return this._done;
  }

  toggleDone = async (): Promise<void> => {
    this._done = !this._done; // optimistic
    try {
      await this.localData.put('items', this._id, this.toPlain());
    } catch (cause) {
      this._done = !this._done; // rollback
      if (cause instanceof ServerError) {
        this.bus.toast('error', `Could not save: ${cause.message}`);
      } else {
        throw cause;
      }
    }
  };
}
```

The view binds to it and does nothing else:

```tsx
// src/views/transient/TodoItemView.tsx (trimmed)
export const TodoItemView = observer(({ item, onRemove }: Props) => (
  <li>
    <input type="checkbox" checked={item.done} onChange={item.toggleDone} />
    {item.label}
    <button onClick={() => void onRemove(item.id)}>✕</button>
  </li>
));
```

And the failure path is a real test, not a hope:

```ts
it('toggleDone rolls back when persistence throws ServerError', async () => {
  const store = new TodoItemStore(
    new AppBus(new SilentLogger(), new NoopMetrics()),
    new FailingLocalData(),
  );
  store.init('list-1', 'item-1', 'Buy milk', false);
  await store.toggleDone();
  expect(store.done).toBe(false);
});
```

## Why not hooks

This repo uses none. Not for app state, not for a draft, not for a focus ref. Why so strict?

- `useEffect` has a deceiving API, so it becomes the dumping ground for fetching, derived state, and syncing that have no business being effects.
- The dependency array is manual cache invalidation. Miss a dep, stale closure. Add a wrong one, render loop. React's answer is a linter.
- You cannot tell when an effect re-runs by reading it. You run it and find out.
- The composition story is hooks calling hooks, providers wrapping providers, memoisation sprinkled defensively. Complexity compounds.

The killer, and the one this repo cares about most: none of it is testable without rendering. State in `useState`, async in `useEffect`, logic smeared across the render function. To find out what a component does, you mount it and poke it. Move the behaviour into a plain class and that entire problem disappears. Lint bans every hook in `src/`, and `pnpm test` runs in plain Node with no DOM, so there is nothing to render even if you wanted to.

## Built for agents

An LLM agent cannot click a button and watch what happened. Here it does not need to: every behaviour lives in a store it can instantiate, drive, and assert on, and the verification surface is two commands it can run and read.

```bash
pnpm verify      # typecheck (strict), lint (type-aware + machine-checked import direction),
                 # format, Vitest (every store plus a full-graph boot + choreography test),
                 # production build. Stops at the first red.
pnpm test:e2e    # Playwright smoke vs the real bundle in real Chromium, CI-run
pnpm test:dst    # deterministic simulation: random interleavings + injected failures, 5,000 seeds
pnpm test:mutation  # Stryker: which code changes does no test notice?
```

[CLAUDE.md](./CLAUDE.md) is the agent's entry point; the skills under [.claude/skills/](./.claude/skills/) encode the rules per layer. They double as the tightest reference for a human.

## Trade-offs

No free lunch. The short list:

1. **Hiring.** New devs learn MobX, factory DI, and the no-hooks rule. Real ramp-up time.
2. **MobX is unfashionable in 2026.** Actively maintained, but the ecosystem's mindshare went elsewhere. You swim against the tide on integrations.
3. **No SSR, no React Server Components.** Mutable observable state and a module-global container target client-side SPAs. Need RSC? Use a different pattern.
4. **It is lonely.** Few blog posts, fewer tutorials. This repo and your own apps are the reference.

Dealbreakers? Fine, do not adopt this. The full teardown, including the toolchain pins and their exit paths, is in [docs/trade-offs.md](./docs/trade-offs.md).

## Getting started

```bash
git clone https://github.com/utilitydelta/react-mobx-mvvm.git
cd react-mobx-mvvm
pnpm install
pnpm dev        # two-pane todo demo, http://localhost:5173
```

Node 22+, pnpm 10+. No pnpm? `corepack enable`.

The demo persists to IndexedDB with simulated latency, so the optimistic-add and rollback paths are observable. Everything the repo teaches is exercised by it: singleton and transient stores, the typed event bus, browser-API services, tagged errors, and a test next to every store.

## Read next, in order

1. [INVARIANTS.md](./INVARIANTS.md). The rules, each with a forbidden list. The codebase makes sense after this.
2. [docs/architecture.md](./docs/architecture.md). The layers, the container, the bus, the naming.
3. [.claude/skills/](./.claude/skills/). One skill per topic; the folder is the index.
4. [CONTRIBUTING.md](./CONTRIBUTING.md). Commands, VSCode debug setup, the PR bar.

## Stack

|          |                                                        |
| -------- | ------------------------------------------------------ |
| Build    | Vite 8 + one Babel plugin (async-to-flow, for MobX)    |
| Language | TypeScript 6, strict, no decorators                    |
| View     | React 19, `mobx-react-lite`                            |
| State    | MobX 7, minimum surface                                |
| Test     | Vitest 4 + Playwright smoke                            |
| Styling  | Tailwind v4                                            |
| CI       | typecheck, lint, test, build, e2e on every push and PR |

The React Compiler is deliberately off. The showcase is `observer()` doing the work; auto-memoisation would muddy the lesson and breaks MobX tracking besides.

## Why I built this

Years in .NET land where MVVM was just how you built apps. Moving to React, I brought the architecture with me. Two production apps later, I am not going back to hooks for app state. Change one person's mind about how to structure a serious React app and this repo has done its job.

MIT. See [LICENSE](./LICENSE).
