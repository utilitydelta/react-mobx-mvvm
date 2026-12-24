---
name: when-to-refactor
description: 'Decide whether, when and what kind of refactor a change needs in this repo. Use before starting a change to code that is hard to change, when the same behaviour has been fixed more than once, when a store or view crosses the rule 19 budget, mid-bugfix when the urge to restructure hits, and as a deliberate tend pass after a build-out. Picks the move; refactoring-to-services and the layer skills carry the how.'
---

# When to refactor

Agents refactor at the wrong times. Mid-bugfix, so the fix and the restructure land tangled and neither can be reviewed. Or never, because every change was locally fine, until a store is a thousand lines and nobody can name its observables. Lansura, the first app built on this template, did both. Its agents deferred a store split "while it is the thing under repair" and recorded the seam. No later session paid it, and the store kept growing.

The answer is not a schedule. It is a short list of triggers that force the move, a short list of moments that forbid it, and one rule that stops a deferred refactor from being deferred forever.

## Triggers: refactor now

1. **The change is hard to make.** Make the change easy, then make the easy change. Restructure first in its own commit, with tests unchanged and green, then do the feature on top. If the restructure needs a test changed, it changed behaviour.
2. **The third fix to one behaviour.** One fix is a bug. Two is bad luck. Three means the decision logic is spread across methods that each hold a piece of it. Lift it out as a pure decision function in a stateless service (no `this`, no imports from `views/`) and test it with an exhaustive table, below. Lansura did this after three fixes to one sync journey, and the table found defects the per-fix tests had missed.
3. **A recorded seam is in the file you are touching.** See the forcing rule.
4. **Rule 19 alarm and the next change lands in that file.** A store past ~300 lines or a view past ~80 gets the extraction before the feature, not after. The budget alone, with no change pending, is not a trigger: a big file nobody is touching costs nothing today.
5. **A test needs a global stub or the DOM.** The behaviour is in the wrong layer. Move it to a store or behind a `Dom*` service first (rule 18). The draft and field error in `TodoListView` moved for this reason: the inline validation had no test because it lived in a view.
6. **One fact stored twice, or flags that allow illegal combinations.** Derive the second copy in a getter. Replace boolean pairs with one union. `TodoListsStore` once had `isHydrating: boolean`. A failed load could not be expressed, so it showed as a spinner that never ended. `loadState: 'hydrating' | 'ready' | 'failed'` made the failure a state the view has to handle.
7. **A growth or work test goes red.** The structure costs too much, not the code around it. Index the search with a `Map` ([mvvm-viewmodel](../mvvm-viewmodel/SKILL.md)) or split the component where its reads differ ([mvvm-view](../mvvm-view/SKILL.md)). Do not raise the limit.

Lint warns at the rule 19 sizes (300 lines for a store, 80 for a view). It is a warning because of trigger 4: it blocks nothing until that file next changes.

## Moments: do not refactor

- **Under repair.** Fix the bug with a failing test first, get green, commit. If you saw a seam while fixing, record it (below) and stop. A refactor tangled into a fix makes both unreviewable, and a regression could come from either.
- **Without a fast oracle covering it.** `pnpm test` runs in seconds and covers stores and services. A refactor through a `*View.tsx` or a `Dom*` service also needs `pnpm test:e2e`. No covering test means write the test first. That is a separate step, not part of the refactor.
- **To shrink a line count.** Split to name a step, never to hit a number. A long method that reads top to bottom beats five fragments called once each in a fixed order. That is temporal coupling with extra files ([refactoring-to-services](../refactoring-to-services/SKILL.md) "The balance").
- **Across a one-way door without the human.** Renaming a store method is two-way: the compiler finds every caller. These are one-way, because data already in the wild has the old shape:
  - the persisted plain shapes (`PlainTodoItem`, `PlainTodoList`, anything in IndexedDB or `localStorage`);
  - URL formats (`/list/:id`), which users have bookmarked;
  - anything another tab or a server reads.

  Changing one needs a migration and a person deciding. Surface it, do not do it.

- **To look busy.** Silence is a valid verdict. A store inside budget with honest methods needs no pass.

## The forcing rule for deferred seams

A seam you chose not to split goes in the code as a comment at the split point:

