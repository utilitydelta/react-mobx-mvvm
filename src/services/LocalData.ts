import { type IDBPDatabase, openDB } from 'idb';
import { token } from '@/infrastructure/container';
import { InvariantError, ServerError } from '@/domain/errors';
import { type IClock } from './Clock';
import { type ILogger } from './Logger';
import { type IMetrics } from './Metrics';

export interface ILocalData {
  get<T>(store: string, key: string): Promise<T | undefined>;
  put<T>(store: string, key: string, value: T): Promise<void>;
  delete(store: string, key: string): Promise<void>;
  all<T>(store: string): Promise<T[]>;
}

export const TOKEN_ILocalData = token<ILocalData>('ILocalData');

const DB_NAME = 'react-mobx-mvvm';
const DB_VERSION = 1;
const STORES = ['lists', 'items'] as const;

export class LocalData implements ILocalData {
  private readonly dbPromise: Promise<IDBPDatabase>;
  private readonly latencyMs = 220;

  constructor(
    private clock: IClock,
    private logger: ILogger,
    private metrics: IMetrics,
  ) {
    this.dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        for (const name of STORES) {
          if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
        }
      },
    });
  }

  get<T>(store: string, key: string): Promise<T | undefined> {
    return this.timed('get', store, async () => {
      await this.simulate(`get ${store}/${key}`);
      return (await this.dbPromise).get(store, key) as Promise<T | undefined>;
    });
  }

  put<T>(store: string, key: string, value: T): Promise<void> {
    return this.timed('put', store, async () => {
      await this.simulate(`put ${store}/${key}`);
      await (await this.dbPromise).put(store, value as never, key);
    });
  }

  delete(store: string, key: string): Promise<void> {
    return this.timed('delete', store, async () => {
      await this.simulate(`delete ${store}/${key}`);
      await (await this.dbPromise).delete(store, key);
    });
  }

  all<T>(store: string): Promise<T[]> {
    return this.timed('all', store, async () => {
      await this.simulate(`all ${store}`);
      return (await this.dbPromise).getAll(store) as Promise<T[]>;
    });
  }

  private async timed<T>(op: string, store: string, fn: () => Promise<T>): Promise<T> {
    this.metrics.counter('local_data_ops_total', { op, store });
    const start = this.clock.now();
    try {
      return await fn();
    } finally {
      this.metrics.histogram('local_data_op_duration_ms', this.clock.now() - start, {
        op,
        store,
      });
    }
  }

  private async simulate(label: string): Promise<void> {
    this.logger.debug('LocalData', label);
    await this.clock.delay(this.latencyMs);
  }
}

/** Test fake: every write rejects with ServerError, reads return empty. */
export class FailingLocalData implements ILocalData {
  async get<T>(): Promise<T | undefined> {
    return undefined;
  }

  async put(): Promise<void> {
    throw new ServerError('FailingLocalData: put failed');
  }

  async delete(): Promise<void> {
    throw new ServerError('FailingLocalData: delete failed');
  }

  async all<T>(): Promise<T[]> {
    return [];
  }
}

export class InMemoryLocalData implements ILocalData {
  private data = new Map<string, Map<string, unknown>>();

  private bucket(store: string): Map<string, unknown> {
    let m = this.data.get(store);
    if (!m) {
      m = new Map();
      this.data.set(store, m);
    }
    return m;
  }

  async get<T>(store: string, key: string): Promise<T | undefined> {
    return this.bucket(store).get(key) as T | undefined;
  }

  async put<T>(store: string, key: string, value: T): Promise<void> {
    this.bucket(store).set(key, value);
  }

  async delete(store: string, key: string): Promise<void> {
    this.bucket(store).delete(key);
  }

  async all<T>(store: string): Promise<T[]> {
    return [...this.bucket(store).values()] as T[];
  }
}

/** Test fake: each op waits until release() (or release(true) to fail it), in issue order. */
export class GatedLocalData implements ILocalData {
  private queue: Array<{ run: (fail: boolean) => void }> = [];
  constructor(private inner = new InMemoryLocalData()) {}

  private gate<T>(op: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.queue.push({
        run: (fail) => {
          if (fail) reject(new ServerError('gated failure'));
          else void op().then(resolve, reject);
        },
      });
    });
  }

  get pending(): number {
    return this.queue.length;
  }

  /** Run the oldest queued op, then let the store's continuation run. */
  async release(fail = false): Promise<void> {
    const next = this.queue.shift();
    if (!next) throw new InvariantError('GatedLocalData: nothing queued to release');
    next.run(fail);
    for (let i = 0; i < 10; i++) await Promise.resolve();
  }

  get<T>(store: string, key: string) {
    return this.gate(() => this.inner.get<T>(store, key));
  }
  put<T>(store: string, key: string, value: T) {
    return this.gate(() => this.inner.put(store, key, value));
  }
  delete(store: string, key: string) {
    return this.gate(() => this.inner.delete(store, key));
  }
  all<T>(store: string) {
    return this.gate(() => this.inner.all<T>(store));
  }
}
