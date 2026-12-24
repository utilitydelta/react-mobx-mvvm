import * as fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';

import { ServerError } from '@/domain/errors';
import { AppBus } from '@/services/AppBus';
import { InMemoryDomPrompt } from '@/services/DomPrompt';
import { SequentialIdGen } from '@/services/IdGen';
import { type ILocalData, InMemoryLocalData } from '@/services/LocalData';
import { SilentLogger } from '@/services/Logger';
import { NoopMetrics } from '@/services/Metrics';
import type { IDomNavigation } from '@/services/DomNavigation';
import { TodoListsStore } from './TodoListsStore';
import { type PlainTodoItem, TodoItemStore } from './transient/TodoItemStore';
import { type PlainTodoList, TodoListStore } from './transient/TodoListStore';

// DST: the seed decides when each storage op runs and which ones fail; a red run prints a
// replayable seed and shrunk commands. 'fifo' models IndexedDB (ops run in issue order);
// 'unordered' models a network backend. See the testing-tiers skill.
type Ordering = 'fifo' | 'unordered';

// Fixed seed in verify; `pnpm test:dst` sweeps random seeds. DST_SEED=<seed> replays one.
const SEED =
  process.env.DST_SEED === 'random' ? undefined : Number(process.env.DST_SEED ?? 20261107);
const RUNS = Number(process.env.DST_RUNS ?? 200);

class ScheduledLocalData implements ILocalData {
  private opCount = 0;
  private tail: Promise<unknown> = Promise.resolve();

  constructor(
    private s: fc.Scheduler,
    private inner: InMemoryLocalData,
    private failing: ReadonlySet<number>,
    private ordering: Ordering,
  ) {}

  private run<T>(label: string, op: () => Promise<T>): Promise<T> {
    const n = this.opCount++;
    const go = async (): Promise<T> => {
      await this.s.schedule(Promise.resolve(), `${label} #${n}`);
      if (this.failing.has(n)) throw new ServerError(`injected failure on ${label} #${n}`);
      return op();
    };
    if (this.ordering === 'unordered') return go();
    const result = this.tail.then(go, go);
    this.tail = result.catch(() => undefined);
    return result;
  }

  get<T>(store: string, key: string): Promise<T | undefined> {
    return this.run(`get ${store}`, () => this.inner.get<T>(store, key));
  }
  put<T>(store: string, key: string, value: T): Promise<void> {
    return this.run(`put ${store}`, () => this.inner.put(store, key, value));
  }
  putAll<T>(store: string, entries: ReadonlyArray<readonly [string, T]>): Promise<void> {
    return this.run(`putAll ${store}`, () => this.inner.putAll(store, entries));
  }
  delete(store: string, key: string): Promise<void> {
    return this.run(`delete ${store}`, () => this.inner.delete(store, key));
  }
  all<T>(store: string): Promise<T[]> {
    return this.run(`all ${store}`, () => this.inner.all<T>(store));
  }
}

type Command =
  | { kind: 'addList'; name: string }
  | { kind: 'addItem'; list: number; label: string }
  | { kind: 'toggle'; list: number; item: number }
  | { kind: 'rename'; list: number; item: number; label: string }
  | { kind: 'remove'; list: number; item: number }
  | { kind: 'settle' };

const label = fc.constantFrom('milk', 'eggs', 'bread', 'tea');
const pick = fc.nat({ max: 7 });

const command: fc.Arbitrary<Command> = fc.oneof(
  fc.record({ kind: fc.constant('addList' as const), name: label }),
  fc.record({ kind: fc.constant('addItem' as const), list: pick, label }),
  fc.record({ kind: fc.constant('toggle' as const), list: pick, item: pick }),
  fc.record({ kind: fc.constant('rename' as const), list: pick, item: pick, label }),
  fc.record({ kind: fc.constant('remove' as const), list: pick, item: pick }),
  fc.record({ kind: fc.constant('settle' as const) }),
);

