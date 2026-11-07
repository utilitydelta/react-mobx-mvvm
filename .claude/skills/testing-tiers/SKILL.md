---
name: testing-tiers
description: 'Which check proves what in this repo, and when to run it: the fixed-seed DST property in pnpm verify, the random DST sweep (pnpm test:dst), mutation testing (pnpm test:mutation), pinned interleaving tests with GatedLocalData, and e2e. Use when adding async store behaviour that can interleave (optimistic writes, rollback, anything in flight during hydrate), when a DST property goes red, when reading a Stryker report, or when deciding whether a test proves anything.'
---

# Testing tiers

A slow check does not get run, and a check that cannot fail proves nothing. The tiers below are ordered by cost. Start at the cheapest one that can falsify what you are claiming.

| Tier                    | Command              | Cost on this repo | Proves                                                            |
| ----------------------- | -------------------- | ----------------- | ----------------------------------------------------------------- |
| Store and service tests | `pnpm test`          | seconds           | Each behaviour, one path at a time                                |
| DST, fixed seed         | inside `pnpm test`   | about a second    | Settled invariants across interleavings and injected failures     |
| Pinned interleaving     | inside `pnpm test`   | milliseconds      | One exact ordering, forever: a DST counterexample or a hand trace |
| e2e                     | `pnpm test:e2e`      | seconds           | The real bundle in Chromium: `Dom*`, boot wiring, IndexedDB       |
| DST sweep               | `pnpm test:dst`      | about 35 s        | The same invariants on 5,000 fresh random seeds per property      |
| Mutation                | `pnpm test:mutation` | about 15 s        | That the tests above notice when the code changes                 |

`pnpm verify` runs the first three. The sweep and mutation testing run in the [tend pass](../when-to-refactor/SKILL.md) and after any change to async store behaviour. They are fast enough to run more often; nothing gates on them.

## DST: deterministic simulation

`src/views/TodoLists.dst.test.ts` is the model. It drives the real stores against `ScheduledLocalData`, which sends every storage op through a fast-check scheduler. The seed decides when each op runs and which ops throw `ServerError`. Commands fire without awaiting each other, starting while hydrate is still in flight. After everything settles, the property checks invariants:

- no command rejected (every injected failure is handled);
- loading always ends;
- the UI matches storage, list for list and item for item.

A red run prints a seed and a shrunk command list. `DST_SEED=<seed> pnpm vitest run dst.test` replays it exactly. Write the shrunk case down as a pinned test before you fix it.

**The storage model must match the real backend, or the findings are noise.** `'fifo'` runs ops in issue order, which is how IndexedDB serialises readwrite transactions on one store, and `LocalData` gives every op the same latency. That is the only mode the template runs.

`'unordered'` lets any op run first, which is how a network backend behaves: two requests sent a millisecond apart can arrive either way round. It stays in the harness for apps that add a server. Run it there and add-then-remove fails at once, because the delete can land before the create. The fix is per-aggregate ordering: a per-key write queue in the storage service, or versions on each record with a tagged `DomainError` subclass for a stale write. That design belongs to the app that has the server, not to this template (INVARIANTS rule 15).

**Determinism is the point.** `verify` runs a fixed seed: same code, same verdict, no flakes. The sweep sets `DST_SEED=random`. Never let a random seed into the gate. The first spike did, and `verify` went red on a run where the property simply did not find its bug that time.

**Random search has a reach.** It finds shallow interleavings in the first handful of cases: the hydrate race took one command. It does not reliably find a bug that needs four specific commands and two specific failures with a success between them. The `removeItem` snapshot rollback went unfound in 10,000 sweep cases, even after the failure mask got denser and a `settle` command was added. A hand trace found it, and a pinned test now holds it. Use DST to explore; use a pinned test for a shape you already know.

**Adding a command or an invariant.** A new store action that writes storage gets a command in the generator. A new rule about what the UI and storage must agree on gets an invariant. Keep invariants about settled state. Asserting mid-flight state from a random schedule mostly finds your own assumptions.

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

## Rules that came out of the spike

- **One write in flight per entity.** An optimistic write whose rollback inverts state (`this._done = !this._done`) is wrong once a second write lands before the first settles. Refuse the second write in the store, not only by disabling a control in the view. A create counts as a write: `TodoItemStore.createStarted()` holds the item until its put confirms.
- **Roll back what you changed, not the world.** Restoring a snapshot of a whole array undoes every concurrent change since the snapshot. Re-insert the one item you removed, at its old index.

Both are in [mvvm-viewmodel](../mvvm-viewmodel/SKILL.md).
