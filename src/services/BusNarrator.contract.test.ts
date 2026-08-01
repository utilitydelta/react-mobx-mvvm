// Blind contract tests for @/services/BusNarrator — written before the implementation, updated
// for the phase-2 triage (session/triage-phase2.md findings 1, 2): the narrator subscribes to
// every AppBus event at construction and traces `bus.<EVENT>` with the published data. It adds
// a `bus.zero_handlers` marker (INVARIANTS rule 20's silent drop, made visible) ONLY for events
// BUS_SUBSCRIBER_POLICY classifies as 'required' — a designed-quiet ('quiet-ok') event never
// alarms. Composition contract: the narrator is constructed BEFORE other subscribers, so
// narration precedes handler execution.
import { describe, expect, it } from 'vitest';
import { type EventSubscription } from '@/infrastructure/EventBus';
import { AppBus, BUS_SUBSCRIBER_POLICY, type AppBusEvents } from '@/services/AppBus';
import { SilentLogger } from '@/services/Logger';
import { NoopMetrics } from '@/services/Metrics';
import { RecordingTraceSink, Trace } from '@/services/Trace';
import { BusNarrator, TOKEN_BusNarrator } from '@/services/BusNarrator';

const keyPayload: AppBusEvents['KEY_DOWN'] = {
  key: 'n',
  ctrl: false,
  meta: false,
  shift: false,
  alt: false,
  preventDefault: () => {},
};

const todoPayload: AppBusEvents['TODO_PERSISTED'] = {
  listId: 'l1',
  itemId: 'i1',
  action: 'created',
  label: 'milk',
};

// Keyed by event and exhaustiveness-checked: a sixth bus event fails typecheck here until this
// table covers it, so runtime coverage of the narrator's map can never silently shrink.
const publishes = {
  TOAST_REQUESTED: {
    fields: { kind: 'info', message: 'saved' },
    publish: (b: AppBus) => b.toast('info', 'saved'),
  },
  THEME_CHANGED: {
    fields: { theme: 'dark' },
    publish: (b: AppBus) => b.themeChanged('dark'),
  },
  URL_CHANGED: {
    fields: { path: '/lists/1' },
    publish: (b: AppBus) => b.urlChanged('/lists/1'),
  },
  KEY_DOWN: {
    fields: keyPayload,
    publish: (b: AppBus) => b.keyDown(keyPayload),
  },
  TODO_PERSISTED: {
    fields: todoPayload,
    publish: (b: AppBus) => b.todoPersisted(todoPayload),
  },
} satisfies Record<
  keyof AppBusEvents,
  { fields: Record<string, unknown>; publish: (b: AppBus) => void | Promise<void> }
>;

const cases = Object.entries(publishes);
const requiredCases = cases.filter(
  ([event]) => BUS_SUBSCRIBER_POLICY[event as keyof AppBusEvents] === 'required',
);
const quietOkCases = cases.filter(
  ([event]) => BUS_SUBSCRIBER_POLICY[event as keyof AppBusEvents] === 'quiet-ok',
);

// Mirrors the composition contract: narrator first, real subscribers after.
function setup() {
  const bus = new AppBus(new SilentLogger(), new NoopMetrics());
  const sink = new RecordingTraceSink(new SilentLogger());
  const narrator = new BusNarrator(bus, new Trace(sink));
  return { bus, sink, narrator };
}

describe('BusNarrator event coverage', () => {
  it.each(cases)(
    'subscribes to %s at construction (runtime proof of the exhaustive map)',
    (event) => {
      const { bus } = setup();
      expect(bus.handlerCount(event as keyof AppBusEvents)).toBe(1);
    },
  );

  it.each(cases)(
    'narrates %s with the exact published payload as fields',
    async (event, { fields, publish }) => {
      const { bus, sink } = setup();
      await publish(bus);
      expect(sink.names()[0]).toBe(`bus.${event}`);
      expect(sink.timeline[0].fields).toEqual(fields);
    },
  );
});

