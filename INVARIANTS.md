# Invariants

The architectural rules that make this codebase what it is. None are negotiable inside this repo. Break one and you have stopped writing the pattern.

Treat this as a checklist: for code review, for any agent working in this repo, and for yourself when you are tempted to take a shortcut. Every rule has a short "why" and a forbidden list. The forbidden list is the part that does the work.

## 1. Knowledge flows one direction only

Views know ViewModels. ViewModels know services and models. Services know other services. Nothing flows back.

Forbidden:

- A service importing a `*Store`.
- A service importing anything from `src/views/`.
- A `*Store` importing a `*View`.
- A model (plain domain type) importing a store or a service.

Why: this is the WPF rule. The moment a service knows about a store, you have lost the ability to test that service without standing up the UI graph. You have also created a cycle waiting to happen.

## 2. ViewModels expose state through getters. Fields are private. Mutation happens in methods.

```ts
class FooStore {
  private _count = 0; // private field
  get count(): number {
    // public getter
    return this._count;
  }
  increment = () => {
    // public method mutates
    this._count++;
  };
}
```

Forbidden:

- `public count = 0;` (a public mutable field). No.
- `set count(value)` (a public setter that lets anyone outside the class write the value). No.
- `store.someField = X` from any code outside the owning class. No exceptions for "convenience".

Why: MobX makes every public field reactive and writable from anywhere. Let that happen and "who set `userStore.isMe` to true?" becomes a forty-subscriber search at scale. Encapsulation is what stops that. The reactivity is the upside of MobX; the discipline is the price.

If a value is genuinely set from the outside (e.g. an `init(...)` after transient resolution), that is a method call, not a field assignment.

## 3. MobX, minimum viable surface

You use exactly three things from MobX and no more.

Allowed:

- `makeAutoObservable(this)` in the constructor, before touching observable state.
- `observer(Component)` from `mobx-react-lite` to subscribe a view.
- Plain getters on a `*Store` class for computed values (auto-tracked by `makeAutoObservable`).

Forbidden:

- `@observable`, `@action`, `@computed` decorators on fields or methods.
- `reaction`, `autorun`, `when`, `onBecomeObserved`, `onBecomeUnobserved`.
- `flow`, `transaction`, `untracked`, `keepAlive`, `comparer` overrides.
- `runInAction` everywhere as a habit. Use it only for the one case it is for: mutations inside a non-async callback that fires later, e.g. a `setInterval` body or a raw DOM event listener.
- `mobx-state-tree`, `mobx-utils`, `mobx-react` (the old class-component variant). `mobx` + `mobx-react-lite` only.

Why: MobX is a large library. 90% of it is escape hatches. The escape hatches let you write code that works but nobody else on the team can reason about. The whole point of this architecture: a reader sees `makeAutoObservable(this)` and `observer(...)` and knows everything about how reactivity is wired. Hold that line.

## 4. ViewModels are flat. No inheritance.

A `*Store` is a leaf class. It does not extend another store. It does not have abstract base classes. It composes by injecting other services, not by extending them.

Forbidden:

- `class FooStore extends BaseStore`.
- `abstract class` anywhere in `src/views/`.
- `super.something()` inside a store.

Why: `makeAutoObservable(this)` breaks with `super` and subclasses. And inheritance is a worse tool for sharing logic than injection anyway. If two stores need the same behaviour, extract a service and inject it into both.

## 5. Singletons are the default. Transients are for collections.

If there is exactly one of a thing in the app, it is a singleton, registered with `registerSingleton` in `src/app/di.ts`. If there is one per item in a collection, it is a transient, registered with `registerTransient`, and the parent that owns the collection takes a factory function (`() => SomeStore`) to spin them up.

If you cannot name the collection it is one-per-item-of, it is a singleton.

Forbidden:

- Mixing the two: a singleton resolved through a transient factory yields a fresh instance per call and orphans subscribers.
- A transient that lives forever. If it outlives the item it represents, you have a leak.

## 6. No hooks for app state

React hooks are for the runtime concerns of a leaf presentational component: focus, an input's open flag, an animation frame. They are not for application state, async, or business logic.

Forbidden inside `src/views/`:

- `useState`, `useReducer` for app state.
- `useEffect` for app lifecycle. Subscribe in the store constructor instead, eager-resolve in `main.tsx` if you need it to run at startup.
- `useContext` for app data. Inject through the container.
- `useCallback`, `useMemo`, `React.memo`. `observer()` is the re-render boundary. Reach for these and you have either wrapped the wrong thing in `observer()` or moved logic into the view that does not belong there.
- `fetch`, `axios`, or any network call. Network is a service, called from a store method.

