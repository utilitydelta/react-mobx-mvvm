# Architecture

MVVM, the way WPF/.NET did it, with React standing in for XAML. Three layers, one container, one bus. The rules are in [INVARIANTS](../INVARIANTS.md); this is the map.

Knowledge flows one direction: a View resolves its ViewModel with `useResolve(TOKEN)`; a ViewModel takes services as plain typed constructor parameters; services know only other services.

**View.** A function component wrapped in `observer()`. Reads store getters, binds handlers to store methods. No logic. See `src/views/TodoListsView.tsx`, `src/views/transient/TodoItemView.tsx`.

**ViewModel.** A plain class suffixed `Store`, calling `makeAutoObservable(this)` in its constructor. Private fields, public getters, methods that mutate. See `src/views/TodoListsStore.ts`, `src/views/transient/TodoItemStore.ts`.

**Service.** Singleton class behind an interface. Persistence, navigation, keyboard, time, IDs, the bus. See `src/services/`.

## Layers

| Layer          | Folder                     | Examples                                                             |
| -------------- | -------------------------- | -------------------------------------------------------------------- |
| View           | `src/views/` (`*View.tsx`) | `AppView`, `TodoListsView`, `TodoItemView`                           |
| ViewModel      | `src/views/` (`*Store.ts`) | `AppStore`, `TodoListsStore`, `TodoItemStore`                        |
| Service        | `src/services/`            | `AppBus`, `Logger`, `Metrics`, `Trace`, `LocalData`, `DomNavigation` |
| Domain         | `src/domain/`              | `errors.ts` (tagged `DomainError` classes, `invariant`)              |
| Infrastructure | `src/infrastructure/`      | `EventBus`, `container`, `useResolve`                                |
| Composition    | `src/app/`                 | `di.ts`, `main.tsx`                                                  |

`infrastructure/` is the part you copy into a new repo unchanged. `services/` and `views/` are the app.

## Dependency injection

A small hand-rolled container in `src/infrastructure/container.ts`. No decorators, no `reflect-metadata`, no third-party container. The composition root `src/app/di.ts` is the dependency graph:

```ts
// src/app/di.ts (trimmed)
export function ud_di(): void {
  registerSingleton(TOKEN_ILogger, () => new Logger());
  registerSingleton(TOKEN_MetricsRegistry, () => new MetricsRegistry(APP_METRICS));
  registerSingleton(TOKEN_IMetrics, (r) => r(TOKEN_MetricsRegistry));
  registerSingleton(TOKEN_AppBus, (r) => new AppBus(r(TOKEN_ILogger), r(TOKEN_IMetrics)));
  registerSingleton(TOKEN_IAppBus, (r) => r(TOKEN_AppBus));
  // ...
  registerTransient(
    TOKEN_TodoListStore,
    (r) =>
      new TodoListStore(r(TOKEN_IAppBus), r(TOKEN_ILocalData), r(TOKEN_IIdGen), () =>
        resolve(TOKEN_TodoItemStore),
      ),
  );
}
```

Concrete tokens (`TOKEN_AppBus`, `TOKEN_Trace`, `TOKEN_MetricsRegistry`) back the interface tokens, so the composition root reaches wiring-only surface (`handlerCount`, `addSink`) without a cast while consumers see only the interface. A parent that owns a collection takes a factory function (`() => TodoItemStore`) to spin up per-item transients.

`main.tsx` calls `ud_di()` once, eager-resolves the bus subscribers, checks them, resolves `AppStore` last, then renders inside `ErrorBoundaryView`. Why that order: INVARIANTS rule 20.

Views get singletons with `useResolve(TOKEN)`. It is not a React hook: it is a plain lookup in the container's singleton cache, and it throws for a transient token. A view gets a per-item store as a prop from its parent.

## The bus

`AppBus` (`src/services/AppBus.ts`) wraps `EventBus<TEvents>` (`src/infrastructure/EventBus.ts`) with the app's event map and exposes typed methods. Two dispatch modes: fire-and-forget `publish` and awaited-parallel `publishAndWait` (INVARIANTS rule 9). In this repo `TOAST_REQUESTED`, `THEME_CHANGED`, `URL_CHANGED`, `KEY_DOWN` are fire-and-forget; `TODO_PERSISTED` is awaited. Usage: [event-bus-usage](../.claude/skills/event-bus-usage/SKILL.md).

`AppBus` counts every publish and `BusNarrator` feeds every event onto the trace timeline (INVARIANTS rule 21, [telemetry-as-oracle](../.claude/skills/telemetry-as-oracle/SKILL.md)).

## Folder layout

- `src/app/`: `di.ts` (the only place registrations happen), `main.tsx` (boot), `index.css` (Tailwind v4 entry).
- `src/infrastructure/`: `container.ts`, `EventBus.ts`, `useResolve.ts`. The framework, not the app.
- `src/services/`: capability behind `I<Name>` interfaces, token and in-memory fake in the same file. `AppBus`, `Logger`, `Metrics`, `Trace`, `BusNarrator`, `Clock`, `IdGen`, `LocalData`, `LocalStorage`, `DomTheme`, `DomNavigation`, `DomKeyboard`, `DomPrompt`, `DomUnhandledErrors`.
- `src/domain/`: tagged errors and pure value types.
- `src/views/`: singleton ViewModel + View pairs at the top level (`AppStore`, `TodoListsStore`, `ThemeStore`, `ToastStore`, `AuditLogStore`, plus `ErrorBoundaryView`); per-item transients under `transient/` (`TodoListStore`, `TodoItemStore`).
- `e2e/`: the Playwright suite. `telemetry.ts` dumps the trace timeline on failure and holds the scrape helpers.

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

Stores are tested by direct instantiation with fakes: [testing-viewmodel](../.claude/skills/testing-viewmodel/SKILL.md). The Playwright `e2e/` suite covers the real browser layer: [writing-e2e-journeys](../.claude/skills/writing-e2e-journeys/SKILL.md).
