import { NoopMetrics } from '@/services/Metrics';
import { describe, expect, it } from 'vitest';
import { TodoItemStore } from './TodoItemStore';
import { AppBus } from '@/services/AppBus';
import { SilentLogger } from '@/services/Logger';
import { FailingLocalData, InMemoryLocalData } from '@/services/LocalData';

function makeStore(opts?: { fail?: boolean }) {
  const bus = new AppBus(new SilentLogger(), new NoopMetrics());
  const data = opts?.fail ? new FailingLocalData() : new InMemoryLocalData();
  const store = new TodoItemStore(bus, data);
  store.init('list-1', 'item-1', 'Buy milk', false);
  return { bus, data, store };
}

describe('TodoItemStore', () => {
  it('toggleDone flips the flag and persists the plain shape', async () => {
    const { store, data } = makeStore();
    await store.toggleDone();
    expect(store.done).toBe(true);
    expect(await data.get('items', 'item-1')).toEqual({
      id: 'item-1',
      listId: 'list-1',
      label: 'Buy milk',
      done: true,
    });
  });

  it('toggleDone rolls back when persistence throws ServerError', async () => {
    const { store } = makeStore({ fail: true });
    await store.toggleDone();
    expect(store.done).toBe(false);
  });

  it('commitEdit renames + emits TODO_PERSISTED; empty input is a no-op', async () => {
    const { store, bus, data } = makeStore();
    const events: Array<{ action: string; label: string }> = [];
    bus.subscribe('TODO_PERSISTED', (d) => {
      events.push({ action: d.action, label: d.label });
    });

    store.beginEdit();
    await store.commitEdit('   ');
    expect(store.label).toBe('Buy milk');
    expect(events).toEqual([]);

    store.beginEdit();
    await store.commitEdit('Buy bread');
    expect(store.label).toBe('Buy bread');
    expect(events).toEqual([{ action: 'updated', label: 'Buy bread' }]);
    expect(await data.get('items', 'item-1')).toMatchObject({ label: 'Buy bread' });
  });
});
