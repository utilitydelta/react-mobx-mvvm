import { describe, expect, it, vi } from 'vitest';
import { AppBus } from './AppBus';
import { SilentLogger } from './Logger';
import { NoopMetrics } from './Metrics';

describe('AppBus', () => {
  it('routes fire-and-forget toasts to subscribers', () => {
    const bus = new AppBus(new SilentLogger(), new NoopMetrics());
    const handler = vi.fn();
    bus.subscribe('TOAST_REQUESTED', handler);

    bus.toast('success', 'hello');

    expect(handler).toHaveBeenCalledWith({ kind: 'success', message: 'hello' });
  });

  it('awaits TODO_PERSISTED handlers before resolving', async () => {
    const bus = new AppBus(new SilentLogger(), new NoopMetrics());
    let observed = false;
    bus.subscribe('TODO_PERSISTED', async () => {
      await new Promise((r) => setTimeout(r, 5));
      observed = true;
    });

    await bus.todoPersisted({
      listId: 'l1',
      itemId: 'i1',
      action: 'created',
      label: 'milk',
    });

    expect(observed).toBe(true);
  });
});