// About one op in five fails: bugs needing two failures in one run need this density.
const failureMask = fc.array(
  fc.nat({ max: 4 }).map((n) => n === 0),
  { minLength: 40, maxLength: 40 },
);

function at<T>(xs: readonly T[], i: number): T | undefined {
  return xs.length === 0 ? undefined : xs[i % xs.length];
}

function issue(
  store: TodoListsStore,
  c: Exclude<Command, { kind: 'settle' }>,
): Promise<unknown> | undefined {
  if (c.kind === 'addList') return store.addList(c.name);
  const list = at(store.lists, c.list);
  if (!list) return undefined;
  if (c.kind === 'addItem') return list.addItem(c.label);
  const item = at(list.items, c.item);
  if (!item) return undefined;
  if (c.kind === 'toggle') return item.toggleDone();
  if (c.kind === 'remove') return list.removeItem(item.id);
  item.beginEdit();
  item.setDraft(c.label);
  return item.commitEdit();
}

function arrange(s: fc.Scheduler, failing: ReadonlySet<number>, ordering: Ordering) {
  const bus = new AppBus(new SilentLogger(), new NoopMetrics());
  const inner = new InMemoryLocalData();
  const data = new ScheduledLocalData(s, inner, failing, ordering);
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
  const store = new TodoListsStore(bus, idGen, nav, new InMemoryDomPrompt(), data, makeList);
  return { store, inner };
}

// waitAll() can return before a resumed flow schedules more work; drain until quiet.
async function settle(s: fc.Scheduler): Promise<void> {
  for (let i = 0; i < 1000; i++) {
    await s.waitAll();
    await new Promise((r) => setTimeout(r, 0));
    if (s.count() === 0) return;
  }
  throw new Error('scheduler never went quiet');
}

const sortById = <T extends { id: string }>(xs: T[]) =>
  [...xs].sort((a, b) => (a.id < b.id ? -1 : 1));

function simulate(ordering: Ordering, numRuns: number): Promise<void> {
  return fc.assert(
    fc.property(
      fc.scheduler(),
      fc.array(command, { maxLength: 16 }),
      failureMask,
      async (s, commands, mask) => {
        const failing = new Set(mask.flatMap((fail, op) => (fail ? [op] : [])));
        const { store, inner } = arrange(s, failing, ordering);

        const pending: Promise<unknown>[] = [];
        for (const c of commands) {
          if (c.kind === 'settle') {
            await settle(s);
            continue;
          }
          const p = issue(store, c);
          if (p) pending.push(p);
          if (s.count() > 0) await s.waitOne();
        }
        await settle(s);
        const outcomes = await Promise.allSettled(pending);

        // 1. Every injected failure is a ServerError, which every store method handles.
        expect(outcomes.filter((o) => o.status === 'rejected')).toEqual([]);

        // 2. Loading always ends.
        expect(store.loadState).not.toBe('hydrating');

        // 3. Every list on screen is saved; when loading succeeded, every saved list is shown.
        const savedLists = await inner.all<PlainTodoList>('lists');
        const shownIds = store.lists.map((l) => l.id).sort();
        const savedIds = savedLists.map((l) => l.id).sort();
        expect(savedIds).toEqual(expect.arrayContaining(shownIds));
        if (store.loadState === 'ready') expect(shownIds).toEqual(savedIds);

        // 4. Each shown list's items match what is saved for it, field for field.
        const savedItems = await inner.all<PlainTodoItem>('items');
        for (const list of store.lists) {
          const shown = sortById(list.items.map((i) => i.toPlain()));
          const saved = sortById(savedItems.filter((i) => i.listId === list.id));
          expect(shown, `items of list ${list.id}\n${s.report()}`).toEqual(saved);
        }
      },
    ),
    { numRuns, seed: SEED },
  );
}

// Only 'fifo': the template ships IndexedDB. Per-aggregate ordering is a server app's job.
describe('TodoLists under a scheduled, failing store (DST)', () => {
  it('fifo storage: settles to a UI that matches storage, with no rejected commands', async () => {
    await simulate('fifo', RUNS);
  });
});