```ts
// SEAM: evidence state machine (verify/retry/lockout) vs dialog state (open/draft/error).
// Recorded 2026-11-07 during the lockout fix; split before the next change to either half.
```

`grep -rn 'SEAM:' src` is the debt ledger. The rule: **the next change that touches a file with a `SEAM:` comment pays the split first**, as trigger 1. The cost of deferring is then bounded to one change, and the comment never outlives the next visit. A seam that lives through two changes means the rule broke. Say so in the PR.

## The exhaustive table (trigger 2)

A decision function over a few enumerable inputs can be tested on every combination, not a sample. Enumerate the product and compare against a reference written the dumbest possible way:

```ts
const states = ['hydrating', 'ready', 'failed'] as const;
const bools = [true, false] as const;

const cells = states.flatMap((load) =>
  bools.flatMap((online) => bools.map((dirty) => ({ load, online, dirty }))),
);

it.each(cells)('%o', (cell) => {
  expect(decideSync(cell)).toEqual(referenceDecideSync(cell));
});
```

The reference is a flat `if` ladder or a literal lookup table, nothing clever. If the two disagree, one of them is wrong, and the failing cell names the inputs. A product too large to enumerate is a sign the function takes too much: ask for the weakest inputs the decision needs.

## Smells worth a look

These are attention points, not gates. Judge each case and say which way you went.

- **Section comments inside a method.** Each labelled block wanted to be a named function. Usually it is a data transformation that belongs in a stateless service.
- **The instance fixed, the class left.** You fixed one method. Grep for every method doing the same job and fix or clear each. When `TodoListsStore.addList` gained its rollback, it had siblings in `addItem`, `removeItem` and `toggleDone`. They already had it, so the job was to check, not to assume.
- **A helper that hides nothing.** Called once, with a constant, wrapping one call. Inline it.
- **A dead path kept for comfort.** A branch after a check that already ruled it out. Prove it dead with a test or an `invariant`, then delete it.
- **A catch that handles everything.** Rule 17. It is also a refactor smell: the caller does not know which failures it expects.

Three failed attempts at one smell means stop and record it as a `SEAM:`. No crew scuttles the ship to scrub one plank.

## The tend pass (after a build-out)

A codebase grown by agents rots by accumulation. The tend pass deletes. **A tend pass that removes nothing is suspicious.** Say why in the report if it happens.

Run in order and log each removal with its reason:

1. **Dead code.** Exports nothing imports, fakes no test uses, bus events nothing subscribes to (`BUS_SUBSCRIBER_POLICY` makes these easy to list).
2. **Duplicate tests.** Two tests proving the same thing at the same layer: keep the faster one.
3. **Stale docs.** Every claim in `README.md`, `docs/` and `.claude/skills/` checked against the code. A version number, a file path or a method name that changed is drift. The MobX 6 vs 7 mismatch in the README was this kind.
4. **Overlapping skills.** Two skills teaching the same rule drift apart and one ends up wrong. `logging-and-errors` repeated `error-handling` and carried a catch-everything example rule 17 bans. Merge them.
5. **Seams.** `grep -rn 'SEAM:' src`. Pay any whose file changed during the build-out.
6. **Stores and services.** Rule 19 sweep, then [refactoring-to-services](../refactoring-to-services/SKILL.md) for the stretches that never touch `this`.
7. **Tests that prove nothing.** `pnpm test:mutation`, then read the survivors: a test that kills no mutant goes, or gets sharpened. `pnpm test:dst` for a sweep with fresh seeds. See [testing-tiers](../testing-tiers/SKILL.md).

## How to land it

- **One commit for the restructure, one for the behaviour.** Never both in one.
- **`pnpm verify` green before you start and after you finish.** Red before means you are under repair, see above.
- **Tests stay put during the restructure.** A few may move down to a new service and get simpler. A changed assertion means behaviour changed.
- **Report what was removed** as well as what was added. A refactor that only added files went the wrong way.

## Reference

- How to extract a stateless service: [refactoring-to-services](../refactoring-to-services/SKILL.md)
- The budget: INVARIANTS rule 19. Wrong-layer rule: rule 18.
- Union over booleans, store-owned drafts: `src/views/TodoListsStore.ts`, `src/views/transient/TodoListStore.ts`
