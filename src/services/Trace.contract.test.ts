// Blind contract tests for @/services/Trace — written BEFORE the implementation exists.
// These are the oracle: they define the promised surface and must go green without edits.
// Also covers CaptureLogger, promoted from src/app/app.scenario.test.ts into @/services/Logger.
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { CaptureLogger, SilentLogger, type ILogger } from '@/services/Logger';
import {
  ConsoleTraceSink,
  RecordingTraceSink,
  RingBufferTraceSink,
  TOKEN_ITrace,
  Trace,
  type ITrace,
  type ITraceSink,
  type TraceEvent,
} from '@/services/Trace';

// Bare fake, independent of the shipped sinks, so Trace core semantics don't lean on them.
// The shared `log` records cross-sink write order.
class CollectingSink implements ITraceSink {
  readonly events: TraceEvent[] = [];
  constructor(
    private label: string,
    private log: string[] = [],
  ) {}
  write(event: TraceEvent): void {
    this.events.push(event);
    this.log.push(this.label);
  }
}

// CaptureLogger prints via console.log by contract; mute it so green runs stay quiet.
let consoleLog: MockInstance;
beforeEach(() => {
  consoleLog = vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('Trace core semantics', () => {
  it('stamps seq monotonically from 0, per Trace instance', () => {
    const sink = new CollectingSink('a');
    const trace = new Trace(sink);
    trace.event('one');
    trace.event('two');
    trace.event('three');
    expect(sink.events.map((e) => e.seq)).toEqual([0, 1, 2]);

    const other = new CollectingSink('b');
    new Trace(other).event('fresh');
    expect(other.events[0].seq).toBe(0); // per-instance, not global
  });

  it('records the name, defaulting fields to {}', () => {
    const sink = new CollectingSink('a');
    const trace = new Trace(sink);
    trace.event('boot');
    trace.event('nav', { path: '/x' });
    expect(sink.events[0]).toEqual({ seq: 0, name: 'boot', fields: {} });
    expect(sink.events[1]).toEqual({ seq: 1, name: 'nav', fields: { path: '/x' } });
  });

  it('trace names are free strings — the metrics describe-rule does not apply here', () => {
    const sink = new CollectingSink('a');
    const trace = new Trace(sink);
    expect(() => trace.event('totally uncatalogued name!')).not.toThrow();
    expect(sink.events[0].name).toBe('totally uncatalogued name!');
  });

  it('fans the same TraceEvent object out to every sink, in constructor order', () => {
    const order: string[] = [];
    const a = new CollectingSink('a', order);
    const b = new CollectingSink('b', order);
    const trace = new Trace(a, b);
    trace.event('x', { k: 1 });
    expect(order).toEqual(['a', 'b']);
    expect(a.events[0]).toBe(b.events[0]); // identical object, not a per-sink copy
  });

  it('a Trace with no sinks swallows events without throwing', () => {
    expect(() => new Trace().event('nobody-listening')).not.toThrow();
  });

  it('addSink appends: the late sink sees only subsequent events, after existing sinks, seq unbroken', () => {
    const order: string[] = [];
    const early = new CollectingSink('early', order);
    const trace = new Trace(early);
    trace.event('before');

    const late = new CollectingSink('late', order);
    trace.addSink(late);
    trace.event('after');

    expect(late.events.map((e) => e.name)).toEqual(['after']);
    expect(late.events[0].seq).toBe(1); // seq did not restart when the sink joined
    expect(early.events.map((e) => e.name)).toEqual(['before', 'after']);
    expect(order).toEqual(['early', 'early', 'late']);
  });
});

describe('RecordingTraceSink', () => {
  function feed(sink: RecordingTraceSink): void {
    const trace = new Trace(sink);
    trace.event('boot');
    trace.event('nav', { path: '/x', n: 1 });
  }

  it('timeline keeps every event, typed and in write order; names() mirrors it', () => {
    const sink = new RecordingTraceSink(new SilentLogger());
    feed(sink);
    expect(sink.timeline.map((e) => e.seq)).toEqual([0, 1]);
    expect(sink.timeline[1].fields).toEqual({ path: '/x', n: 1 });
    expect(sink.names()).toEqual(['boot', 'nav']);
  });

  it('dump() is one "<seq> <name> <JSON of fields>" line per event, newline-joined', () => {
    const sink = new RecordingTraceSink(new SilentLogger());
    feed(sink);
    expect(sink.dump()).toBe('0 boot {}\n1 nav {"path":"/x","n":1}');
  });

  it('forwards one human-readable info line per event so a red run dumps the timeline', () => {
    const logger = new CaptureLogger();
    const sink = new RecordingTraceSink(logger);
    feed(sink);
    expect(logger.lines).toHaveLength(2); // exactly one line per event
    expect(logger.lines[0]).toMatch(/^INFO /); // via logger.info, no other level
    expect(logger.lines[0]).toContain('boot');
    expect(logger.lines[1]).toContain('nav');
  });
});

describe('RingBufferTraceSink', () => {
  function fill(sink: ITraceSink, n: number): void {
    const trace = new Trace(sink);
    for (let i = 0; i < n; i++) trace.event(`e${i}`);
  }

  it('under capacity keeps everything in order', () => {
    const sink = new RingBufferTraceSink(3);
    fill(sink, 2);
    expect(sink.snapshot().map((e) => e.name)).toEqual(['e0', 'e1']);
  });

  it('keeps only the LAST capacity events, oldest evicted first, observable via seq', () => {
    const sink = new RingBufferTraceSink(3);
    fill(sink, 5); // capacity + 2
    const snap = sink.snapshot();
    expect(snap).toHaveLength(3);
    expect(snap[0].seq).toBe(2); // the contract's eviction probe
    expect(snap.map((e) => e.name)).toEqual(['e2', 'e3', 'e4']);
  });

  it('default capacity is 500', () => {
    const sink = new RingBufferTraceSink();
    fill(sink, 502);
    const snap = sink.snapshot();
    expect(snap).toHaveLength(500);
    expect(snap[0].seq).toBe(2);
    expect(snap[499].seq).toBe(501);
  });

  it('snapshot() is an isolated copy: mutation and later writes do not leak either way', () => {
    const sink = new RingBufferTraceSink(3);
    const trace = new Trace(sink);
    trace.event('a');
    const before = sink.snapshot();
    before.pop(); // vandalise the copy
    trace.event('b');
    expect(before).toHaveLength(0); // not live: did not grow with the write
    expect(sink.snapshot().map((e) => e.name)).toEqual(['a', 'b']); // buffer unhurt by the pop
  });

  it('dump() uses the same line format as RecordingTraceSink, over the surviving window', () => {
    const sink = new RingBufferTraceSink(2);
    const trace = new Trace(sink);
    trace.event('a', { k: 'v' });
    trace.event('b');
    trace.event('c'); // evicts a
    expect(sink.dump()).toBe('1 b {}\n2 c {}');
  });
});

describe('ConsoleTraceSink', () => {
  it('writes each event through logger.debug — quiet at info level, visible when turned up', () => {
    const logger = new CaptureLogger();
    const sink = new ConsoleTraceSink(logger);
    const trace = new Trace(sink);
    trace.event('boot');
    trace.event('nav', { path: '/x' });
    expect(logger.lines).toHaveLength(2);
    expect(logger.lines.every((l) => l.startsWith('DEBUG '))).toBe(true); // debug, never info
    expect(logger.lines[0]).toContain('boot');
    expect(logger.lines[1]).toContain('nav');
  });
});

// Phase-2 triage (session/triage-phase2.md finding 3, plus 10's dump half): the shared line
// formatter is hardened. Sinks format inside the publish path, so a payload JSON.stringify
// chokes on must degrade to a marker line, never throw — telemetry must not break the app.
describe('hardened field formatting (shared line format across sinks)', () => {
  it('cyclic fields never throw — from event(), write(), or dump(); the line degrades to a marker', () => {
    const recording = new RecordingTraceSink(new SilentLogger());
    const ring = new RingBufferTraceSink(3);
    const console_ = new ConsoleTraceSink(new SilentLogger());
    const trace = new Trace(recording, ring, console_);
    const fields: Record<string, unknown> = { note: 'loop' };
    fields.self = fields;

    expect(() => trace.event('cyclic', fields)).not.toThrow();
    expect(recording.timeline).toHaveLength(1); // the weird event stays on the timeline
    expect(recording.dump()).toMatch(/^0 cyclic /); // still one line, same <seq> <name> prefix
    expect(recording.dump()).toContain('[unserializable fields]');
    expect(ring.dump()).toContain('[unserializable fields]');
  });

  it('a function field renders as "[function]" in dump() instead of silently dropping the key', () => {
    const sink = new RecordingTraceSink(new SilentLogger());
    new Trace(sink).event('fn', { cb: () => {}, ok: 1 });
    expect(sink.dump()).toBe('0 fn {"cb":"[function]","ok":1}');
  });

  it('a bigint field renders as its decimal string instead of throwing', () => {
    const sink = new RecordingTraceSink(new SilentLogger());
    expect(() => new Trace(sink).event('big', { n: BigInt(10) })).not.toThrow();
    expect(sink.dump()).toBe('0 big {"n":"10"}');
  });
});

describe('CaptureLogger (promoted to @/services/Logger from app.scenario.test.ts)', () => {
  const levels = [
    ['trace', 'TRACE'],
    ['debug', 'DEBUG'],
    ['info', 'INFO'],
    ['warn', 'WARN'],
    ['error', 'ERROR'],
  ] as const;

  it.each(levels)('%s() records a "<LEVEL> <args>" line', (method, tag) => {
    const logger = new CaptureLogger();
    logger[method]('hello');
    expect(logger.lines).toEqual([`${tag} hello`]);
  });

  it('joins args with spaces: strings verbatim, non-strings JSON-stringified', () => {
    const logger = new CaptureLogger();
    logger.info('bus', 'TOAST_REQUESTED', { kind: 'info', message: 'm' }, 42);
    expect(logger.lines).toEqual(['INFO bus TOAST_REQUESTED {"kind":"info","message":"m"} 42']);
  });

  it('prints each recorded line via console.log so a red Vitest run dumps it', () => {
    const logger = new CaptureLogger();
    logger.info('visible');
    expect(consoleLog).toHaveBeenCalledTimes(1);
    expect(consoleLog.mock.calls[0].join(' ')).toContain('INFO visible');
  });

  it('setLevel is accepted (ILogger surface) and does not record a line', () => {
    const logger: ILogger = new CaptureLogger();
    expect(() => logger.setLevel('debug')).not.toThrow();
    expect((logger as CaptureLogger).lines).toEqual([]);
  });
});

describe('module surface', () => {
  it('TOKEN_ITrace is a branded token named ITrace', () => {
    expect(typeof TOKEN_ITrace).toBe('symbol');
    expect((TOKEN_ITrace as symbol).description).toBe('ITrace');
  });

  it('Trace satisfies ITrace; event/sink shapes hold (compile-time check)', () => {
    const trace: ITrace = new Trace();
    trace.event('shape', { any: 'fields' });
    const e: TraceEvent = { seq: 0, name: 'x', fields: { a: 1 } };
    expect(e.name).toBe('x');
  });
});
