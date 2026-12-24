import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { ServerError } from '@/domain/errors';
import { AppBus } from '@/services/AppBus';
import { InMemoryDomNavigation } from '@/services/DomNavigation';
import { InMemoryDomPrompt } from '@/services/DomPrompt';
import { SequentialIdGen } from '@/services/IdGen';
import { type ILocalData, InMemoryLocalData } from '@/services/LocalData';
import { SilentLogger } from '@/services/Logger';
import { NoopMetrics } from '@/services/Metrics';
import { TodoListsStore } from './TodoListsStore';
import { type PlainTodoItem, TodoItemStore } from './transient/TodoItemStore';
import { type PlainTodoList, TodoListStore } from './transient/TodoListStore';

// Read the testing-tiers skill before changing this file.
// 'fifo' models IndexedDB (ops run in issue order); 'unordered' models a network backend.
type Ordering = 'fifo' | 'unordered';

// Fixed seed in verify; `pnpm test:dst` sweeps random seeds. DST_SEED=<seed> replays one.
const SEED =
  process.env.DST_SEED === 'random' ? undefined : Number(process.env.DST_SEED ?? 20261107);
const RUNS = Number(process.env.DST_RUNS ?? 1000);

const EXAMPLES = ['Groceries', 'Reading'];

class ScheduledLocalData implements ILocalData {
  private tail: Promise<unknown> = Promise.resolve();
  private closed = false;

  constructor(
    private s: fc.Scheduler,
    private inner: ILocalData,
    private nextOpFails: () => boolean,
    private ordering: Ordering,
  ) {}

  /** The page went away: ops still queued never run and never answer. */
  close(): void {
    this.closed = true;
  }

