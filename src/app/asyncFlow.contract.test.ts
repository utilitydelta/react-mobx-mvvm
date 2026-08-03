import { makeAutoObservable } from 'mobx';
import { describe, expect, it, vi } from 'vitest';

import { AppBus } from '@/services/AppBus';
import { SilentLogger } from '@/services/Logger';
import { NoopMetrics } from '@/services/Metrics';
import { InMemoryLocalData } from '@/services/LocalData';
import { InMemoryDomPrompt } from '@/services/DomPrompt';
import { SequentialIdGen } from '@/services/IdGen';
import type { IDomNavigation } from '@/services/DomNavigation';
import { TodoListsStore } from '@/views/TodoListsStore';
import { TodoListStore } from '@/views/transient/TodoListStore';
import { TodoItemStore } from '@/views/transient/TodoItemStore';

// Guards the build pipeline, not a feature. @babel/plugin-transform-async-to-generator with
// { module: 'mobx', method: 'flow' } rewrites every async store method as a MobX flow, which is
// what makes post-await mutations tracked without runInAction (INVARIANTS rule 14).
//
// This test exists because losing that transform fails SILENTLY. MobX defaults to
// enforceActions: 'observed', and a store test observes nothing, so an untracked post-await
// mutation still applies, still passes its assertions, and never warns. The suite stays green
// while production loses action batching and observers see intermediate state. Nothing else in
// `pnpm verify` catches it, so assert the transform directly.
//
// The oracle is the RETURN VALUE, not the function. A flow call returns MobX's cancellable
// promise; a native async function returns a bare promise with no `cancel`. Do not switch this
// to `isFlow(store.method)`: when a method body references `this`, Babel emits a plain wrapper
// that calls flow() internally, so isFlow is false even though the transform ran correctly.

function isCancellablePromise(value: unknown): boolean {
  return typeof (value as { cancel?: unknown } | null)?.cancel === 'function';
}

class ConventionShapedStore {
  private _n = 0;

  constructor() {
    makeAutoObservable(this);
  }

  get n(): number {
    return this._n;
  }

  bump = async (): Promise<void> => {
    await Promise.resolve();
    this._n++;
  };
}

function arrangeRealStore(): TodoListsStore {
  const bus = new AppBus(new SilentLogger(), new NoopMetrics());
  const data = new InMemoryLocalData();
  const idGen = new SequentialIdGen();
  const nav: IDomNavigation = {
    replace: vi.fn(),
    push: vi.fn(),
    get path() {
      return '/';
    },
    start: () => {},
  };
  const makeList = () => new TodoListStore(bus, data, idGen, () => new TodoItemStore(bus, data));

  return new TodoListsStore(bus, idGen, nav, new InMemoryDomPrompt(), data, makeList);
}

describe('async-to-flow build transform', () => {
  it('compiles an async store method into a flow call', async () => {
    const store = new ConventionShapedStore();

    const running = store.bump();
    expect(isCancellablePromise(running)).toBe(true);

    await running;
    expect(store.n).toBe(1);
  });

  it('applies to real store files, not just this test file', async () => {
    const store = arrangeRealStore();

    const running = store.addList('Books');
    expect(isCancellablePromise(running)).toBe(true);

    await running;
    expect(store.lists.map((l) => l.name)).toContain('Books');
  });

  it('leaves a plain async function outside a store untransformed for comparison', () => {
    // Sanity check on the oracle itself: if this ever returns a cancellable promise, the
    // assertion above proves nothing because everything looks like a flow.
    const bare = new Promise<void>((r) => r());
    expect(isCancellablePromise(bare)).toBe(false);
  });
});
