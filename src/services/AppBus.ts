import { token } from '@/infrastructure/container';
import { EventBus, type EventSubscription } from '@/infrastructure/EventBus';
import { type ILogger } from './Logger';
import { type IMetrics } from './Metrics';

export type AppBusEvents = {
  TOAST_REQUESTED: { kind: 'success' | 'error' | 'info'; message: string };
  THEME_CHANGED: { theme: 'light' | 'dark' };
  URL_CHANGED: { path: string };
  KEY_DOWN: {
    key: string;
    ctrl: boolean;
    meta: boolean;
    shift: boolean;
    alt: boolean;
    preventDefault: () => void;
  };
  TODO_PERSISTED: {
    listId: string;
    itemId: string;
    action: 'created' | 'updated' | 'deleted';
    label: string;
  };
};

// Every event must be classified. 'required': a publish nobody hears is a bug (boot check and
// bus.zero_handlers). 'quiet-ok': silence is fine.
export const BUS_SUBSCRIBER_POLICY = {
  TOAST_REQUESTED: 'required',
  THEME_CHANGED: 'quiet-ok',
  URL_CHANGED: 'required',
  KEY_DOWN: 'required',
  TODO_PERSISTED: 'required',
} as const satisfies Record<keyof AppBusEvents, 'required' | 'quiet-ok'>;

export interface IAppBus {
  toast(kind: AppBusEvents['TOAST_REQUESTED']['kind'], message: string): void;
  themeChanged(theme: AppBusEvents['THEME_CHANGED']['theme']): void;
  urlChanged(path: string): void;
  keyDown(data: AppBusEvents['KEY_DOWN']): void;
  todoPersisted(data: AppBusEvents['TODO_PERSISTED']): Promise<void>;
  subscribe<K extends keyof AppBusEvents>(
    event: K,
    handler: (data: AppBusEvents[K]) => void | Promise<void>,
  ): EventSubscription;
}

export const TOKEN_IAppBus = token<IAppBus>('IAppBus');

// Concrete token for the composition root only: boot wiring needs handlerCount, which IAppBus hides.
export const TOKEN_AppBus = token<AppBus>('AppBus');

export class AppBus implements IAppBus {
  private bus: EventBus<AppBusEvents>;

  constructor(
    logger: ILogger,
    private metrics: IMetrics,
  ) {
    this.bus = new EventBus<AppBusEvents>(logger);
  }

  toast(kind: AppBusEvents['TOAST_REQUESTED']['kind'], message: string): void {
    this.count('TOAST_REQUESTED');
    this.bus.publish('TOAST_REQUESTED', { kind, message });
  }

  themeChanged(theme: AppBusEvents['THEME_CHANGED']['theme']): void {
    this.count('THEME_CHANGED');
    this.bus.publish('THEME_CHANGED', { theme });
  }

  urlChanged(path: string): void {
    this.count('URL_CHANGED');
    this.bus.publish('URL_CHANGED', { path });
  }

  keyDown(data: AppBusEvents['KEY_DOWN']): void {
    this.count('KEY_DOWN');
    this.bus.publish('KEY_DOWN', data);
  }

  todoPersisted(data: AppBusEvents['TODO_PERSISTED']): Promise<void> {
    this.count('TODO_PERSISTED');
    return this.bus.publishAndWait('TODO_PERSISTED', data);
  }

  private count(event: keyof AppBusEvents): void {
    this.metrics.counter('app_bus_published_total', { event });
  }

  subscribe<K extends keyof AppBusEvents>(
    event: K,
    handler: (data: AppBusEvents[K]) => void | Promise<void>,
  ): EventSubscription {
    return this.bus.subscribe(event, handler);
  }

  handlerCount<K extends keyof AppBusEvents>(event: K): number {
    return this.bus.handlerCount(event);
  }
}
