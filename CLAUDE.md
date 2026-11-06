# Read this first

This is React that deliberately does not look like React. MVVM: behaviour lives in `*Store.ts` classes (MobX `makeAutoObservable`), views are thin `observer()` components, dependencies come through `src/app/di.ts`. No React hooks anywhere; lint enforces it.

You cannot see the UI, and you do not need to: construct a store with fakes, call a method, assert. Never claim something looks right; mark visual changes for human review.

Before writing code, read [`INVARIANTS.md`](./INVARIANTS.md), then the `agent-workflow` skill, then the skill for the layer you are touching (`.claude/skills/`).

The bar: `pnpm verify` green before you call anything done. Also `pnpm test:e2e` when you touch a `Dom*` service, boot wiring or persistence.
