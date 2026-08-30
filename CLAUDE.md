# Read this first

You are an LLM agent (Claude Code, Cursor, etc.) working in a React + TypeScript codebase that deliberately does NOT look like idiomatic React. It is MVVM with MobX and a hand-rolled factory-based DI container. Everything you would normally reach for (hooks, context, Zustand, React Query, react-router) carries a tagged "do not use" in [`INVARIANTS.md`](./INVARIANTS.md).

By design, and in your favour. **You cannot drive a browser. This architecture means you do not need to.** Every behaviour that matters lives in a `*Store.ts` class that is a plain TypeScript object. You instantiate it, call its methods, and assert on its observable state. A real test giving real signal. Not a guess, not a "this should work", a literal pass/fail you run with `pnpm test`.

Treat the test suite as your eyes. And they are not just pass/fail: the bus feeds a trace timeline and the seams feed metrics, both surfaced in the output of `pnpm test` and `pnpm test:e2e`, so a red run points at the failing layer instead of leaving you to guess. See [`.claude/skills/telemetry-as-oracle/SKILL.md`](./.claude/skills/telemetry-as-oracle/SKILL.md).

## Order of reading

Before you touch any code, read these in order:

1. [`INVARIANTS.md`](./INVARIANTS.md). The architectural rules, each with a "banned" list. Almost every "what should I do here?" question is answered there.
2. [`.claude/skills/agent-workflow/SKILL.md`](./.claude/skills/agent-workflow/SKILL.md). How to make progress without a browser. The loop, the verification rules, the bluffs you must not commit.
3. The skill for the kind of thing you are adding. One per topic, all under `.claude/skills/`.

## The bar

```bash
pnpm verify      # runs all of the below, in order, stops at the first red
```

```bash
pnpm typecheck     # tsc -b --noEmit
pnpm lint          # ESLint flat config with type-aware rules + import-direction enforcement
pnpm format:check  # Prettier, also a CI job
pnpm test          # Vitest, all ViewModel + service tests
pnpm build         # tsc -b && vite build
```

`pnpm verify` must be green before you commit. Can't get it green? Surface what you found and stop. Do not commit broken code and hope someone else fixes it.

One more oracle sits outside `verify`: `pnpm test:e2e` drives the production bundle in a real Chromium (the `e2e/` suite: smoke + telemetry; also a CI job). You cannot watch it, but you can read its pass/fail. Run it when a change touches a `Dom*` service, boot wiring, or persistence, and add a step when it adds a user-visible journey. See [`.claude/skills/writing-e2e-journeys/SKILL.md`](./.claude/skills/writing-e2e-journeys/SKILL.md).

## Things you will be tempted to do, and shouldn't

- Reach for `useEffect` in a `*View.tsx`. The store is the right place.
- Reach for `useState` for application state. The store, again.
- Add a routing library. We wrap `window.history` as a service (`DomNavigation`); add to it.
- Add a toast library. There is already a `ToastStore`.
- Catch all errors with `catch (e) { console.error(e); }`. See INVARIANTS rule 17.
- Bare `throw new Error("msg")` for an app failure. Use a tagged `DomainError` subclass.
- `console.log` to debug. Use the injected `ILogger`.
- Claim "the UI now shows X correctly" when you cannot see the UI. **You cannot see the UI.** Say so plainly.

## Things you absolutely SHOULD do

- Write the test first or alongside the code. The test is your evidence of correctness.
- Can't test a behaviour as a `*Store`? It is in the wrong layer. Move it.
- When you finish a change, run `pnpm verify` and copy the relevant output into the PR description.
- After a build-out, do a refactor pass: pull grown data transformations out of stores into stateless services of honest functions. See [`.claude/skills/refactoring-to-services/SKILL.md`](./.claude/skills/refactoring-to-services/SKILL.md).
- For visual / CSS / layout changes, mark them explicitly as "requires human verification". Do not assert they look right.

## The feature loop

Adding a feature is almost always new files in `src/views/` plus one line in `src/app/di.ts`:

1. Decide the layer: ViewModel (`*Store.ts`), service, bus event, `Dom*` wrapper, or error type. Each has a skill in `.claude/skills/`.
2. Write the test alongside the code. Construct the class with fakes, call a method, assert. Can't test it as a class? Wrong layer.
3. Register it in `src/app/di.ts`. The factory line IS the dependency graph. A bus subscriber needed at boot also gets an eager `resolve(...)` in `main.tsx`, above the publishers (INVARIANTS rule 20).
4. Bind it: a view calls `useResolve(TOKEN_X)`; a store takes it as a constructor parameter.
5. Run `pnpm verify`. Green is the bar.

## Building a new app from this template

The expected use of this repo is greenfield: a copy lands in a sandbox with you and a goal (a `goal.md` or equivalent brief), and you build the app out on top of it. Two things before you write code:

- **Know who it is for.** A goal worth building names the person it serves and what they are trying to achieve. If the goal doesn't, push back and get that first; the persona is what breaks ties the goal never anticipated.
- **Grow the oracles with the app.** The commands above are your verification surface. Every store you add gets a test, every new user-visible journey earns an e2e smoke step, and the INVARIANTS hold for the code you write. `src/infrastructure/` copies unchanged; `src/services/` and `src/views/` are where your app replaces the todo demo.

The rest of the orientation lives in [`.claude/skills/agent-workflow/SKILL.md`](./.claude/skills/agent-workflow/SKILL.md). Read it.
