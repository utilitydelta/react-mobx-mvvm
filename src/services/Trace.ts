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

export interface ITrace {
  event(name: string, fields?: Record<string, unknown>): void;
}

export const TOKEN_ITrace = token<ITrace>('ITrace');

// Concrete token for the composition root only (main.tsx adds sinks).
export const TOKEN_Trace = token<Trace>('Trace');

export class Trace implements ITrace {
  private sinks: ITraceSink[];
  private seq = 0;

  constructor(...sinks: ITraceSink[]) {
    this.sinks = sinks;
  }

  event(name: string, fields: Record<string, unknown> = {}): void {
    const event: TraceEvent = { seq: this.seq++, name, fields: { ...fields } };
    for (const sink of this.sinks) sink.write(event);
  }

  addSink(sink: ITraceSink): void {
    this.sinks.push(sink);
  }
}

// Never throws: sinks run inside bus publishes, and telemetry must not break the app.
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

/** Test sink: typed timeline for assertions, logged so a red run prints it. */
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

/** Browser sink: logs at debug, so quiet at dev's info level. */
export class ConsoleTraceSink implements ITraceSink {
  constructor(private logger: ILogger) {}

  write(event: TraceEvent): void {
    this.logger.debug('trace', formatLine(event));
  }
}
