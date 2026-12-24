---
name: testing-tiers
description: 'Which check proves what in this repo, and when to run it: the fixed-seed DST property in pnpm verify, the random DST sweep (pnpm test:dst), mutation testing (pnpm test:mutation), pinned interleaving tests with GatedLocalData, and e2e. Use when adding async store behaviour that can interleave (optimistic writes, rollback, anything in flight during hydrate), when a DST property goes red, when reading a Stryker report, or when deciding whether a test proves anything.'
---

# Testing tiers

A slow check does not get run, and a check that cannot fail proves nothing. The tiers below are ordered by cost. Start at the cheapest one that can falsify what you are claiming.

| Tier                    | Command              | Cost on this repo | Proves                                                            |
| ----------------------- | -------------------- | ----------------- | ----------------------------------------------------------------- |
| Store and service tests | `pnpm test`          | seconds           | Each behaviour, one path at a time                                |
| DST, fixed seed         | inside `pnpm test`   | about a second    | Settled laws across interleavings, failures and reloads           |
| Pinned interleaving     | inside `pnpm test`   | milliseconds      | One exact ordering, forever: a DST counterexample or a hand trace |
| Growth                  | inside `pnpm test`   | about 3 s         | No store operation grows faster than its data                     |
| e2e                     | `pnpm test:e2e`      | seconds           | The real bundle in Chromium: `Dom*`, boot wiring, IndexedDB       |
| DST sweep               | `pnpm test:dst`      | about 5 s         | The same laws on 5,000 fresh random runs                          |
| Mutation                | `pnpm test:mutation` | about 15 s        | That the tests above notice when the code changes                 |

`pnpm verify` runs everything marked inside `pnpm test`. The sweep and mutation testing run in the [tend pass](../when-to-refactor/SKILL.md) and after any change to async store behaviour. They are fast enough to run more often; nothing gates on them.

## DST: deterministic simulation

`src/views/TodoLists.dst.test.ts` is the model. It drives the real stores against `ScheduledLocalData`, which holds every storage op until the test runs it. One seed draws the user's commands, how far storage gets between them, which ops throw `ServerError`, and page reloads. Commands start while hydrate is still in flight and never await each other.

A red run prints a seed, a shrunk command list and the law that broke. `DST_SEED=<seed> pnpm vitest run dst.test` replays it. Write the shrunk case down as a pinned test before you fix it: a seed stops replaying when the generator, a store or fast-check changes.

**What to copy into a new app.** Keep the harness, replace the commands and the laws.

- **Commands** are what a user can do, typing and reloading included, not only the methods that write. Do not skip what the store should refuse, such as a second toggle while saving: that hides the guard from the test.
- **Laws** say what must hold once everything settles. The UI matches storage is the first one, and it is not enough. Ask also: is anything left saving, does any record point at a parent that is gone, did one submit make one record, is unsent text still in its field, is anything half-written?
- **Recovery.** After the laws, turn faults off and do one ordinary action. It must work. An app stuck after a failure otherwise passes every law.
- **Reach.** Count what the runs did (each command, a fault, a command issued while storage was busy) and assert a floor. A generator that mostly picks from empty lists is green and tests nothing. Raise a low count by fixing the generator, not the floor. `DST_SHOW=1` prints the counts.
- **Broken storage.** Give the harness a storage that lies (fails but lands, never answers, writes half a batch) and assert the named law goes red. Stryker skips the DST, so nothing else grades it.

**The storage model must match the real backend, or the findings are noise.** `'fifo'` runs ops in issue order, as IndexedDB does for readwrite transactions on one store. Only one op is ever ready, so the seed varies how far storage gets, not the order. That is the only mode the template runs.

`'unordered'` lets any op run first, which is how a network backend behaves. It stays in the harness for apps that add a server. Run it there and add-then-remove fails at once, because the delete can land before the create. The fix is per-aggregate ordering: a per-key write queue in the storage service, or versions on each record with a tagged `DomainError` subclass for a stale write. A server also adds a third outcome: a timed-out write may have landed, so rolling back is a guess. Model it by failing an op after running it, and have the store re-read instead. That design belongs to the app that has the server, not to this template (INVARIANTS rule 15).

**Determinism is the point.** `verify` runs a fixed seed: same code, same verdict, no flakes. The sweep sets `DST_SEED=random`. Never let a random seed into the gate.

**Random search has a reach.** A bug that needs four specific commands and two specific failures can take hundreds of runs or never turn up. Use DST to explore; use a pinned test for a shape you already know.

