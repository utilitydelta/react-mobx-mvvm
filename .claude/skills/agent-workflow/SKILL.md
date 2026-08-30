---
name: agent-workflow
description: How to make verifiable progress in this repo without a browser. Use FIRST, before any other skill, whenever an LLM agent (Claude Code, Cursor, Copilot, etc.) starts a task in this codebase. Encodes the bluffs you must not commit and the verification loop you must follow.
---

# Working in this repo without a browser

You are an LLM agent. You cannot drive a browser, see rendered output, or click a button and watch what happens. None of that is unique to you. The architecture in this repo is shaped so you do not need any of it to make real progress.

The whole point of MVVM here is that **the ViewModel is the testable surface**. A `*Store.ts` is a plain TypeScript class. Instantiate it with mocked services, call a method, read a getter. That is a real, verifiable, repeatable check, and it gives you the same signal a human gets from clicking. Use it.

## The loop

For any change:

1. **Find or write the `*Store.ts`** that owns the behaviour. If the behaviour lives in a `*View.tsx`, move it (see INVARIANTS rule 6).
2. **Write the test first** (or the failing test alongside the change). The test constructs the store directly with fakes, calls the method, asserts on observable state.
3. **Run `pnpm test`** while you iterate. Watch the failure message. Watch the pass.
4. **Run `pnpm verify`** before you call it done. Typecheck, lint, format, the full suite, the production build, stopping at the first red.
5. Surface the relevant output in your PR / change summary. Do not paraphrase. Paste it.

Green, you have signal. Red, you have signal too. Read it and fix it. Do not commit broken code and hope it gets sorted out.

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

## Why this works in your favour

Most frontend codebases bury logic in views and hooks. To verify a change you render, mount, click, observe. That needs a browser, or at minimum jsdom plus Testing Library plus a lot of ceremony. The feedback loop is slow and the signal is noisy.

This repo moves the logic out. An `addItem` test:

```ts
const list = new TodoListStore(bus, fakeServer, idGen, transientLocator);
list.init('list-1', 'Groceries');
await list.addItem('Milk');
expect(list.items.length).toBe(1);
expect(list.items[0]!.label).toBe('Milk');
```

That runs in <1 second, fails loudly when it fails, and proves the behaviour. No DOM, no render, no async waiting for an effect to fire. That is the verification model you want.

Every behaviour you add gets a test. The test is the proof, not the prose.

## When unit tests aren't enough: the scenario test

Per-store tests build their own bus and their own fakes. That is the right default and it covers most behaviour. What it cannot see is the choreography. One store publishes on the bus, a second reacts, a third persists, a fourth toasts, and none of them import each other. A unit test with its own private bus never exercises that wiring.

So there is one integration test: `src/app/app.scenario.test.ts`. It boots the real dependency graph (`ud_di()`), swaps the leaf I/O services for in-memory fakes, and drives a full user journey through the public store API. Then it asserts the end state across every store at once: the audit log filled, the toasts stacked, the URL drove selection.

Reach for it second, after the per-store unit test, never instead of it. Write or extend a scenario test when your change spans stores: a new bus event with a new subscriber, a flow that touches persistence plus audit plus toast, a boot-ordering concern.

The boot pattern, copy it:

```ts
ud_di(); // the real graph
registerSingleton(TOKEN_ILogger, () => logger); // override the leaves with fakes
registerSingleton(TOKEN_ILocalData, () => new InMemoryLocalData());
// ...clock, idGen, prompt, theme
// resolve subscriber stores first, assert wiring, resolve the publisher (AppStore) last
```

Resolution is lazy, so overriding a token after `ud_di()` means the real service never constructs. Everything above the leaves stays real: the bus, every store, the transient factories.

### Logs are a sensor, not just pass/fail

Pass/fail says something broke; the timeline says which layer. The tooling for that ships: wire the shipped `RecordingTraceSink` + `BusNarrator` (see `boot()` in `app.scenario.test.ts`) and every bus event lands in the log in order. On a green run the default reporter stays quiet. On a red run Vitest dumps the captured console for the failing test and you get the whole story: which event fired, which store reacted, in what order. Read that timeline before you touch the code. It beats reasoning about the graph in your head.

That is the loop this repo is built for: write code, run `pnpm test`, read the timeline when it fails, fix, repeat. No browser anywhere in it.

The narrator, the metrics registry, and the e2e extraction of both are shipped and documented in [telemetry-as-oracle](../telemetry-as-oracle/SKILL.md): where to place a metric vs a trace line, how to read them back out of `pnpm test` and `pnpm test:e2e`, and the poll rule for e2e metric assertions.

## When you are tempted to skip a test

| Temptation                                                        | Reality                                                         | Do this                                                                                                                                |
| ----------------------------------------------------------------- | --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| "It's just a one-line change"                                     | Then the test is one assertion                                  | Write it.                                                                                                                              |
| "There's no clean way to test this in isolation"                  | Almost always means the code is reaching past its dependencies. | Inject the dependency behind an interface, substitute a fake in the test. See `Clock`, `IdGen`, `LocalData`, `DomPrompt` for examples. |
| "It's a view, views don't have tests"                             | Correct, views don't. Move the logic to a store and test that.  | Refactor first, then your test exists for free.                                                                                        |
| "I already wrote a test for the store; the view will just use it" | You have not verified the view wires to the store.              | Run `pnpm verify`; typecheck and build catch the wiring breakage.                                                                      |
| "It's an obvious behaviour"                                       | "Obvious" is how bugs ship                                      | Write the test.                                                                                                                        |

## Logging while debugging

Inject `ILogger` into the store. Use `this.logger.debug('descriptive label', value)` inside whatever method you are wrestling with. Run `pnpm test:watch` (or `pnpm test`) and read the output. The dev log level is `info`, but `debug` surfaces in test output too if you bump the level on the silent logger.

Quick pattern:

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

`pnpm test:e2e` runs the `e2e/` suite (smoke + telemetry) in a real Chromium against the production bundle (also its own CI job). It is the only oracle that exercises the real `Dom*` wrappers and real IndexedDB; every other test vouches for them via fakes. Run it when your change touches a `Dom*` service, `main.tsx` wiring, persistence, or anything a fake could lie about. You cannot watch the browser, and you do not need to: the result is the signal.

Keep it smoke-shaped. A handful of journeys through the real stack plus the telemetry pins, not a second store-test layer. Behaviour still gets proven at the store (INVARIANTS rule 18); e2e proves the platform seams. What earns a step and how to write one: [writing-e2e-journeys](../writing-e2e-journeys/SKILL.md).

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
- [ ] If any of the change is visual / DOM / browser-only, it is explicitly flagged for human review.
- [ ] No `console.log`, no `// TODO test this later`, no `catch (e) {}`.
- [ ] No store left bloated: data transformations that grew during the change are extracted to stateless services ([refactoring-to-services](../refactoring-to-services/SKILL.md), INVARIANTS rule 19).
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
