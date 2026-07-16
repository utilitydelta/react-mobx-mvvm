// Stubbing platform APIs that jsdom doesn't implement so the real Dom* / LocalData wrappers
// can construct. This is the ONE place global stubs are acceptable: testing the wrappers
// themselves end-to-end. Every other test uses the in-memory fakes and doesn't need this.
import 'fake-indexeddb/auto';

import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { reset, resolve } from '@/infrastructure/container';
import { ud_di } from './di';

beforeAll(() => {
  if (!window.matchMedia) {
    window.matchMedia = (query: string) =>
      ({
        matches: false,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }) as MediaQueryList;
  }
});

import { type AppBus, TOKEN_IAppBus } from '@/services/AppBus';
import { TOKEN_IClock } from '@/services/Clock';
import { TOKEN_IDomKeyboard } from '@/services/DomKeyboard';
import { TOKEN_IDomNavigation } from '@/services/DomNavigation';
import { TOKEN_IDomPrompt } from '@/services/DomPrompt';
import { TOKEN_IDomTheme } from '@/services/DomTheme';
import { TOKEN_IIdGen } from '@/services/IdGen';
import { TOKEN_ILocalData } from '@/services/LocalData';
import { TOKEN_ILocalStorage } from '@/services/LocalStorage';
import { TOKEN_ILogger } from '@/services/Logger';
import { TOKEN_IMetrics } from '@/services/Metrics';
import { TOKEN_ITrace } from '@/services/Trace';
import { TOKEN_BusNarrator } from '@/services/BusNarrator';

import { TOKEN_AppStore } from '@/views/AppStore';
import { TOKEN_AuditLogStore } from '@/views/AuditLogStore';
import { TOKEN_ThemeStore } from '@/views/ThemeStore';
import { TOKEN_ToastStore } from '@/views/ToastStore';
import { TOKEN_TodoListsStore } from '@/views/TodoListsStore';
import { assertBootSubscribers } from './bootSubscribers';
import { InvariantError } from '@/domain/errors';
import type { TodoListsStore } from '@/views/TodoListsStore';

// Insurance against silent registration drift: if a new token is added without a corresponding
// register* line in ud_di(), this test fails. Every test elsewhere bypasses the container by
// construction; only this one proves the production graph actually resolves end to end.
describe('ud_di()', () => {
  afterEach(() => reset());

  it('every public token resolves without throwing', () => {
    ud_di();
    expect(() => resolve(TOKEN_ILogger)).not.toThrow();
    expect(() => resolve(TOKEN_IAppBus)).not.toThrow();
    expect(() => resolve(TOKEN_IMetrics)).not.toThrow();
    expect(() => resolve(TOKEN_ITrace)).not.toThrow();
    expect(() => resolve(TOKEN_BusNarrator)).not.toThrow();
    expect(() => resolve(TOKEN_IClock)).not.toThrow();
    expect(() => resolve(TOKEN_IIdGen)).not.toThrow();
    expect(() => resolve(TOKEN_ILocalData)).not.toThrow();
    expect(() => resolve(TOKEN_ILocalStorage)).not.toThrow();
    expect(() => resolve(TOKEN_IDomNavigation)).not.toThrow();
    expect(() => resolve(TOKEN_IDomKeyboard)).not.toThrow();
    expect(() => resolve(TOKEN_IDomPrompt)).not.toThrow();
    expect(() => resolve(TOKEN_IDomTheme)).not.toThrow();
    expect(() => resolve(TOKEN_AppStore)).not.toThrow();
    expect(() => resolve(TOKEN_ThemeStore)).not.toThrow();
    expect(() => resolve(TOKEN_ToastStore)).not.toThrow();
    expect(() => resolve(TOKEN_AuditLogStore)).not.toThrow();
    expect(() => resolve(TOKEN_TodoListsStore)).not.toThrow();
  });

  // The one bug class per-store tests can't catch: each builds its own bus, so only here does the
  // real boot wiring get asserted end to end.
  it('the eager-resolve set in main.tsx satisfies the boot subscriber check', () => {
    ud_di();
    resolve(TOKEN_BusNarrator);
    resolve(TOKEN_AppStore);
    resolve(TOKEN_ThemeStore);
    resolve(TOKEN_ToastStore);
    resolve(TOKEN_AuditLogStore);
    resolve(TOKEN_TodoListsStore);

    // Offset 1 mirrors main.tsx: the narrator's own subscriptions must not clear the bar.
    expect(() =>
      assertBootSubscribers(resolve(TOKEN_IAppBus) as AppBus, undefined, 1),
    ).not.toThrow();
  });

  it('the boot subscriber check fails when the eager-resolves are skipped', () => {
    ud_di();
    // Resolve the bus but none of the subscriber stores: handlers were never registered.
    expect(() => assertBootSubscribers(resolve(TOKEN_IAppBus) as AppBus)).toThrow(InvariantError);
  });

  // Deep-link regression. AppStore's constructor calls nav.start(), which publishes the initial
  // URL_CHANGED. Resolve the subscriber (TodoListsStore) before AppStore or that boot event drops
  // and a cold load of /list/<id> never selects the list. Mirrors main.tsx order; fails on the old.
  it('a cold load of /list/<id> selects the list when boot order resolves subscribers first', () => {
    const original = window.location.pathname + window.location.search;
    history.pushState(null, '', '/list/abc');
    try {
      ud_di();
      const todoLists = resolve(TOKEN_TodoListsStore) as TodoListsStore;
      resolve(TOKEN_ThemeStore);
      resolve(TOKEN_ToastStore);
      resolve(TOKEN_AuditLogStore);
      resolve(TOKEN_AppStore); // publisher last: nav.start() now reaches the live subscriber

      expect(todoLists.currentListId).toBe('abc');
    } finally {
      history.pushState(null, '', original);
    }
  });
});
