---
name: telemetry-as-oracle
description: How to place and read metrics + trace in this repo. Use when a red run tells you THAT it broke but not WHERE, when instrumenting a new seam, or when asserting behaviour that state assertions cannot see (counts, latency, ordering). Read before touching IMetrics, ITrace, BusNarrator, or the e2e telemetry helpers.
---

# Telemetry as your oracle

A red test says it broke. The telemetry says where. This repo ships two instruments, both
injected services like `ILogger`, both readable straight out of `pnpm test` and `pnpm test:e2e`.
Instrument, run, read. No browser, no server, no dashboard.

## Metric or trace line?

- **Metric** (`IMetrics`, `src/services/Metrics.ts`): a number that converges. How many times,
  how long. Counters, gauges, histograms, with bounded labels.
- **Trace line** (`ITrace`, `src/services/Trace.ts`): a narrative event with fields, in order.
  What happened before what.

Deciding: "did the put happen twice?" is a metric. "What fired between the keypress and the
toast?" is the trace timeline. Needing telemetry _inside_ a store method body means the design
is wrong: extract the effect behind a service and instrument the seam.

One more option you already have: effect cardinality in a unit test needs no telemetry at all.
`vi.spyOn(fakeData, 'put')` + `toHaveBeenCalledTimes(1)` is one line. Reach for the registry
when the count crosses seams or layers, not for a single fake.

## What is already instrumented

The seams. Views and stores are deliberately silent.

- Every `AppBus` publish: counter `app_bus_published_total{event}`.
- Real `LocalData` ops: `local_data_ops_total{op,store}` and histogram
  `local_data_op_duration_ms{op,store}`. The fakes are uninstrumented, on purpose: tests
  measure the app, not the fake.
- Every bus event lands on the trace as `bus.<EVENT>` via `BusNarrator`, which also traces
  `bus.zero_handlers` when a `'required'` event (see `BUS_SUBSCRIBER_POLICY` in `AppBus.ts`)
  reaches nobody. That is INVARIANTS rule 20's silent drop, made visible at runtime.

`APP_METRICS` in `Metrics.ts` is the catalog: every metric name, one description line. It is
also the type (`MetricName = keyof typeof APP_METRICS`), so an uncatalogued name is a compile
error, not a runtime surprise. Read that map to know what is observable.

## Reading after `pnpm test`

Unit tests read the registry directly, typed, never parsing exposition text:

```ts
const metrics = new MetricsRegistry(APP_METRICS);
const bus = new AppBus(new SilentLogger(), metrics);
bus.toast('success', 'hi');
expect(metrics.counterValue('app_bus_published_total', { event: 'TOAST_REQUESTED' })).toBe(1);
```

A test that does not assert on metrics injects `NoopMetrics` instead of a registry.

For the timeline, `RecordingTraceSink` gives a typed `timeline` and `names()`, and forwards
each line through the logger: in the scenario test (which wires it to `CaptureLogger`) a
red run dumps the whole story to the Vitest output. Read that timeline before touching code:
which event fired, which store reacted, in what order.

## Reading after `pnpm test:e2e`

The production bundle arms `window.__telemetry` (trace ring buffer) and `window.__metrics`
(registry) when `navigator.webdriver` is true (always, under Playwright) or `?telemetry=1`.
Real visitors get a disarmed page; an e2e test pins that.

- **Red run**: the fixture in `e2e/telemetry.ts` dumps the ring buffer to stdout automatically
  (`=== telemetry timeline ===`). The DOM assertion tells you what failed; the timeline tells
  you which layer.
- **Green run**: `telemetry.spec.ts` prints the final metrics scrape. That block is the
  read surface for "did my instrumentation fire in a real browser": read it from the run
  output instead of adding print statements.
- Your own specs: `scrapeMetrics(page)` and `dumpTrace(page)` from `./telemetry`.

**The poll rule, non-negotiable:** the DOM is optimistic and leads the effects. A read-once
scrape under-counts (proven: that exact bug produced this rule). Every metric assertion polls:

```ts
await expect
  .poll(() => scrapeMetrics(page))
  .toContain('local_data_ops_total{op="put",store="items"} 2\n');
```

Anchor needles with the trailing newline (`'} 2'` also matches 20). And `pnpm lint` covers
`e2e/`: a dropped `await` on `expect.poll` is an error, because it asserts nothing.

## Adding a metric

1. Add the name + one-line description to `APP_METRICS`. The name is now typed everywhere.
2. Record it at a seam: a service method or a bus publish. Counter for events, histogram for
   durations (measure off the injected `IClock`).
3. Unit-assert via `counterValue` / `histogramStats`; e2e-assert via polled scrape.

Labels are bounded sets only: event names, op names, store names. Never ids, user input,
timestamps, or anything unbounded: every distinct label value is a series that lives forever.

Adding a bus event? Classify it in `BUS_SUBSCRIBER_POLICY` first: the compiler forces you,
and the narrator picks it up from the same map. `'required'` means zero handlers at publish
time is a bug worth a `bus.zero_handlers` trace; `'quiet-ok'` means silence is legitimate.

## Forbidden

- Metrics or trace calls in a `*View.tsx`, or on any per-render path. Seams only. A counter
  call is ~100ns and a few allocations (measured): fine at user-action rates, wrong per frame.
- MobX `spy()`, OpenTelemetry, decorator instrumentation, a metrics server, `rate()` or any
  time-series math. Out of scope by design; INVARIANTS rule 21 forbids the same list.
- New labels with unbounded cardinality.
- Instrumenting the fakes.
- A read-once e2e metric scrape. Poll.
- Editing `APP_METRICS` descriptions away or casting around `MetricName`.

## Reference

- Registry + catalog: `src/services/Metrics.ts`; contract in `src/services/Metrics.contract.test.ts`
- Trace + sinks: `src/services/Trace.ts`; narrator: `src/services/BusNarrator.ts`
- e2e helpers + fixture: `e2e/telemetry.ts`; the pattern in action: `e2e/telemetry.spec.ts`
- Writing the journey a telemetry pin hangs off: [writing-e2e-journeys](../writing-e2e-journeys/SKILL.md)
- Scenario timeline wiring: `src/app/app.scenario.test.ts`
- The wider loop this feeds: `.claude/skills/agent-workflow/SKILL.md`
