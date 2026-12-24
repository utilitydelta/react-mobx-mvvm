import { NoopMetrics } from '@/services/Metrics';
import { describe, expect, it } from 'vitest';
import { TodoListStore } from './TodoListStore';
import { TodoItemStore } from './TodoItemStore';
import { AppBus } from '@/services/AppBus';
import { SilentLogger } from '@/services/Logger';
import {
  FailingLocalData,
  GatedLocalData,
  type ILocalData,
  InMemoryLocalData,
} from '@/services/LocalData';
import { SequentialIdGen } from '@/services/IdGen';
import { ServerError, ValidationError } from '@/domain/errors';

function arrange(opts?: { data?: ILocalData }) {
  const bus = new AppBus(new SilentLogger(), new NoopMetrics());
  const data = opts?.data ?? new InMemoryLocalData();
  const idGen = new SequentialIdGen();
  const makeItem = () => new TodoItemStore(bus, data);
  const list = new TodoListStore(bus, data, idGen, makeItem);
  list.init('list-1', 'Groceries');
  return { bus, data, list };
}

describe('TodoListStore', () => {
  it('addItem creates the item, persists it, and emits TODO_PERSISTED', async () => {
    const { list, data, bus } = arrange();
    const persisted: Array<{ action: string; label: string }> = [];
    bus.subscribe('TODO_PERSISTED', (d) => {
      persisted.push({ action: d.action, label: d.label });
    });

    await list.addItem('Milk');

    expect(list.items[0]!.label).toBe('Milk');
    expect(persisted).toEqual([{ action: 'created', label: 'Milk' }]);
    expect(await data.all<{ label: string }>('items')).toEqual([
      expect.objectContaining({ label: 'Milk' }),
    ]);
  });

  it('addItem rolls back when persistence throws ServerError', async () => {
    const { list } = arrange({ data: new FailingLocalData() });
    await list.addItem('Milk');
    expect(list.items.length).toBe(0);
  });

  it('addItem throws ValidationError for labels over 80 chars (carries field + message)', async () => {
    const { list } = arrange();
    try {
      await list.addItem('x'.repeat(81));
      expect.fail('should have thrown');
    } catch (e) {
      expect(e).toBeInstanceOf(ValidationError);
      expect((e as ValidationError).field).toBe('label');
      expect((e as ValidationError).message).toMatch(/Too long/);
    }
    expect(list.items.length).toBe(0);
  });

  it('removeItem deletes from memory and from persistence', async () => {
    const { list, data } = arrange();
    await list.addItem('Milk');
    const id = list.items[0]!.id;
    await list.removeItem(id);
    expect(list.items.length).toBe(0);
    expect(await data.get('items', id)).toBeUndefined();
  });

  it('hydrate rebuilds items from plain data', () => {
    const { list } = arrange();
    list.hydrate({ id: 'list-2', name: 'Reading' }, [
      { id: 'i1', listId: 'list-2', label: 'Book A', done: false },
      { id: 'i2', listId: 'list-2', label: 'Book B', done: true },
    ]);
    expect(list.name).toBe('Reading');
    expect(list.items.length).toBe(2);
    expect(list.remaining).toBe(1);
  });

  it('submitDraft adds the draft and clears it', async () => {
    const { list } = arrange();
    list.setDraft('Eggs');
    await list.submitDraft();
    expect(list.items.map((i) => i.label)).toEqual(['Eggs']);
    expect(list.draft).toBe('');
    expect(list.fieldError).toBeUndefined();
  });

  it('submitDraft twice adds one item, and keeps text typed while it saves', async () => {
    const data = new GatedLocalData();
    const { list } = arrange({ data });
    list.setDraft('Milk');
    const first = list.submitDraft();
    const second = list.submitDraft();
    list.setDraft('Eggs');
    while (data.pending > 0) await data.release();
    await Promise.all([first, second]);
    expect(list.items.map((i) => i.label)).toEqual(['Milk']);
    expect(list.draft).toBe('Eggs');
  });

  it('submitDraft gives the text back when the save fails, unless something newer was typed', async () => {
    const data = new GatedLocalData();
    const { list } = arrange({ data });
    list.setDraft('Milk');
    const first = list.submitDraft();
    await data.release(true);
    await first;
    expect(list.draft).toBe('Milk');

    const second = list.submitDraft();
    list.setDraft('Eggs');
    await data.release(true);
    await second;
    expect(list.draft).toBe('Eggs');
  });

  it('takes no items until its own create confirms, and keeps the draft', async () => {
    const data = new GatedLocalData();
    const { list } = arrange({ data });
    const creating = list.persist();
    list.setDraft('Milk');
    await list.submitDraft();
    await list.addItem('Eggs');
    expect(data.pending).toBe(1); // only the list's own put
    expect(list.draft).toBe('Milk');

    await data.release();
    await creating;
    const adding = list.submitDraft();
    await data.release();
    await adding;
    expect(list.items.map((i) => i.label)).toEqual(['Milk']);
  });

  it('submitDraft turns a ValidationError into fieldError and keeps the draft', async () => {
    const { list } = arrange();
    list.setDraft('x'.repeat(81));
    await list.submitDraft();
    expect(list.fieldError).toMatch(/Too long/);
    expect(list.draft).toBe('x'.repeat(81));
    expect(list.items.length).toBe(0);

    list.setDraft('short');
    expect(list.fieldError).toBeUndefined();
  });

  it('a failed remove restores only the removed item, not one a failed add rolled out meanwhile', async () => {
    const data = new GatedLocalData();
    const { list } = arrange({ data });

    const addA = list.addItem('A');
    await data.release(); // A's put succeeds
    await addA;

    const addB = list.addItem('B'); // B's put queued, B pending
    const removeA = list.removeItem(list.items[0]!.id); // A's delete queued behind it
    await data.release(true); // B's put fails: B rolls out
    await addB;
    await data.release(true); // A's delete fails: A comes back
    await removeA;

    expect(list.items.map((i) => i.label)).toEqual(['A']);
  });

  it('removeItem removes the chosen item and leaves the others', async () => {
    const { list, data } = arrange();
    await list.addItem('Milk');
    await list.addItem('Eggs');
    await list.addItem('Tea');
    const eggs = list.items[1]!.id;

    await list.removeItem(eggs);

    expect(list.items.map((i) => i.label)).toEqual(['Milk', 'Tea']);
    expect(await data.get('items', eggs)).toBeUndefined();
    expect((await data.all('items')).length).toBe(2);
  });

  it('removeItem failing with ServerError puts the item back at its position and toasts', async () => {
    const { list, data, bus } = arrange();
    await list.addItem('Milk');
    await list.addItem('Eggs');
    await list.addItem('Tea');
    const toasts: string[] = [];
    bus.subscribe('TOAST_REQUESTED', (t) => {
      toasts.push(`${t.kind}: ${t.message}`);
    });
    data.delete = () => Promise.reject(new ServerError('locked'));

    await list.removeItem(list.items[1]!.id);

    expect(list.items.map((i) => i.label)).toEqual(['Milk', 'Eggs', 'Tea']);
    expect(toasts).toEqual(['error: Could not delete: locked']);
  });

  it('a new item is saving until its create confirms, and cannot be removed meanwhile', async () => {
    const data = new GatedLocalData();
    const { list } = arrange({ data });
    const adding = list.addItem('Milk');
    const item = list.items[0]!;
    expect(item.saving).toBe(true);

    await list.removeItem(item.id); // refused
    expect(list.items.length).toBe(1);
    expect(data.pending).toBe(1);

    await data.release(); // the put
    await adding;
    expect(data.pending).toBe(0);
    expect(item.saving).toBe(false);
  });

  it('addItem toasts once the item is saved', async () => {
    const { list, bus } = arrange();
    const toasts: string[] = [];
    bus.subscribe('TOAST_REQUESTED', (t) => {
      toasts.push(`${t.kind}: ${t.message}`);
    });
    await list.addItem('Milk');
    expect(toasts).toEqual(['success: Added']);
  });

  it('remaining counts only the items not done', () => {
    const { list } = arrange();
    list.hydrate({ id: 'l', name: 'L' }, [
      { id: 'a', listId: 'l', label: 'A', done: true },
      { id: 'b', listId: 'l', label: 'B', done: true },
      { id: 'c', listId: 'l', label: 'C', done: false },
    ]);
    expect(list.remaining).toBe(1);
  });

  it('addItem trims, ignores blank labels, and accepts exactly 80 characters', async () => {
    const { list } = arrange();
    await list.addItem('   ');
    expect(list.items.length).toBe(0);
    await list.addItem('  Milk  ');
    await list.addItem('x'.repeat(80));
    expect(list.items.map((i) => i.label)).toEqual(['Milk', 'x'.repeat(80)]);
  });

  it('a failed add rolls out only the new item and toasts', async () => {
    const { list, data, bus } = arrange();
    await list.addItem('Milk');
    const toasts: string[] = [];
    bus.subscribe('TOAST_REQUESTED', (t) => {
      toasts.push(`${t.kind}: ${t.message}`);
    });
    data.put = () => Promise.reject(new ServerError('disk full'));

    await list.addItem('Eggs');

    expect(list.items.map((i) => i.label)).toEqual(['Milk']);
    expect(toasts).toEqual(['error: Could not add: disk full']);
  });

  // INVARIANTS rule 17: match the expected failure, handle it, re-throw the rest. Mutation testing
  // showed every one of these catch blocks still passed with the instanceof check replaced by true.
  describe('re-throws failures it does not handle, after rolling back', () => {
    const bug = () => Promise.reject(new TypeError('bug'));

    it('addItem', async () => {
      const { list, data } = arrange();
      data.put = bug;
      await expect(list.addItem('Milk')).rejects.toBeInstanceOf(TypeError);
      expect(list.items.length).toBe(0);
    });

    it('submitDraft', async () => {
      const { list, data } = arrange();
      data.put = bug;
      list.setDraft('Milk');
      await expect(list.submitDraft()).rejects.toBeInstanceOf(TypeError);
      expect(list.fieldError).toBeUndefined();
    });

    it('removeItem', async () => {
      const { list, data } = arrange();
      await list.addItem('Milk');
      data.delete = bug;
      await expect(list.removeItem(list.items[0]!.id)).rejects.toBeInstanceOf(TypeError);
      expect(list.items.length).toBe(1);
    });

    it('TodoItemStore.commitEdit', async () => {
      const { list, data } = arrange();
      await list.addItem('Milk');
      const item = list.items[0]!;
      data.put = bug;
      item.beginEdit();
      item.setDraft('Eggs');
      await expect(item.commitEdit()).rejects.toBeInstanceOf(TypeError);
      expect(item.label).toBe('Milk');
    });
  });

  // A subscriber bug is an unexpected failure: it rejects the action, but the write already landed,
  // so the UI must keep showing what storage has.
  it('a throwing TODO_PERSISTED subscriber rejects the action without undoing the saved write', async () => {
    const { list, data, bus } = arrange();
    bus.subscribe('TODO_PERSISTED', () => {
      throw new TypeError('audit bug');
    });

    await expect(list.addItem('Milk')).rejects.toBeInstanceOf(TypeError);
    expect(list.items.map((i) => i.label)).toEqual(['Milk']);
    expect(list.items[0]!.saving).toBe(false);
    expect((await data.all('items')).length).toBe(1);

    const item = list.items[0]!;
    await expect(item.toggleDone()).rejects.toBeInstanceOf(TypeError);
    expect(item.done).toBe(true);
    expect(await data.get('items', item.id)).toMatchObject({ done: true });

    await expect(list.removeItem(item.id)).rejects.toBeInstanceOf(TypeError);
    expect(list.items).toEqual([]);
    expect(await data.all('items')).toEqual([]);
  });
});
