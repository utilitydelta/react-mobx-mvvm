import { describe, expect, it } from 'vitest';
import { OrderedEventBus } from './OrderedEventBus';

type TestEvents = {
  A: { n: number };
  B: { n: number };
};

describe('OrderedEventBus', () => {
  it("processes events globally FIFO: A's handlers complete before B's start", async () => {
    const bus = new OrderedEventBus<TestEvents>();
    const calls: string[] = [];
    bus.subscribe('A', async (d) => {
      await new Promise((r) => setTimeout(r, 20));
      calls.push(`A:${d.n}`);
    });
    bus.subscribe('B', (d) => {
      // Synchronous; if A's handler weren't fully awaited, this would land first.
      calls.push(`B:${d.n}`);
    });

    await Promise.all([bus.publishAndWait('A', { n: 1 }), bus.publishAndWait('B', { n: 2 })]);

    expect(calls).toEqual(['A:1', 'B:2']);
  });

  it('publishAndWait resolves only after this specific event has been processed', async () => {
    const bus = new OrderedEventBus<TestEvents>();
    let done = false;
    bus.subscribe('A', async () => {
      await new Promise((r) => setTimeout(r, 10));
      done = true;
    });

    const p = bus.publishAndWait('A', { n: 1 });
    expect(done).toBe(false);
    await p;
    expect(done).toBe(true);
  });

  it('a failed handler rejects its own publish but does not block subsequent events', async () => {
    const bus = new OrderedEventBus<TestEvents>();
    const calls: string[] = [];
    bus.subscribe('A', () => {
      throw new Error('A failed');
    });
    bus.subscribe('B', () => {
      calls.push('B ran');
    });

    const aPromise = bus.publishAndWait('A', { n: 1 });
    const bPromise = bus.publishAndWait('B', { n: 2 });

    await expect(aPromise).rejects.toThrow('A failed');
    await bPromise;
    expect(calls).toEqual(['B ran']);
  });

  it('warns once when queue depth exceeds the threshold', async () => {
    const warns: unknown[] = [];
    const logger = {
      error: () => {},
      warn: (...args: unknown[]) => warns.push(args),
    };
    const bus = new OrderedEventBus<TestEvents>(logger, { warnQueueSize: 3 });
    bus.subscribe('A', async () => {
      await new Promise((r) => setTimeout(r, 50));
    });

    for (let n = 1; n <= 5; n++) bus.publish('A', { n });

    expect(warns.length).toBe(1);
    await new Promise((r) => setTimeout(r, 300)); // drain so the test doesn't leak timers
  });

  it('handlerCount reflects subscriptions and unsubscriptions', () => {
    const bus = new OrderedEventBus<TestEvents>();
    expect(bus.handlerCount('A')).toBe(0);

    const sub = bus.subscribe('A', () => {});
    bus.subscribe('A', () => {});
    expect(bus.handlerCount('A')).toBe(2);
    expect(bus.handlerCount('B')).toBe(0);

    sub.unsubscribe();
    expect(bus.handlerCount('A')).toBe(1);
  });
});
