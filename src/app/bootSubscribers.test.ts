import { NoopMetrics } from '@/services/Metrics';
import { describe, expect, it } from 'vitest';
import { AppBus } from '@/services/AppBus';
import { SilentLogger } from '@/services/Logger';
import { InvariantError } from '@/domain/errors';
import { assertBootSubscribers, BOOT_REQUIRED_SUBSCRIBERS } from './bootSubscribers';

const wireAll = (bus: AppBus): void => {
  for (const event of BOOT_REQUIRED_SUBSCRIBERS) bus.subscribe(event, () => {});
};

describe('assertBootSubscribers', () => {
  it('throws when a required subscriber is missing', () => {
    const bus = new AppBus(new SilentLogger(), new NoopMetrics());
    // wire every required event except the first
    for (const event of BOOT_REQUIRED_SUBSCRIBERS.slice(1)) bus.subscribe(event, () => {});

    expect(() => assertBootSubscribers(bus)).toThrow(InvariantError);
  });

  it('names every missing event in the error message', () => {
    const bus = new AppBus(new SilentLogger(), new NoopMetrics());
    // wire nothing: all required events are missing

    expect(() => assertBootSubscribers(bus)).toThrow(BOOT_REQUIRED_SUBSCRIBERS.join(', '));
  });

  it('passes once every required event has a handler', () => {
    const bus = new AppBus(new SilentLogger(), new NoopMetrics());
    wireAll(bus);

    expect(() => assertBootSubscribers(bus)).not.toThrow();
  });

  it('narratorHandlers=1 keeps a narrator-only bus loud instead of masking a missing store', () => {
    const bus = new AppBus(new SilentLogger(), new NoopMetrics());
    // One handler per event, standing in for the BusNarrator: without the offset this would
    // pass and hide that no store ever subscribed.
    wireAll(bus);
    expect(() => assertBootSubscribers(bus, BOOT_REQUIRED_SUBSCRIBERS, 1)).toThrow(InvariantError);

    wireAll(bus); // a real subscriber on top of the narrator clears the bar
    expect(() => assertBootSubscribers(bus, BOOT_REQUIRED_SUBSCRIBERS, 1)).not.toThrow();
  });

  it('checks the caller-supplied event list, not just the default', () => {
    const bus = new AppBus(new SilentLogger(), new NoopMetrics());
    bus.subscribe('THEME_CHANGED', () => {});

    expect(() => assertBootSubscribers(bus, ['THEME_CHANGED'])).not.toThrow();
    expect(() => assertBootSubscribers(bus, ['TOAST_REQUESTED'])).toThrow(InvariantError);
  });
});