## Pinned interleavings: GatedLocalData

`GatedLocalData` (in `src/services/LocalData.ts`) queues every op until the test releases it, in issue order, ok or failing:

```ts
const data = new GatedLocalData();
const { list } = arrange({ data });

const addB = list.addItem('B'); // B's put queued
const removeA = list.removeItem(aId); // A's delete queued behind it
await data.release(true); // B's put fails: B rolls out
await addB;
await data.release(true); // A's delete fails: A comes back
await removeA;

expect(list.items.map((i) => i.label)).toEqual(['A']);
```

Use it to turn a DST counterexample or a hand trace into a test that runs in milliseconds and never stops checking that exact ordering. `release()` on an empty queue throws, so a step you thought would hit storage and did not shows up straight away.

## Mutation testing: Stryker

Stryker changes the code (flips a condition, deletes a call, empties a string) and reruns the tests. A mutant that survives is a change no test noticed. It grades the tests, not the code.

**A test that kills no mutant proves nothing.** Mutation testing exists to find those tests.

Reading a report (`reports/mutation/index.html`, or `mutation.json`):

- **Survivors worth a test.** A rollback filter, a re-throw branch, a boundary (`>` vs `>=`), a guard. These are the findings. On this repo the first run showed:
  - deleting `makeAutoObservable(this)` survived in every store, so `stores.observable.contract.test.ts` now guards it;
  - replacing `instanceof ServerError` with `true` survived in every catch, so rule 17's re-throw now has a test per method;
  - `removeItem` survived wiping the whole list, because its only test used a one-item list.
- **Noise to ignore.** Token name strings, initial field values that `init` always overwrites, toast wording, and a guard whose fallthrough returns the same value anyway. Do not write tests to kill these.
- **Out of reach by design.** The `Dom*` wrappers are excluded from `mutate`: unit tests never construct them, and e2e covers them.

Stryker needs a green suite to start. It runs the unit and contract tests through `vitest.stryker.config.ts`, which leaves out the DST properties. Under pnpm, `stryker.config.json` must list `"plugins": ["@stryker-mutator/vitest-runner"]`, or Stryker finds no runner.

There is no score gate. A target number invites tests written to kill noise. Read the survivors, write the tests that matter, and say in the PR which ones you left and why.

## Performance: count work, do not time it

Timings move with the machine, so a gate on them is either flaky or too loose to catch anything. V8 can count how often each block of code ran. With its optimiser off, the same work gives the same count.

- **`src/views/stores.growth.test.ts`** runs each store operation at three sizes. Doubling the data may double the extra work; quadratic code quadruples it.
- **`e2e/work.spec.ts`** counts the production bundle in Chromium. An idle page must do nothing, which catches timers and render loops. A keystroke or a toggle must not redo every row. When you add a big list or a busy screen, measure it the same way.
- **Every e2e test fails on a console error or an uncaught exception.** React and MobX report runaway updates there and carry on.
- **`vite.config.ts` fails the build** when the JS passes its gzip budget. Raise it on purpose, in the commit that needs it.

The counts do not see layout, paint, or copying done inside the engine (`[...items]`), and only what a test exercises is measured. To find the cause of a red count, record a trace with Chrome DevTools before changing code.

## Tests that cannot fail

A green suite proves nothing if its tests cannot go red. Each of these shipped in a game built on this template, passing:

- **The code's own counter.** "Warned for 30 ticks before damage", checked by reading the counter that gates the damage.
- **A clamp or a default.** "Hearts stay between 0 and 3", when the tick ends with `Math.min(3, Math.max(0, hearts))`; "the HUD shows level 1", before boot has run.
- **An empty collection.** "Gems never decrease", "saves round-trip gems", "restart keeps gems": all passing with no gems in the game.
- **A search that floods everything.** "The exit is reachable" over every non-rock cell, saying nothing about where a player who can only jump two cells can get.

Check by planting the break: delete the feature or invert the rule in a scratch edit, and the test must go red.

## Safety is not enough: liveness

Every invariant above is a safety property: nothing bad happens. An empty build satisfies all of them. For each feature, also test that it happens: a generated level places gems in reachable cells, walking onto one raises the count, the water line moves. Without these, the cheapest path to green is to build nothing.

## Keep the fast tier fast

A property test that brute-forces hundreds of seeds can sit just under the 5-second timeout, fail under load, and stall Stryker, which reruns it per mutant. Bound the case count in `pnpm test` and take the large count from an environment variable for a sweep, as the DST does with `DST_RUNS`.
