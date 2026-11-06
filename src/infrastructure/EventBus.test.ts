import { describe, expect, it, vi } from 'vitest';
import { EventBus } from './EventBus';

type TestEvents = {
  PING: { n: number };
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

  it('handlerCount reflects subscriptions and unsubscriptions', () => {
    const bus = new EventBus<TestEvents>();
    expect(bus.handlerCount('PING')).toBe(0);

    const a = bus.subscribe('PING', () => {});
    const b = bus.subscribe('PING', () => {});
    expect(bus.handlerCount('PING')).toBe(2);

    a.unsubscribe();
    expect(bus.handlerCount('PING')).toBe(1);
    b.unsubscribe();
    expect(bus.handlerCount('PING')).toBe(0);
  });
});
