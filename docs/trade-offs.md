# Trade-offs

No free lunch here. This is the version with no marketing in it.

## Where this pattern wins

- **Components stay small.** The demo's views run 30 to 60 lines. They resolve a store, read properties, call methods.
- **Business logic is testable without a DOM.** Construct the class with mocked services, call a method, assert. Every store in this repo has a test. None of them mount anything.
- **Fine-grained reactivity for free.** `observer()` re-renders only the parts that read changed observables. No `useCallback`, no `useMemo`, no `React.memo` taxonomy.
- **DI without decorators, without metadata reflection, without a third-party container.** A small `container.ts`. Classes are POCOs. The composition root is the dependency graph, visible at a glance.
- **Async is async/await.** No thunks, sagas, query keys, invalidation rules.
- **Browser APIs as services.** A short `Dom*` service replaces a routing library and a keyboard library. Same testability, no version churn.

## Where this pattern loses

### 1. Hiring

Most React/TypeScript candidates know hooks, Context, Zustand, React Query, and increasingly Server Components. They do not know MobX, do not know constructor-injected services, do not know how to test a ViewModel as a POCO. The .NET background that makes this pattern feel natural is not a profile teams hire often.

Expect real ramp-up per new hire. Internal docs (`INVARIANTS.md`, this folder, the skills under `.claude/skills/`) are the only authoritative source; external blog posts mostly do not exist.

### 2. MobX is unfashionable in 2026

The state-library mindshare has gone to Zustand, Jotai, TanStack Query, Redux Toolkit, and signal libraries (Legend State, Preact Signals). None are class-based. None compose with constructor injection cleanly. MobX is still actively maintained (7.0.x, a major that landed proxy-only observables and named exports in place of the `observable.ref` / `action.bound` namespaces) and `makeAutoObservable` is still the recommended API, but you will not find a recent talk circuit or a steady stream of blog posts. You are on your own, plus this repo.

### 3. Server-side rendering and React Server Components are out of scope

The container is a module-level singleton. ViewModels are mutable observable classes. Both are incompatible with RSC's per-request rendering model and with any "render on the server, hydrate on the client" path that needs to serialise the state graph across the boundary.

If your new product needs SSR or RSC, **do not use this pattern**. Pick the pattern your platform expects (Next.js App Router with server components and hooks-based client islands, for example) and use a different repo as your reference.

If your product is client-side (local-first, offline-capable, an SPA, a desktop PWA, an Electron app), this pattern fits.

### 4. The container is a single global

The container is a module-level Map. Per-tree isolation is not supported. What this rules out:

- **Two isolated apps in the same realm.** Microfrontends with module federation, browser-extension side panels that share state with the host, pop-out windows wired up to the parent. The container collides.
- **Per-request scoping** on a server. As above.
- **Per-test container isolation.** Not needed in practice because tests construct stores directly without the container, but it is worth knowing.

Accept it explicitly or do not adopt the pattern.

### 5. The React Compiler does not coexist with `observer()` cleanly

React Compiler became stable in early 2026 and is being pushed as a default. It auto-memoises components based on inferred purity, which **breaks MobX tracking** because the compiler can elide observable reads it believes are pure.

The MobX team has a Babel/SWC plugin (`mobx-react-observer`) that auto-wraps every component in `observer()` and coexists with the compiler. This repo deliberately leaves the React Compiler **off**, both because the whole pitch is "`observer()` does the work explicitly" (turning it implicit obscures the lesson) and because the coexistence story is still maturing.

**Contingency, in writing.** Trigger: React Compiler becomes the default in `@vitejs/plugin-react` or a meaningful share of the React ecosystem treats observer-style code as legacy. Owner: whoever maintains this stack at the time. Fallback: install `mobx-react-observer`, configure the Babel/SWC transform to auto-wrap every `*View.tsx` in `observer()`, drop the explicit `observer(...)` calls. The plugin makes the change mechanical: one config line, one find/replace. If the coexistence is still fragile at that point, the next escape hatch is migrating to a signals library (Legend State, Preact Signals) for the reactivity layer while keeping the rest of the architecture intact.

### 6. HMR with stateful classes is a known sore spot

Edit a `*Store.ts`. Vite HMR swaps the module; the instance living in the container is the _old_ class. The accepted workaround is a full page reload, which defeats some of the DX argument.

This is not unique to this stack. Any class-based store with a module-global registry has the same problem.

### 7. Storybook, devtools, library integrations

- **Storybook** stories of `*View` components need a populated container + a store. Either every story builds the DI graph, or every story hand-constructs the store. Both are more code than a hooks-based story.
- **Devtools.** MobX devtools exist; they are not in the league of React Devtools + Redux Devtools time-travel.
- **Third-party React libraries** that come with their own hooks-based state often clash with `observer()`-driven re-renders. Wrap them carefully or do not use them.

