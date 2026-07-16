import { NoopMetrics } from '@/services/Metrics';
import { describe, expect, it } from 'vitest';
import { TodoListStore } from './TodoListStore';
import { TodoItemStore } from './TodoItemStore';
import { AppBus } from '@/services/AppBus';
import { SilentLogger } from '@/services/Logger';
import { FailingLocalData, type ILocalData, InMemoryLocalData } from '@/services/LocalData';
import { SequentialIdGen } from '@/services/IdGen';
import { ValidationError } from '@/domain/errors';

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
});
