import { afterEach, describe, expect, it } from 'vitest';

import { registerSingleton, reset, resolve } from '@/infrastructure/container';
import { ud_di } from './di';
import { assertBootSubscribers } from './bootSubscribers';

import { type AppBus, TOKEN_IAppBus, type AppBusEvents } from '@/services/AppBus';
import { FakeClock, TOKEN_IClock } from '@/services/Clock';
import { SequentialIdGen, TOKEN_IIdGen } from '@/services/IdGen';
import { type ILogger, TOKEN_ILogger } from '@/services/Logger';
import { InMemoryLocalData, TOKEN_ILocalData } from '@/services/LocalData';
import { InMemoryDomPrompt, TOKEN_IDomPrompt } from '@/services/DomPrompt';
import { InMemoryDomTheme, TOKEN_IDomTheme } from '@/services/DomTheme';

import { TOKEN_AppStore } from '@/views/AppStore';
import { TOKEN_AuditLogStore, type AuditLogStore } from '@/views/AuditLogStore';
import { TOKEN_ThemeStore } from '@/views/ThemeStore';
import { TOKEN_ToastStore, type ToastStore } from '@/views/ToastStore';
import { TOKEN_TodoListsStore, type TodoListsStore } from '@/views/TodoListsStore';
import { TodoItemStore } from '@/views/transient/TodoItemStore';
import { TOKEN_TodoListStore } from '@/views/transient/TodoListStore';

// Records every line and prints it. On a red run Vitest dumps this, and the timeline is the fastest
// way to see which store reacted to which bus event, in order. Green stays quiet.
class CaptureLogger implements ILogger {
  readonly lines: string[] = [];
  private emit(level: string, args: unknown[]): void {
    const line = `${level} ${args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')}`;
    this.lines.push(line);
    console.log(`[scenario] ${line}`);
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

// Real graph, fakes swapped in at the leaves. Resolution is lazy, so the real I/O services never
// construct. Everything above them (bus, stores, transient factories) is the production wiring.
function boot() {
  const logger = new CaptureLogger();
  const data = new InMemoryLocalData();
  const prompt = new InMemoryDomPrompt();

  ud_di();
  registerSingleton(TOKEN_ILogger, () => logger);
  registerSingleton(TOKEN_ILocalData, () => data);
  registerSingleton(TOKEN_IClock, () => new FakeClock());
  registerSingleton(TOKEN_IIdGen, () => new SequentialIdGen());
  registerSingleton(TOKEN_IDomPrompt, () => prompt);
  registerSingleton(TOKEN_IDomTheme, () => new InMemoryDomTheme());

  return { logger, data, prompt };
}

function narrate(logger: ILogger): void {
  const bus = resolve(TOKEN_IAppBus);
  const events: (keyof AppBusEvents)[] = [
    'URL_CHANGED',
    'KEY_DOWN',
    'TODO_PERSISTED',
    'TOAST_REQUESTED',
    'THEME_CHANGED',
  ];
  for (const event of events) {
    bus.subscribe(event, (data) => logger.info('bus', event, data as object));
  }
}

async function waitFor(cond: () => boolean, label: string): Promise<void> {
  for (let i = 0; i < 200 && !cond(); i++) await new Promise((r) => setTimeout(r, 0));
  if (!cond()) throw new Error(`waitFor timed out: ${label}`);
}

afterEach(() => reset());

describe('app scenario (end-to-end choreography, no DOM render)', () => {
  it('plays the whole todo journey across stores through the bus', async () => {
    const { logger, data, prompt } = boot();

    // Same order as main.tsx: subscribers first, assert wiring, publisher (AppStore) last.
    logger.info('--- boot: resolve subscriber stores ---');
    resolve(TOKEN_ThemeStore);
    const toasts = resolve(TOKEN_ToastStore) as ToastStore;
    const audit = resolve(TOKEN_AuditLogStore) as AuditLogStore;
    const lists = resolve(TOKEN_TodoListsStore) as TodoListsStore;

    expect(() => assertBootSubscribers(resolve(TOKEN_IAppBus) as AppBus)).not.toThrow();

    narrate(logger);
    logger.info('--- boot: resolve AppStore (starts nav + keyboard, publishes initial URL) ---');
    resolve(TOKEN_AppStore);

    await waitFor(() => !lists.isHydrating, 'hydration');
    expect(lists.lists.map((l) => l.name)).toEqual(['Groceries', 'Reading']);

    // One real keydown, five objects react through the bus, none importing another.
    logger.info('--- step 1: press "n" to add a list ---');
    prompt.next = 'Books';
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', bubbles: true }));
    await waitFor(
      () => lists.currentList?.name === 'Books',
      'list created + selected via keyboard',
    );
    expect(prompt.asked).toContain('New list name?');

    const books = lists.currentList!;

    logger.info('--- step 2: add an item ---');
    await books.addItem('Read a book');
    expect(books.items.map((i) => i.label)).toEqual(['Read a book']);
    expect((await data.all('items')).length).toBe(1);

    logger.info('--- step 3: toggle the item done ---');
    await books.items[0].toggleDone();
    expect(books.items[0].done).toBe(true);

    logger.info('--- step 4: remove the item ---');
    await books.removeItem(books.items[0].id);
    expect(books.items.length).toBe(0);

    // The payoff: audit log and toasts came from stores that only subscribed to the bus. They never
    // touched the todo stores.
    expect(audit.entries.map((e) => e.message)).toEqual([
      'created "Read a book"',
      'updated "Read a book"',
      'deleted "Read a book"',
    ]);
    expect(toasts.toasts.map((t) => t.message)).toEqual(['New list: Books', 'Added']);
    expect(logger.lines.some((l) => l.includes('TODO_PERSISTED'))).toBe(true);
  });

  it('resolves transients fresh and singletons cached through the locator, with nested injection', async () => {
    boot();

    expect(resolve(TOKEN_ToastStore)).toBe(resolve(TOKEN_ToastStore)); // singleton: same instance
    const a = resolve(TOKEN_TodoListStore);
    const b = resolve(TOKEN_TodoListStore);
    expect(a).not.toBe(b); // transient: fresh instance per resolve

    // Driving addItem proves the transient got its services AND a working child-transient factory:
    // makeItem() -> resolve(TOKEN_TodoItemStore), itself another transient.
    a.init('list-a', 'Locator list');
    await a.addItem('made via the locator');
    expect(a.items.length).toBe(1);
    expect(a.items[0]).toBeInstanceOf(TodoItemStore);
    expect(b.items.length).toBe(0);
  });
});