A carve-out is reserved for `src/components/` (small, stateless, presentational primitives) if you later add one. Plain React hooks for internal widget state are fine there. The moment a component reads an app store, it has become a view and moves to `src/views/`. The current repo has no `src/components/`; every UI file is a `*View.tsx` under `src/views/`.

Also banned inside `*Store.ts` (related rule): **direct reads/writes of `window.*`, `document.*`, `localStorage`, `sessionStorage`, `indexedDB`, `navigator.*`, `matchMedia`, raw `fetch`, raw `Date.now()`, raw `crypto.randomUUID()`, raw `window.prompt`/`alert`/`confirm`.** All of these are platform APIs. Wrap them in a thin `Dom*` / `I<Capability>` service with a tiny domain interface, ship an in-memory fake alongside the real implementation, and inject the service. Stores that go around this rule end up needing global jsdom stubs. A global stub is a code smell, not a fix. See [.claude/skills/mocking-and-fakes/SKILL.md](./.claude/skills/mocking-and-fakes/SKILL.md).

## 7. The dependency graph is a DAG

Constructor parameters are edges. If A takes B, B must not, directly or transitively, take A. The composition root in `src/app/di.ts` is where this is visible: every factory line spells out its dependencies.

When two objects must react to each other, do not add a direct edge. One publishes on the bus; the other subscribes. The bus exists to break would-be cycles that constructor injection cannot express.

Forbidden:

- A direct cycle (A -> B -> A). The container throws `Circular dependency detected` at resolve.
- A transitive cycle, however clever. Same outcome, just later.

## 8. Cross-object communication: inject when you depend, bus when you don't

Use direct injection when one object genuinely depends on another's API (call a method, read a property).

Use the bus when the producer and consumer should not know about each other (a service announcing something, a store reacting to a domain event).

Forbidden:

- Importing a store into a service to call it. That is an upward edge (rule 1) and a cycle vector.
- Using the bus as a glorified function call between two objects that already know about each other. It just hides the dependency.

## 9. Bus dispatch: pick the right method for the guarantee you need

The default `EventBus<TEvents>` has three dispatch methods plus two ergonomics. Pick per call site, based on what the calling code depends on.

- `publish(event, data)`: fire and forget. Handlers run, errors are logged, the publisher continues immediately. No ordering guarantee with respect to anything else. Right for pure notifications: theme changed, toast shown, "another tab updated".
- `publishAndWait(event, data)`: awaited, **parallel**. The publisher awaits every handler's promise via `Promise.all`. Right when the next step depends on every handler having finished, but handlers do not read each other's effects.
- `publishSequentially(event, data)`: awaited, **serial in subscription order**. The publisher awaits handler N before starting handler N+1. Right when one handler's effect must be visible to the next handler. First throw stops the chain.

Plus:

- `subscribe(event, handler, { signal })`: the `AbortSignal` option auto-unsubscribes on abort. Use whenever a subscriber's lifetime is shorter than the bus's (transient stores, scoped flows).
- `once(event, handler)`: handler fires once, then unsubscribes itself before invoking (re-entry safe).

For strict global FIFO across publishes, where no event starts before the previous one's handlers complete, use `OrderedEventBus<TEvents>` (separate class, same subscribe surface). It is opt-in because the trade-off is significant: a slow handler blocks every other event. The demo `AppBus` uses the default `EventBus`. Reach for `OrderedEventBus` when handler order across events matters more than throughput.

Forbidden:

- Calling `publish` from a flow that depends on handler completion. That is the silent race the architecture exists to surface and you are reintroducing it.
- Using `publishAndWait` when handler B reads handler A's effect. Promise.all parallelism breaks the read. Use `publishSequentially`.
- Adding a fourth dispatch mode to `EventBus`. Three is the budget. If your need is "globally ordered", that is what `OrderedEventBus` exists for. If your need is "per-aggregate ordered", that is a different data structure entirely. Have the design conversation first.
- A transient subscriber that does not pass an `AbortSignal` or unsubscribe in its disposal. Memory leak.

## 10. Tokens are branded symbols. One per interface or store.

Every interface ships a `TOKEN_<InterfaceName>` next to it, built with `token<IFoo>('IFoo')` from `@/infrastructure/container`. The branding is the type contract: `resolve(TOKEN_IFoo)` returns `IFoo` with no generic argument or cast at the call site.

Forbidden:

- String tokens, raw `Symbol('x')`, or `unique symbol` constants. Use `token<T>()` so resolution is typed end to end.
- Importing a concrete class into a consumer just to type the field. Depend on the interface; the composition root wires the implementation.

