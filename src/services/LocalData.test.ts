import { describe, expect, it } from 'vitest';
import { InMemoryLocalData } from './LocalData';

describe('InMemoryLocalData', () => {
  it('round-trips put / get / all / delete', async () => {
    const d = new InMemoryLocalData();
    expect(await d.get('lists', 'missing')).toBeUndefined();

    await d.put('lists', 'a', { id: 'a', name: 'Groceries' });
    await d.put('lists', 'b', { id: 'b', name: 'Reading' });
    expect(await d.get('lists', 'a')).toEqual({ id: 'a', name: 'Groceries' });
    expect((await d.all<{ name: string }>('lists')).map((l) => l.name).sort()).toEqual([
      'Groceries',
      'Reading',
    ]);

    await d.delete('lists', 'a');
    expect(await d.get('lists', 'a')).toBeUndefined();
  });

  it('isolates object stores from each other', async () => {
    const d = new InMemoryLocalData();
    await d.put('lists', 'k', { from: 'lists' });
    await d.put('items', 'k', { from: 'items' });
    expect(await d.get('lists', 'k')).toEqual({ from: 'lists' });
    expect(await d.get('items', 'k')).toEqual({ from: 'items' });
  });
});
