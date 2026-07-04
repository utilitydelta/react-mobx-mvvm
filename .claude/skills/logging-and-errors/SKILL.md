---
name: logging-and-errors
description: How to log and how to surface errors in this repo. Use whenever adding a log statement, catching an exception, or writing the error path of an async store method.
---

# Logging and error handling

Two halves. Writing a log statement is boring and mechanical. Surfacing errors to the user (toast, audit, boundary) is the part worth getting right.

For the full philosophy on **error shape, tagged classes, where to throw vs return Result**, use the [`error-handling`](../error-handling/SKILL.md) skill. This skill covers the runtime mechanics: logging levels, the recoverable / unexpected / awaited-handler patterns, and the ErrorBoundary safety net. The two overlap on purpose. If you only have time to read one, read `error-handling`.

The full rules are in [INVARIANTS.md rule 16 (logging)](../../../INVARIANTS.md) and [rule 17 (errors)](../../../INVARIANTS.md).

## Logging

Inject `ILogger`. Call `this.logger.<level>(...)`. That is the whole pattern.

```ts
import { type ILogger } from '@/services/Logger';

export class FooStore {
  constructor(private logger: ILogger) {
    makeAutoObservable(this);
  }

  doThing(): void {
    this.logger.debug('FooStore.doThing()');
    // ...
  }
}
```

Levels:

| Level   | Use for                                                                        |
| ------- | ------------------------------------------------------------------------------ |
| `trace` | Inner-loop noise. Almost never.                                                |
| `debug` | "What happened" detail. Off in production.                                     |
| `info`  | A meaningful app event: navigated, signed in, started a flow.                  |
| `warn`  | Something recoverable but worth knowing about. Retried request, slow response. |
| `error` | Something failed and code is reacting to it. Caught exception.                 |

Production log level is `error`. Dev is `info`. Tests inject a `SilentLogger` (also exported from `src/services/Logger.ts`).

## Banned in logging

| Banned                                                                              | Why                                                                | Do this instead                                           |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------ | --------------------------------------------------------- |
| `console.log`, `console.info`, `console.warn`, `console.error` anywhere in `src/`   | Bypasses level filtering, untestable, leaks into production output | `this.logger.<level>(...)`                                |
| String concatenation in a hot path: `this.logger.debug('x=' + JSON.stringify(big))` | `JSON.stringify` runs even when debug is off                       | Pass args separately: `this.logger.debug('x=', big)`      |
| Wrapping every method entry/exit                                                    | Noise.                                                             | Log meaningful state transitions, not function boundaries |
| Logging at `error` level for expected failures (validation, 404)                    | Triggers alerts that should not fire                               | `warn` or `info`                                          |
| Logging secrets, auth tokens, PII                                                   | Obvious                                                            | Don't                                                     |

## Error handling

Three patterns, one for each failure shape.

### 1. Recoverable failure inside an async store method

The store appends optimistically, awaits persistence, and on a matched failure rolls back and toasts. Anything it did not match is re-thrown (rule 17), never swallowed.

```ts
try {
  await this.localData.put('items', itemId, item.toPlain());
  await this.bus.todoPersisted({
    /* ... */
  });
  this.bus.toast('success', 'Added');
} catch (cause) {
  this._items = this._items.filter((i) => i.id !== itemId); // roll back
  if (cause instanceof ServerError) {
    this.bus.toast('error', `Could not add: ${cause.message}`);
    return;
  }
  throw cause;
}
```

This is the dominant pattern. The canonical implementation is `addItem` in `src/views/transient/TodoListStore.ts`; read that, not this.

### 2. Unexpected throw during render

React error boundaries catch render-phase exceptions. `ErrorBoundaryView` (`src/views/ErrorBoundaryView.tsx`) wraps the root in `main.tsx`. It logs via `ILogger` and shows a minimal "Something went wrong" fallback with a Reload button.

Use the boundary for _unexpected_ render errors only. Anything you can anticipate (a 404, a permission denied) is a state on the store, not a throw.

### 3. Async handler error on the bus

- `bus.publish(...)`: errors in handlers are caught by `EventBus` itself and logged. Nothing else to do.
- `bus.publishAndWait(...)`: errors propagate to the caller. Catch where it makes sense, usually the same try/catch as the rest of the action.

```ts
try {
  await this.bus.todoPersisted({
    /* ... */
  });
} catch (err) {
  this.logger.error('Persisted handler threw', err);
  this.bus.toast('error', 'Save failed');
}
```

## Banned in error handling

| Banned                                                                                         | Why                                                                                                                                                    | Do this instead                                                                                   |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| Swallowing an `await` without try/catch in an async store action                               | Promise rejects silently, no rollback, no toast. ESLint `no-floating-promises` catches the synchronous shape; the awaited-but-uncaught case is on you. | try/catch + bus.toast('error', ...)                                                               |
| `throw` from a non-action method that the UI calls                                             | Crashes the render.                                                                                                                                    | Catch inside the method; surface via state or toast                                               |
| Using ErrorBoundary for expected failures                                                      | Boundary is for surprises                                                                                                                              | Make the failure a state on the store; render the error UI conditionally                          |
| Logging an error but not telling the user                                                      | User sees nothing. App appears broken.                                                                                                                 | Always pair an error log with a `bus.toast('error', ...)` for user-visible failures               |
| `process.on('unhandledRejection', ...)` or `window.addEventListener('error', ...)` in app code | Hides the design problem of unhandled promises                                                                                                         | Fix the unhandled promise. ErrorBoundary handles render-phase; everything else is the store's job |

## Reference

- Logger: `src/services/Logger.ts`
- Logger test: `src/services/Logger.test.ts`
- ErrorBoundary: `src/views/ErrorBoundaryView.tsx`
- Recoverable-async pattern: `src/views/transient/TodoListStore.ts` (`addItem`, `removeItem`)
- Awaited-bus error pattern: `src/views/transient/TodoItemStore.ts` (`commitEdit`)