## 11. Test ViewModels by direct instantiation. No container, no DOM, no render.

A test arranges by `new`ing the class with mocked dependencies (including any per-item factory functions), acts by calling a method, asserts on observable state and getters. That is the whole test.

Forbidden:

- `resolve(...)` from the container in a test.
- `register*` in a test setup. Tests build their own object graphs explicitly.
- `render`, `renderHook`, `act()`, `@testing-library/*` for testing a `*Store`. If your test needs them, the logic is in the wrong layer.
- Reaching into private fields under test. Test the public surface (getters and methods).

If a store is hard to test in isolation, the store is doing too much or reaching past its dependencies. Fix the store, not the test.

## 12. Browser APIs are services. No router, no keyboard library, no toast library.

Navigation is `window.history` + `window.location` wrapped in a `DomNavigation` service. Keyboard shortcuts are `document.addEventListener('keydown', ...)` wrapped in `DomKeyboard`. User prompts are `window.prompt` wrapped in `DomPrompt`. The same recipe covers whatever comes next: connectivity would be `navigator.onLine` wrapped in a `DomConnectivity`, cross-tab sync a `DomBroadcast`. Wrappers that produce events publish on the bus.

Forbidden:

- `react-router`, `@tanstack/router`, or any other routing library.
- Toast libraries, dialog libraries, keyboard shortcut libraries, drag-drop libraries that come with their own state model and React hooks.
- Reading `window.*` or `document.*` directly from a `*Store` or a `*View`. Go through the service.

Why: the browser already exposes these capabilities. A ~40-line `Dom*` service is more testable than a 30k-line library and never falls out of date.

## 13. Composition root is `src/app/di.ts`. Nothing else registers.

Every `registerSingleton` / `registerTransient` call lives inside `ud_di()`. `src/app/main.tsx` calls `ud_di` once at startup, eager-resolves the singletons that must subscribe to events on boot, and renders.

Forbidden:

- `register*` calls outside `src/app/di.ts`.
- Lazy-loaded modules that register at import time. Lazy-load views, not registrations.
- Multiple containers or per-tree isolation. The container is one module-global Map. Single-realm SPAs only.

## 14. Async store methods do not need `runInAction`

Async methods on a `*Store` are auto-wrapped as MobX flows by a Babel transform (`@babel/plugin-transform-async-to-generator` with `module: "mobx", method: "flow"`, in `vite.config.ts`). Mutations after an `await` inside an async store method are tracked.

You still need `runInAction` for mutations inside a non-async callback that fires later (a `setInterval` body, a `new EventSource(...)` `onmessage`, a raw DOM event listener not wired through `Dom*`).

Forbidden:

- Sprinkling `runInAction` everywhere "just in case". Signals "I do not understand the rule" and adds noise.
- Removing the babel plugin without rewriting every async store method to use `runInAction` after every `await`. The plugin is load-bearing, and it fails silently: nothing else in `pnpm verify` notices. `src/app/asyncFlow.contract.test.ts` is the guard that it ran. Keep it green.

## 15. Honest scope

This pattern targets **client-side SPAs**. Local-first, offline-capable, single-page, single-realm.

Out of scope, by design:

- Server-side rendering (SSR). MobX reactivity and the module-global container do not survive a per-request rendering model.
- React Server Components (RSC). Observable classes with mutable state cannot cross the server boundary.
- Microfrontends with module federation. Two host apps will collide on the global container.
- Multiple isolated React roots in the same realm.

If your product needs any of those, this is the wrong pattern. Use the pattern your platform expects and use a different repo as the reference.

## 16. Logging goes through `ILogger`. No bare `console.*`.

Every store and service that logs takes `ILogger` (`src/services/Logger.ts`) in its constructor. Production log level is `error`; dev is `info`. Tests get a `SilentLogger` (also in `Logger.ts`) so the test output stays clean and so call counts can be asserted when you care.

Forbidden:

- `console.log`, `console.info`, `console.warn`, `console.error` anywhere under `src/` outside `src/services/Logger.ts` itself.
- A store calling `console.*` for a quick "let me see what's happening" debug. Use `this.logger.debug(...)`; it disappears in production for free.
- A logger that wraps something other than `loglevel` without also implementing the `ILogger` surface unchanged. Swap the implementation; keep the interface.

The one allowed exception: `EventBus` accepts a `BusLogger` defaulting to `console` so the infrastructure module stays free of an ILogger dependency. `AppBus` passes the real `ILogger` in, so production paths use the configured logger.

