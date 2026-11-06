import { describe, expect, it } from 'vitest';

import { AppBus } from '@/services/AppBus';
import { InMemoryDomKeyboard } from '@/services/DomKeyboard';
import { InMemoryDomNavigation } from '@/services/DomNavigation';
import { InMemoryDomUnhandledErrors } from '@/services/DomUnhandledErrors';
import { CaptureLogger } from '@/services/Logger';
import { NoopMetrics } from '@/services/Metrics';
import { AppStore } from './AppStore';

describe('AppStore', () => {
  it('turns an unhandled error into an error log line and an error toast', () => {
    const logger = new CaptureLogger();
    const bus = new AppBus(logger, new NoopMetrics());
    const unhandled = new InMemoryDomUnhandledErrors();
    const toasts: string[] = [];
    bus.subscribe('TOAST_REQUESTED', (t) => {
      toasts.push(`${t.kind}: ${t.message}`);
    });
    new AppStore(
      new InMemoryDomNavigation(bus),
      new InMemoryDomKeyboard(bus),
      unhandled,
      logger,
      bus,
    );

    unhandled.report(new TypeError('audit bug'));
    unhandled.report('a bare string');

    expect(toasts).toEqual([
      'error: Something went wrong: audit bug',
      'error: Something went wrong: a bare string',
    ]);
    expect(logger.lines.filter((l) => l.includes('Unhandled error')).length).toBe(2);
  });
});