  private run<T>(label: string, op: () => Promise<T>): Promise<T> {
    const go = async (): Promise<T> => {
      await this.s.schedule(Promise.resolve(), label);
      if (this.closed) return new Promise<never>(() => {});
      if (this.nextOpFails()) throw new ServerError(`injected failure on ${label}`);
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

const EDITS = ['addList', 'type', 'submit', 'toggle', 'rename', 'remove'] as const;
type UserAction = { kind: (typeof EDITS)[number] | 'reload'; list: number; item: number };
type Command = UserAction | { kind: 'step' } | { kind: 'settle' };

// Few lists and items, so commands meet on the same ones.
const pick = fc.nat({ max: 1 });
const action = <K extends UserAction['kind']>(...kinds: K[]) =>
  fc.record({ kind: fc.constantFrom(...kinds), list: pick, item: pick });
const command: fc.Arbitrary<Command> = fc.oneof(
  { weight: 10, arbitrary: action(...EDITS) },
  { weight: 1, arbitrary: action('reload') },
  { weight: 10, arbitrary: fc.record({ kind: fc.constant('step' as const) }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('settle' as const) }) },
);

// About one op in five fails: bugs needing two failures in one run need this density.
const failureMask = fc.array(
  fc.nat({ max: 4 }).map((n) => n === 0),
  { minLength: 40, maxLength: 40 },
);

function at<T>(xs: readonly T[], i: number): T | undefined {
  return xs[i % xs.length];
}

// Storage only schedules its next op after a macrotask, so checking s.count() without this
// sees an idle scheduler and nothing ever interleaves.
const tick = () => new Promise((r) => setImmediate(r));

async function settle(s: fc.Scheduler): Promise<void> {
  for (let i = 0; i < 1000; i++) {
    await s.waitAll();
    await tick();
    if (s.count() === 0) return;
  }
  throw new Error('scheduler never went quiet');
}

const byId = <T extends { id: string }>(xs: T[]) => [...xs].sort((a, b) => (a.id < b.id ? -1 : 1));

async function simulate(
  ordering: Ordering,
  makeStorage = () => new InMemoryLocalData(),
): Promise<Record<string, number>> {
  const reached: Record<string, number> = {};
  const reach = (what: string) => (reached[what] = (reached[what] ?? 0) + 1);

  const run = async (s: fc.Scheduler, commands: Command[], mask: boolean[], firstRun: boolean) => {
    const inner = makeStorage();
    if (!firstRun) {
      const items = ['a', 'b'].map((id) => ({ id, listId: 'l', label: id, done: false }));
      await inner.put('lists', 'l', { id: 'l', name: 'Home' });
      await inner.putAll(
        'items',
        items.map((i) => [i.id, i] as const),
      );
    }
    const idGen = new SequentialIdGen();
    let ops = 0;
    let faultsOn = true;
    const nextOpFails = () => {
      const fails = faultsOn && mask[ops++] === true;
      if (fails) reach('fault');
      return fails;
    };

    const openPage = () => {
      const bus = new AppBus(new SilentLogger(), new NoopMetrics());
      const data = new ScheduledLocalData(s, inner, nextOpFails, ordering);
      const makeList = () =>
        new TodoListStore(bus, data, idGen, () => new TodoItemStore(bus, data));
      const nav = new InMemoryDomNavigation(bus);
      const store = new TodoListsStore(bus, idGen, nav, new InMemoryDomPrompt(), data, makeList);
      return { store, data, unsent: new Map<TodoListStore, string>() };
    };
    let page = openPage();
    const reload = () => {
      page.data.close();
      page = openPage();
    };

    let texts = 0;
    const act = (c: UserAction): Promise<unknown> | undefined => {
      const text = `text-${++texts}`;
      if (c.kind === 'addList') return page.store.addList(text);
      if (c.kind === 'reload') return Promise.resolve(reload());
      const list = at(page.store.lists, c.list);
      if (!list) return undefined;
      if (c.kind === 'type') {
        page.unsent.set(list, text);
        return Promise.resolve(list.setDraft(text));
      }
      if (c.kind === 'submit') {
        if (!list.draft) return undefined;
        page.unsent.delete(list);
        return list.submitDraft();
      }
      const item = at(list.items, c.item);
      if (!item) return undefined;
      if (c.kind === 'toggle') return item.toggleDone();
      if (c.kind === 'remove') return list.removeItem(item.id);
      item.beginEdit();
      item.setDraft(text);
      return item.commitEdit();
    };

    const rejected: unknown[] = [];
    const issue = (c: UserAction) => {
      const busy = s.count() > 0;
      const p = act(c);
      if (!p) return;
      reach(c.kind);
      if (busy) reach('overlap');
      p.catch((e: unknown) => rejected.push(e));
    };

    await tick();
    for (const c of commands) {
      if (c.kind === 'settle') await settle(s);
      else if (c.kind !== 'step') issue(c);
      else if (s.count() > 0) await s.waitOne();
      await tick();
    }
    await settle(s);

    const { store } = page;
    const shown = store.lists.flatMap((l) => l.items);
    const savedLists = await inner.all<PlainTodoList>('lists');
    const savedItems = await inner.all<PlainTodoItem>('items');
    const shownIds = store.lists.map((l) => l.id).sort();
    const savedIds = savedLists.map((l) => l.id).sort();
    const labels = savedItems.map((i) => i.label);

    expect(rejected, 'every injected failure is handled').toEqual([]);
    expect(store.loadState, 'loading ends').not.toBe('hydrating');
    expect(shown.filter((i) => i.saving).length, 'nothing is left saving').toBe(0);
    const examples = savedLists.filter((l) => EXAMPLES.includes(l.name)).length;
    expect([0, EXAMPLES.length], 'examples are seeded together').toContain(examples);
    expect(savedIds, 'every shown list is saved').toEqual(expect.arrayContaining(shownIds));
    if (store.loadState === 'ready') expect(shownIds, 'every list is shown').toEqual(savedIds);
    for (const list of store.lists) {
      const saved = savedItems.filter((i) => i.listId === list.id);
      const plain = list.items.map((i) => i.toPlain());
      expect(byId(plain), `shown items match saved\n${s.report()}`).toEqual(byId(saved));
      const unsent = page.unsent.get(list);
      if (unsent) expect(list.draft, 'unsent text stays in the field').toBe(unsent);
    }
    const orphans = savedItems.filter((i) => !savedIds.includes(i.listId));
    expect(orphans, 'every saved item has a list').toEqual([]);
    expect(new Set(labels).size, 'one submit adds one item').toBe(labels.length);

    // Once faults stop, the app must work again.
    faultsOn = false;
    if (store.loadState === 'failed') reload();
    await settle(s);
    const list = page.store.lists[0]!;
    list.setDraft('recovered');
    void list.submitDraft();
    await settle(s);
    const after = (await inner.all<PlainTodoItem>('items')).map((i) => i.label);
    expect(after, 'an add works once faults stop').toContain('recovered');
  };

  await fc.assert(
    fc.property(
      fc.scheduler(),
      fc.array(command, { maxLength: 40, size: 'max' }),
      failureMask,
      fc.boolean(),
      run,
    ),
    { numRuns: RUNS, seed: SEED },
  );
  return reached;
}

// Only 'fifo': the template ships IndexedDB. Per-aggregate ordering is a server app's job.
describe('TodoLists under a scheduled, failing store (DST)', () => {
  it('holds every law, and the runs reached what the laws are about', async () => {
    const reached = await simulate('fifo');
    if (process.env.DST_SHOW) process.stdout.write(`\n${JSON.stringify(reached)}\n`);
    for (const what of [...EDITS, 'reload', 'fault', 'overlap']) {
      expect(reached[what] ?? 0, `runs reached ${what}`).toBeGreaterThan(RUNS / 10);
    }
  });

  // A law that no broken storage turns red checks nothing.
  class LandsThenFails extends InMemoryLocalData {
    override async put<T>(store: string, key: string, value: T): Promise<void> {
      await super.put(store, key, value);
      if (store === 'items') throw new ServerError('failed, but it landed');
    }
  }
  class NeverAnswersToggle extends InMemoryLocalData {
    override put<T>(store: string, key: string, value: T): Promise<void> {
      if ((value as Partial<PlainTodoItem>).done) return new Promise(() => {});
      return super.put(store, key, value);
    }
  }
  class HalfABatch extends InMemoryLocalData {
    override putAll<T>(store: string, entries: ReadonlyArray<readonly [string, T]>): Promise<void> {
      return super.putAll(store, entries.slice(0, 1));
    }
  }
  it.each([
    ['shown items match saved', () => new LandsThenFails()],
    ['nothing is left saving', () => new NeverAnswersToggle()],
    ['examples are seeded together', () => new HalfABatch()],
  ])('goes red on "%s" when storage breaks it', async (law, makeStorage) => {
    const failure = await simulate('fifo', makeStorage).then(
      () => undefined,
      (e: unknown) => e as Error,
    );
    expect(`${failure?.message}\n${String(failure?.cause)}`).toContain(law);
  });
});
