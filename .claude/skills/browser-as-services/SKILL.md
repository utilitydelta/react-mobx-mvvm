---
name: browser-as-services
description: How browser APIs are exposed as injectable services in this repo (navigation, keyboard, etc.) instead of routing or shortcut libraries. Use when you would otherwise reach for react-router, a keyboard library, a toast library, or a connectivity hook.
---

# Browser APIs are services

No router. No keyboard shortcut library. No toast library. No "useOnline" hook from `@react-hookz`.

Every browser capability you would normally pull in a library for is instead a small `Dom*` service: a wrapper over the platform API, with an interface, registered as a singleton, publishing on the bus when something happens.

A ~40-line service over the real platform API is more testable than a 30k-line library, never falls out of date, and lets every consumer subscribe to the same bus event instead of negotiating with someone else's hooks.

This is INVARIANTS.md rule 12. This skill makes it operational.

## The pattern

```ts
import { token } from '@/infrastructure/container';
import { type IAppBus } from './AppBus';

export interface IDomNavigation {
  push(path: string): void;
  replace(path: string): void;
  get path(): string;
  start(): void;
}

export const TOKEN_IDomNavigation = token<IDomNavigation>('IDomNavigation');

export class DomNavigation implements IDomNavigation {
  private started = false;

  constructor(private bus: IAppBus) {}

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
2. **`start()` is idempotent and called once at boot.** The service does not start listening at construction, so tests can use it without side-effects. `AppStore`'s constructor calls `start()`; `main.tsx` eager-resolves `AppStore` last, after the subscribers (INVARIANTS rule 20).
3. **Publishes on the bus, does not invoke consumers directly.** Producers and consumers stay decoupled.

## What gets wrapped

Anything `window.*` or `document.*` that more than one store needs.

| Capability    | Service in this repo                               |
| ------------- | -------------------------------------------------- |
| URL + history | `src/services/DomNavigation.ts`                    |
| Keyboard      | `src/services/DomKeyboard.ts`                      |
| Time          | `src/services/Clock.ts` (`Date.now`, `setTimeout`) |
| IDs           | `src/services/IdGen.ts` (`crypto.randomUUID`)      |

When you need a new one (online/offline, media query, broadcast channel, page visibility):

1. Create `src/services/Dom<Area>.ts` with the pattern above.
2. Add a new event to `AppBusEvents` if the capability emits notifications.
3. Register in `src/app/di.ts`.
4. Call `start()` from `AppStore`'s constructor, which `main.tsx` eager-resolves after the subscriber stores.

## Banned

| Banned                                                                 | Why                                                                                      | Do this instead                                              |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `react-router`, `@tanstack/router`, etc.                               | Routing libraries are an over-solution for an SPA. A ~40-line `DomNavigation` is enough. | Use `DomNavigation`                                          |
| Keyboard shortcut libraries (`react-hotkeys-hook`, etc.)               | Same.                                                                                    | Use `DomKeyboard`, subscribe to `KEY_DOWN`                   |
| Toast libraries (`react-toastify`, `sonner`, etc.)                     | Toast is one observable array + one view.                                                | `ToastStore` + `ToastView` (already in the repo)             |
| Reading `window.*`, `document.*` directly from a `*Store` or a `*View` | Untestable, fragile.                                                                     | Go through the `Dom*` service                                |
| A `Dom*` service that owns React state                                 | Conflates service and store.                                                             | The service publishes; a store subscribes and owns the state |
| A `Dom*` service that injects a store                                  | Upward edge (INVARIANTS rule 1).                                                         | Publish on the bus; the store subscribes                     |
| A `useEffect` somewhere that adds an event listener directly           | Side-effects belong in a service or a store constructor.                                 | Move to a `Dom*` service                                     |

## Why this works at scale

The pattern compounds. Each new capability (connectivity via `navigator.onLine`, cross-tab sync via `BroadcastChannel`, page visibility) is another ~40-line service instead of another dependency, and every one of them lands on the same typed bus that `DomNavigation` and `DomKeyboard` already publish to. Four or five services replace four or five libraries, in a few hundred lines total.

Once you internalise this pattern, you stop reaching for libraries reflexively. The platform is the API.

## Reference

- `src/services/DomNavigation.ts`: URL + history
- `src/services/DomKeyboard.ts`: keydown with form-control suppression
- `src/services/Clock.ts`: time, for testability
- `src/services/IdGen.ts`: IDs, for testability
- Boot sequencing: `src/views/AppStore.ts` (constructor starts nav + keyboard), eager-resolved last in `src/app/main.tsx`
