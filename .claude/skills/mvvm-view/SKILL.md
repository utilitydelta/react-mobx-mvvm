---
name: mvvm-view
description: 'How to write a View (a *View.tsx file) in this repo. Use whenever creating or changing UI. Views are thin React components wrapped in observer(); they resolve a ViewModel and bind to it. Encodes the invariants: what you must do and what is banned.'
---

# Writing a View

A view is the smallest React component you can get away with. It resolves a ViewModel and binds JSX to it. That is everything.

Writing logic in the view (a derived value, a fetch call, any hook at all) means you have written a ViewModel inside a component. Stop. Move it into a `*Store.ts`.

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

`observer()` wraps the component. `useResolve` is a plain lookup in the singleton cache, not a hook, and throws for a transient token. JSX reads observables and binds handlers to methods.

## Banned in a \*View.tsx. Do not write these.

| Banned                                                       | Why                                           | Do this instead                                                                |
| ------------------------------------------------------------ | --------------------------------------------- | ------------------------------------------------------------------------------ |
| Any hook: `useState`, `useRef`, `useEffect`... (lint)        | Not the view's job.                           | An observable field on the store                                               |
| `useEffect` for app behaviour                                | Side-effects belong in the store.             | `bus.subscribe(...)` in the store constructor (boot order: INVARIANTS rule 20) |
| `useContext` for data                                        | Misuse of context.                            | `useResolve(TOKEN_...)`                                                        |
| `useCallback`, `useMemo`, `React.memo`                       | `observer()` handles re-render scope.         | Split the component where the reads differ (below)                             |
| A derived value computed inside JSX                          | Recomputed every render, untestable.          | A `get` accessor on the store (computed, memoised)                             |
| `fetch`, `axios`, raw `window.*`                             | Network and platform are services.            | Inject in the store, call from a store method                                  |
| Reading any observable WITHOUT being wrapped in `observer()` | Component will not re-render when it changes. | Wrap the component in `observer()`                                             |
| Wrapping a component that reads no observables               | Pointless overhead.                           | Plain function component                                                       |
| Importing from `src/services/*` directly into a view         | Views couple to stores, not services.         | Inject the service into a store, read derived state from the store             |
| Threading state down via props for app data                  | Prop drilling.                                | Each view resolves the store it needs                                          |
| A `*View.tsx` file longer than ~80 lines                     | The view has logic that belongs in the store. | Refactor                                                                       |

## What a component reads is what re-renders it

`observer()` re-renders a component when any observable it read changes. So where you read decides the cost.

- **A list's rows get their own component, and so does anything that changes often beside them.** `TodoListView` reads the draft; `Items` reads `list.items`; `Remaining` reads the count. When all three sat in one component, each keystroke walked every row.
- **Pass the store, read it inside.** `<Row item={item} />`, not `<Row label={item.label} done={item.done} />`, which makes the parent read every row's fields.
- **One row's state must not touch the others.** `list.id === store.currentListId` inside the `map` re-renders the whole list on each selection. Fine for a sidebar of ten; for hundreds, give the row its own `observer()`.
- **Hundreds of rows need windowing**, with the visible range on the store.

`e2e/work.spec.ts` measures this. Lint catches a component that takes a store without `observer()`.

## Forms: the draft lives on the store

A form's draft and its field error are store state. The draft is what the submit validates, and turning a `ValidationError` into an inline message is behaviour that deserves a test. In a view it gets none.

```tsx
<form
  onSubmit={(e) => {
    e.preventDefault();
    void list.submitDraft();
  }}
>
  <input
    value={list.draft}
    onChange={(e) => list.setDraft(e.target.value)}
    aria-invalid={list.fieldError !== undefined}
  />
  {list.fieldError && <p>{list.fieldError}</p>}
</form>
```

`TodoListStore.submitDraft` catches `ValidationError` (and only that), sets `fieldError`, and re-throws the rest. `TodoItemStore` does the same for inline rename: `beginEdit` copies the label into `draft`, `commitEdit` reads it. Neither view has a `catch` or a hook.

Lint bans every React hook in `src/`, `useRef` included. Focus on mount is `autoFocus`.

## Views vs components

If a file lives under `src/views/`, it is a view. If you later add a `src/components/` folder, it holds presentational pieces (Button, Card, Dialog) that are plain function components: props in, callbacks out, no state, no hooks. The moment a piece needs state, that state goes on the store of the view that uses it.

## Checklist for a new view

1. Create `src/views/<Name>View.tsx` (or under `transient/` if it is per-item).
2. Wrap the component in `observer(function <Name>View(...) { ... })`. The named function helps DevTools and stack traces.
3. Resolve a singleton ViewModel with `useResolve<T>(TOKEN_...)`. A per-item store comes as a prop from the parent, with any parent action as a callback: `TodoItemView` takes `{ item, onRemove }` and the list passes `list.removeItem`.
4. Read observables, bind handlers to ViewModel methods. No `if`/loop logic that does anything other than presentation.
5. Tailwind for styling. Keep it inline; do not invent a layer.

## Reference files

- Root view: `src/views/AppView.tsx`
- Singleton-backed view: `src/views/TodoListsView.tsx`
- Transient-backed view (store and `onRemove` as props): `src/views/transient/TodoItemView.tsx`
- Form with draft and inline validation, all on the store: `src/views/transient/TodoListView.tsx`
