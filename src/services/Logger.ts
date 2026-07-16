import log, { type LogLevelDesc } from 'loglevel';
import { token } from '@/infrastructure/container';

export interface ILogger {
  trace(...args: unknown[]): void;
  debug(...args: unknown[]): void;
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
  setLevel(level: LogLevelDesc): void;
}

export const TOKEN_ILogger = token<ILogger>('ILogger');

export class Logger implements ILogger {
  constructor() {
    log.setLevel(import.meta.env.PROD ? 'error' : 'info');
  }

  trace(...args: unknown[]): void {
    log.trace(...args);
  }
  debug(...args: unknown[]): void {
    log.debug(...args);
  }
  info(...args: unknown[]): void {
    log.info(...args);
  }
  warn(...args: unknown[]): void {
    log.warn(...args);
  }
  error(...args: unknown[]): void {
    log.error(...args);
  }
  setLevel(level: LogLevelDesc): void {
    log.setLevel(level);
  }
}

/**
 * Test logger: records every line and prints it. On a red run Vitest dumps the captured console
 * for the failing test, so the timeline is the fastest way to see which store reacted to which
 * bus event, in order. Green runs stay quiet.
 */
export class CaptureLogger implements ILogger {
  readonly lines: string[] = [];

  private emit(level: string, args: unknown[]): void {
    const line = `${level} ${args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')}`;
    this.lines.push(line);
    console.log(line);
  }

  trace(...a: unknown[]): void {
    this.emit('TRACE', a);
  }
  debug(...a: unknown[]): void {
    this.emit('DEBUG', a);
  }
  info(...a: unknown[]): void {
    this.emit('INFO', a);
  }
  warn(...a: unknown[]): void {
    this.emit('WARN', a);
  }
  error(...a: unknown[]): void {
    this.emit('ERROR', a);
  }
  setLevel(): void {}
}

export class SilentLogger implements ILogger {
  trace(..._args: unknown[]): void {}
  debug(..._args: unknown[]): void {}
  info(..._args: unknown[]): void {}
  warn(..._args: unknown[]): void {}
  error(..._args: unknown[]): void {}
  setLevel(_level: LogLevelDesc): void {
    void _level;
  }
}
