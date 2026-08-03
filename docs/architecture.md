# Architecture

MVVM, the way WPF/.NET did it, with React standing in for XAML. Three layers, one container, one bus. Already read the [INVARIANTS](../INVARIANTS.md)? This is the prose around them.

Knowledge flows one direction: a View resolves its ViewModel with `useResolve(TOKEN)`; a ViewModel takes services as plain typed constructor parameters; services know only other services. Nothing points back up.

**View.** A React function component wrapped in `observer()`. Resolves its ViewModel with `useResolve`, reads observable properties, binds handlers to ViewModel methods. No business logic. See `src/views/TodoListsView.tsx`, `src/views/transient/TodoItemView.tsx`.

**ViewModel.** A plain class suffixed `Store`, calling `makeAutoObservable(this)` in its constructor. Owns observable state through private fields, exposes them through getters, mutates them in methods. Tested by direct instantiation with mocked services. See `src/views/TodoListsStore.ts`, `src/views/transient/TodoItemStore.ts`.

**Service.** Singleton class behind an interface. Network, persistence, navigation, keyboard, time, IDs, the bus. See `src/services/`.

## The three layers in this repo

| Layer          | Folder                     | Examples                                                             |
| -------------- | -------------------------- | -------------------------------------------------------------------- |
| View           | `src/views/` (`*View.tsx`) | `AppView`, `TodoListsView`, `TodoItemView`                           |
| ViewModel      | `src/views/` (`*Store.ts`) | `AppStore`, `TodoListsStore`, `TodoItemStore`                        |
| Service        | `src/services/`            | `AppBus`, `Logger`, `Metrics`, `Trace`, `LocalData`, `DomNavigation` |
| Domain         | `src/domain/`              | `errors.ts` (tagged `DomainError` classes, `invariant`, `Result`)    |
| Infrastructure | `src/infrastructure/`      | `EventBus`, `OrderedEventBus`, `container`, `useResolve`             |
| Composition    | `src/app/`                 | `di.ts`, `main.tsx`                                                  |

`infrastructure/` is the part you copy into a new repo unchanged. `services/` and `views/` are the app.

## Dependency injection

### Composition root

DI here is a ~50-line hand-rolled container in `src/infrastructure/container.ts`. No decorators, no `reflect-metadata`, no third-party container. Classes are POCOs. The composition root in `src/app/di.ts` is the dependency graph, visible at a glance.

```ts
// src/app/di.ts
export function ud_di(): void {
  registerSingleton(TOKEN_ILogger, () => new Logger());
  registerSingleton(TOKEN_IMetrics, () => new MetricsRegistry(APP_METRICS));
  registerSingleton(TOKEN_IAppBus, (r) => new AppBus(r(TOKEN_ILogger), r(TOKEN_IMetrics)));
  // ...
}
```

Each factory line lists its dependencies via `r(TOKEN_...)`. Read `di.ts` and you have read the dependency graph.

### Tokens are branded symbols

Interfaces are erased at runtime, so they cannot be injection keys. Every injectable interface ships a `TOKEN_<InterfaceName>` next to it, built with `token<T>()`:

```ts
export interface IAppBus {
  /* ... */
}
export const TOKEN_IAppBus = token<IAppBus>('IAppBus');

export class AppBus implements IAppBus {
  /* ... */
}
```

The branding means `resolve(TOKEN_IAppBus)` returns `IAppBus` with no generic or cast at the call site.

### Lifetimes

Two scopes:

- **Singleton.** `registerSingleton(token, factory)`. One instance for the app lifetime. The default.
- **Transient.** `registerTransient(token, factory)`. Fresh instance every `resolve` call. Used for `TodoListStore` (one per list) and `TodoItemStore` (one per task).

Per-item wiring uses a factory function passed at construction:

```ts
registerTransient(
  TOKEN_TodoItemStore,
  (r) => new TodoItemStore(r(TOKEN_IAppBus), r(TOKEN_ILocalData)),
);
registerTransient(
  TOKEN_TodoListStore,
  (r) =>
    new TodoListStore(
      r(TOKEN_IAppBus),
      r(TOKEN_ILocalData),
      r(TOKEN_IIdGen),
      () => resolve(TOKEN_TodoItemStore), // each new item gets a fresh transient
    ),
);
```

Decision rule: if there is exactly one of a thing in the app, singleton. If there is one per item in a collection, transient. If you cannot name the collection it is one-per-item-of, it is a singleton.

### The dependency graph is a DAG

Each `r(TOKEN_...)` call in a factory is an edge. The container resolves the graph for you. Two properties hold by design:

1. **One-directional.** Views depend on stores, stores depend on services, services depend on other services. Nothing points back up.
2. **Acyclic.** If A takes B, B must not (directly or transitively) take A. The container throws `Circular dependency detected` at resolve.

The ESLint config enforces (1) with a `no-restricted-imports` rule. The container enforces (2) with a `resolving` set checked at each resolution.

### How a view gets its ViewModel

`main.tsx` calls `ud_di()` once, eager-resolves the singletons that must subscribe to bus events at startup, then renders:

```tsx
ud_di();
resolve(TOKEN_ThemeStore);
resolve(TOKEN_TodoListsStore);
// ...

createRoot(root).render(
  <ErrorBoundaryView>
    <AppView />
  </ErrorBoundaryView>,
);
```

Views resolve via `useResolve`:

```tsx
const store = useResolve(TOKEN_TodoListsStore);
```

No `ContainerProvider` in the tree. The container is a module global. `useResolve` is `useMemo` over the module's `resolve()`. Per-tree isolation is not supported; the single-realm SPA scope is documented in INVARIANTS rule 15.

