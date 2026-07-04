# Contributing

Short version: install, develop, run the four scripts. If they all pass, open a PR.

```bash
pnpm install
pnpm dev          # http://localhost:5173
pnpm test         # Vitest, watch with: pnpm test:watch
pnpm typecheck    # tsc -b --noEmit
pnpm lint         # ESLint flat config
pnpm build        # production bundle
pnpm test:e2e     # Playwright smoke vs the production bundle (first: pnpm exec playwright install chromium)
```

Requires Node 22+ and pnpm 10+.

## Before you write code

Read [INVARIANTS.md](./INVARIANTS.md). The architectural rules, each with a forbidden list. Almost every "is this the right approach?" question has an answer there.

The Claude skills under `.claude/skills/` are the same rules in action-oriented form. Use them as a checklist when adding a ViewModel, a View, a service, a bus event, or a test.

## VSCode setup

The repo ships `.vscode/` with sensible defaults. On first open VSCode prompts to install the recommended extensions:

- **ESLint** (`dbaeumer.vscode-eslint`): flat config aware, lints as you type.
- **Prettier** (`esbenp.prettier-vscode`): format on save is on.
- **Tailwind CSS IntelliSense** (`bradlc.vscode-tailwindcss`): class autocomplete.
- **Vitest** (`vitest.explorer`): runs and debugs tests inline in the editor with gutter icons.
- **EditorConfig** (`EditorConfig.EditorConfig`): honours `.editorconfig` for indent etc.

### Debugging

Three launch configurations in `.vscode/launch.json`:

- **Debug app in Chrome**: runs `pnpm dev` as a preLaunch task, opens Chrome attached, source-maps point to your TS files. Set breakpoints in `.ts` / `.tsx` directly.
- **Debug current test file**: runs vitest on the file currently focused in the editor, debugger attached. Set a breakpoint in either the test or the store under test.
- **Debug all tests**: same, for the whole suite.

The Vitest extension is the path of least friction: gutter icons next to each `it(...)` let you run or debug that single test. The launch configs cover the cases the extension doesn't handle.

## Style

- 2 spaces, single quotes, semicolons, 100-col line length. Prettier owns this; format-on-save means you never think about it.
- File and folder naming follows the table in [docs/architecture.md](./docs/architecture.md) (Naming conventions). Tests live next to the file they cover: `Foo.ts` + `Foo.test.ts`.
- Logging: never `console.*` outside `src/services/Logger.ts`. Inject `ILogger`. (INVARIANTS rule 16.)
- Comments: only for genuine gotchas, hacks, or load-bearing notes. Don't narrate the code.

## Adding a feature

Every feature follows roughly the same flow:

1. Decide which kind of thing you are adding: a ViewModel, a service, a bus event, a Dom\* wrapper. There is a skill for each one in `.claude/skills/`.
2. Write the class. Plain TypeScript, no decorators. Constructor takes plain typed dependencies.
3. Export a `TOKEN_<Name> = token<T>('<Name>')` from the same file.
4. Register it in `src/app/di.ts`: `registerSingleton(TOKEN_X, (r) => new X(r(TOKEN_Y), r(TOKEN_Z)))`.
5. If it subscribes to the bus at construction time and no view resolves it during initial render, add an eager `resolve(TOKEN_X)` line in `src/app/main.tsx`.
6. Write the test next to it. Construct the class directly, mock the services it depends on, assert on the public surface.
7. Run `pnpm typecheck && pnpm lint && pnpm test`. Then `pnpm build`. All four green is the bar.

## Pull requests

Keep them focused. One concern per PR. Every PR passes the four-script bar (typecheck + lint + test + build) locally before merge.

Touching architecture (new pattern, new rule, new dependency, new tooling)? Call it out in the PR description. The pattern doc and the invariants are part of the deliverable, not a follow-up.

A CI workflow lives at `.github/workflows/ci.yml`. It runs typecheck + lint + test in a matrix, plus build and Playwright e2e jobs, on push to `main`, every PR, and manual dispatch. Green CI is the merge bar.
