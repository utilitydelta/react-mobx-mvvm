---
name: event-bus-usage
description: How to publish and subscribe to the typed event bus (AppBus) in this repo. Use when adding a cross-object event or deciding between fire-and-forget and awaited dispatch. Encodes the invariants.
---

# Event bus usage

`AppBus` (`src/services/AppBus.ts`) is the typed pub/sub layer over the generic `EventBus<TEvents>` (`src/infrastructure/EventBus.ts`). Rules: INVARIANTS.md 8, 9 and 20.

## Bus or constructor injection?

| Situation                                                              | Use                                                  |
| ---------------------------------------------------------------------- | ---------------------------------------------------- |
| A calls a method on B and B's API is known                             | Constructor injection                                |
| A reacts to something that happens elsewhere, no specific source       | Bus subscribe                                        |
| A service would have to import a view's store to call it (upward edge) | Bus publish from the service, subscribe in the store |
| Two objects would otherwise depend on each other                       | Bus on one side                                      |

The bus is not a function call between two objects that already inject each other. Call the method.

## Two dispatch modes

```ts
publish(event, data); // void. Fire and forget. A throwing handler is logged, never propagated.
await publishAndWait(event, data); // Promise.all over handlers. Parallel. First failure rejects.
```

Stores never call these directly. `IAppBus` exposes typed verbs: `toast`, `themeChanged`, `urlChanged`, `keyDown` use `publish`; `todoPersisted` returns the `publishAndWait` promise. `IAppBus.subscribe(event, handler)` returns an `EventSubscription` with `unsubscribe()`.

## Publishing to nobody is silent

A publish with no handler is a no-op. With lazy DI that is the classic bug: a singleton subscribes in its constructor, nothing resolves it, every event drops. See INVARIANTS rule 20. `assertBootSubscribers` (`src/app/bootSubscribers.ts`) enforces it at boot; `handlerCount(event)` on the concrete bus asserts wiring in tests. `BusNarrator` traces `bus.zero_handlers` at runtime (see [telemetry-as-oracle](../telemetry-as-oracle/SKILL.md)).

## Adding an event

1. Add the name and payload to `AppBusEvents` in `src/services/AppBus.ts`.
2. Classify it in `BUS_SUBSCRIBER_POLICY` (`'required'` or `'quiet-ok'`). Typecheck fails until you do.
3. Add a typed verb to `IAppBus` and `AppBus`, calling `publish` or `publishAndWait`.
4. Subscribe in the consumer's constructor, after `makeAutoObservable(this)`:

```ts
export class AuditLogStore {
  private _entries: { message: string }[] = [];

  constructor(bus: IAppBus) {
    makeAutoObservable(this);
    bus.subscribe('TODO_PERSISTED', this.onTodoPersisted);
  }

  private onTodoPersisted = (data: AppBusEvents['TODO_PERSISTED']): void => {
    this._entries = [...this._entries, { message: `${data.action}: ${data.label}` }];
  };
}
```

5. A `'required'` subscriber gets an eager `resolve(...)` in `main.tsx` above the publishers.

## Banned

| Banned                                                      | Do this instead                                                 |
| ----------------------------------------------------------- | --------------------------------------------------------------- |
| `publish` from a flow that depends on handler completion    | A verb backed by `publishAndWait`                               |
| `await` on a void verb                                      | It is a no-op; use a `publishAndWait` verb                      |
| A second bus instance                                       | One `AppBus`, one event map                                     |
| A service subscribing to a store's events to call the store | Inject explicitly, or publish and subscribe (INVARIANTS rule 1) |
| A transient store subscribing                               | The parent subscribes and calls the transient                   |
| Inline string event names outside `AppBusEvents`            | `keyof AppBusEvents` only                                       |

## Lifetime and scope

Singletons subscribe in the constructor and never unsubscribe. Transients don't subscribe. The bus is in-process and ephemeral: no replay, no persistence.

## Reference

`src/infrastructure/EventBus.ts`, `src/services/AppBus.ts`, `src/views/ToastStore.ts` (fire and forget), `src/views/AuditLogStore.ts` (awaited), tests in `EventBus.test.ts` and `AppBus.test.ts`.
