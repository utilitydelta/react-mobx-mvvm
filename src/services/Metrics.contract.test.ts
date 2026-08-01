// Blind contract tests for @/services/Metrics — written BEFORE the implementation exists.
// These are the oracle: they define the promised surface and must go green without edits.
import { describe, expect, it } from 'vitest';
import { InvariantError } from '@/domain/errors';
import {
  APP_METRICS,
  MetricsRegistry,
  NoopMetrics,
  TOKEN_IMetrics,
  type IMetrics,
  type Labels,
  type MetricName,
} from '@/services/Metrics';

const DESCRIPTIONS = {
  jobs_total: 'Total jobs processed',
  req_ms: 'Request duration in ms',
  temp_c: 'Current temperature',
} as const;

function newRegistry(): MetricsRegistry {
  return new MetricsRegistry(DESCRIPTIONS);
}

describe('MetricsRegistry describe rule', () => {
  // Receivers are typed as the concrete class: MetricsRegistry keeps wide `name: string`
  // params (it is generic over any catalog), while IMetrics narrows to MetricName.
  const writes: Array<[string, (m: MetricsRegistry, name: string) => void]> = [
    ['counter', (m, name) => m.counter(name)],
    ['gauge', (m, name) => m.gauge(name, 1)],
    ['histogram', (m, name) => m.histogram(name, 1)],
  ];

  it.each(writes)(
    'recording via %s to an undescribed name throws InvariantError',
    (_kind, write) => {
      const r = newRegistry();
      expect(() => write(r, 'not_in_catalog')).toThrowError(InvariantError);
    },
  );

  it.each(writes)('recording via %s to a described name does not throw', (kind, write) => {
    const r = newRegistry();
    const name = kind === 'counter' ? 'jobs_total' : kind === 'gauge' ? 'temp_c' : 'req_ms';
    expect(() => write(r, name)).not.toThrow();
  });

  it('reads never throw, even for undescribed names', () => {
    const r = newRegistry();
    expect(r.counterValue('not_in_catalog')).toBe(0);
    expect(r.gaugeValue('not_in_catalog')).toBeUndefined();
    expect(r.histogramStats('not_in_catalog')).toBeUndefined();
  });
});

describe('MetricsRegistry counter semantics', () => {
  it('accumulates: default by=1, explicit by adds that amount', () => {
    const r = newRegistry();
    r.counter('jobs_total');
    expect(r.counterValue('jobs_total')).toBe(1);
    r.counter('jobs_total', undefined, 5);
    expect(r.counterValue('jobs_total')).toBe(6);
  });

  it('keeps different label sets on the same name as independent series', () => {
    const r = newRegistry();
    r.counter('jobs_total', { queue: 'fast' });
    r.counter('jobs_total', { queue: 'slow' }, 3);
    r.counter('jobs_total');
    expect(r.counterValue('jobs_total', { queue: 'fast' })).toBe(1);
    expect(r.counterValue('jobs_total', { queue: 'slow' })).toBe(3);
    expect(r.counterValue('jobs_total')).toBe(1);
  });

  it('treats label key order at the call site as irrelevant (same series)', () => {
    const r = newRegistry();
    r.counter('jobs_total', { a: '1', b: '2' });
    r.counter('jobs_total', { b: '2', a: '1' });
    expect(r.counterValue('jobs_total', { a: '1', b: '2' })).toBe(2);
    expect(r.counterValue('jobs_total', { b: '2', a: '1' })).toBe(2);
  });

  it('counterValue is 0 for a described name never recorded', () => {
    expect(newRegistry().counterValue('jobs_total')).toBe(0);
    expect(newRegistry().counterValue('jobs_total', { queue: 'fast' })).toBe(0);
  });
});

describe('MetricsRegistry label-value escaping', () => {
  it('a label value crafted to mimic another series does not merge with it', () => {
    const r = newRegistry();
    // Unescaped, both would key as a="1",b="2" — a silently merged series.
    r.counter('jobs_total', { a: '1",b="2' });
    r.counter('jobs_total', { a: '1', b: '2' }, 5);
    expect(r.counterValue('jobs_total', { a: '1",b="2' })).toBe(1);
    expect(r.counterValue('jobs_total', { a: '1', b: '2' })).toBe(5);
  });

  it('render escapes backslash, quote, and newline in label values per the exposition spec', () => {
    const r = newRegistry();
    r.gauge('temp_c', 1, { note: 'a\nb"c\\d' });
    expect(r.render()).toContain('temp_c{note="a\\nb\\"c\\\\d"} 1');
  });
});

describe('MetricsRegistry gauge semantics', () => {
  it('latest write wins per series; unrecorded series reads undefined', () => {
    const r = newRegistry();
    expect(r.gaugeValue('temp_c')).toBeUndefined();
    r.gauge('temp_c', 20);
    r.gauge('temp_c', 21.5);
    r.gauge('temp_c', 4, { room: 'garage' });
    expect(r.gaugeValue('temp_c')).toBe(21.5);
    expect(r.gaugeValue('temp_c', { room: 'garage' })).toBe(4);
    expect(r.gaugeValue('temp_c', { room: 'kitchen' })).toBeUndefined();
  });
});

