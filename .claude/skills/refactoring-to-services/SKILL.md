---
name: refactoring-to-services
description: 'How to pull grown logic out of a *Store.ts into a stateless service of honest functions. Use when a store nears the rule 19 line budget, when a method body goes whole stretches without touching `this`, or as a deliberate refactor pass after a build-out. Encodes what moves, what stays, and the balance.'
---

# Refactoring ViewModel logic into stateless services

Nobody plans a 300-line store. It happens one method at a time during a build-out: a getter grows a sort, the sort grows a filter, `addItem` grows validation, validation grows normalisation. Each addition was correct on its own. The sum is a class where every function can read and write every observable, and that is where the complexity lives.

Name the disease precisely: dishonest functions. An honest function touches the world only through its signature. It reads nothing and writes nothing the caller did not hand it, so you can test it with a literal input and a literal expected output, and reason about it without reading anything else. A method on a store is dishonest by default, because `this` is an invisible parameter carrying every observable, mutable, shared, and temporal (what did the last method leave behind?). One dishonest call makes the caller dishonest too; the rot spreads upward.

You cannot anticipate this during a build-out and you should not try. It is a cheap refactor afterwards, and it is squarely an agent-shaped job: find the stretches of a store that are pure data transformation, move them into a stateless service, run the suite. This skill is the recipe and, more importantly, the balance.

## Two kinds of service

The repo already ships one kind: `Clock`, `IdGen`, `LocalData`, the `Dom*` wrappers. Those exist to fence dishonesty IN. The clock, the PRNG, the DOM are state-of-the-universe inputs, so we wrap them, fake them, inject them, and the store stays testable despite them.

A stateless service is the second kind: it keeps dishonesty OUT. A class with no fields, no injected I/O, only methods, and every method honest: parameters in, return value out, deterministic. Technically still an instance, aye, but an instance of nothing; constructing it twice gives you the same behaviour twice.

Both kinds exist for the same reason: the store stays small and the logic stays provable.

## Before and after

Before, the shape every store drifts into:

```ts
get visibleItems(): TodoItemStore[] {
  // filter by done flag
  let out = this._items.filter((i) => this._showDone || !i.done);
  // apply the search query
  const q = this._query.trim().toLowerCase();
  if (q) out = out.filter((i) => i.label.toLowerCase().includes(q));
  // sort, pinned first
  return out.slice().sort((a, b) => Number(b.pinned) - Number(a.pinned));
}
```

Those section comments are the tell. Each labelled section wanted to be a named function, and none of the logic needs `this` beyond reading three values.

After, the service (`src/services/TodoQuery.ts`):

```ts
import { token } from '@/infrastructure/container';

interface QueryableItem {
  readonly label: string;
  readonly done: boolean;
  readonly pinned: boolean;
}

export interface ITodoQuery {
  visible<T extends QueryableItem>(items: readonly T[], showDone: boolean, query: string): T[];
}

export const TOKEN_ITodoQuery = token<ITodoQuery>('ITodoQuery');

export class TodoQuery implements ITodoQuery {
  visible<T extends QueryableItem>(items: readonly T[], showDone: boolean, query: string): T[] {
    const q = query.trim().toLowerCase();
    return items
      .filter((i) => showDone || !i.done)
      .filter((i) => !q || i.label.toLowerCase().includes(q))
      .sort((a, b) => Number(b.pinned) - Number(a.pinned));
  }
}
```

And the store getter shrinks to a read and a call:

```ts
get visibleItems(): TodoItemStore[] {
  return this.query.visible(this._items, this._showDone, this._query);
}
```

Reactivity survives unchanged. `makeAutoObservable` tracks the observable reads inside the getter (`this._items`, `this._showDone`, `this._query`); the service call is just computation on the values those reads produced. Nothing about MobX cares where the transformation body lives.

Note the parameter type: `QueryableItem`, not `TodoItemStore`. Ask for the weakest thing the body actually needs. A service that demands the whole store has smuggled `this` back in through the front door, and it violates INVARIANTS rule 1 besides.

## Methods: read at the top, write at the bottom

Getters are the easy case. For a mutating method, the pattern is a sandwich: read observables into locals, transform through the service, assign the result back.

```ts
completeAll = (): void => {
  const updated = this.bulk.markDone(this._items.map((i) => i.toPlain()));
  this._items = updated.map((p) => this.rehydrate(p));
};
```