## State management (MobX)

The whole MobX surface this repo touches is in [docs/mobx-minimum-surface.md](./mobx-minimum-surface.md). Three things: `makeAutoObservable(this)`, `observer(Component)`, getters. That is the slice. The rest of MobX is out of scope on purpose.

Read that doc before adding `reaction`, `autorun`, `runInAction`, `flow`, or any decorator on a field. The answer is almost always no.

## Communication: the typed bus

`AppBus` (`src/services/AppBus.ts`) wraps the generic `EventBus<TEvents>` (`src/infrastructure/EventBus.ts`) with the app's event map. Services publish; ViewModels and other services subscribe in their constructors.

Three dispatch modes, picked per call site: fire-and-forget `publish`, awaited-parallel `publishAndWait`, awaited-serial `publishSequentially`. A sibling `OrderedEventBus<TEvents>` provides strict global FIFO, opt-in. The decision rules, the silent-drop trap, and the boot-ordering enforcement live in [.claude/skills/event-bus-usage/SKILL.md](../.claude/skills/event-bus-usage/SKILL.md) and INVARIANTS rules 9 and 20.

In this repo: `TOAST_REQUESTED`, `THEME_CHANGED`, `URL_CHANGED`, `KEY_DOWN` are fire-and-forget. `TODO_PERSISTED` is awaited.

The bus is also where the telemetry lives: `AppBus` counts every publish, and `BusNarrator` feeds every event onto a trace timeline that shows up in the run output with no extra wiring (INVARIANTS rule 21, [.claude/skills/telemetry-as-oracle/SKILL.md](../.claude/skills/telemetry-as-oracle/SKILL.md)).

## Browser APIs are services

Navigation is `DomNavigation`: `window.history` and `window.location` wrapped, with `popstate` publishing `URL_CHANGED`. Keyboard shortcuts are `DomKeyboard`: `document.addEventListener('keydown', ...)`, publishing `KEY_DOWN` with form-control suppression. No router. No keyboard library.

This is the boring answer that scales. A ~40-line `Dom*` service is more testable than a 30k-line library, never falls out of date, and lets every consumer subscribe to the same bus event instead of negotiating with someone else's hooks.

## Async without ceremony

Async store methods are auto-wrapped as MobX flows by a Babel transform (`@babel/plugin-transform-async-to-generator` with `module: "mobx", method: "flow"`, run via `@rolldown/plugin-babel` in `vite.config.ts`). Mutations after an `await` inside an async store method are already tracked as actions. You almost never need `runInAction`.

That transform is load-bearing and fails silently, so `src/app/asyncFlow.contract.test.ts` guards it. See trade-offs §8 for why a green suite otherwise proves nothing here.

The one exception: mutations inside non-async callbacks that fire later, like a `setInterval` body or a raw event listener wired without the bus. `ToastStore.onToastRequested` has the canonical case (cleanup `setTimeout`).

## Folder layout

- `src/app/`: composition root and entry. `di.ts` is the only place registrations happen; `main.tsx` calls `ud_di()`, eager-resolves the boot singletons, renders. `index.css` is the Tailwind v4 entry.
- `src/infrastructure/`: the framework, not the app. `container.ts` (`token<T>`, `registerSingleton`, `registerTransient`, `resolve`), `EventBus.ts`, `OrderedEventBus.ts`, `useResolve.ts`. Copies into a new repo unchanged.
- `src/services/`: cross-cutting capability behind `I<Name>` interfaces, token and in-memory fake in the same file. `AppBus`, `Logger`, `Metrics`, `Trace`, `BusNarrator`, `Clock`, `IdGen`, `LocalData`, `LocalStorage`, `DomTheme`, `DomNavigation`, `DomKeyboard`, `DomPrompt`.
- `src/domain/`: tagged errors and pure value types. `errors.ts`.
- `src/views/`: every ViewModel + View pair. Singletons at the top level (`AppStore`, `TodoListsStore`, `ThemeStore`, `ToastStore`, `AuditLogStore`, each with its `*View.tsx`, plus `ErrorBoundaryView`); one-per-item transients under `transient/` (`TodoListStore`, `TodoItemStore`, with their views).
- `e2e/`: the Playwright suite. Real browser, real IndexedDB, CI-run. `telemetry.ts` is the fixture that dumps the trace timeline on failure plus the scrape helpers.

## Naming conventions

| Thing                   | Convention                                      | Example                        |
| ----------------------- | ----------------------------------------------- | ------------------------------ |
| ViewModel               | `*Store.ts`, plain class                        | `TodoListsStore`               |
| View                    | `*View.tsx`, wrapped in `observer()`            | `TodoListsView`                |
| Service interface       | `I<Name>`                                       | `IAppBus`                      |
| Injection token         | `TOKEN_<InterfaceName>` built with `token<T>()` | `TOKEN_IAppBus`                |
| Service impl            | `<Name>`                                        | `AppBus`                       |
| Browser wrapper service | `Dom<Area>`                                     | `DomNavigation`, `DomKeyboard` |

## Testing

ViewModels are POCOs: tested by direct instantiation with mocked dependencies. Arrange / Act / Assert. No view, no DOM, no container, no render. Full prose in [.claude/skills/testing-viewmodel/SKILL.md](../.claude/skills/testing-viewmodel/SKILL.md). Every store in this repo ships with a `*.test.ts`; read those alongside the skill. The CI-run Playwright `e2e/` suite (smoke + telemetry specs) covers the real browser layer: production bundle boot, real `Dom*` wrappers, real IndexedDB. What earns a step there: [.claude/skills/writing-e2e-journeys/SKILL.md](../.claude/skills/writing-e2e-journeys/SKILL.md).
