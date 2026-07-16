import { token } from '@/infrastructure/container';
import { type ILogger } from './Logger';

export interface TraceEvent {
  readonly seq: number;
  readonly name: string;
  readonly fields: Readonly<Record<string, unknown>>;
}

export interface ITraceSink {
  write(event: TraceEvent): void;
}

// Trace names are free strings, unlike metric names: a trace line is narrative, not a series.
export interface ITrace {
  event(name: string, fields?: Record<string, unknown>): void;
}

export const TOKEN_ITrace = token<ITrace>('ITrace');

export class Trace implements ITrace {
  private sinks: ITraceSink[];
  private seq = 0;

  constructor(...sinks: ITraceSink[]) {
    this.sinks = sinks;
  }

  event(name: string, fields: Record<string, unknown> = {}): void {
    const event: TraceEvent = { seq: this.seq++, name, fields };
    for (const sink of this.sinks) sink.write(event);
  }

  // Off ITrace, like AppBus.handlerCount: only the composition root wires sinks (main.tsx arms
  // the ring buffer at boot). Injected consumers can emit, never re-plumb.
  addSink(sink: ITraceSink): void {
    this.sinks.push(sink);
  }
}

// Hardened: a sink formats inside the publish path (narrator -> trace -> sink), so a payload
// JSON.stringify chokes on must degrade to a marker line, never throw. A throw here would
// reject publishAndWait and roll back app state — telemetry breaking the app it observes.
function formatLine(event: TraceEvent): string {
  let fields: string;
  try {
    fields = JSON.stringify(event.fields, (_key, value: unknown) => {
      if (typeof value === 'function') return '[function]';
      if (typeof value === 'bigint') return String(value);
      return value;
    });
  } catch {
    fields = '[unserializable fields]';
  }
  return `${event.seq} ${event.name} ${fields}`;
}

/**
 * Test sink: a typed timeline for assertions, plus one logger.info line per event so a red
 * Vitest run dumps the whole story. Green runs stay quiet.
 */
export class RecordingTraceSink implements ITraceSink {
  readonly timeline: TraceEvent[] = [];

  constructor(private logger: ILogger) {}

  write(event: TraceEvent): void {
    this.timeline.push(event);
    this.logger.info('trace', formatLine(event));
  }

  names(): string[] {
    return this.timeline.map((e) => e.name);
  }

  dump(): string {
    return this.timeline.map(formatLine).join('\n');
  }
}

/** e2e sink: the last `capacity` events, exposed on window.__telemetry by main.tsx (gated). */
export class RingBufferTraceSink implements ITraceSink {
  private buffer: TraceEvent[] = [];

  constructor(private capacity = 500) {}

  write(event: TraceEvent): void {
    this.buffer.push(event);
    if (this.buffer.length > this.capacity) this.buffer.shift();
  }

  snapshot(): TraceEvent[] {
    return [...this.buffer];
  }

  dump(): string {
    return this.buffer.map(formatLine).join('\n');
  }
}

/** Browser sink: rides the logger so loglevel's knob applies. Quiet at dev's info level. */
export class ConsoleTraceSink implements ITraceSink {
  constructor(private logger: ILogger) {}

  write(event: TraceEvent): void {
    this.logger.debug('trace', formatLine(event));
  }
}