The mutation never moves. The service computes the next value; the store assigns it. A service that mutates an array the store still holds has become a second store with worse rules, and the moment you feel the urge to add a field to a stateless service, stop: that is the same urge.

Throwing a tagged `DomainError` from a stateless service is fine and honest; a throw is part of the declared contract (rule 17). Better still, where an invariant matters downstream, return a type that carries it (a `ParsedLabel`, not a `string` plus a re-check in every caller). Parse, don't validate.

## What moves, what stays

| Moves to a stateless service                    | Stays in the store                                      |
| ----------------------------------------------- | ------------------------------------------------------- |
| Validation and normalisation of input           | Observable fields and the getters exposing them         |
| Filtering, sorting, grouping, searching         | Orchestration: the await / mutate / rollback sequence   |
| Parsing and formatting (labels, dates, URLs)    | Bus publish and subscribe                               |
| Derivations longer than a line or two           | `catch` + toast decisions                               |
| Any block you could caption "data in, data out" | Calls through injected I/O services (`ILocalData` etc.) |

## The balance

Extraction has a failure mode: confetti. Five one-method services scattering one idea across five files is worse than the long method was, because now the reader chases the idea instead of scrolling past it. The industry litigated this for decades (Ousterhout calls it over-decomposition; Carmack's inlined-code email is the counter-testimony to small-functions dogma) and the survivable rules are short:

- Extract data transformation, not line count. Rule 19's budget is the alarm that makes you look; "this stretch never touches `this`" is the criterion that makes you move.
- One service per cohesive topic. `TodoQuery` owns all the query and derive logic; it does not split into `TodoFilter`, `TodoSorter`, and `TodoPinner`.
- A one-expression getter stays put. `get remaining()` doing a single `filter().length` is fine where it is.
- Never split a mid-flow step that only makes sense inside its flow. The optimistic-add rollback in `TodoListStore.addItem` is one story; carving it up invites callers to run the pieces out of order, which is the exact temporal coupling this refactor exists to remove.
- Silence is a valid verdict. A store already inside budget with honest-enough methods needs no pass. Do not extract to look busy.

## Testing: the payoff

A stateless service test is the cheapest test in the repo. No mocks, no fakes, no arrange-phase sequencing:

```ts
const q = new TodoQuery();
const items = [
  { label: 'Milk', done: true, pinned: false },
  { label: 'Bread', done: false, pinned: true },
];
expect(q.visible(items, false, '')).toEqual([items[1]]);
```

And in the store's own tests, inject the real service, not a mock. It is deterministic, so mocking it only proves things about your mock. This is the one service category where the real implementation belongs in unit tests; the fence-it-in kind ([mocking-and-fakes](../mocking-and-fakes/SKILL.md)) still gets faked.

## The recipe

1. Pick the store: rule 19 alarm, or a post-build-out sweep over `src/views/`.
2. Mark the honest stretches: no `this` at all, or `this` read only at the top and written only at the bottom. Section comments inside a method are candidates by definition.
3. Group by topic. One service per topic in `src/services/<Topic>.ts`, with an interface and a `TOKEN_` next to it (rule 10).
4. Move the bodies. Weakest parameter types the body needs: readonly arrays, narrow item shapes, never a store.
5. Register in `src/app/di.ts` with `registerSingleton`. Stateless means sharing one instance is free.
6. Inject through the store constructor. Getters and methods collapse to the read-call-write sandwich.
7. Write plain input/output tests for the service. The store's tests keep passing with the real service injected, and usually a few of them migrate down to the service where they get simpler.
8. `pnpm verify`. Green is the bar, same as always.

## Reference

- Whether and when to do this at all: [when-to-refactor](../when-to-refactor/SKILL.md)
- Line budget that triggers the pass: INVARIANTS rule 19
- Import direction the extraction must respect: INVARIANTS rule 1
- The other service kind (wrapping platform dishonesty): [mocking-and-fakes](../mocking-and-fakes/SKILL.md), [browser-as-services](../browser-as-services/SKILL.md)
- DI mechanics for the new token: [di-registration](../di-registration/SKILL.md)
- Store shape the refactor should leave behind: [mvvm-viewmodel](../mvvm-viewmodel/SKILL.md)
