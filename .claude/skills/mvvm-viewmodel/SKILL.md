---
name: mvvm-viewmodel
description: 'How to write a ViewModel (a *Store.ts class) in this repo. Use whenever creating or changing application state, presentation logic, or anything that subscribes to the bus. Encodes the architectural invariants: what you must do and what is banned.'
---

# Writing a ViewModel

A `*Store.ts` file is a plain class. Private fields, public getters, methods that mutate. `makeAutoObservable(this)` in the constructor. Constructor takes plain typed deps, no decorators anywhere. That is the whole shape.

If you reach for `useState`, `useEffect`, `useContext`, `useReducer`, or any other React hook in a `*Store.ts`, you are in the wrong file. Stop. Read this.

**For agents:** the ViewModel is your unit of verification. Every behaviour you add lives here, every behaviour gets a test, every test runs without a browser. See [`agent-workflow`](../agent-workflow/SKILL.md). Can't test a behaviour because it depends on the DOM or on a third-party library directly? The behaviour is in the wrong layer. Extract it into a `*Store.ts` against an injected service, test the store, keep the view thin.

The full rules are in [INVARIANTS.md](../../../INVARIANTS.md). This skill is the actionable subset.

## The pattern

```ts
import { makeAutoObservable } from 'mobx';
import { token } from '@/infrastructure/container';
import { type ILocalData } from '@/services/LocalData';
import { type ILogger } from '@/services/Logger';
import { ServerError, ValidationError } from '@/domain/errors';

export class FooStore {
  private _count = 0;

  constructor(
    private data: ILocalData,
    private logger: ILogger,
  ) {
    makeAutoObservable(this);
  }

  get count(): number {
    return this._count;
  }

  get doubled(): number {
    return this._count * 2;
  }

  increment = (): void => {
    this._count++;
  };

  load = async (amount: number): Promise<void> => {
    if (amount < 0) throw new ValidationError('amount', 'must be non-negative');
    this.logger.debug('FooStore.load', amount);
    try {
      await this.data.put('counters', 'foo', { value: amount });
      this._count = amount;
    } catch (cause) {
      if (cause instanceof ServerError) {
        // recoverable; surface via the bus / toast in real code
        return;
      }
      throw cause;
    }
  };
}

export const TOKEN_FooStore = token<FooStore>('FooStore');
```

Then register in `src/app/di.ts`:

```ts
registerSingleton(TOKEN_FooStore, (r) => new FooStore(r(TOKEN_ILocalData), r(TOKEN_ILogger)));
```

Three sections, in this order: fields (private), getters (public), methods (public, arrow functions for stable `this`). Constructor between fields and getters is fine.

## Optimistic writes

Change the observable first, await the storage write inside try/rollback, then notify (`await this.bus.todoPersisted(...)`) after the try, outside the rollback. A throwing subscriber then rejects the action without undoing a saved write. `TodoListStore.addItem` is the shape. These rules keep it correct when writes overlap. `src/views/TodoLists.dst.test.ts` checks all of them ([testing-tiers](../testing-tiers/SKILL.md)).

- **One write in flight per entity, enforced by the store.** A rollback that inverts state (`this._done = !this._done`) is wrong once a second write has landed before the first settles. Guard each write method with `if (this._saving) return;`. Disabling the control in the view is not enough; the store is what tests and other callers reach. A create counts as a write: the parent calls `item.createStarted()` before the put and `item.createSettled()` after, so nobody can toggle an item whose create might still roll back. The same goes for children: `TodoListStore` takes no items until its own create confirms, or a rolled-back list leaves orphans in storage.
- **Roll back what you changed, not the world.** Restoring a snapshot of a whole array undoes every concurrent change made since. Re-insert the one item you removed at its old index, or filter out the one item you added (`TodoListStore.removeItem`, `addItem`). In a batch, settle every write with `Promise.allSettled`, re-insert only the failures (shifting each index left by the successful removals before it), toast the `ServerError`s, and re-throw the first failure of any other type.
- **Clear a form before the save, give the text back if it fails.** Clearing after the await adds twice on a double Enter and wipes whatever was typed meanwhile (`TodoListStore.submitDraft`).
- **Records that only make sense together go in one `putAll`.** A reload between two `put`s leaves half of them, and startup code that checks "is it empty?" never finishes the job (`TodoListsStore.seed`).
- **Event, then toast.** After the write lands, publish `TODO_PERSISTED` (one per item, so the audit log stays per item), then toast. Both sit outside the rollback.

## Getters and collections

- **Derive, do not store.** If a value follows from other fields, it is a getter. A second copy needs every method to remember it.
- **A getter is cached only while a view is reading it, and only without arguments.** A method such as `itemById(id)` searches again on every call. If callers loop over it, expose a getter that builds a `Map` once.
- **No search inside a loop.** `find` within `filter` is quadratic and looks harmless with ten rows. Build the `Map` or `Set` first, as `TodoListsStore.rebuild` does.
- **Assign a collection once.** Build a local array, then set the field. `this._items = [...this._items, x]` in a loop copies everything on each pass.

`src/views/stores.growth.test.ts` turns red when an operation grows faster than its data. Add a line there for each new store operation that touches a collection.

## Data MobX must not track

A large model mutated every frame must not be observable: tracking thousands of cells per tick costs more than it gives. Two ways:

- Hold it as an instance of a class. `makeAutoObservable` makes plain objects, arrays and maps deep observables, but leaves class instances alone.
- Or exclude the field: `makeAutoObservable<this, '_world'>(this, { _world: false })`.

A getter that reads an excluded field becomes a cached computed that never updates. Exclude the getter too, or expose the values the view needs as observable fields the frame method sets. Plain objects such as an accumulator become deep observables unless excluded.

## Banned in a \*Store.ts. Do not write these.

| Banned                                                                                      | Why                                            | Do this instead                                                                                                  |
| ------------------------------------------------------------------------------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `public field = value`                                                                      | Anyone can mutate. INVARIANTS rule 2.          | `private _field = value` + `get field()` + a method to set it                                                    |
| `set field(value)`                                                                          | Same problem, prettier syntax.                 | A `set` method or `init(...)`                                                                                    |
| `useState`, `useReducer`, `useEffect`, `useContext`, `useCallback`, `useMemo`, `React.memo` | This is not a component.                       | An observable field, a getter, or `bus.subscribe(...)` in the constructor                                        |
| `@observable`, `@action`, `@computed`, `@injectable`, `@inject` decorators                  | The architecture has no decorators.            | `makeAutoObservable(this)` in the constructor; constructor takes plain typed deps                                |
| `reaction`, `autorun`, `when`                                                               | Imperative wiring outside any store.           | A `bus.subscribe(...)` or a getter feeding `observer()`                                                          |
| `runInAction`, anywhere (lint bans it)                                                      | Async store methods are auto-wrapped as flows. | A callback that fires later calls an action method: `setTimeout(() => this.dismiss(id), 3500)`                   |
| `super`, `extends BaseStore`                                                                | `makeAutoObservable` breaks under inheritance. | Compose by injection. Inject a service, do not extend one                                                        |
| `fetch`, `axios`, raw `window.*`, `document.*`, `Date.now()`, `crypto.randomUUID()`         | Untestable.                                    | Inject `ILocalData`, `IClock`, `IIdGen`, `IDomNavigation`, `IDomKeyboard`                                        |
| `console.log`, `console.error` etc.                                                         | Untestable, leaks into production output.      | Inject `ILogger`, call `this.logger.<level>(...)` (INVARIANTS rule 16)                                           |
| `throw new Error('msg')` for an app failure                                                 | Loses type info; caller cannot discriminate.   | Throw a tagged `DomainError` subclass: `ServerError`, `ValidationError`, etc. (INVARIANTS rule 17)               |
| `catch (e) { console.error(e); }` and continue                                              | Silent swallowing.                             | Match with `instanceof`, handle, **re-throw the rest**                                                           |
| Importing a view                                                                            | Knowledge flows one way (INVARIANTS rule 1).   | Do not. Publish on the bus or let the view subscribe via its own store                                           |
| `resolve(...)` from the container inside a store                                            | Hidden coupling to the container.              | Inject what you need through the constructor; for per-item children, take a factory function (`() => SomeStore`) |

## Checklist for a new ViewModel

1. Create `src/views/<Area>Store.ts` (or under `transient/` if one-per-item).
2. Plain class, no decorators.
3. Constructor takes plain typed parameters (interfaces, not concrete classes).
4. Call `makeAutoObservable(this)` first. Bus subscriptions may follow.
5. Export a `TOKEN_<Name> = token<Name>('<Name>')` constant from the same file (skip if it is a per-item transient, since those are typically resolved through a factory function, not by token).
6. **Singleton:** register it in `src/app/di.ts` inside `ud_di`. A boot-time bus subscriber also needs an eager resolve (INVARIANTS rule 20).
7. **Transient:** register with `registerTransient`. The parent takes a factory function (`() => SomeStore`) and calls `init(...)` after constructing. `TodoListStore`'s constructor is `(bus, localData, idGen, makeItem)`.
8. Write a test in `src/views/<Area>Store.test.ts`. Construct directly with the shipped fakes ([mocking-and-fakes](../mocking-and-fakes/SKILL.md)), assert on getters. **This is your only verification surface as an agent.** If the test passes, the behaviour works. If you cannot test it, it's in the wrong layer.

## When the store grows

Stores accrete during a build-out; that is normal, not a failure. But a method body that goes whole stretches without touching `this` is data transformation squatting in a stateful class. Pull it into a stateless service of honest functions: [refactoring-to-services](../refactoring-to-services/SKILL.md). INVARIANTS rule 19 gives the line-count alarm; that skill gives the recipe and the balance.

## Singleton vs transient: decide deterministically

- **Singleton.** Exactly one of this thing in the whole app. Theme, the lists collection, the toast queue. This is the default.
- **Transient.** One per item. `TodoListStore` per list, `TodoItemStore` per task. Register with `registerTransient`.

If you cannot name the collection a thing is one-per-item-of, it is a singleton.

## Reference files

- Composition root: `src/app/di.ts`
- Singleton store reacting to the bus: `src/views/ThemeStore.ts` (saves only an explicit user choice; until then it follows the OS via `onSystemPreferenceChanged`)
- Singleton store coordinating transients via a factory function: `src/views/TodoListsStore.ts`
- Awaited bus consumer: `src/views/AuditLogStore.ts`
- Transient: `src/views/transient/TodoListStore.ts`, `src/views/transient/TodoItemStore.ts`
- Test shape: `src/views/transient/TodoListStore.test.ts`
