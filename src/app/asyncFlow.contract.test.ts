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

// Losing the async-to-flow transform fails silently: store tests still pass, production loses
// action batching. Oracle: a flow call returns MobX's cancellable promise. Do not use isFlow();
// methods that reference `this` compile to a wrapper that isFlow reports false for.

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
    push: vi.fn(),
    get path() {
      return '/';
    },
    start: () => {},
    reload: () => {},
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

  it('the oracle tells a native promise apart from a flow', () => {
    // Sanity check on the oracle, not on the transform. A native promise must read as not
    // cancellable, or the assertions above pass for any function at all. Built with the Promise
    // constructor on purpose: every async function in this file is itself transformed.
    const native = new Promise<void>((r) => r());
    expect(isCancellablePromise(native)).toBe(false);
  });

  it('reaches every async function under src/, not just store methods', async () => {
    // Documents the real scope so nobody relies on services staying native.
    const helper = async (): Promise<number> => {
      await Promise.resolve();
      return 1;
    };
    const running = helper();
    expect(isCancellablePromise(running)).toBe(true);
    expect(await running).toBe(1);
  });
});