## 17. Errors are tagged classes. Discriminate with `instanceof` and re-throw the rest.

Every app error extends `DomainError` (`src/domain/errors.ts`): `ServerError`, `ValidationError`, `ConflictError`, `NotFoundError`, `InvariantError`. Each carries a literal `tag` for serialisation and a real prototype chain for `instanceof`.

Throw is the default. `Result<T, E>` is opt-in for the rare case where the type contract is the point (multi-field validator, parser). Don't reach for it reflexively.

Forbidden:

- `throw new Error('msg')` for an application failure. Use the right `DomainError` subclass.
- `throw 'string'` or `throw 42`. Always throw an Error instance.
- `catch (e) { console.error(e); }` followed by continuing. Silently swallowing is the bug class this rule exists to prevent.
- `catch (e: any)`. TS 5+ defaults to `unknown`; `any` defeats discriminated narrowing.
- A catch block that handles "everything". Match the specific class with `instanceof`, handle it, **re-throw anything you did not match**.
- Returning `null` or `undefined` to mean "failed". Loses the reason.
- Wrapping a `throw` in `Result.err(...)` reflexively. Pick one mechanism per function.
- `Promise.catch(() => {})`. Same as swallowing.
- Pulling in `fp-ts`, `neverthrow`, `ts-results`, or any error-monad library. The minimal `Result` in `errors.ts` is enough.
- Logging an error without surfacing it to the user (no toast, no inline message). The user must know.

Where errors are caught:

- **Store** catches `ServerError` (and similar technical failures it can roll back from), then toasts.
- **View** catches `ValidationError` and renders inline against the field that produced it.
- **`ErrorBoundaryView`** catches the rest. This is the safety net, not the design.

Use `invariant(condition, message)` from `errors.ts` instead of `if (!x) throw new Error(...)`.

Full doctrine: `.claude/skills/error-handling/SKILL.md`; runtime mechanics in `.claude/skills/logging-and-errors/SKILL.md`.

## 18. If you cannot test a behaviour as a `*Store`, it is in the wrong layer

The verifiable surface in this repo is the `*Store` class. Every behaviour the user cares about lives in a store with a `*Store.test.ts` next to it that proves it: the optimistic add, the rollback on failure, the URL-driven selection, the theme toggle, the audit-log recording, the toast emission.

This is the rule that makes the codebase usable by an LLM agent (which has no browser) and by a human reviewer (who has better things to do than click through to verify your logic). Both rely on the same evidence: `pnpm test`.

Forbidden:

- Putting business logic, async, or derived state inside a `*View.tsx`. The view is unverifiable for everyone; do not hide work there.
- Shipping a behaviour without a test for it. "Obvious" is how bugs ship.
- Wrapping the whole test body in try/catch to make it pass. If the test legitimately throws, the code is wrong or the test is wrong; fix one of them.
- Claiming a feature is done after editing only a view. The feature lives in a store. If you did not touch a `*Store.ts`, you did not add a feature; you adjusted presentation.
- Verifying via "render in jsdom and inspect the DOM". That is the wrong tool, and it is slower and less reliable than asserting on the store. Reserve `@testing-library/react` for the rare view-only smoke test, and even then prefer not to.
- Claiming the UI works without evidence from a real browser. The CI-run Playwright `e2e/` suite (smoke + telemetry, `pnpm test:e2e`) proves the production bundle boots and the real platform seams hold; an agent can read its pass/fail without watching it. It complements the store test, never replaces it. Anything visual beyond those journeys: say so plainly and mark it for human review. Do not bluff.

Corollary: if a change feels untestable, the design is wrong, not the testing model. Extract the side-effect behind an injected service, fake the service, test the store. See `Clock`, `IdGen`, `LocalData`, `DomNavigation`, `DomKeyboard`, `DomPrompt` for the pattern.

LLM-agent specifics: see `CLAUDE.md` at the repo root and `.claude/skills/agent-workflow/SKILL.md`.

## 19. Cleanliness budget

A `*Store` reads like a class of fields, getters, and methods. A `*View` reads like one JSX expression bound to a store. If you are looking at either and it is hard to scan in a single glance, you are doing too much in that file.

Concretely:

