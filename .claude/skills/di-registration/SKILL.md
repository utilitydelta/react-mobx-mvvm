---
name: di-registration
description: How to register a new service or store in the DI container (src/app/di.ts). The container is a hand-rolled ~50-line module in src/infrastructure/container.ts. No decorators, no metadata reflection, no third-party container.
---

# DI registration

Every registration happens in one function, `ud_di()`, in `src/app/di.ts`. Nothing else registers, anywhere.

Full prose: [docs/architecture.md](../../../docs/architecture.md) (DI section). This skill is the actionable subset.

## The shape

```ts
// src/app/di.ts
registerSingleton(TOKEN_ILogger, () => new Logger());
registerSingleton(TOKEN_IAppBus, (r) => new AppBus(r(TOKEN_ILogger), r(TOKEN_IMetrics)));
registerSingleton(
  TOKEN_ILocalData,
  (r) => new LocalData(r(TOKEN_IClock), r(TOKEN_ILogger), r(TOKEN_IMetrics)),
);
registerTransient(
  TOKEN_TodoItemStore,
  (r) => new TodoItemStore(r(TOKEN_IAppBus), r(TOKEN_ILocalData)),
);
```

Each line is one node in the dependency graph. Reading `di.ts` is reading the graph.

## Tokens

Built with `token<T>()` from `@/infrastructure/container`. The token is branded, so `resolve` returns the right type without a cast.

```ts
// src/services/Foo.ts
import { token } from '@/infrastructure/container';

export interface IFoo {
  bar(): void;
}

export const TOKEN_IFoo = token<IFoo>('IFoo');

export class Foo implements IFoo {
  bar(): void {
    /* ... */
  }
}
```

Convention: `TOKEN_I<Name>` for interface tokens, `TOKEN_<Name>` for store tokens (no interface). Always declared in the same file as the type they represent.

## Singleton vs transient

- **Singleton.** `registerSingleton(token, factory)`. One instance for the app lifetime. The default.
- **Transient.** `registerTransient(token, factory)`. Fresh instance every `resolve` call. For per-item state.

Can't name the collection a thing is one-per-item-of? Then it is a singleton.

## Per-item factories

A parent store that needs to create N transients takes a factory function in its constructor. The composition root wires it up:

```ts
registerSingleton(
  TOKEN_TodoListsStore,
  (r) =>
    new TodoListsStore(
      r(TOKEN_IAppBus),
      r(TOKEN_IIdGen),
      r(TOKEN_IDomNavigation),
      r(TOKEN_IDomPrompt),
      r(TOKEN_ILocalData),
      () => resolve(TOKEN_TodoListStore), // factory for each new list
    ),
);
```

In the store, the factory is just a typed callable:

```ts
export type TodoListFactory = () => TodoListStore;

export class TodoListsStore {
  constructor(
    /* ... */
    private makeList: TodoListFactory,
  ) {}

  addList = async (name: string): Promise<void> => {
    const list = this.makeList();
    list.init(/* ... */);
    // ...
  };
}
```

In tests, you pass a plain function that constructs the transient with whatever fakes you want:

```ts
const makeList = () => new TodoListStore(bus, data, idGen, () => new TodoItemStore(bus, data));
const lists = new TodoListsStore(bus, idGen, nav, prompt, data, makeList);
```

## Eager resolution at startup

Some singletons must subscribe to bus events at startup, before any view resolves them. Those get an eager `resolve(...)` line in `src/app/main.tsx`:

```ts
// Narrator first: constructor-time publishes land on the trace timeline.
resolve(TOKEN_BusNarrator);

// Subscribers next.
resolve(TOKEN_ThemeStore);
resolve(TOKEN_ToastStore);
resolve(TOKEN_AuditLogStore);
resolve(TOKEN_TodoListsStore);

// Assert wiring before any publisher runs. The offset discounts the narrator's subscriptions.
assertBootSubscribers(resolve(TOKEN_IAppBus) as AppBus, undefined, 1);

// Publishers last: AppStore's constructor calls nav.start(), which publishes URL_CHANGED.
resolve(TOKEN_AppStore);
```

Rule: if the constructor calls `bus.subscribe(...)` and no view resolves the store during initial render, eager-resolve it. When in doubt, eager-resolve. One line.

**Order matters.** The bus drops a publish with zero handlers _silently_: no throw, no log. A store that publishes in its constructor (e.g. AppStore → `nav.start()` → `URL_CHANGED`) must resolve _after_ its subscribers. Otherwise the boot event vanishes and the bug surfaces only on a deep link or hard refresh. So eager-resolve subscribers first, publishers last. `assertBootSubscribers` (`src/app/bootSubscribers.ts`) turns a forgotten subscriber into a loud boot-time `InvariantError`. Classify the event as `'required'` in `BUS_SUBSCRIBER_POLICY` (`AppBus.ts`) when its delivery is load-bearing; `BOOT_REQUIRED_SUBSCRIBERS` derives from that map. This is INVARIANTS rule 20.

## Banned

| Banned                                                            | Why                                                 | Do this instead                                                           |
| ----------------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------- |
| `register*` anywhere outside `src/app/di.ts`                      | One composition root                                | Add the registration in `di.ts`                                           |
| Raw `Symbol('x')` as a token                                      | Loses the type binding; `resolve` returns `unknown` | `token<IFoo>('IFoo')`                                                     |
| String tokens                                                     | Same                                                | `token<T>()`                                                              |
| Importing a concrete class into a consumer just to type the field | Couples to the implementation                       | Depend on the interface; composition root wires the impl                  |
| Lazy-loaded modules that register at import time                  | Module order is fragile                             | Lazy-load views, not registrations                                        |
| Calling `resolve` from inside a store body                        | Store should not know about the container           | Take what you need in the constructor, including factories for transients |
| `useEffect` that calls `resolve`                                  | The view's job is `useResolve(token)` once          | `const store = useResolve(TOKEN_...)`                                     |

## Adding a new injectable: checklist

1. Pick the kind: service (with interface) or store (no interface).
2. Pick the lifetime: singleton (default) or transient (one per item).
3. Create `src/services/<Name>.ts` or `src/views/<Name>Store.ts`.
4. Export the interface (if applicable) and the token: `export const TOKEN_X = token<X>('X')`.
5. Write the class. Plain TypeScript, constructor takes dependencies as plain typed params.
6. Add the registration to `ud_di()` in `src/app/di.ts`.
7. If the singleton subscribes to the bus on construction, add an eager `resolve(...)` line in `src/app/main.tsx`, above any publisher (see "Eager resolution at startup"). If its event must be delivered at boot, classify it `'required'` in `BUS_SUBSCRIBER_POLICY`.

## Reference

- The container: `src/infrastructure/container.ts` (~50 lines)
- Container tests: `src/infrastructure/container.test.ts`
- Composition root: `src/app/di.ts`
- Eager startup: `src/app/main.tsx`
- View hook: `src/infrastructure/useResolve.ts`
- Per-item factory in action: `src/views/TodoListsStore.ts` (`makeList`) + `src/views/transient/TodoListStore.ts` (`makeItem`)
