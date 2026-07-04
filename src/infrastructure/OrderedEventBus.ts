import type { EventSubscription, SubscribeOptions } from './EventBus';

type EventHandler<T> = (data: T) => void | Promise<void>;
type EventMap = Record<string, unknown>;

interface BusLogger {
  error(...args: unknown[]): void;
  warn(...args: unknown[]): void;
}

export interface OrderedEventBusOptions {
  warnQueueSize?: number;
}

interface QueueEntry<TEvents extends EventMap, K extends keyof TEvents> {
  event: K;
  data: TEvents[K];
  resolve: () => void;
  reject: (err: unknown) => void;
}

export class OrderedEventBus<TEvents extends EventMap> {
  private handlers = new Map<keyof TEvents, Set<EventHandler<unknown>>>();
  private queue: Array<QueueEntry<TEvents, keyof TEvents>> = [];
  private processing = false;
  private hasWarnedAboutQueueSize = false;
  private readonly warnQueueSize: number;

  constructor(
    private logger: BusLogger = console,
    options?: OrderedEventBusOptions,
  ) {
    this.warnQueueSize = options?.warnQueueSize ?? 100;
  }

  subscribe<K extends keyof TEvents>(
    event: K,
    handler: EventHandler<TEvents[K]>,
    options?: SubscribeOptions,
  ): EventSubscription {
    if (options?.signal?.aborted) {
      return { unsubscribe: () => {} };
    }

    let set = this.handlers.get(event);
    if (!set) {
      set = new Set();
      this.handlers.set(event, set);
    }
    set.add(handler as EventHandler<unknown>);

    let abortListener: (() => void) | undefined;
    const unsubscribe = (): void => {
      const s = this.handlers.get(event);
      if (s) {
        s.delete(handler as EventHandler<unknown>);
        if (s.size === 0) this.handlers.delete(event);
      }
      if (abortListener && options?.signal) {
        options.signal.removeEventListener('abort', abortListener);
        abortListener = undefined;
      }
    };

    if (options?.signal) {
      abortListener = () => unsubscribe();
      options.signal.addEventListener('abort', abortListener, { once: true });
    }

    return { unsubscribe };
  }

  once<K extends keyof TEvents>(
    event: K,
    handler: EventHandler<TEvents[K]>,
    options?: SubscribeOptions,
  ): EventSubscription {
    const subscription = this.subscribe(
      event,
      (data) => {
        subscription.unsubscribe();
        return handler(data);
      },
      options,
    );
    return subscription;
  }

  publish<K extends keyof TEvents>(event: K, data: TEvents[K]): void {
    this.enqueue(event, data).catch((err) => {
      this.logger.error(`[OrderedEventBus] handler for "${String(event)}" threw:`, err);
    });
  }

  publishAndWait<K extends keyof TEvents>(event: K, data: TEvents[K]): Promise<void> {
    return this.enqueue(event, data);
  }

  get queueDepth(): number {
    return this.queue.length;
  }

  handlerCount<K extends keyof TEvents>(event: K): number {
    return this.handlers.get(event)?.size ?? 0;
  }

  clear(): void {
    this.handlers.clear();
  }

  private enqueue<K extends keyof TEvents>(event: K, data: TEvents[K]): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      this.queue.push({
        event,
        data,
        resolve,
        reject,
      } as QueueEntry<TEvents, keyof TEvents>);

      if (this.queue.length > this.warnQueueSize && !this.hasWarnedAboutQueueSize) {
        this.hasWarnedAboutQueueSize = true;
        this.logger.warn(
          `[OrderedEventBus] queue depth exceeded ${this.warnQueueSize}. ` +
            `A slow handler is likely blocking the bus.`,
        );
      }

      void this.drain();
    });
  }

  private async drain(): Promise<void> {
    if (this.processing) return;
    this.processing = true;
    try {
      while (this.queue.length > 0) {
        const next = this.queue.shift()!;
        try {
          const set = this.handlers.get(next.event);
          if (set) {
            for (const handler of [...set] as EventHandler<TEvents[typeof next.event]>[]) {
              await handler(next.data);
            }
          }
          if (this.queue.length === 0) this.hasWarnedAboutQueueSize = false;
          next.resolve();
        } catch (err) {
          next.reject(err);
        }
      }
    } finally {
      this.processing = false;
    }
  }
}
