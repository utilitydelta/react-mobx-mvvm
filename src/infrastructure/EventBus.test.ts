import { describe, expect, it, vi } from 'vitest';
import { EventBus } from './EventBus';

type TestEvents = {
  PING: { n: number };
  SEQ: { value: number };
};

describe('EventBus', () => {
  it('publish is fire-and-forget: handler errors are swallowed and logged', () => {
    const bus = new EventBus<TestEvents>();
    bus.subscribe('PING', () => {
      throw new Error('boom');
    });
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => bus.publish('PING', { n: 1 })).not.toThrow();
    expect(errSpy).toHaveBeenCalled();
    errSpy.mockRestore();
  });

  it('publishAndWait awaits handlers in parallel and propagates errors', async () => {
    const bus = new EventBus<TestEvents>();
    bus.subscribe('PING', async () => {
      throw new Error('awaited boom');
    });
    await expect(bus.publishAndWait('PING', { n: 1 })).rejects.toThrow('awaited boom');
  });

  it('publishSequentially runs handlers in order and stops on first throw', async () => {
    const bus = new EventBus<TestEvents>();
    const calls: string[] = [];
    bus.subscribe('SEQ', async () => {
      await new Promise((r) => setTimeout(r, 5));
      calls.push('first');
    });
    bus.subscribe('SEQ', () => {
      calls.push('second');
      throw new Error('stop');
    });
    bus.subscribe('SEQ', () => {
      calls.push('third');
    });

    await expect(bus.publishSequentially('SEQ', { value: 0 })).rejects.toThrow('stop');
    expect(calls).toEqual(['first', 'second']); // 'third' never runs
  });

  it('subscribe with AbortSignal auto-unsubscribes on abort', () => {
    const bus = new EventBus<TestEvents>();
    const ac = new AbortController();
    const handler = vi.fn();
    bus.subscribe('PING', handler, { signal: ac.signal });

    bus.publish('PING', { n: 1 });
    ac.abort();
    bus.publish('PING', { n: 2 });

    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('handlerCount reflects subscriptions and unsubscriptions', () => {
    const bus = new EventBus<TestEvents>();
    expect(bus.handlerCount('PING')).toBe(0);

    const a = bus.subscribe('PING', () => {});
    const b = bus.subscribe('PING', () => {});
    expect(bus.handlerCount('PING')).toBe(2);
    expect(bus.handlerCount('SEQ')).toBe(0);

    a.unsubscribe();
    expect(bus.handlerCount('PING')).toBe(1);
    b.unsubscribe();
    expect(bus.handlerCount('PING')).toBe(0);
  });

  it('once fires exactly once, and unsubscribes before invoking so re-entry is safe', () => {
    const bus = new EventBus<TestEvents>();
    const seen: number[] = [];
    bus.once('PING', () => {
      seen.push(1);
      bus.publish('PING', { n: 99 }); // would recurse if not unsubscribed first
    });

    bus.publish('PING', { n: 1 });
    bus.publish('PING', { n: 2 });

    expect(seen).toEqual([1]);
  });
});
