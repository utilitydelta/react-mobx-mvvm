---
name: event-bus-usage
description: How to publish and subscribe to the typed event bus (AppBus) in this repo. Use when adding a cross-object event, deciding between fire-and-forget / awaited-parallel / awaited-sequential dispatch, or reaching for strict global FIFO. Encodes the invariants.
---

# Event bus usage

`AppBus` (`src/services/AppBus.ts`) is the typed pub/sub layer. It wraps the generic `EventBus<TEvents>` (`src/infrastructure/EventBus.ts`) with the app's event map. A sibling class `OrderedEventBus<TEvents>` covers strict global FIFO when you need it.

The rules are INVARIANTS.md rules 8, 9, and 20. This skill makes them operational.

## When to use the bus vs constructor injection

| Situation                                                                       | Use                                                  |
| ------------------------------------------------------------------------------- | ---------------------------------------------------- |
| Object A needs to call a method on object B and B's API is known                | Constructor injection                                |
| Object A needs to react to something that happens elsewhere, no specific source | Bus subscribe                                        |
| A service would have to import a view's store to call it (upward edge)          | Bus publish from the service, subscribe in the store |
| Two objects would otherwise have a circular dependency                          | Bus on one side                                      |
| The interaction is "fire and tell the world", nobody specific waits             | `publish`                                            |
| Producer needs handlers to finish, handlers do not read each other              | `publishAndWait`                                     |
| Producer needs handlers to finish, handler B reads what handler A wrote         | `publishSequentially`                                |
| Global FIFO needed across many publishes (rare)                                 | Use `OrderedEventBus`                                |

Wrong use: the bus as a glorified function call between two objects that already inject each other. Just call the method.

## Three dispatch methods on `EventBus`

```ts
bus.publish('TOAST_REQUESTED', { kind: 'info', message: 'hi' });
//   void. Errors logged. No ordering guarantees beyond sync prefix.

await bus.publishAndWait('TODO_PERSISTED', { listId, itemId, action, label });
//   Promise.all over handlers. Parallel. Errors propagate.

await bus.publishSequentially('STAGE_PROGRESSED', { step });
//   Handlers run one at a time in subscription order. First throw stops the chain.
```

Pick per call site, not per event type. The same event can be `publish` from one place and `publishSequentially` from another.

## Publishing to nobody is silent

A publish with no registered handler is a no-op: no throw, no log, no buffering, no replay. Combined with lazy DI that is the classic bug: a singleton subscribes in its constructor, nothing eager-resolves it, the constructor never runs, every event drops. INVARIANTS rule 20 is the rule; `assertBootSubscribers` (`src/app/bootSubscribers.ts`) is the boot-time enforcement, and `handlerCount(event)` on the bus is the primitive to assert wiring in tests.

Adding an event? Classify it in `BUS_SUBSCRIBER_POLICY` (`AppBus.ts`) first; the compiler forces you. `'required'` events flow into `BOOT_REQUIRED_SUBSCRIBERS` automatically and earn a `bus.zero_handlers` trace if ever published unheard (the `BusNarrator`, see [telemetry-as-oracle](../telemetry-as-oracle/SKILL.md)). Eager-resolve the subscriber in `main.tsx` above the publishers.

Two decisions behind this, so you do not relitigate them:

- **A classified event map, not a blanket zero-handler warning.** Some events are broadcasts with no required subscriber (`THEME_CHANGED` today, `'quiet-ok'` in `BUS_SUBSCRIBER_POLICY`). A blanket warning cries wolf and gets muted; the policy stays quiet about broadcasts and loud about the load-bearing ones, at boot (the check) and at runtime (the narrator's `bus.zero_handlers`).
- **Checked once at boot, not per publish.** "The store was never wired" is a static fact knowable at startup. One `InvariantError` at boot beats a warning buried in a busy runtime console.

## `OrderedEventBus`: strict global FIFO

```ts
const ordered = new OrderedEventBus<MyEvents>();
ordered.publish('A', {
  /* ... */
});
ordered.publish('B', {
  /* ... */
});
// A's handlers complete entirely before B's handlers start. Guaranteed.
```

Reach for it when global event order matters more than throughput. Skip it for notification-shaped events (toast, theme, key). FIFO blocks every notification behind every other one.

Same `subscribe`, `once`, `subscribe(..., { signal })` surface as `EventBus`. Backpressure: one warning at queue depth 100 (configurable), no automatic dropping.

## Ergonomics on both buses

```ts
const ac = new AbortController();
bus.subscribe('FOO', handler, { signal: ac.signal });
// auto-unsubscribes on ac.abort(). Use for any subscriber whose lifetime is shorter than the bus.

bus.once('FOO', handler);
// fires once, unsubscribes itself BEFORE invoking the handler (re-entry safe).
```

## Adding a new event

1. Open `src/services/AppBus.ts`.
2. Add the event name and payload type to `AppBusEvents`.
3. Classify it in `BUS_SUBSCRIBER_POLICY` (same file); the `satisfies Record<keyof AppBusEvents, ...>` check fails until you do.
4. Add a typed helper method on `IAppBus` if there is a natural verb. Optional but encouraged.
5. Implement the helper on `AppBus`, calling `publish` / `publishAndWait` / `publishSequentially` as appropriate.
6. Subscribe in the consumer's constructor:

```ts
constructor(bus: IAppBus) {
  bus.subscribe('YOUR_EVENT', this.onYourEvent);
  makeAutoObservable(this);
}

private onYourEvent = (data: AppBusEvents['YOUR_EVENT']): void => { /* ... */ };
```

## Banned

| Banned                                                                        | Why                                                  | Do this instead                                                                                                                              |
| ----------------------------------------------------------------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `publish` from a flow that depends on handler completion                      | Silent race; the architecture exists to surface this | `publishAndWait` or `publishSequentially`                                                                                                    |
| `publishAndWait` when handler B reads handler A's effect                      | `Promise.all` parallelism breaks the read            | `publishSequentially`                                                                                                                        |
| Multiple bus instances of the same shape                                      | One bus, one event map                               | Keep using `AppBus`                                                                                                                          |
| A second `EventBus` for "the ordered events"                                  | Two buses, two contracts, twice the wiring           | `OrderedEventBus` if you need ordering, but justify it                                                                                       |
| A service subscribing to a store's events to call a store method              | Upward edge (INVARIANTS rule 1)                      | Either: A injects B explicitly, or B publishes and A subscribes                                                                              |
| Subscribing from a transient store without an AbortSignal or explicit dispose | Memory leak when the item is dropped                 | Pass `{ signal }`, or have the parent subscribe and call methods on the transient                                                            |
| String event names typed inline                                               | Lose type safety                                     | Use `keyof AppBusEvents` references only                                                                                                     |
| `await` on `bus.publish(...)`                                                 | `publish` returns void; the await is a no-op         | Use `publishAndWait` or `publishSequentially` if you want awaited semantics                                                                  |
| Adding a fourth dispatch method to EventBus                                   | Three is the budget                                  | If you need different semantics, you probably want `OrderedEventBus` or per-aggregate partitioning (which is a separate design conversation) |

## Subscription lifetime

Singletons subscribe in their constructor and never unsubscribe. They live for the app's lifetime, so there is nothing to clean up. Transient stores in this repo don't subscribe; their parent does and calls methods on them.

Genuinely need a transient subscriber? Give it an `AbortController` and pass the signal:

```ts
export class PerItemStore {
  private readonly ac = new AbortController();

  constructor(bus: IAppBus) {
    bus.subscribe('SOMETHING', this.onSomething, { signal: this.ac.signal });
  }

  dispose(): void {
    this.ac.abort();
  }
}
```

## What the bus is not

A coordination primitive, nothing more: in-process, in-realm, ephemeral. No replay, no persistence, no distributed semantics. Offline event sourcing or server sync is a larger pattern you design separately; this bus stays local pub/sub.

## Reference

- Default bus: `src/infrastructure/EventBus.ts`
- Strict-FIFO bus: `src/infrastructure/OrderedEventBus.ts`
- App-typed wrapper: `src/services/AppBus.ts`
- Fire-and-forget consumer: `src/views/ToastStore.ts`
- Awaited consumer: `src/views/AuditLogStore.ts`
- Bus tests: `src/infrastructure/EventBus.test.ts`, `src/infrastructure/OrderedEventBus.test.ts`, `src/services/AppBus.test.ts`
