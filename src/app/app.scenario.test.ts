import { afterEach, describe, expect, it } from 'vitest';

import { registerSingleton, reset, resolve } from '@/infrastructure/container';
import { ud_di } from './di';
import { assertBootSubscribers } from './bootSubscribers';

import { TOKEN_AppBus, TOKEN_IAppBus } from '@/services/AppBus';
import { TOKEN_BusNarrator } from '@/services/BusNarrator';
import { FakeClock, TOKEN_IClock } from '@/services/Clock';
import { SequentialIdGen, TOKEN_IIdGen } from '@/services/IdGen';
import { CaptureLogger, TOKEN_ILogger } from '@/services/Logger';
import { InMemoryLocalData, TOKEN_ILocalData } from '@/services/LocalData';
import { InMemoryDomPrompt, TOKEN_IDomPrompt } from '@/services/DomPrompt';
import { InMemoryDomTheme, TOKEN_IDomTheme } from '@/services/DomTheme';
import {
  InMemoryDomUnhandledErrors,
  TOKEN_IDomUnhandledErrors,
} from '@/services/DomUnhandledErrors';
import { InMemoryDomKeyboard, TOKEN_IDomKeyboard } from '@/services/DomKeyboard';
import { InMemoryDomNavigation, TOKEN_IDomNavigation } from '@/services/DomNavigation';
import { InMemoryLocalStorage, TOKEN_ILocalStorage } from '@/services/LocalStorage';
import { RecordingTraceSink, TOKEN_ITrace, Trace } from '@/services/Trace';

import { TOKEN_AppStore } from '@/views/AppStore';
import { TOKEN_AuditLogStore, type AuditLogStore } from '@/views/AuditLogStore';
import { TOKEN_ThemeStore } from '@/views/ThemeStore';
import { TOKEN_ToastStore, type ToastStore } from '@/views/ToastStore';
import { TOKEN_TodoListsStore, type TodoListsStore } from '@/views/TodoListsStore';
import { TodoItemStore } from '@/views/transient/TodoItemStore';
import { TOKEN_TodoListStore } from '@/views/transient/TodoListStore';

// Production graph, fakes at the platform leaves; the narrator writes to a recording sink.
function boot() {
  const logger = new CaptureLogger();
  const data = new InMemoryLocalData();
  const prompt = new InMemoryDomPrompt();
  const timeline = new RecordingTraceSink(logger);

  ud_di();
  registerSingleton(TOKEN_ILogger, () => logger);
  registerSingleton(TOKEN_ILocalData, () => data);
  registerSingleton(TOKEN_IClock, () => new FakeClock());
  registerSingleton(TOKEN_IIdGen, () => new SequentialIdGen());
  registerSingleton(TOKEN_IDomPrompt, () => prompt);
  registerSingleton(TOKEN_IDomTheme, () => new InMemoryDomTheme());
  registerSingleton(TOKEN_ITrace, () => new Trace(timeline));
  registerSingleton(TOKEN_ILocalStorage, () => new InMemoryLocalStorage());
  registerSingleton(TOKEN_IDomUnhandledErrors, () => new InMemoryDomUnhandledErrors());
  registerSingleton(TOKEN_IDomNavigation, (r) => new InMemoryDomNavigation(r(TOKEN_IAppBus)));
  const keyboard = new InMemoryDomKeyboard(resolve(TOKEN_IAppBus));
  registerSingleton(TOKEN_IDomKeyboard, () => keyboard);

  return { logger, data, prompt, timeline, keyboard };
}

async function waitFor(cond: () => boolean, label: string): Promise<void> {
  for (let i = 0; i < 200 && !cond(); i++) await new Promise((r) => setTimeout(r, 0));
  if (!cond()) throw new Error(`waitFor timed out: ${label}`);
}

afterEach(() => reset());

describe('app scenario (end-to-end choreography, no DOM render)', () => {
  it('plays the whole todo journey across stores through the bus', async () => {
    const { logger, data, prompt, timeline, keyboard } = boot();

    logger.info('--- boot: resolve narrator + subscriber stores ---');
    resolve(TOKEN_BusNarrator);
    resolve(TOKEN_ThemeStore);
    const toasts = resolve(TOKEN_ToastStore) as ToastStore;
    const audit = resolve(TOKEN_AuditLogStore) as AuditLogStore;
    const lists = resolve(TOKEN_TodoListsStore) as TodoListsStore;

    expect(() => assertBootSubscribers(resolve(TOKEN_AppBus), undefined, 1)).not.toThrow();

    logger.info('--- boot: resolve AppStore (starts nav + keyboard, publishes initial URL) ---');
    resolve(TOKEN_AppStore);

    await waitFor(() => lists.loadState !== 'hydrating', 'hydration');
    expect(lists.lists.map((l) => l.name)).toEqual(['Groceries', 'Reading']);

    logger.info('--- step 1: press "n" to add a list ---');
    prompt.next = 'Books';
    keyboard.press('n');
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

    // THEME_CHANGED is 'quiet-ok': narrated, but no zero-handlers alarm.
    logger.info('--- step 5: press "d" to toggle the theme ---');
    keyboard.press('d');
    await waitFor(() => timeline.names().includes('bus.THEME_CHANGED'), 'theme narrated');

    expect(audit.entries.map((e) => e.message)).toEqual([
      'created "Read a book"',
      'updated "Read a book"',
      'deleted "Read a book"',
    ]);
    expect(toasts.toasts.map((t) => t.message)).toEqual(['New list: Books', 'Added']);
    expect(timeline.names()).toContain('bus.TODO_PERSISTED');
    expect(timeline.names()).not.toContain('bus.zero_handlers'); // every event had a live handler
  });

  it('resolves transients fresh and singletons cached through the locator, with nested injection', async () => {
    boot();

    expect(resolve(TOKEN_ToastStore)).toBe(resolve(TOKEN_ToastStore)); // singleton: same instance
    const a = resolve(TOKEN_TodoListStore);
    const b = resolve(TOKEN_TodoListStore);
    expect(a).not.toBe(b); // transient: fresh instance per resolve

    a.init('list-a', 'Locator list');
    await a.addItem('made via the locator');
    expect(a.items.length).toBe(1);
    expect(a.items[0]).toBeInstanceOf(TodoItemStore);
    expect(b.items.length).toBe(0);
  });
});
