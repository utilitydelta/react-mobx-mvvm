---
name: error-handling
description: How to throw, catch, and structure errors in this repo. Use whenever writing a function that can fail, a catch block, or any code that surfaces an error to the user. Encodes the philosophy and the invariants.
---

# Error handling

Pick the mechanism by one question: **does the caller react to this failure differently from other failures?** No, the caller just needs to know it failed: `throw`, and whoever catches at the right ring surfaces it. Yes, like a form routing messages to fields: the failure is part of the function's normal contract, which is what `ValidationError`'s `field` payload (and, rarely, `Result<T, E>`) exists for.

So: `throw` with tagged `DomainError` subclasses is the default. Tagged classes keep Rust-style discrimination via `instanceof` without giving up async/await ergonomics or stack traces; going `Result`-everywhere fights the language and everything that throws, which is everything.

The rule is INVARIANTS.md rule 17. Module: `src/domain/errors.ts`. This skill makes both operational.

## The five tagged classes

| Class             | Throw it when                                            | Catch it where                                    |
| ----------------- | -------------------------------------------------------- | ------------------------------------------------- |
| `ServerError`     | Upstream failure (network, 5xx, timeout). Generic.       | In the store that made the call; toast a message. |
| `ValidationError` | User input failed validation. Carries `field` + message. | In the view that owns the field; render inline.   |
| `ConflictError`   | Uniqueness violation, "already exists".                  | View, sometimes store.                            |
| `NotFoundError`   | Asked for something that doesn't exist.                  | View; often a router redirect.                    |
| `InvariantError`  | A code invariant was violated. **Bug.**                  | Nowhere. Let ErrorBoundary catch it.              |

## How to throw

```ts
import { ServerError, ValidationError, invariant } from '@/domain/errors';

throw new ServerError('createItem failed', { cause: networkError });
throw new ValidationError('email', 'must contain @');
invariant(list !== undefined, 'list should exist by the time selectList runs');
```

`DomainError` forwards `options.cause` to `Error`, so wrap-and-rethrow keeps the original chain: browsers and `ILogger.error` print the full cause trail. Put logging context (which entity, what the user was doing) in the message itself, `ServerError(\`save list "${name}" failed\`, { cause })`, so log lines stay searchable.

## How to catch: the rule

In any `catch` block, match a specific class with `instanceof`, handle it, and **re-throw anything you did not match**. Never swallow.

```ts
} catch (cause) {
  if (cause instanceof ValidationError) {
    setFieldError(cause.message);
    return;
  }
  throw cause;
}
```

```ts
} catch (cause) {
  if (cause instanceof ServerError) {
    this.bus.toast('error', `Could not save: ${cause.message}`);
    return;
  }
  throw cause;
}
```

## Where to catch: three rings

1. **The store** catches `ServerError` and similar technical failures it can roll back from. Toast a user-facing message. Validation throws propagate past: the store cannot decide which field to highlight.
2. **The view** catches `ValidationError` (and only `ValidationError`) right at the input that produced it. Sets inline error state.
3. **`ErrorBoundaryView`** catches render-phase throws and the truly unexpected. Logs via `ILogger`, renders a generic fallback. It is the safety net, not the design.

A failure that escapes 1 and 2 is a bug.

## Banned

| Banned                                              | Why                                                                | Do this instead                                                                    |
| --------------------------------------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| `throw new Error('msg')` for app failures           | Loses the type. Caller cannot discriminate.                        | `throw new ValidationError('field', 'msg')` (or the right tagged class)            |
| `throw 'a string'` / `throw 42`                     | No stack trace, weird `instanceof`.                                | Always `throw new SomeError(...)`.                                                 |
| `catch (e) { console.error(e); }` and continue      | Silently swallowing. The bug never surfaces.                       | Match with `instanceof`, handle, or rethrow.                                       |
| `catch (e: any)`                                    | TS 5+ default is `unknown`; `any` defeats discriminated narrowing. | `catch (cause)` then narrow with `instanceof`.                                     |
| Returning `null` or `undefined` to mean "failed"    | Loses why. Caller has nothing to display.                          | `throw` a tagged class, or `Result<T, E>` with the failure typed.                  |
| Wrapping a `throw` reflexively in `Result.err(...)` | Mixes the two mechanisms. The caller now has to handle both.       | Pick one per function.                                                             |
| Promise `.catch(() => {})`                          | Same as swallowing.                                                | `.catch(specificHandler)` or let it reject.                                        |
| `try/catch` around code that cannot throw           | Noise.                                                             | Don't.                                                                             |
| Adding fp-ts / neverthrow / ts-results              | Heavy machinery for a marginal gain.                               | The minimal `Result` in `errors.ts` is enough.                                     |
| Logging an error and not telling the user           | App appears broken.                                                | Always pair an error log with `bus.toast('error', ...)` for user-visible failures. |

## `invariant(condition, message)`

For the "this should never happen but it did" case. It uses TS `asserts` to narrow the type after the call.

```ts
const list = this._lists.find((l) => l.id === id);
invariant(list, `list ${id} should exist`);
// `list` is now non-undefined for TypeScript
```

If you would have written `if (!x) throw new Error(...)`, write `invariant(x, ...)`.

## When (if ever) to use `Result<T, E>`

All three must hold:

1. The function documents multiple, distinct failure kinds the caller handles per-kind.
2. You want the type system to refuse compilation when the caller forgets one.
3. The whole call chain is yours; no third-party throwing APIs in the middle.

Almost nothing in this codebase qualifies. The default is `throw` plus a tagged class.

If you really do reach for `Result`, the helpers in `errors.ts` are `ok(value)` and `err(error)`. The type is `{ ok: true; value: T } | { ok: false; error: E }`. No `.map`/`.mapErr` ceremony, on purpose. Want that? You are choosing a different model, and that needs a longer conversation first.

## Quick checklist

Adding a new function that can fail?

1. Decide: does the caller need to handle each failure kind separately?
   - Almost always: no. Throw a tagged class.
   - Rare yes (multi-field form validator, parser): consider `Result`.
2. Use one of the existing `DomainError` subclasses, or add a new one to `src/domain/errors.ts` if none fit.
3. In the catch, `instanceof` the class you expect, handle it, rethrow the rest.
4. Surface user-visible failures via `bus.toast('error', ...)` so the user always knows. Never silent.
5. Write a test that throws and a test that catches.

## Reference

- Module: `src/domain/errors.ts`
- Tests: `src/domain/errors.test.ts`
- `addItem` throws `ValidationError`, catches `ServerError`: `src/views/transient/TodoListStore.ts`
- View catches `ValidationError`, surfaces inline: `src/views/transient/TodoListView.tsx`
- Service throws `ServerError`: `src/services/LocalData.ts`
- Safety net: `src/views/ErrorBoundaryView.tsx`
