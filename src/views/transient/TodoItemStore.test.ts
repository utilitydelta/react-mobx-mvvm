import { NoopMetrics } from '@/services/Metrics';
import { describe, expect, it } from 'vitest';
import { TodoItemStore } from './TodoItemStore';
import { AppBus } from '@/services/AppBus';
import { SilentLogger } from '@/services/Logger';
import { FailingLocalData, GatedLocalData, InMemoryLocalData } from '@/services/LocalData';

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
    store.setDraft('   ');
    await store.commitEdit();
    expect(store.label).toBe('Buy milk');
    expect(events).toEqual([]);

    store.beginEdit();
    expect(store.draft).toBe('Buy milk');
    store.setDraft('Buy bread');
    await store.commitEdit();
    expect(store.label).toBe('Buy bread');
    expect(events).toEqual([{ action: 'updated', label: 'Buy bread' }]);
    expect(await data.get('items', 'item-1')).toMatchObject({ label: 'Buy bread' });
  });

  it('cancelEdit discards the draft; a commit after it is a no-op', async () => {
    const { store, data } = makeStore();
    store.beginEdit();
    store.setDraft('Buy bread');
    store.cancelEdit();
    await store.commitEdit();
    expect(store.editing).toBe(false);
    expect(store.label).toBe('Buy milk');
    expect(store.draft).toBe('Buy milk');
    expect(await data.get('items', 'item-1')).toBeUndefined();
  });

  it('starts idle: not editing, not saving', () => {
    const { store } = makeStore();
    expect(store.editing).toBe(false);
    expect(store.saving).toBe(false);
    expect(store.listId).toBe('list-1');
  });

  it('is saving while a toggle is in flight, and refuses a second write meanwhile', async () => {
    const data = new GatedLocalData();
    const store = new TodoItemStore(new AppBus(new SilentLogger(), new NoopMetrics()), data);
    store.init('list-1', 'item-1', 'Buy milk', false);

    const first = store.toggleDone();
    expect(store.saving).toBe(true);
    await store.toggleDone(); // refused: one write in flight per item
    store.beginEdit(); // refused too
    expect(store.editing).toBe(false);
    expect(data.pending).toBe(1);

    await data.release();
    await first;
    expect(store.done).toBe(true);
    expect(store.saving).toBe(false);
  });

  it('refuses writes between createStarted and createSettled', async () => {
    const { store, data } = makeStore();
    store.createStarted();
    await store.toggleDone();
    store.beginEdit();
    expect(store.done).toBe(false);
    expect(store.editing).toBe(false);
    expect(await data.get('items', 'item-1')).toBeUndefined();

    store.createSettled();
    await store.toggleDone();
    expect(store.done).toBe(true);
  });

  it('commitEdit keeps the editor open while another write is in flight', async () => {
    const data = new GatedLocalData();
    const store = new TodoItemStore(new AppBus(new SilentLogger(), new NoopMetrics()), data);
    store.init('list-1', 'item-1', 'Buy milk', false);
    store.beginEdit();
    store.setDraft('Buy bread');
    const toggling = store.toggleDone();

    await store.commitEdit();
    expect(store.editing).toBe(true);
    expect(store.draft).toBe('Buy bread');
    expect(store.label).toBe('Buy milk');

    await data.release();
    await toggling;
  });

  it('commitEdit rolls back, toasts, and clears saving when persistence throws ServerError', async () => {
    const { store, bus } = makeStore({ fail: true });
    const toasts: string[] = [];
    bus.subscribe('TOAST_REQUESTED', (t) => {
      toasts.push(`${t.kind}: ${t.message}`);
    });

    store.beginEdit();
    store.setDraft('Buy bread');
    const committing = store.commitEdit();
    expect(store.saving).toBe(true);
    expect(store.editing).toBe(false);
    await committing;

    expect(store.label).toBe('Buy milk');
    expect(store.saving).toBe(false);
    expect(toasts).toEqual(['error: Could not save: FailingLocalData: put failed']);
  });

  it('toggleDone rolls back and re-throws a failure that is not a ServerError', async () => {
    const data = new InMemoryLocalData();
    data.put = () => Promise.reject(new TypeError('bug in storage'));
    const store = new TodoItemStore(new AppBus(new SilentLogger(), new NoopMetrics()), data);
    store.init('list-1', 'item-1', 'Buy milk', false);

    await expect(store.toggleDone()).rejects.toBeInstanceOf(TypeError);
    expect(store.done).toBe(false);
    expect(store.saving).toBe(false);
  });

  it('toggleDone toasts on ServerError', async () => {
    const { store, bus } = makeStore({ fail: true });
    const toasts: string[] = [];
    bus.subscribe('TOAST_REQUESTED', (t) => {
      toasts.push(t.kind);
    });
    await store.toggleDone();
    expect(toasts).toEqual(['error']);
    expect(store.saving).toBe(false);
  });
});
