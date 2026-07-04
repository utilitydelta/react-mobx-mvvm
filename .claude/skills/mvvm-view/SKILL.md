---
name: mvvm-view
description: 'How to write a View (a *View.tsx file) in this repo. Use whenever creating or changing UI. Views are thin React components wrapped in observer(); they resolve a ViewModel and bind to it. Encodes the invariants: what you must do and what is banned.'
---

# Writing a View

A view is the smallest React component you can get away with. It resolves a ViewModel and binds JSX to it. That is everything.

Writing logic in the view (a derived value, a fetch call, a `useState` for application state) means you have written a ViewModel inside a component. Stop. Move it into a `*Store.ts`.

**For agents:** views are the layer you cannot easily verify. Anything that lives in a view is invisible to you. Push every decision, every async call, every piece of derived state into a `*Store.ts` so it shows up in `pnpm test`. The thinner the view, the more of the change you can prove correct. See [`agent-workflow`](../agent-workflow/SKILL.md).

The full rules are in [INVARIANTS.md](../../../INVARIANTS.md). This skill is the actionable subset.

## The pattern

```tsx
import { observer } from 'mobx-react-lite';
import { useResolve } from '@/infrastructure/useResolve';
import { FooStore, TOKEN_FooStore } from './FooStore';

export const FooView = observer(function FooView() {
  const store = useResolve<FooStore>(TOKEN_FooStore);
  return (
    <div>
      <button onClick={store.increment}>{store.doubled}</button>
    </div>
  );
});
```

That is the whole shape. `observer()` wraps the component. `useResolve` gets the store. JSX reads observables and binds handlers to methods.

## Banned in a \*View.tsx. Do not write these.

| Banned                                                       | Why                                           | Do this instead                                                                     |
| ------------------------------------------------------------ | --------------------------------------------- | ----------------------------------------------------------------------------------- |
| `useState`, `useReducer` for app state                       | Not the view's job.                           | An observable field on the store                                                    |
| `useEffect` for app behaviour                                | Side-effects belong in the store.             | `bus.subscribe(...)` in the store constructor; eager-resolve in `main.tsx` for boot |
| `useContext` for data                                        | Misuse of context.                            | `useResolve(TOKEN_...)`                                                             |
| `useCallback`, `useMemo`, `React.memo`                       | `observer()` handles re-render scope.         | Nothing. Trust MobX. If you need them, you wrapped the wrong thing in `observer()`  |
| A derived value computed inside JSX                          | Recomputed every render, untestable.          | A `get` accessor on the store (computed, memoised)                                  |
| `fetch`, `axios`, raw `window.*`                             | Network and platform are services.            | Inject in the store, call from a store method                                       |
| Reading any observable WITHOUT being wrapped in `observer()` | Component will not re-render when it changes. | Wrap the component in `observer()`                                                  |
| Wrapping a component that reads no observables               | Pointless overhead.                           | Plain function component                                                            |
| Importing from `src/services/*` directly into a view         | Views couple to stores, not services.         | Inject the service into a store, read derived state from the store                  |
| Threading state down via props for app data                  | Prop drilling.                                | Each view resolves the store it needs                                               |
| A `*View.tsx` file longer than ~80 lines                     | The view has logic that belongs in the store. | Refactor                                                                            |

## The pattern: catching `ValidationError` from a store action

When a store action throws `ValidationError` (the user-correctable input failed validation), the view catches it right at the input that produced it, surfaces the message inline, and re-throws anything else.

```tsx
const submit = async () => {
  setFieldError(null);
  try {
    await store.addItem(draft);
    setDraft('');
  } catch (cause) {
    if (cause instanceof ValidationError) {
      setFieldError(cause.message);
      return;
    }
    throw cause; // unexpected; let ErrorBoundary handle it
  }
};
```

This is the only legitimate `catch` block in a view. Match `ValidationError` and only `ValidationError`, surface inline, rethrow anything else. See [`error-handling`](../error-handling/SKILL.md).

## The carve-out: useState for pure widget state

A `useState` for a controlled input's draft value, or for an "is the menu open" flag, is fine. It is local widget state, not application state. `TodoItemView.tsx` has the canonical example.

The test: does anyone outside this component need to know this value, ever? If yes, it is application state. Put it on the store. If no, `useState` is fine.

## Views vs components

If a file lives under `src/views/`, it is a view. If you later add a `src/components/` folder, files there are generic presentational primitives.

The current repo has no `src/components/`. The demo is small enough that everything is a view. In a larger app, that folder would hold shadcn-style pieces (Button, Card, Dialog) that take props and report out via callbacks, never reading observables. The moment a primitive reads an observable, it has become a view and moves to `src/views/`.

## Checklist for a new view

1. Create `src/views/<Name>View.tsx` (or under `transient/` if it is per-item).
2. Wrap the component in `observer(function <Name>View(...) { ... })`. The named function helps DevTools and stack traces.
3. Resolve the ViewModel with `useResolve<T>(TOKEN_...)`. For transients passed by the parent, accept `{ item }: { item: FooStore }` as the prop.
4. Read observables, bind handlers to ViewModel methods. No `if`/loop logic that does anything other than presentation.
5. Tailwind for styling. Keep it inline; do not invent a layer.

## Reference files

- Root view: `src/views/AppView.tsx`
- Singleton-backed view: `src/views/TodoListsView.tsx`
- Transient-backed view (takes store as prop): `src/views/transient/TodoItemView.tsx`
- View with a tiny `useState` for widget state: `src/views/transient/TodoItemView.tsx` (draft input)
