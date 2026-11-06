---
name: di-registration
description: How to register a new service or store in the DI container (src/app/di.ts). The container is a small hand-rolled module in src/infrastructure/container.ts. No decorators, no metadata reflection, no third-party container.
---

# DI registration

Every registration happens in `ud_di()` in `src/app/di.ts`. Nothing else registers. Each line is one node in the dependency graph; reading `di.ts` is reading the graph.

```ts
registerSingleton(TOKEN_ILogger, () => new Logger());
registerSingleton(TOKEN_AppBus, (r) => new AppBus(r(TOKEN_ILogger), r(TOKEN_IMetrics)));
registerSingleton(TOKEN_IAppBus, (r) => r(TOKEN_AppBus)); // interface token aliases the concrete one
registerTransient(
  TOKEN_TodoItemStore,
  (r) => new TodoItemStore(r(TOKEN_IAppBus), r(TOKEN_ILocalData)),
);
```

`TOKEN_AppBus`, `TOKEN_Trace` and `TOKEN_MetricsRegistry` are concrete tokens for the composition root, which needs the wiring-only surface (`handlerCount`, `addSink`). The interface tokens alias them, so stores still see only the interface.

## Tokens

`token<T>('Name')` from `@/infrastructure/container`, declared in the same file as the type. Branded, so `resolve` returns `T` without a cast. `TOKEN_I<Name>` for interfaces, `TOKEN_<Name>` for stores and concrete classes.

## Lifetimes

- **Singleton** (`registerSingleton`): one instance for the app lifetime. The default.
- **Transient** (`registerTransient`): fresh instance per `resolve`. For per-item state. Can't name the collection it is one-per-item-of? Singleton.

`useResolve` is a plain singleton lookup, not a hook, and throws for a transient token. A view gets a per-item store as a prop from its parent.

## Per-item factories

A parent that creates N transients takes a factory function `() => Child`. The composition root wires it:

```ts
registerTransient(
  TOKEN_TodoListStore,
  (r) =>
    new TodoListStore(r(TOKEN_IAppBus), r(TOKEN_ILocalData), r(TOKEN_IIdGen), () =>
      resolve(TOKEN_TodoItemStore),
    ),
);
```

Tests pass a plain function: `const makeItem = () => new TodoItemStore(bus, data);`.

## Eager resolution at startup (INVARIANTS rule 20)

A singleton that subscribes in its constructor and is not resolved by a view at first render needs an eager `resolve(...)` in `src/app/main.tsx`. Order matters: the bus drops a publish with zero handlers silently. `AppStore`'s constructor calls `nav.start()`, which publishes `URL_CHANGED`; resolved before its subscribers, that event vanishes and the bug shows only on a deep link or hard refresh.

```ts
resolve(TOKEN_BusNarrator); // first: constructor-time publishes reach the trace
resolve(TOKEN_ThemeStore); // subscribers next
resolve(TOKEN_ToastStore);
resolve(TOKEN_AuditLogStore);
resolve(TOKEN_TodoListsStore);
assertBootSubscribers(resolve(TOKEN_AppBus), undefined, 1); // offset discounts the narrator
resolve(TOKEN_AppStore); // publishers last
```

`assertBootSubscribers` (`src/app/bootSubscribers.ts`) turns a missing subscriber into a boot-time `InvariantError`. Mark an event `'required'` in `BUS_SUBSCRIBER_POLICY` (`AppBus.ts`) when its boot delivery is load-bearing.

## Banned

| Banned                                    | Do this instead                                |
| ----------------------------------------- | ---------------------------------------------- |
| `register*` outside `src/app/di.ts`       | Add it in `di.ts`                              |
| `Symbol('x')` or string tokens            | `token<IFoo>('IFoo')`                          |
| Concrete class as a consumer's field type | Depend on the interface                        |
| Modules that register at import time      | Lazy-load views, not registrations             |
| `resolve` inside a store body             | Take it in the constructor, factories included |
| `resolve` inside `useEffect` in a view    | `useResolve(TOKEN_...)`                        |

## Checklist

1. Service (with interface) or store (no interface)? Singleton or transient?
2. Create `src/services/<Name>.ts` or `src/views/<Name>Store.ts`; export the token beside the type.
3. Constructor takes dependencies as plain typed params.
4. Register in `ud_di()`.
5. Subscribes at construction? Eager-resolve in `main.tsx`, above any publisher.
