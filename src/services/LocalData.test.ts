import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { ServerError } from '@/domain/errors';
import { FakeClock } from './Clock';
import { InMemoryLocalData, LocalData } from './LocalData';
import { SilentLogger } from './Logger';
import { NoopMetrics } from './Metrics';

describe('LocalData', () => {
  const open = () =>
    new LocalData(new FakeClock(), new SilentLogger(), new NoopMetrics(), {
      dbName: 'local-data-test',
      version: 1,
      stores: ['lists'],
      latencyMs: 0,
    });

  it('putAll saves every entry', async () => {
    const d = open();
    await d.putAll('lists', [
      ['a', { id: 'a' }],
      ['b', { id: 'b' }],
    ]);
    expect(await d.all('lists')).toEqual([{ id: 'a' }, { id: 'b' }]);
  });

  it('an IndexedDB failure reaches the store as ServerError', async () => {
    await expect(open().put('no-such-store', 'k', 1)).rejects.toBeInstanceOf(ServerError);
  });
});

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
