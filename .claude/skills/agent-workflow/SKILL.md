---
name: agent-workflow
description: How to make verifiable progress in this repo without a browser. Use FIRST, before any other skill, whenever an LLM agent (Claude Code, Cursor, Copilot, etc.) starts a task in this codebase. Encodes the bluffs you must not commit and the verification loop you must follow.
---

# Working in this repo without a browser

You cannot drive a browser, see rendered output, or click a button. The architecture is shaped so you do not need to: **the ViewModel is the testable surface**. A `*Store.ts` is a plain class. Construct it with fakes, call a method, read a getter. Same signal a human gets from clicking.

## The loop

For any change:

1. **Find or write the `*Store.ts`** that owns the behaviour. If the behaviour lives in a `*View.tsx`, move it (see INVARIANTS rule 6).
2. **Write the test first** (or the failing test alongside the change). The test constructs the store directly with fakes, calls the method, asserts on observable state.
3. **Run `pnpm test`** while you iterate. Watch the failure message. Watch the pass.
4. **Run `pnpm verify`** before you call it done. Typecheck, lint, format, the full suite, the production build, stopping at the first red.
5. Surface the relevant output in your PR / change summary. Do not paraphrase. Paste it.

Green, you have signal. Red, you have signal too. Read it and fix it. Do not commit broken code and hope it gets sorted out.

## Adding a feature

Usually new files in `src/views/` plus one line in `src/app/di.ts`:

1. Pick the layer: store, service, bus event, `Dom*` wrapper, or error type. Each has a skill.
2. Write the test alongside the code.
3. Register it in `di.ts`. A bus subscriber needed at boot also gets an eager `resolve(...)` in `main.tsx`, above the publishers (INVARIANTS rule 20).
4. Bind it: a view calls `useResolve(TOKEN_X)`; a store takes it as a constructor parameter.

## Building a new app from this template

A copy lands in a sandbox with a goal. Before code: know who the app is for (push back if the goal does not say), and grow the oracles with the app. Every store gets a test, every user-visible journey an e2e step. `src/infrastructure/` copies unchanged; `src/services/` and `src/views/` replace the todo demo.

Replacing the demo, in this order (each step keeps `pnpm verify` green):

1. Define your bus events in `AppBusEvents` and classify each in `BUS_SUBSCRIBER_POLICY`.
2. Adapt the guards, never delete them: `BusNarrator.contract.test.ts`, `seams.contract.test.ts`, `AppBus.test.ts`, `bootSubscribers.test.ts` and `di.test.ts` name the demo's events and stores; `asyncFlow.contract.test.ts` needs one real async store method; `stores.observable.contract.test.ts` lists every stateful store; `app.scenario.test.ts` becomes your journey; `TodoLists.dst.test.ts` becomes your DST (keep a `*.dst.test.ts`, or `pnpm test:dst` runs nothing).
3. Give `LocalData` your own `LocalDataOptions` (database name, version, stores, latency) in `di.ts`.
4. Delete the todo stores and views last.

Refactor on a trigger, never mid-bugfix: [when-to-refactor](../when-to-refactor/SKILL.md). Slower oracles (`pnpm test:dst`, `pnpm test:mutation`): [testing-tiers](../testing-tiers/SKILL.md).

## Bluffs you must not commit

Each one is a way agents lie to themselves and the user about what they verified. Don't.

| Bluff                                                         | Why it's wrong                                                                                                                                         |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| "The button now does X correctly"                             | You cannot see the button. You can verify the store method does X. Say that.                                                                           |
| "The UI looks good"                                           | You did not render the UI. You did not look at it. Don't claim it.                                                                                     |
| "I tested it manually"                                        | You did not. You have no manual testing surface. There is no "manually" available to you.                                                              |
| "Should work" / "this should fix it"                          | Run the test. Then you know.                                                                                                                           |
| "I'll add a TODO to test this later"                          | The test IS the change. Without it you have no evidence the code does what you say it does.                                                            |
| Pasting code without running `pnpm test`                      | The reader has no way to know whether the code compiles, types, or runs. Run it.                                                                       |
| Editing a `*View.tsx` and claiming the feature is done        | Views are the un-testable part by design. If the feature lives in the view, it is in the wrong layer; move it to a `*Store.ts` and write a test there. |
| Skipping `pnpm typecheck` because "I read the code carefully" | TypeScript catches things you miss. Run it.                                                                                                            |

