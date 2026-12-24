import { Session } from 'node:inspector/promises';
import { setFlagsFromString } from 'node:v8';
import { expect, it } from 'vitest';
import { AppBus } from '@/services/AppBus';
import { InMemoryDomNavigation } from '@/services/DomNavigation';
import { InMemoryDomPrompt } from '@/services/DomPrompt';
import { SequentialIdGen } from '@/services/IdGen';
import { InMemoryLocalData } from '@/services/LocalData';
import { SilentLogger } from '@/services/Logger';
import { NoopMetrics } from '@/services/Metrics';
import { TodoListsStore } from './TodoListsStore';
import { TodoItemStore } from './transient/TodoItemStore';
import { TodoListStore } from './transient/TodoListStore';

// Counts executed code, not time, so it never flakes. V8 stops counting optimised code.
for (const flag of ['--no-opt', '--no-maglev', '--no-sparkplug']) setFlagsFromString(flag);
const session = new Session();
session.connect();

async function work(op: () => unknown): Promise<number> {
  await session.post('Profiler.enable');
  await session.post('Profiler.startPreciseCoverage', { callCount: true, detailed: true });
  await op();
  const { result } = await session.post('Profiler.takePreciseCoverage');
  await session.post('Profiler.stopPreciseCoverage');
  return result
    .filter((r) => /\/src\/|\/mobx\//.test(r.url) && !r.url.includes('.test.'))
    .flatMap((r) => r.functions.flatMap((f) => f.ranges))
    .reduce((sum, r) => sum + r.count, 0);
}

// n lists of one item, plus n items in the first list: grows both ways a store can be large.
async function arrange(n: number) {
  const bus = new AppBus(new SilentLogger(), new NoopMetrics());
  const data = new InMemoryLocalData();
  const idGen = new SequentialIdGen();
  for (let i = 0; i < n; i++) {
    await data.put('lists', `l${i}`, { id: `l${i}`, name: 'L' });
    await data.put('items', `a${i}`, { id: `a${i}`, listId: `l${i}`, label: 'x', done: false });
    await data.put('items', `b${i}`, { id: `b${i}`, listId: 'l0', label: 'x', done: false });
  }
  const makeList = () => new TodoListStore(bus, data, idGen, () => new TodoItemStore(bus, data));
  const nav = new InMemoryDomNavigation(bus);
  const boot = async () => {
    const store = new TodoListsStore(bus, idGen, nav, new InMemoryDomPrompt(), data, makeList);
    while (store.loadState === 'hydrating') await new Promise((r) => setTimeout(r, 0));
    return store;
  };
  return { boot, bus };
}

type Op = (store: TodoListsStore, bus: AppBus) => unknown;
const ops: Array<[string, Op]> = [
  ['addList', (s) => s.addList('new')],
  ['currentList', (s, bus) => (bus.urlChanged('/list/l3'), s.currentList)],
  ['remaining', (s) => s.lists[0]!.remaining],
  ['addItem', (s) => s.lists[0]!.addItem('new')],
  ['removeItem', (s) => s.lists[0]!.removeItem('b3')],
  ['toggleDone', (s) => s.lists[0]!.items[3]!.toggleDone()],
];

// Doubling n doubles the extra work of a linear operation; quadratic code quadruples it.
async function expectLinear(measure: (n: number) => Promise<number>) {
  await measure(10); // first run counts one-off setup
  const [a, b, c] = [await measure(100), await measure(200), await measure(400)];
  expect(c - b, `work at n=100, 200, 400: ${a}, ${b}, ${c}`).toBeLessThanOrEqual(
    (b - a) * 2.1 + 20,
  );
}

it('hydrate grows no faster than the data', () =>
  expectLinear(async (n) => work((await arrange(n)).boot)));

it.each(ops)('%s grows no faster than the data', (_, op) =>
  expectLinear(async (n) => {
    const { boot, bus } = await arrange(n);
    const store = await boot();
    return work(() => op(store, bus));
  }),
);