describe('BusNarrator zero-handler visibility', () => {
  it.each(requiredCases)(
    'narrator-only publish of required event %s traces bus.zero_handlers after the narration',
    async (event, { publish }) => {
      const { bus, sink } = setup();
      await publish(bus);
      expect(sink.names()).toEqual([`bus.${event}`, 'bus.zero_handlers']);
      expect(sink.timeline[1].fields).toEqual({ event });
    },
  );

  it.each(quietOkCases)(
    'narrator-only publish of quiet-ok event %s is narrated but never raises zero_handlers',
    async (event, { publish }) => {
      const { bus, sink } = setup();
      await publish(bus);
      expect(sink.names()).toEqual([`bus.${event}`]);
    },
  );

  it.each(cases)(
    'no bus.zero_handlers for %s when a real subscriber exists',
    async (event, { publish }) => {
      const { bus, sink } = setup();
      bus.subscribe(event as keyof AppBusEvents, () => {});
      await publish(bus);
      expect(sink.names()).toEqual([`bus.${event}`]);
    },
  );

  it('zero_handlers reappears once the real subscriber unsubscribes', () => {
    const { bus, sink } = setup();
    const sub = bus.subscribe('TOAST_REQUESTED', () => {});
    bus.toast('info', 'first');
    sub.unsubscribe();
    bus.toast('info', 'second');
    expect(sink.names()).toEqual([
      'bus.TOAST_REQUESTED',
      'bus.TOAST_REQUESTED',
      'bus.zero_handlers',
    ]);
  });

  it('a self-unsubscribing sole real subscriber does not produce a false zero_handlers', () => {
    const { bus, sink } = setup();
    // A once-style handler: narration runs first (narrator subscribed earlier), so handlerCount
    // is read before this handler removes itself.
    const sub: EventSubscription = bus.subscribe('URL_CHANGED', () => {
      sub.unsubscribe();
    });
    bus.urlChanged('/once');
    expect(sink.names()).toEqual(['bus.URL_CHANGED']);

    // The NEXT publish is a genuine drop and must still alarm.
    bus.urlChanged('/dropped');
    expect(sink.names()).toEqual(['bus.URL_CHANGED', 'bus.URL_CHANGED', 'bus.zero_handlers']);
  });
});

describe('BusNarrator timeline causality', () => {
  it('a synchronous re-publish from inside a handler reads cause-before-effect on the timeline', () => {
    const { bus, sink } = setup();
    // Effect published from inside the cause's handler. THEME_CHANGED is quiet-ok, so the
    // timeline stays free of zero_handlers noise and pins pure ordering.
    bus.subscribe('TOAST_REQUESTED', () => bus.themeChanged('dark'));
    bus.toast('info', 'cause');
    expect(sink.names()).toEqual(['bus.TOAST_REQUESTED', 'bus.THEME_CHANGED']);
  });
});

describe('BusNarrator non-interference', () => {
  it('other subscribers still receive the exact published object', async () => {
    const { bus } = setup();
    const received: unknown[] = [];
    bus.subscribe('TODO_PERSISTED', (d) => {
      received.push(d);
    });
    const payload: AppBusEvents['TODO_PERSISTED'] = { ...todoPayload };
    await bus.todoPersisted(payload);
    expect(received).toHaveLength(1);
    expect(received[0]).toBe(payload); // same reference, not a narrator-made copy
  });

  it('does not mutate the published data', async () => {
    const { bus } = setup();
    const payload: AppBusEvents['TODO_PERSISTED'] = { ...todoPayload };
    const before = JSON.stringify(payload);
    await bus.todoPersisted(payload);
    expect(JSON.stringify(payload)).toBe(before);
  });

  it('only observes: KEY_DOWN preventDefault is never invoked by the narrator', () => {
    const { bus } = setup();
    let called = 0;
    bus.keyDown({ ...keyPayload, preventDefault: () => called++ });
    expect(called).toBe(0);
  });

  it('an unserializable payload never rejects the publish; the timeline degrades to a marker', async () => {
    const { bus, sink } = setup();
    const cyclic: Record<string, unknown> = { ...todoPayload };
    cyclic.self = cyclic;
    // Telemetry must not break the app it observes: a formatting throw inside publishAndWait
    // would reject the persist and roll back app state (rule 17 via the back door).
    await expect(
      bus.todoPersisted(cyclic as unknown as AppBusEvents['TODO_PERSISTED']),
    ).resolves.toBeUndefined();
    expect(sink.names()[0]).toBe('bus.TODO_PERSISTED'); // still on the timeline
    expect(sink.dump()).toContain('[unserializable fields]');
  });
});

describe('module surface', () => {
  it('TOKEN_BusNarrator is a branded token named BusNarrator', () => {
    expect(typeof TOKEN_BusNarrator).toBe('symbol');
    expect((TOKEN_BusNarrator as symbol).description).toBe('BusNarrator');
  });

  it('BUS_SUBSCRIBER_POLICY classifies every event; THEME_CHANGED is the designed-quiet one', () => {
    expect(BUS_SUBSCRIBER_POLICY).toEqual({
      TOAST_REQUESTED: 'required',
      THEME_CHANGED: 'quiet-ok',
      URL_CHANGED: 'required',
      KEY_DOWN: 'required',
      TODO_PERSISTED: 'required',
    });
  });

  it('constructs against a real AppBus and is a BusNarrator instance', () => {
    const { narrator } = setup();
    expect(narrator).toBeInstanceOf(BusNarrator);
  });
});
