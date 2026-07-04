# MobX, minimum viable surface

MobX is a large library. This codebase uses a small slice of it on purpose, so a reader can scan a `*Store.ts` and know exactly how reactivity is wired without learning the rest.

This page is the slice. INVARIANTS.md rule 3 forbids the rest.

## What you use

Three things. That is the list.

### 1. `makeAutoObservable(this)` in the constructor

```ts
export class FooStore {
  private _count = 0;

  constructor(private bar: IBar) {
    makeAutoObservable(this);
  }

  get doubled(): number {
    return this._count * 2;
  }

  increment = (): void => {
    this._count++;
  };
}
```

`makeAutoObservable` walks the instance once and turns fields into observables, methods into actions, getters into computed values. It must be the first thing the constructor does that touches `this` (a `bus.subscribe(...)` afterwards is fine; the rule is "do it before reading or mutating observable state").

### 2. `observer(Component)` from `mobx-react-lite`

```tsx
export const FooView = observer(function FooView() {
  const store = useResolve(FooStore);
  return <button onClick={store.increment}>{store.doubled}</button>;
});
```

`observer` tracks the observables read during render and re-renders only when one of those changes. Wrap every view that reads observable state. Do not wrap views that read no observables.

### 3. Plain getters for computed values

```ts
get remaining(): number {
  return this._items.filter((i) => !i.done).length;
}
```

`makeAutoObservable` turns getters into MobX computed values. They are memoised; they recompute when their inputs change. Never compute derived data in JSX, never in `useMemo`, never in a custom hook.

## What you do not use

Forbidden, with the reason:

- **`@observable` / `@action` / `@computed` decorators.** Replaced by `makeAutoObservable`. Adding them brings back the per-property ceremony this architecture exists to delete.
- **`reaction`, `autorun`, `when`.** Side-effect imperative wiring that lives outside any one store. The same effect should be a `bus.subscribe(...)` in a constructor or a getter feeding `observer()`. If neither fits, the design is wrong.
- **`runInAction` as a habit.** Async store methods are auto-wrapped as flows (Babel transform; see [architecture.md](./architecture.md)), so post-await mutations are already actions. `runInAction` is only for mutations inside non-async callbacks that fire later: a `setTimeout`/`setInterval` body, a raw event listener. `ToastStore.onToastRequested` has the one example in this repo.
- **`flow`, `transaction`, `untracked`, `keepAlive`.** Escape hatches for problems the architecture does not have at its scale.
- **`mobx-state-tree`, `mobx-utils`, `mobx-react` (the old class one).** Only `mobx` + `mobx-react-lite`.
- **Subclassing a `*Store`.** `makeAutoObservable` breaks with `super` and subclasses. ViewModels are flat by design. Compose by injection, never inheritance.

## Why a small surface

A new reader should learn three MobX concepts and be done: "fields are observable, methods are actions, getters are computed, `observer()` subscribes the view." That is the whole mental model. See `reaction` in one place, `runInAction` in another, `@observable` on a stray field somewhere, and the model fragments.

This is a teaching repo. The minimum viable surface IS the teaching.

## The C# MVVM contrast

In WPF/.NET, every property carried boilerplate:

```csharp
private int _count;
public int Count {
    get => _count;
    set {
        if (_count == value) return;
        _count = value;
        OnPropertyChanged(nameof(Count));
    }
}
```

Plus an `INotifyPropertyChanged` implementation, plus a `RelayCommand` wrapper for every method bound to a button. Multiply by every property on every ViewModel. That was the ceremony that drowned the architecture.

`makeAutoObservable(this)` is one line. It does the change notification, the action wrapping, the computed memoisation. No backing-field-pair, no `RelayCommand`, no `OnPropertyChanged` calls. A method on the store IS the command, bound directly: `onClick={store.increment}`.

That is the entire pitch for picking MobX in this position. Let the decorators and helpers creep back in and you are reinventing WPF's bad parts.

## Quick test for "should I use this MobX feature?"

If the feature is `makeAutoObservable`, `observer`, or a plain getter, yes.

Anything else, no. Ask in an issue first.
