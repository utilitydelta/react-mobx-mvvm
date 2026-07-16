import { NoopMetrics } from '@/services/Metrics';
import { describe, expect, it, vi } from 'vitest';
import { TodoListsStore } from './TodoListsStore';
import { TodoListStore } from './transient/TodoListStore';
import { TodoItemStore } from './transient/TodoItemStore';
import { AppBus } from '@/services/AppBus';
import { SilentLogger } from '@/services/Logger';
import { InMemoryLocalData } from '@/services/LocalData';
import type { IDomNavigation } from '@/services/DomNavigation';
import { InMemoryDomPrompt } from '@/services/DomPrompt';
import { SequentialIdGen } from '@/services/IdGen';

// Hydration runs async in the constructor. Poll the flag; InMemoryLocalData is instant.
async function waitForHydration(store: TodoListsStore): Promise<void> {
  for (let i = 0; i < 50 && store.isHydrating; i++) {
    await new Promise((r) => setTimeout(r, 0));
  }
  if (store.isHydrating) throw new Error('hydration did not finish');
}

function arrange(seed?: {
  lists?: Array<{ id: string; name: string }>;
  items?: Array<{ id: string; listId: string; label: string; done: boolean }>;
}) {
  const bus = new AppBus(new SilentLogger(), new NoopMetrics());
  const data = new InMemoryLocalData();
  for (const l of seed?.lists ?? []) void data.put('lists', l.id, l);
  for (const i of seed?.items ?? []) void data.put('items', i.id, i);

  const nav: IDomNavigation = {
    replace: vi.fn(),
    push: vi.fn((p: string) => bus.urlChanged(p)),
    get path() {
      return '/';
    },
    start: () => {},
  };
  const idGen = new SequentialIdGen();
  const prompt = new InMemoryDomPrompt();
  const makeList = () => new TodoListStore(bus, data, idGen, () => new TodoItemStore(bus, data));

  const store = new TodoListsStore(bus, idGen, nav, prompt, data, makeList);
  return { bus, nav, data, prompt, store };
}

describe('TodoListsStore', () => {
  it('seeds two example lists on first run and persists them', async () => {
    const { store, data } = arrange();
    await waitForHydration(store);
    expect(store.lists.map((l) => l.name)).toEqual(['Groceries', 'Reading']);
    expect((await data.all<{ name: string }>('lists')).map((l) => l.name).sort()).toEqual([
      'Groceries',
      'Reading',
    ]);
  });

  it('hydrates existing lists with their items from persistence', async () => {
    const { store } = arrange({
      lists: [
        { id: 'l1', name: 'Work' },
        { id: 'l2', name: 'Home' },
      ],
      items: [
        { id: 'i1', listId: 'l1', label: 'Sprint plan', done: false },
        { id: 'i2', listId: 'l1', label: 'Deploy', done: true },
        { id: 'i3', listId: 'l2', label: 'Laundry', done: false },
      ],
    });
    await waitForHydration(store);
    const work = store.lists.find((l) => l.name === 'Work')!;
    expect(work.items.length).toBe(2);
    expect(work.remaining).toBe(1);
  });

  it('addList persists + navigates; URL_CHANGED drives currentListId', async () => {
    const { store, nav, bus, data } = arrange();
    await waitForHydration(store);

    await store.addList('Books');
    expect(nav.push).toHaveBeenCalledWith(expect.stringMatching(/^\/list\/id-/));
    expect((await data.all<{ name: string }>('lists')).map((l) => l.name)).toContain('Books');

    const id = store.lists.at(-1)!.id;
    bus.urlChanged(`/list/${id}`);
    expect(store.currentList).toBe(store.lists.at(-1));

    bus.urlChanged('/');
    expect(store.currentList).toBeUndefined();
  });
});
