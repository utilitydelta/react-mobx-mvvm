# Contributing

Install, develop, run `pnpm verify`. Green, open a PR.

```bash
pnpm install
pnpm dev          # http://localhost:5173
pnpm verify       # typecheck + lint + format:check + test + build, stops at the first red
pnpm test:watch   # Vitest in watch mode while you work
pnpm test:e2e     # Playwright against the production bundle; installs Chromium if missing
```

Requires Node 22+ (`.nvmrc`) and pnpm 10+.

A bare Linux box may also be missing the system libraries Chromium links against. `pnpm test:e2e` downloads the browser but not those, so the first run can fail at launch. `pnpm e2e:deps` fixes it once.

That one is yours, not an agent's. It shells out to `sudo apt-get`, which is why it is a separate script rather than part of `test:e2e`: agents cannot run `sudo`, so putting it on the path an agent uses turns a working oracle into a hang. Agents are told to stop and ask you for it.

## Before you write code

Read [INVARIANTS.md](./INVARIANTS.md). The architectural rules, each with a forbidden list. Almost every "is this the right approach?" question has an answer there.

The Claude skills under `.claude/skills/` are the same rules in action-oriented form. Use them as a checklist when adding a ViewModel, a View, a service, a bus event, an e2e journey, or a test.

## VSCode setup

`.vscode/` ships with defaults. On first open VSCode offers the recommended extensions from `.vscode/extensions.json`; accept, or run **Extensions: Show Recommended Extensions**. A recommendation is not an install, and nothing below works until they are in.

Required:

- **Vitest** (`vitest.explorer`): populates the Testing panel and puts run/debug icons next to each `it(...)`. VSCode has no built-in test discovery, so without it the panel is empty.
- **Firefox Debugger** (`firefox-devtools.vscode-firefox-debug`): the only way to debug in Firefox. Chrome and Edge are built into VSCode, Firefox is not.

Quality of life:

- **ESLint** (`dbaeumer.vscode-eslint`): flat config aware, lints as you type.
- **Prettier** (`esbenp.prettier-vscode`): named as the default formatter in `.vscode/settings.json`. Without it, format on save silently does nothing.
- **Tailwind CSS IntelliSense** (`bradlc.vscode-tailwindcss`): class autocomplete.
- **EditorConfig** (`EditorConfig.EditorConfig`): honours `.editorconfig`.
- **Playwright** (`ms-playwright.playwright`): runs and debugs the `e2e/` specs from the Testing panel.

### Debugging the app

`F5` runs the first config, **Debug app in Chrome**. All three browser configs list `vite: dev` as a preLaunch task and VSCode holds the launch until it prints `ready in`, so you never start the dev server yourself.

Set breakpoints in `.ts` / `.tsx` directly. Vite serves each module at a URL mirroring its path on disk, so source maps land on your real files.

Firefox on Linux has two traps, both already worked around in `launch.json`. They surface as the same `connect ECONNREFUSED 127.0.0.1:6000` dialog:

- **Profile location.** The extension puts its throwaway profile in `os.tmpdir()`, and snap Firefox gets a private `/tmp`, so Firefox never sees it. `"tmpDir": "${workspaceFolder}/.firefox-debug"` moves it somewhere snap confinement allows. Any path under `$HOME` works.
- **Connect timeout.** The extension waits 5 seconds for Firefox to open its debug server. Snap Firefox took about 6 seconds warm on the machine this was written on. `"timeout": 30` gives it room.

The launcher also needs a real install of whichever browser you picked, and Linux boxes usually have neither Google Chrome nor Edge. If the launch fails with "unable to find browser":

1. Install the real browser. Matches what CI and your users run.
2. Add `"runtimeExecutable": "/snap/bin/chromium"` to the Chrome config. Machine-specific, so put it in your user-level `launch.json` rather than committing it.

Port 5173 is hardcoded in every browser config, so `vite.config.ts` sets `server.strictPort`. Vite's default is to quietly take 5174 instead, which leaves you with a working dev server, an attached debugger, a browser showing "unable to connect", and nothing naming the port. `strictPort` fails loudly instead.

A debug session that ends badly can leave its dev server holding 5173. `ss -ltnp | grep 5173` names the process.

### Debugging tests

Two configs run vitest under the Node debugger with `--testTimeout=0`, so parking on a breakpoint does not trip the default timeout: **Debug current test file** (whatever is focused in the editor) and **Debug all tests**.

The Vitest extension is shorter: the Testing panel lists every `it(...)`, and the debug icon next to one runs that single test with the debugger attached. Stepping into a store works because the store is a plain class.

Two MobX gotchas.

**Stepping.** `makeAutoObservable` wraps every method as an action, putting two `mobx.cjs.development.js` frames between the call site and your method body. F11 lands in MobX unless the debugger skips `node_modules`: the launch configs set `skipFiles`, and the Vitest extension needs `vitest.debugExclude`, which `.vscode/settings.json` sets. Async store methods are also rewritten into MobX flows by the Babel transform in `vite.config.ts`, and that transform runs in tests too, so stepping over an `await` can land in generator plumbing. `smartStep` handles most of it.

**Hovering.** A store is a Proxy, so hovering shows `Proxy(Object)` rather than your fields. Expand `[[Target]]` in the Variables view, or evaluate `toPlain()` in the Debug Console where the store has one. Inherent to MobX 6 proxies.

Resist the obvious workaround of skipping `makeAutoObservable` in tests. The whole claim of this architecture is that a store test exercises the object you ship, which is why `vitest.config.ts` runs tests through the build's transform pipeline. A nicer hover is not worth that.

## Style

- 2 spaces, single quotes, semicolons, 100-col. Prettier owns this; format-on-save means you never think about it.
- File and folder naming follows the table in [docs/architecture.md](./docs/architecture.md) (Naming conventions). Tests live next to the file they cover: `Foo.ts` + `Foo.test.ts`.
- Logging: never `console.*` outside `src/services/Logger.ts`. Inject `ILogger`. (INVARIANTS rule 16.)
- Comments: only for genuine gotchas, hacks, or load-bearing notes. Don't narrate the code.

## Adding a feature

1. Decide which kind of thing you are adding: a ViewModel, a service, a bus event, a Dom\* wrapper. There is a skill for each in `.claude/skills/`.
2. Write the class. Plain TypeScript, no decorators. Constructor takes plain typed dependencies.
3. Export a `TOKEN_<Name> = token<T>('<Name>')` from the same file.
4. Register it in `src/app/di.ts`: `registerSingleton(TOKEN_X, (r) => new X(r(TOKEN_Y), r(TOKEN_Z)))`.
5. If it subscribes to the bus at construction and no view resolves it during initial render, add an eager `resolve(TOKEN_X)` in `src/app/main.tsx`.
6. Write the test next to it. Construct the class directly, mock the services it depends on, assert on the public surface.
7. If it adds a user-visible journey, or touches a `Dom*` service, boot wiring, or persistence, add an e2e step: [writing-e2e-journeys](./.claude/skills/writing-e2e-journeys/SKILL.md).
8. `pnpm verify`. Green is the bar.

## Pull requests

Keep them focused. One concern per PR. `pnpm verify` green locally before merge, and paste the output into the description; `.github/PULL_REQUEST_TEMPLATE.md` asks for it.

Touching architecture (new pattern, new rule, new dependency, new tooling)? Call it out. The pattern doc and the invariants are part of the deliverable, not a follow-up.

CI lives at `.github/workflows/ci.yml`: typecheck, lint, format:check and test in a matrix, plus build and Playwright e2e jobs, on push to `main`, every PR, and manual dispatch. Green CI is the merge bar.
