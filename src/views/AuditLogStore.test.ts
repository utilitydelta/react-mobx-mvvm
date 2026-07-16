import { NoopMetrics } from '@/services/Metrics';
import { describe, expect, it } from 'vitest';
import { AuditLogStore } from './AuditLogStore';
import { AppBus } from '@/services/AppBus';
import { SilentLogger } from '@/services/Logger';
import { FakeClock } from '@/services/Clock';

describe('AuditLogStore', () => {
  it('records an awaited TODO_PERSISTED before the publisher resolves', async () => {
    const bus = new AppBus(new SilentLogger(), new NoopMetrics());
    const store = new AuditLogStore(bus, new FakeClock(1234));

    await bus.todoPersisted({ listId: 'l', itemId: 'i', action: 'created', label: 'milk' });

    expect(store.entries).toEqual([{ at: 1234, message: 'created "milk"' }]);
  });

  it('clear empties entries; toggleExpanded flips', async () => {
    const bus = new AppBus(new SilentLogger(), new NoopMetrics());
    const store = new AuditLogStore(bus, new FakeClock(1234));
    await bus.todoPersisted({ listId: 'l', itemId: 'i', action: 'created', label: 'x' });
    expect(store.entries.length).toBe(1);

    store.clear();
    expect(store.entries.length).toBe(0);

    const before = store.expanded;
    store.toggleExpanded();
    expect(store.expanded).toBe(!before);
  });
});