### 8. One Babel transform is load-bearing, and it fails silently

The dev/prod build pipeline runs one Babel plugin: `@babel/plugin-transform-async-to-generator` with `{ module: 'mobx', method: 'flow' }`. That transform rewrites every `async` store method as a MobX `flow`, which makes post-`await` mutations tracked-as-actions automatically (INVARIANTS rule 14). Without it, every post-`await` mutation needs an explicit `runInAction(...)` wrapper. Multiply by every async method and it becomes a real bug class.

The dangerous part is how it fails. MobX defaults to `enforceActions: 'observed'`, and a store test observes nothing, so an untracked post-`await` mutation still applies, still passes its assertions, and never warns. Lose the transform and the suite stays green while production quietly loses action batching, letting observers see intermediate state. `pnpm typecheck`, `pnpm lint`, and `pnpm build` are all blind to it too.

So the transform gets its own oracle: `src/app/asyncFlow.contract.test.ts` calls a real store method and asserts the return value is MobX's cancellable promise rather than a bare one. Delete the plugin from `vite.config.ts` and that test goes red immediately. Do not rewrite it to check `isFlow(store.method)`: when a method body references `this`, Babel emits a plain wrapper that calls `flow()` internally, so `isFlow` reads false even though the transform ran correctly.

The transform used to ride on `@vitejs/plugin-react`'s `babel` option, which pinned us to v5.x. Plugin-react 6 dropped Babel entirely (Oxc handles Fast Refresh now), so it runs as a standalone `@rolldown/plugin-babel` plugin instead. No pin, and the config is arguably clearer for it. If that plugin goes away, the exit paths are the same shape as before: another Babel-running Vite plugin, an SWC equivalent, or drop the transform and add `runInAction(...)` everywhere. The last one is mechanical, noisy, and ugly.

`vitest.config.ts` uses `mergeConfig(viteConfig, ...)` so the test environment runs the same Babel pipeline, which means tests and production agree about whether `runInAction` is needed. Don't break that merge. And note the guard test runs through Vitest, so it proves the test pipeline only. When you touch build config, check the production bundle too: `grep -c 'function\*' dist/assets/*.js` should be non-zero.

### 9. TypeScript 7 is blocked on typescript-eslint

TypeScript 7.0 is out (the native Go port) and this repo does not use it. `typescript-eslint` throws on TS 7.0 outright, and this repo's lint is type-aware: it is what enforces the import-direction rule behind INVARIANTS rule 1. Trading that away for a faster `tsc` is a bad deal.

Pinned to `typescript@^6` until [typescript-eslint#10940](https://github.com/typescript-eslint/typescript-eslint/issues/10940) lands TS >=7.1 support. Running TS 6 side-by-side purely to feed the linter is possible and not worth the complexity yet. Retry the bump when that issue closes.

## What this repo USED to trade off, and doesn't anymore

Earlier versions used `tsyringe` + `@injectable()` + `@inject(TOKEN)` parameter decorators + `reflect-metadata` + a third-party Babel metadata plugin. That stack was a pinned wager on legacy stage-1 decorators, which TC39 dropped in favour of Stage 3 (no parameter decorators, no type metadata). Migrating off would have meant rewriting every constructor.

We migrated. The current container is hand-rolled, ~50 lines, factory-based, zero decorators, zero metadata reflection. The dependency graph is explicit in `src/app/di.ts`. The trade-off was the verbosity of factory wiring vs the `@injectable()` aesthetic; we picked clarity. The build pipeline is now trivial: one Babel plugin (the async-to-flow one above), no `reflect-metadata`, no SWC pipeline for tests. TypeScript major versions become non-events.

## Who should not adopt this

- A landing page. Reach for hooks, you are fine.
- A three-screen CRUD prototype. Same.
- A team that ships Next.js with the App Router and benefits from RSC.
- A team that runs a large existing hooks-based codebase and would now have two patterns to maintain.
- Anyone whose product roadmap includes SSR within the next two years.

## Who should adopt this

- A team building a complex client-side SPA, especially local-first.
- A team that has already grown a `/hooks` folder with forty composed hooks and feels the rot.
- An engineer with .NET / WPF / Cocoa MVVM background bringing those instincts to React, with team buy-in for the pattern.
- A greenfield product where the architecture choice is owned by someone willing to defend it for two years.

## Honest closing

This pattern works. Two production apps run on it at real size. It is a deliberately heterodox bet against the React ecosystem's direction of travel. Make the bet consciously, with the trade-offs above on the table. Don't adopt it because a talk script convinced you.
