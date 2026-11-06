type EventHandler<T> = (data: T) => void | Promise<void>;

export interface EventSubscription {
  unsubscribe: () => void;
}

type EventMap = Record<string, unknown>;

interface BusLogger {
  error(...args: unknown[]): void;
}

export class EventBus<TEvents extends EventMap> {
  private handlers = new Map<keyof TEvents, Set<EventHandler<unknown>>>();
  constructor(private logger: BusLogger = console) {}

  subscribe<K extends keyof TEvents>(
    event: K,
    handler: EventHandler<TEvents[K]>,
  ): EventSubscription {
    let set = this.handlers.get(event);
    if (!set) {
      set = new Set();
      this.handlers.set(event, set);
    }
    set.add(handler as EventHandler<unknown>);
    return {
      unsubscribe: () => {
        set.delete(handler as EventHandler<unknown>);
      },
    };
  }

  // Fire and forget: a handler that throws is logged, never propagated to the publisher.
  publish<K extends keyof TEvents>(event: K, data: TEvents[K]): void {
    for (const handler of this.handlers.get(event) ?? []) {
      try {
        const result = (handler as EventHandler<TEvents[K]>)(data);
        if (result && typeof result.catch === 'function') {
          result.catch((err: unknown) => {
            this.logger.error(`[EventBus] async handler for "${String(event)}" threw:`, err);
          });
        }
      } catch (err) {
        this.logger.error(`[EventBus] handler for "${String(event)}" threw:`, err);
      }
    }
  }

  // Awaited and parallel: resolves when every handler has, rejects with the first failure.
  async publishAndWait<K extends keyof TEvents>(event: K, data: TEvents[K]): Promise<void> {
    const handlers = [...(this.handlers.get(event) ?? [])] as EventHandler<TEvents[K]>[];
    await Promise.all(handlers.map((h) => Promise.resolve(h(data))));
  }

  handlerCount<K extends keyof TEvents>(event: K): number {
    return this.handlers.get(event)?.size ?? 0;
  }
}
