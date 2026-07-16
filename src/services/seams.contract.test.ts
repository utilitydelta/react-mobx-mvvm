// Blind contract tests for the metrics seams — AppBus and the real LocalData gain an
// IMetrics constructor parameter. Written BEFORE the instrumentation exists.
// fake-indexeddb stubs the platform API so the REAL LocalData wrapper can run (same
// pattern as src/app/di.test.ts). The in-memory/failing fakes stay uninstrumented.
import 'fake-indexeddb/auto';

import { beforeEach, describe, expect, it } from 'vitest';
import { AppBus, type AppBusEvents, type IAppBus } from './AppBus';
import { FakeClock } from './Clock';
import { LocalData } from './LocalData';
import { SilentLogger } from './Logger';
import { APP_METRICS, MetricsRegistry } from '@/services/Metrics';

const noKey = {
  key: 'd',
  ctrl: false,
  meta: false,
  shift: false,
  alt: false,
  preventDefault: () => {},
};

describe('AppBus metrics seam', () => {
  let metrics: MetricsRegistry;
  let bus: AppBus;

  beforeEach(() => {
    metrics = new MetricsRegistry(APP_METRICS);
    bus = new AppBus(new SilentLogger(), metrics);
  });

  // Keyed by event and exhaustiveness-checked: a sixth bus event fails typecheck here until
  // it gets an invoker, so it can never ship uncounted with all tests green.
  const publishes = {
    TOAST_REQUESTED: (b: IAppBus) => b.toast('info', 'm'),
    THEME_CHANGED: (b: IAppBus) => b.themeChanged('dark'),
    URL_CHANGED: (b: IAppBus) => b.urlChanged('/x'),
    KEY_DOWN: (b: IAppBus) => b.keyDown(noKey),
    TODO_PERSISTED: (b: IAppBus) =>
      b.todoPersisted({ listId: 'l1', itemId: 'i1', action: 'created', label: 'milk' }),
  } satisfies Record<keyof AppBusEvents, (bus: IAppBus) => void | Promise<void>>;

  it.each(Object.entries(publishes))(
    'publishing %s increments app_bus_published_total{event} by 1 per call',
    async (event, publish) => {
      await publish(bus);
      await publish(bus);
      expect(metrics.counterValue('app_bus_published_total', { event })).toBe(2);
    },
  );

  it('publishing one event does not count against other event series', () => {
    bus.toast('info', 'm');
    expect(metrics.counterValue('app_bus_published_total', { event: 'THEME_CHANGED' })).toBe(0);
  });

  it('subscribe() does not count', () => {
    bus.subscribe('TOAST_REQUESTED', () => {});
    expect(metrics.counterValue('app_bus_published_total', { event: 'TOAST_REQUESTED' })).toBe(0);
  });
});

describe('LocalData metrics seam (real IndexedDB wrapper)', () => {
  let metrics: MetricsRegistry;
  let data: LocalData;

  beforeEach(() => {
    metrics = new MetricsRegistry(APP_METRICS);
    data = new LocalData(new FakeClock(), new SilentLogger(), metrics);
  });

  const ops: Array<[string, (d: LocalData) => Promise<unknown>]> = [
    ['get', (d) => d.get('lists', 'k')],
    ['put', (d) => d.put('lists', 'k', { v: 1 })],
    ['delete', (d) => d.delete('lists', 'k')],
    ['all', (d) => d.all('lists')],
  ];

  it.each(ops)(
    '%s counts local_data_ops_total{op,store} and observes exactly one duration of one clock tick per call',
    async (op, run) => {
      // FakeClock is t++ per now() and the timing wrapper reads it twice per op, so each
      // observation is exactly 1. Pinning sum catches 0/negative/wrong-unit durations.
      await run(data);
      const labels = { op, store: 'lists' };
      expect(metrics.counterValue('local_data_ops_total', labels)).toBe(1);
      expect(metrics.histogramStats('local_data_op_duration_ms', labels)).toEqual({
        count: 1,
        sum: 1,
      });

      await run(data);
      expect(metrics.counterValue('local_data_ops_total', labels)).toBe(2);
      expect(metrics.histogramStats('local_data_op_duration_ms', labels)).toEqual({
        count: 2,
        sum: 2,
      });
    },
  );

  it('different stores are independent series', async () => {
    await data.put('lists', 'k', { v: 1 });
    await data.put('items', 'k', { v: 2 });
    expect(metrics.counterValue('local_data_ops_total', { op: 'put', store: 'lists' })).toBe(1);
    expect(metrics.counterValue('local_data_ops_total', { op: 'put', store: 'items' })).toBe(1);
    expect(
      metrics.histogramStats('local_data_op_duration_ms', { op: 'put', store: 'items' }),
    ).toEqual({ count: 1, sum: 1 });
  });

  it('a failing op still counted the attempt (count on entry)', async () => {
    // 'nope' is not an object store in the DB, so the op rejects inside the IDB layer.
    // The ops counter must have been incremented before the failure.
    await expect(data.get('nope', 'k')).rejects.toThrow();
    expect(metrics.counterValue('local_data_ops_total', { op: 'get', store: 'nope' })).toBe(1);
  });
});
