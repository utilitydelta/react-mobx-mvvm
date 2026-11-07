---
name: browser-as-services
description: How browser APIs are exposed as injectable services in this repo (navigation, keyboard, etc.) instead of routing or shortcut libraries. Use when you would otherwise reach for react-router, a keyboard library, a toast library, or a connectivity hook.
---

# Browser APIs are services

No router. No keyboard shortcut library. No toast library. No "useOnline" hook from `@react-hookz`.

Every browser capability you would normally pull in a library for is instead a small `Dom*` service: a wrapper over the platform API, with an interface, registered as a singleton, publishing on the bus when something happens.

A small service over the platform API is easier to test than a library, has no version to chase, and lets every consumer subscribe to the same bus event. This is INVARIANTS.md rule 12.

## The pattern

```ts
import { token } from '@/infrastructure/container';
import { type IAppBus } from './AppBus';
import { type ILogger } from './Logger';

export interface IDomNavigation {
  push(path: string): void;
  get path(): string;
  start(): void;
  reload(): void;
}

export const TOKEN_IDomNavigation = token<IDomNavigation>('IDomNavigation');

export class DomNavigation implements IDomNavigation {
  private started = false;

  constructor(
    private bus: IAppBus,
    private logger: ILogger,
  ) {}

  start(): void {
    if (this.started) return;
    this.started = true;
    window.addEventListener('popstate', () => this.bus.urlChanged(this.path));
    this.bus.urlChanged(this.path); // publish initial state
  }

  push(path: string): void {
    history.pushState(null, '', path);
    this.bus.urlChanged(path);
  }

  // ... etc
}
```

Three properties of a good `Dom*` service:

1. **Interface + branded `token<T>()` + plain class impl.** Same as any other service.
2. **`start()` is idempotent and called once at boot.** The service does not start listening at construction, so tests can use it without side-effects. `AppStore`'s constructor calls `start()`; boot order is INVARIANTS rule 20.
3. **Publishes on the bus, does not invoke consumers directly.** Producers and consumers stay decoupled.
4. **Ships an in-memory fake in the same file** (`InMemoryDomNavigation`, ...). See [mocking-and-fakes](../mocking-and-fakes/SKILL.md).

## What gets wrapped

Anything `window.*` or `document.*` that more than one store needs.

| Capability                             | Service in this repo                               |
| -------------------------------------- | -------------------------------------------------- |
| URL + history                          | `src/services/DomNavigation.ts`                    |
| Keyboard                               | `src/services/DomKeyboard.ts`                      |
| Uncaught errors and promise rejections | `src/services/DomUnhandledErrors.ts`               |
| Colour scheme                          | `src/services/DomTheme.ts`                         |
| `window.prompt`                        | `src/services/DomPrompt.ts`                        |
| Time                                   | `src/services/Clock.ts` (`Date.now`, `setTimeout`) |
| IDs                                    | `src/services/IdGen.ts` (`crypto.randomUUID`)      |

### Canvas and the frame loop

A game, a chart or any canvas view fits the same pattern:

- **Frames:** a `DomFrames` service owns `requestAnimationFrame` and calls a store method with the timestamp. Its fake steps frames by hand, so the loop is deterministic in tests.
- **The canvas element:** the view hands it over with a callback ref, `ref={canvas.attach}`. A callback ref is a prop, not a hook. A `DomCanvas` service only blits.
- **Drawing:** a pure function from the model to pixels in a stateless service, testable in Node.
- **Input that must not be lost:** a key held while the app is still loading takes effect once it is ready. Both games built on this template dropped it.

Keep a large, hot-path model (a grid mutated 30 times a second) out of MobX: see [mvvm-viewmodel](../mvvm-viewmodel/SKILL.md).

When you need a new one (online/offline, media query, broadcast channel, page visibility):

1. Create `src/services/Dom<Area>.ts` with the pattern above.
2. Add a new event to `AppBusEvents` if the capability emits notifications.
3. Register in `src/app/di.ts`.
4. Call `start()` from `AppStore`'s constructor.

## Banned

| Banned                                                                 | Why                                                      | Do this instead                                              |
| ---------------------------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------ |
| `react-router`, `@tanstack/router`, etc.                               | Over-solution for an SPA. `DomNavigation` is enough.     | Use `DomNavigation`                                          |
| Keyboard shortcut libraries (`react-hotkeys-hook`, etc.)               | Same.                                                    | Use `DomKeyboard`, subscribe to `KEY_DOWN`                   |
| Toast libraries (`react-toastify`, `sonner`, etc.)                     | Toast is one observable array + one view.                | `ToastStore` + `ToastView` (already in the repo)             |
| Reading `window.*`, `document.*` directly from a `*Store` or a `*View` | Untestable, fragile.                                     | Go through the `Dom*` service                                |
| A `Dom*` service that owns React state                                 | Conflates service and store.                             | The service publishes; a store subscribes and owns the state |
| A `Dom*` service that injects a store                                  | Upward edge (INVARIANTS rule 1).                         | Publish on the bus; the store subscribes                     |
| A `useEffect` somewhere that adds an event listener directly           | Side-effects belong in a service or a store constructor. | Move to a `Dom*` service                                     |

## Reference

- `src/services/DomNavigation.ts`: URL + history
- `src/services/DomKeyboard.ts`: keydown with form-control suppression
- Boot: `src/views/AppStore.ts` constructor starts nav, keyboard and unhandled-error listeners
