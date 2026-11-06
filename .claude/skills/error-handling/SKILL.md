---
name: error-handling
description: How to throw, catch, surface, and log errors in this repo. Use whenever writing a function that can fail, a catch block, the error path of an async store method, a log statement, or any code that surfaces an error to the user. Encodes the philosophy and the invariants (rules 16, 17).
---

# Error handling

Pick the mechanism by one question: **does the caller react to this failure differently from other failures?** No: `throw`, and whoever catches at the right ring surfaces it. Yes, like a form routing messages to fields: that is what `ValidationError`'s `field` payload exists for.

`throw` with tagged `DomainError` subclasses is the only mechanism. `instanceof` gives discrimination without giving up async/await or stack traces. Rules: INVARIANTS.md 16 (logging) and 17 (errors). Module: `src/domain/errors.ts`.

## The tagged classes

| Class             | Throw it when                                            | Catch it where                                  |
| ----------------- | -------------------------------------------------------- | ----------------------------------------------- |
| `ServerError`     | Upstream failure (storage, network, timeout).            | The store that made the call: roll back, toast. |
| `ValidationError` | User input failed validation. Carries `field` + message. | The store that owns the form: `fieldError`.     |
| `InvariantError`  | A code invariant was violated. **Bug.**                  | Nowhere. It lands in `DomUnhandledErrors`.      |

All extend `DomainError`. `name` comes from `tag`, not the class name, because the production build minifies class names. Need a new kind? Add a subclass with a `tag`.

## How to throw

```ts
import { ServerError, ValidationError, invariant } from '@/domain/errors';

throw new ServerError('createItem failed', { cause: networkError });
throw new ValidationError('email', 'must contain @');
invariant(list, `list ${id} should exist`); // narrows via `asserts`
```

`options.cause` keeps the original chain; `ILogger.error` prints it. Put context in the message (`save list "${name}" failed`) so log lines stay searchable. Would have written `if (!x) throw new Error(...)`? Write `invariant(x, ...)`.

## How to catch

Match a specific class with `instanceof`, handle it, **re-throw anything you did not match**. Never swallow.

```ts
} catch (cause) {
  if (cause instanceof ServerError) {
    this.bus.toast('error', `Could not save: ${cause.message}`);
    return;
  }
  throw cause;
}
```

## Where to catch: the rings

1. **The store that made the call** catches `ServerError`, rolls back, toasts.
2. **The store that owns the form** catches `ValidationError` (only that) in its submit method and exposes `fieldError`. `TodoListStore.submitDraft` wraps `addItem` this way.
3. **Anything re-thrown** runs out of an event handler or promise as an unhandled rejection. `DomUnhandledErrors` (`src/services/DomUnhandledErrors.ts`) listens to window `unhandledrejection` and `error`; `AppStore` turns each into `logger.error(...)` plus an error toast.
4. **`ErrorBoundaryView`** catches render-phase throws only. React error boundaries never see promise rejections.

A failure that reaches ring 3 is a bug, but the user still hears about it.

## Optimistic writes and bus handlers

`publish` handler errors are logged by `EventBus`. `publishAndWait` (behind `bus.todoPersisted`) propagates them. Only the storage write sits inside try/rollback; the notification runs after it, so a throwing subscriber rejects the action without undoing a saved write.

```ts
const prev = this._label;
this._label = next;
try {
  await this.localData.put('items', this._id, this.toPlain());
} catch (cause) {
  this._label = prev; // roll back
  if (cause instanceof ServerError) {
    this.bus.toast('error', `Could not save: ${cause.message}`);
    return;
  }
  throw cause;
}
await this.bus.todoPersisted({/* ... */}); // outside the rollback
```

## A failure the user can expect is a state

A load that can fail is a state on the store. `TodoListsStore.loadState` is `'hydrating' | 'ready' | 'failed'`; the view renders `'failed'`. A boolean `isLoading` has no room for failure, so a failed load becomes a spinner that never ends.

## Banned

| Banned                                                  | Do this instead                                     |
| ------------------------------------------------------- | --------------------------------------------------- |
| `throw new Error('msg')` for app failures               | A tagged `DomainError` subclass                     |
| `throw 'a string'`                                      | `throw new SomeError(...)`                          |
| `catch (e) { console.error(e); }` and continue          | Match with `instanceof`, handle, or rethrow         |
| `catch (e: any)`                                        | `catch (cause)`, narrow with `instanceof`           |
| Returning `null` to mean "failed"                       | Throw a tagged class                                |
| `.catch(() => {})`                                      | A specific handler, or let it reject                |
| Adding fp-ts / neverthrow / a `Result` type             | Throw a tagged class                                |
| Logging an error without telling the user               | Pair the log with `bus.toast('error', ...)`         |
| A second global `unhandledrejection` / `error` listener | `DomUnhandledErrors` is the one; do not add another |

## Logging

Inject `ILogger`. Production level is `error`, dev is `info`; tests inject `SilentLogger` or `CaptureLogger`. Lint bans `console.*` under `src/` except `Logger.ts`.

| Level   | Use for                                          |
| ------- | ------------------------------------------------ |
| `debug` | Detail. Off in production.                       |
| `info`  | A meaningful app event: navigated, started flow. |
| `warn`  | Recoverable: a retry, a slow response.           |
| `error` | Something failed and code is reacting to it.     |

- Pass values as separate arguments, not `JSON.stringify`, which runs even when debug is off.
- Log state transitions, not every method entry.
- Expected failures (validation) log at `warn` or `info`, never `error`.
- No secrets, tokens or PII.

## Reference

- `src/domain/errors.ts`, `src/domain/errors.test.ts`
- `addItem` throws `ValidationError`, catches `ServerError`; `submitDraft` catches into `fieldError`: `src/views/transient/TodoListStore.ts`
- Last ring: `src/services/DomUnhandledErrors.ts`, `src/views/AppStore.ts`
- Render-phase net: `src/views/ErrorBoundaryView.tsx`
- `Logger`, `SilentLogger`, `CaptureLogger`: `src/services/Logger.ts`