describe('MetricsRegistry histogram semantics', () => {
  it('histogramStats tracks count and sum per series; unrecorded reads undefined', () => {
    const r = newRegistry();
    expect(r.histogramStats('req_ms')).toBeUndefined();
    r.histogram('req_ms', 3);
    r.histogram('req_ms', 120);
    r.histogram('req_ms', 7, { op: 'get' });
    expect(r.histogramStats('req_ms')).toEqual({ count: 2, sum: 123 });
    expect(r.histogramStats('req_ms', { op: 'get' })).toEqual({ count: 1, sum: 7 });
  });

  it('buckets are cumulative with le-inclusive boundaries (value 25 lands in le="25")', () => {
    const r = newRegistry();
    r.histogram('req_ms', 25);
    const lines = r.render().trimEnd().split('\n');
    expect(lines).toContain('req_ms_bucket{le="10"} 0');
    expect(lines).toContain('req_ms_bucket{le="25"} 1');
    expect(lines).toContain('req_ms_bucket{le="50"} 1');
    expect(lines).toContain('req_ms_bucket{le="+Inf"} 1');
  });
});

describe('MetricsRegistry render()', () => {
  it('emits exact prometheus text ending in a newline: HELP before samples, sorted labels, cumulative buckets, no TYPE lines', () => {
    const r = newRegistry();
    // Recorded in alphabetical name order so this assertion holds whether the
    // implementation renders in insertion order or sorted-by-name order.
    r.counter('jobs_total');
    r.counter('jobs_total', undefined, 2);
    r.counter('jobs_total', { b: '2', a: '1' });
    r.histogram('req_ms', 3);
    r.histogram('req_ms', 120);
    r.histogram('req_ms', 5000);
    r.gauge('temp_c', 21.5, { room: 'kitchen' });

    const expectedLines = [
      '# HELP jobs_total Total jobs processed',
      'jobs_total 3',
      'jobs_total{a="1",b="2"} 1',
      '# HELP req_ms Request duration in ms',
      'req_ms_bucket{le="1"} 0',
      'req_ms_bucket{le="5"} 1',
      'req_ms_bucket{le="10"} 1',
      'req_ms_bucket{le="25"} 1',
      'req_ms_bucket{le="50"} 1',
      'req_ms_bucket{le="100"} 1',
      'req_ms_bucket{le="250"} 2',
      'req_ms_bucket{le="500"} 2',
      'req_ms_bucket{le="1000"} 2',
      'req_ms_bucket{le="2500"} 2',
      'req_ms_bucket{le="+Inf"} 3',
      'req_ms_sum 5123',
      'req_ms_count 3',
      '# HELP temp_c Current temperature',
      'temp_c{room="kitchen"} 21.5',
    ];
    // Full-string compare: spec parsers require the trailing newline, so it is contract.
    expect(r.render()).toBe(expectedLines.join('\n') + '\n');
  });

  it('labeled histogram buckets carry sorted labels with le last; sum/count carry the labels', () => {
    const r = newRegistry();
    r.histogram('req_ms', 2, { store: 'lists', op: 'get' });
    const lines = r.render().trimEnd().split('\n');
    expect(lines).toContain('req_ms_bucket{op="get",store="lists",le="5"} 1');
    expect(lines).toContain('req_ms_bucket{op="get",store="lists",le="+Inf"} 1');
    expect(lines).toContain('req_ms_sum{op="get",store="lists"} 2');
    expect(lines).toContain('req_ms_count{op="get",store="lists"} 1');
  });

  it('omits metrics with no recorded data (no HELP line for them)', () => {
    const r = newRegistry();
    r.counter('jobs_total');
    expect(r.render()).not.toContain('temp_c');
    expect(r.render()).not.toContain('req_ms');
  });
});

describe('NoopMetrics', () => {
  // The invariant is about runtime names beyond the compile-time catalog, so the one cast
  // here is deliberate: MetricName guards app call sites, not what strings can reach a sink.
  const rogue = 'never_described' as MetricName;
  const calls: Array<[string, (m: IMetrics) => void]> = [
    ['counter', (m) => m.counter(rogue, { a: '1' }, 5)],
    ['gauge', (m) => m.gauge(rogue, 1)],
    ['histogram', (m) => m.histogram(rogue, 99)],
  ];

  it.each(calls)('%s never throws regardless of name', (_kind, call) => {
    expect(() => call(new NoopMetrics())).not.toThrow();
  });
});

describe('module surface', () => {
  it('TOKEN_IMetrics is a branded token named IMetrics', () => {
    expect(typeof TOKEN_IMetrics).toBe('symbol');
    expect((TOKEN_IMetrics as symbol).description).toBe('IMetrics');
  });

  it('APP_METRICS catalogs the seam metrics with one-line descriptions', () => {
    for (const name of [
      'app_bus_published_total',
      'local_data_ops_total',
      'local_data_op_duration_ms',
    ] as const) {
      expect(APP_METRICS[name], `missing description for ${name}`).toBeTruthy();
      expect(typeof APP_METRICS[name]).toBe('string');
    }
  });

  it('Labels is read-only string-to-string (compile-time check)', () => {
    const l: Labels = { a: '1' };
    expect(l.a).toBe('1');
  });
});
