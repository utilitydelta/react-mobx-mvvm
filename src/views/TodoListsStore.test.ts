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
import { ServerError } from '@/domain/errors';

// Hydration runs async in the constructor. Poll the state; InMemoryLocalData is instant.
async function waitForHydration(store: TodoListsStore): Promise<void> {
  for (let i = 0; i < 50 && store.loadState === 'hydrating'; i++) {
    await new Promise((r) => setTimeout(r, 0));
  }
  expect(store.loadState, 'hydration did not finish').not.toBe('hydrating');
}

function arrange(
  seed?: {
    lists?: Array<{ id: string; name: string }>;
    items?: Array<{ id: string; listId: string; label: string; done: boolean }>;
  },
  data = new InMemoryLocalData(),
) {
  const bus = new AppBus(new SilentLogger(), new NoopMetrics());
  const toasts: string[] = [];
  bus.subscribe('TOAST_REQUESTED', (t) => {
    toasts.push(`${t.kind}: ${t.message}`);
  });
  for (const l of seed?.lists ?? []) void data.put('lists', l.id, l);
  for (const i of seed?.items ?? []) void data.put('items', i.id, i);

  const nav: IDomNavigation = {
    push: vi.fn((p: string) => bus.urlChanged(p)),
    get path() {
      return '/';
    },
    start: () => {},
    reload: () => {},
  };
  const idGen = new SequentialIdGen();
  const prompt = new InMemoryDomPrompt();
  const makeList = () => new TodoListStore(bus, data, idGen, () => new TodoItemStore(bus, data));

  const store = new TodoListsStore(bus, idGen, nav, prompt, data, makeList);
  return { bus, nav, data, prompt, store, toasts };
}

describe('TodoListsStore', () => {
  it('seeds two example lists on first run and persists them', async () => {
    const { store, data } = arrange();
    await waitForHydration(store);
    expect(store.loadState).toBe('ready');
    expect(store.lists.map((l) => l.name)).toEqual(['Groceries', 'Reading']);
    expect((await data.all<{ name: string }>('lists')).map((l) => l.name).sort()).toEqual([
      'Groceries',
      'Reading',
    ]);
  });

  it('seeds the example lists in one write, so a reload cannot find half of them', async () => {
    const data = new InMemoryLocalData();
    const putAll = vi.spyOn(data, 'putAll');
    const put = vi.spyOn(data, 'put');
    const { store } = arrange(undefined, data);
    await waitForHydration(store);
    expect(putAll).toHaveBeenCalledTimes(1);
    expect(put).not.toHaveBeenCalled();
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

  it('addList before hydration finishes keeps the new list once loading lands', async () => {
    const { store, data } = arrange();
    await store.addList('Early');
    await waitForHydration(store);
    expect(store.lists.map((l) => l.name)).toEqual(['Groceries', 'Reading', 'Early']);
    expect((await data.all<{ name: string }>('lists')).map((l) => l.name)).toContain('Early');
  });

  it('addList rolls back, toasts, and stays put when persistence throws ServerError', async () => {
    const { store, data, nav, toasts } = arrange();
    await waitForHydration(store);
    data.put = () => Promise.reject(new ServerError('disk full'));

    await store.addList('Doomed');

    expect(store.lists.map((l) => l.name)).toEqual(['Groceries', 'Reading']);
    expect(nav.push).not.toHaveBeenCalled();
    expect(toasts).toContain('error: Could not create list: disk full');
  });

  it('a failed hydrate ends in the failed state with a toast, not a stuck spinner', async () => {
    const data = new InMemoryLocalData();
    data.all = () => Promise.reject(new ServerError('db locked'));
    const { store, toasts } = arrange(undefined, data);

    await waitForHydration(store);

    expect(store.loadState).toBe('failed');
    expect(toasts).toEqual(['error: Could not load your lists: db locked']);
  });

  it('the n shortcut prompts and adds; a cancelled prompt or a modifier adds nothing', async () => {
    const { store, bus, prompt } = arrange();
    await waitForHydration(store);
    const keyDown = (key: string, mods: { ctrl?: boolean; meta?: boolean } = {}) =>
      bus.keyDown({
        key,
        ctrl: mods.ctrl ?? false,
        meta: mods.meta ?? false,
        shift: false,
        alt: false,
        preventDefault: () => {},
      });

    keyDown('n', { ctrl: true });
    keyDown('n', { meta: true });
    keyDown('m');
    expect(prompt.asked).toEqual([]);

    prompt.next = null;
    keyDown('n');
    expect(prompt.asked).toEqual(['New list name?']);
    await waitForHydration(store);
    expect(store.lists.length).toBe(2);

    prompt.next = 'Books';
    keyDown('n');
    for (let i = 0; i < 20 && store.lists.length === 2; i++) await Promise.resolve();
    expect(store.lists.map((l) => l.name)).toContain('Books');
  });

  it('addList names a blank list "Untitled list"', async () => {
    const { store } = arrange();
    await waitForHydration(store);
    await store.addList('   ');
    expect(store.lists.at(-1)!.name).toBe('Untitled list');
  });

  it('selectList navigates to the list path', async () => {
    const { store, nav } = arrange();
    await waitForHydration(store);
    store.selectList('abc');
    expect(nav.push).toHaveBeenCalledWith('/list/abc');
  });

  it('only a path that starts with /list/ selects a list', async () => {
    const { store, bus } = arrange();
    await waitForHydration(store);
    bus.urlChanged('/elsewhere/list/abc');
    expect(store.currentListId).toBeUndefined();
    bus.urlChanged('/list/abc');
    expect(store.currentListId).toBe('abc');
  });

  it('addList toasts the new name', async () => {
    const { store, toasts } = arrange();
    await waitForHydration(store);
    await store.addList('Books');
    expect(toasts).toEqual(['info: New list: Books']);
  });

  it('re-throws a failure that is not a ServerError: addList rolls back, hydrate ends failed', async () => {
    const { store, data } = arrange();
    await waitForHydration(store);
    data.put = () => Promise.reject(new TypeError('bug'));
    await expect(store.addList('Books')).rejects.toBeInstanceOf(TypeError);
    expect(store.lists.map((l) => l.name)).toEqual(['Groceries', 'Reading']);

    // hydrate runs from the constructor, so its re-throw surfaces as an unhandled rejection.
    const broken = new InMemoryLocalData();
    broken.all = () => Promise.reject(new TypeError('bug'));
    const unhandled = new Promise<unknown>((resolve) =>
      process.once('unhandledRejection', resolve),
    );
    const { store: failed, toasts } = arrange(undefined, broken);
    expect(await unhandled).toBeInstanceOf(TypeError);
    expect(failed.loadState).toBe('failed');
    expect(toasts).toEqual([]);
  });
});