## What you can verify

| Layer                                                                     | Verifiable         | How                                                                                                                               |
| ------------------------------------------------------------------------- | ------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| ViewModel (`*Store.ts`)                                                   | **Yes, fully**     | `pnpm test`; construct + call + assert                                                                                            |
| Service                                                                   | **Yes, fully**     | Same as a ViewModel                                                                                                               |
| Cross-store choreography (bus wiring, multi-store flows)                  | **Yes**            | `pnpm test`; the scenario test boots the real graph with fakes                                                                    |
| Type wiring                                                               | **Yes**            | `pnpm typecheck`                                                                                                                  |
| Invariant violations (import direction, floating promises)                | **Yes**            | `pnpm lint`                                                                                                                       |
| Production build                                                          | **Yes**            | `pnpm build`                                                                                                                      |
| Production bundle boots; real `Dom*` wrappers; real IndexedDB persistence | **Yes, pass/fail** | `pnpm test:e2e` (the `e2e/` suite: smoke + telemetry, real Chromium, also a CI job). You cannot watch it; you can read its result |
| Real keyboard / navigation / reload behaviour                             | **Smoke level**    | Covered by the e2e journeys (keypress, prompt, deep-link reload). Beyond those journeys: human review                             |
| View renders the right elements                                           | **Partially**      | The e2e suite asserts the key elements; DOM-shape tests with `@testing-library/react` remain discouraged                          |
| Layout, colours, spacing, animations                                      | **No**             | Human review only                                                                                                                 |

## What a test looks like

Logic lives in stores, not views and hooks, so there is nothing to render. An `addItem` test:

```ts
const makeItem = () => new TodoItemStore(bus, data);
const list = new TodoListStore(bus, data, new SequentialIdGen(), makeItem);
list.init('list-1', 'Groceries');
await list.addItem('Milk');
expect(list.items.length).toBe(1);
expect(list.items[0]!.label).toBe('Milk');
```

No DOM, no render, no waiting for an effect. The test is the proof, not the prose.

## When unit tests aren't enough: the scenario test

Per-store tests build their own bus and fakes. They cannot see choreography: one store publishes, a second reacts, a third persists, a fourth toasts, and none import each other.

`src/app/app.scenario.test.ts` covers that. It boots the real dependency graph (`ud_di()`), swaps the leaf I/O services for in-memory fakes, and drives a full user journey through the public store API. Then it asserts the end state across every store at once: the audit log filled, the toasts stacked, the URL drove selection.

Reach for it second, after the per-store unit test, never instead of it. Write or extend a scenario test when your change spans stores: a new bus event with a new subscriber, a flow that touches persistence plus audit plus toast, a boot-ordering concern.

The boot pattern, copy it:

```ts
ud_di(); // the real graph
registerSingleton(TOKEN_ILogger, () => logger); // override the leaves with fakes
registerSingleton(TOKEN_ILocalData, () => new InMemoryLocalData());
// ...clock, idGen, prompt, theme
// resolve subscribers first, AppStore last (INVARIANTS rule 20)
```

Resolution is lazy, so overriding a token after `ud_di()` means the real service never constructs. Everything above the leaves stays real: the bus, every store, the transient factories.

### Logs are a sensor, not just pass/fail

Pass/fail says something broke; the timeline says which layer. Wire `RecordingTraceSink` + `BusNarrator` (see `boot()` in `app.scenario.test.ts`) and every bus event lands in the log in order. Green runs stay quiet; on red, Vitest dumps the captured console for the failing test. Read that timeline before touching code. Details: [telemetry-as-oracle](../telemetry-as-oracle/SKILL.md).

## When you are tempted to skip a test

| Temptation                                                        | Reality                                                         | Do this                                                                                                                                |
| ----------------------------------------------------------------- | --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| "It's just a one-line change"                                     | Then the test is one assertion                                  | Write it.                                                                                                                              |
| "There's no clean way to test this in isolation"                  | Almost always means the code is reaching past its dependencies. | Inject the dependency behind an interface, substitute a fake in the test. See `Clock`, `IdGen`, `LocalData`, `DomPrompt` for examples. |
| "It's a view, views don't have tests"                             | Correct, views don't. Move the logic to a store and test that.  | Refactor first, then your test exists for free.                                                                                        |
| "I already wrote a test for the store; the view will just use it" | You have not verified the view wires to the store.              | Run `pnpm verify`; typecheck and build catch the wiring breakage.                                                                      |
| "It's an obvious behaviour"                                       | "Obvious" is how bugs ship                                      | Write the test.                                                                                                                        |

