import { type IDBPDatabase, openDB } from 'idb';
import { token } from '@/infrastructure/container';
import { InvariantError, ServerError } from '@/domain/errors';
import { type IClock } from './Clock';
import { type ILogger } from './Logger';
import { type IMetrics } from './Metrics';

export interface ILocalData {
  get<T>(store: string, key: string): Promise<T | undefined>;
  put<T>(store: string, key: string, value: T): Promise<void>;
  /** All entries land or none do. */
  putAll<T>(store: string, entries: ReadonlyArray<readonly [string, T]>): Promise<void>;
  delete(store: string, key: string): Promise<void>;
  all<T>(store: string): Promise<T[]>;
}

export const TOKEN_ILocalData = token<ILocalData>('ILocalData');

// An app replacing the demo passes its own database name, stores and version (bump the version
// when the store list changes). latencyMs simulates a slow backend; 0 for none.
export interface LocalDataOptions {
  dbName: string;
  version: number;
  stores: readonly string[];
  latencyMs: number;
}

export const DEMO_LOCAL_DATA: LocalDataOptions = {
  dbName: 'react-mobx-mvvm',
  version: 1,
  stores: ['lists', 'items'],
  latencyMs: 220,
};

export class LocalData implements ILocalData {
  private readonly dbPromise: Promise<IDBPDatabase>;
  private readonly latencyMs: number;

  constructor(
    private clock: IClock,
    private logger: ILogger,
    private metrics: IMetrics,
    options: LocalDataOptions = DEMO_LOCAL_DATA,
  ) {
    this.latencyMs = options.latencyMs;
    const stores = options.stores;
    this.dbPromise = openDB(options.dbName, options.version, {
      upgrade(db) {
        for (const name of stores) {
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

  putAll<T>(store: string, entries: ReadonlyArray<readonly [string, T]>): Promise<void> {
    return this.timed('putAll', store, async () => {
      await this.simulate(`putAll ${store}`);
      const tx = (await this.dbPromise).transaction(store, 'readwrite');
      await Promise.all([...entries.map(([key, v]) => tx.store.put(v as never, key)), tx.done]);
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
    } catch (cause) {
      if (cause instanceof DOMException) throw new ServerError(cause.message, { cause });
      throw cause;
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

  async putAll(): Promise<void> {
    throw new ServerError('FailingLocalData: putAll failed');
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

  async putAll<T>(store: string, entries: ReadonlyArray<readonly [string, T]>): Promise<void> {
    for (const [key, value] of entries) this.bucket(store).set(key, value);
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
  putAll<T>(store: string, entries: ReadonlyArray<readonly [string, T]>) {
    return this.gate(() => this.inner.putAll(store, entries));
  }
  delete(store: string, key: string) {
    return this.gate(() => this.inner.delete(store, key));
  }
  all<T>(store: string) {
    return this.gate(() => this.inner.all<T>(store));
  }
}
