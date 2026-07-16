import { NoopMetrics } from '@/services/Metrics';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastStore } from './ToastStore';
import { AppBus } from '@/services/AppBus';
import { SilentLogger } from '@/services/Logger';
import { SequentialIdGen } from '@/services/IdGen';

describe('ToastStore', () => {
  let bus: AppBus;
  let store: ToastStore;

  beforeEach(() => {
    vi.useFakeTimers();
    bus = new AppBus(new SilentLogger(), new NoopMetrics());
    store = new ToastStore(bus, new SequentialIdGen('t'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('appends a toast on TOAST_REQUESTED', () => {
    bus.toast('success', 'saved');
    expect(store.toasts).toEqual([{ id: 't-1', kind: 'success', message: 'saved' }]);
  });

  it('auto-dismisses after 3500ms via the runInAction-wrapped setTimeout', () => {
    bus.toast('info', 'hello');
    expect(store.toasts.length).toBe(1);

    vi.advanceTimersByTime(3499);
    expect(store.toasts.length).toBe(1);

    vi.advanceTimersByTime(1);
    expect(store.toasts.length).toBe(0);
  });

  it('dismiss removes by id', () => {
    bus.toast('error', 'a');
    bus.toast('info', 'b');
    expect(store.toasts.length).toBe(2);

    store.dismiss('t-1');
    expect(store.toasts.map((t) => t.id)).toEqual(['t-2']);
  });
});