## Logging while debugging

Inject `ILogger`, call `this.logger.debug('label', value)`, and pass a real logger at debug level in the test:

```ts
import { Logger } from '@/services/Logger';

const realLogger = new Logger();
realLogger.setLevel('debug');
const store = new MyStore(realLogger /* ... */);
```

Strip debug logging before you commit. `pnpm lint` will not flag it; this is on you.

## Errors during testing

A throw in a store under test propagates to the test. Use it:

```ts
await expect(list.addItem('x'.repeat(81))).rejects.toBeInstanceOf(ValidationError);
```

A throw that is NOT caught anywhere in your store / service means the store is broken or the test is wrong. Read the trace, find the source. Do not wrap the whole test body in try/catch to "pass it". That is a worse bluff.

## The e2e suite: pass/fail you can read without eyes

`pnpm test:e2e` runs the `e2e/` suite in a real Chromium against the production bundle. It is the only oracle that exercises the real `Dom*` wrappers and IndexedDB. Run it when a change touches a `Dom*` service, `main.tsx` wiring, or persistence. Keep it smoke-shaped; behaviour is proven at the store (rule 18). See [writing-e2e-journeys](../writing-e2e-journeys/SKILL.md).

## When you genuinely need a human

What remains after the store tests and the smoke suite is look and feel: a Tailwind class change, a layout tweak, a colour adjustment, a new SVG icon. For those:

1. Make the smallest possible change.
2. Run `pnpm verify`. It still applies.
3. In your PR / summary, **explicitly mark the change as "visual / requires human verification"**.
4. Describe what the user should look at to confirm.

Do not skip steps 3-4. The human reviewing your work needs to know exactly which part you could not verify, and what they have to check by eye.

One other case, and it is not about your change at all: `pnpm test:e2e` failing at browser launch with missing system libraries. That is host setup. The fix is `sudo apt-get`, so you cannot run it. Say plainly that the e2e oracle is unavailable on this machine and ask the human to run `pnpm e2e:deps` once. Do not report e2e as green, do not report your change as broken, and do not go hunting for a workaround.

## Quick checklist before you say "done"

- [ ] Every new behaviour has a test.
- [ ] If the change spans stores or adds a bus event, a scenario test covers the choreography.
- [ ] `pnpm verify`: green.
- [ ] If the change touches a `Dom*` service, boot wiring, or persistence: `pnpm test:e2e` green (locally or in CI).
- [ ] If the change adds a store action that writes storage: a matching command in the DST generator (`src/views/TodoLists.dst.test.ts`), `pnpm test:dst` green, and a pinned `GatedLocalData` test for any ordering you reasoned about ([testing-tiers](../testing-tiers/SKILL.md)).
- [ ] If any of the change is visual / DOM / browser-only, it is explicitly flagged for human review.
- [ ] No `console.log`, no `// TODO test this later`, no `catch (e) {}`.
- [ ] Store size: under ~300 lines, no action needed. Over it, the extraction comes before your next change to that store ([when-to-refactor](../when-to-refactor/SKILL.md) trigger 4).
- [ ] Restructure and behaviour change landed in separate commits; any seam you deferred is a `SEAM:` comment ([when-to-refactor](../when-to-refactor/SKILL.md)).
- [ ] The PR / summary pastes the relevant test output, not paraphrases.

Can't tick every box? You are not done. Say so.

## Reference

- Composition root: `src/app/di.ts`
- Test shape: `src/views/transient/TodoListStore.test.ts`
- Choreography / integration test: `src/app/app.scenario.test.ts`
- E2E suite (real browser, CI): `e2e/smoke.spec.ts` + `e2e/telemetry.spec.ts`; adding to it: [writing-e2e-journeys](../writing-e2e-journeys/SKILL.md)
- Logger for debugging: `src/services/Logger.ts`
- Error types you can `expect.toBeInstanceOf` against: `src/domain/errors.ts`
- The orientation file you should have read first: `/CLAUDE.md`