- A store of ~150 lines is large. ~300 is a problem. Split it or move work into a service. The move recipe, and the balance that stops it becoming confetti, is [.claude/skills/refactoring-to-services/SKILL.md](./.claude/skills/refactoring-to-services/SKILL.md).
- A view of ~30 lines is normal. ~80 is a problem. It has logic that belongs in the store.
- A method on a store reads top-to-bottom. No nested helper closures that mutate observables. If a method needs a helper, the helper is a private method on the same class.
- No annotation-per-property ceremony. `@observable` on every field, `@computed` on every getter, an `OnPropertyChanged("Foo")` call after every set: that was the C# MVVM nightmare and it is exactly what this whole architecture avoids. `makeAutoObservable(this)` does the work; do not add ceremony back.
- No `RelayCommand` / `ICommand` wrapping for "user actions". A method on the store IS the command. Bind it directly: `onClick={store.addItem}`.

The good test: a teammate scans a `*Store` and can name every observable, every computed, every action in one read. If they cannot, the file is too dense or the patterns are not consistent. Fix the file.

## 20. A bus subscriber must be alive before the first publish

The container is lazy. A `*Store` subscribes in its constructor (rule 8), but the constructor does not run until something resolves it. A singleton subscriber that nothing eager-resolves never subscribes, and `publish` drops the event silently (`EventBus.publish` no-ops on zero handlers: no throw, no log). That silent drop is the bug this rule prevents.

Forbidden:

- A singleton bus subscriber that is not eager-resolved in `src/app/main.tsx`. Subscribing in the constructor is necessary but not sufficient; the constructor has to run before the first publish.
- `publish` / `publishAndWait` / `publishSequentially` from a constructor whose subscribers are not already alive. Default to publishing from a method, after boot. The one sanctioned exception is a publisher that `main.tsx` eager-resolves _after_ its subscribers and after the boot check. For example, `AppStore`'s constructor calls `nav.start()`, which emits the initial `URL_CHANGED`. That is safe only because of the resolve order below; it is not a license to publish from any constructor.
- Adding a bus event without classifying it in `BUS_SUBSCRIBER_POLICY` (`src/services/AppBus.ts`). The compiler enforces this; `BOOT_REQUIRED_SUBSCRIBERS` (`src/app/bootSubscribers.ts`) derives from the same map, so one classification feeds both the boot check and the runtime zero-handler alarm (rule 21).

`main.tsx` eager-resolves the `BusNarrator` first (so constructor-time publishes are narrated), then the subscriber stores, then calls `assertBootSubscribers(..., 1)` (the offset discounts the narrator's own subscriptions), then resolves the publisher (`AppStore`) last. So a construction-time emit lands on live handlers, and a missing handler throws `InvariantError` at boot instead of dropping events at runtime. `di.test.ts` proves the production eager-resolve set satisfies it. Why a targeted list and not a blanket "zero handlers" warning, and why no transient subscriber in the demo: see [.claude/skills/event-bus-usage/SKILL.md](./.claude/skills/event-bus-usage/SKILL.md).

## 21. Telemetry lives at the seams, described in one place

Metrics (`IMetrics`) and trace (`ITrace`) are injected services, like `ILogger`. They exist so an agent (or a human) can reconstruct what the app did from the test output alone: the trace timeline places the failure, the metrics say how many and how long. Doctrine and read-back mechanics: [.claude/skills/telemetry-as-oracle/SKILL.md](./.claude/skills/telemetry-as-oracle/SKILL.md).

Instrumentation goes where the app crosses a seam: bus publishes, service I/O. Every metric name carries a one-line description in `APP_METRICS` (`src/services/Metrics.ts`); the catalog types the names, so an undescribed metric is a compile error. Labels come from bounded sets. `BusNarrator` feeds every bus event onto the timeline and alarms (`bus.zero_handlers`) when a `'required'` event reaches nobody: the runtime half of rule 20.

Forbidden:

- Metric or trace calls in a `*View.tsx` or on any per-render path. Seams only. A counter call costs ~100ns and a few allocations: fine per user action, wrong per frame.
- MobX `spy()`, OpenTelemetry, decorator instrumentation, a metrics server, time-series math.
- A label whose value set is unbounded (ids, user input, timestamps).
- Instrumenting the in-memory or failing fakes. Tests measure the app, not the fake.
- A read-once metric scrape in e2e. The DOM is optimistic and leads the effects; poll (`expect.poll`) until converged.
- Casting around `MetricName` to skip the catalog.

## How to use this file

- Read it before opening a PR in this repo.
- Cite the rule number in code review when you are pushing back.
- If you think you have found a legitimate exception, you have not. Raise an issue first, get the rule changed in this file, then change the code. The file leads, the code follows.
- Changing or adding a rule? Sweep the other docs in the same PR: README, CLAUDE.md, CONTRIBUTING, docs/, and the skill that owns the topic all reference these rules. A stale restatement elsewhere is how drift starts; the sweep is part of the change, not a follow-up.
