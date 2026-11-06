import { afterEach, describe, expect, it } from 'vitest';
import {
  isRegistered,
  registerSingleton,
  reset,
  resolve,
  type Token,
} from '@/infrastructure/container';
import { ud_di } from './di';

import { TOKEN_AppBus, TOKEN_IAppBus } from '@/services/AppBus';
import { TOKEN_IClock } from '@/services/Clock';
import { InMemoryDomKeyboard, TOKEN_IDomKeyboard } from '@/services/DomKeyboard';
import { InMemoryDomNavigation, TOKEN_IDomNavigation } from '@/services/DomNavigation';
import { InMemoryDomPrompt, TOKEN_IDomPrompt } from '@/services/DomPrompt';
import { InMemoryDomTheme, TOKEN_IDomTheme } from '@/services/DomTheme';
import {
  InMemoryDomUnhandledErrors,
  TOKEN_IDomUnhandledErrors,
} from '@/services/DomUnhandledErrors';
import { TOKEN_IIdGen } from '@/services/IdGen';
import { InMemoryLocalData, TOKEN_ILocalData } from '@/services/LocalData';
import { InMemoryLocalStorage, TOKEN_ILocalStorage } from '@/services/LocalStorage';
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

// Platform leaves get fakes (no DOM in Node); e2e proves the real ones.
const PLATFORM_TOKENS: Token<unknown>[] = [
  TOKEN_ILocalData,
  TOKEN_ILocalStorage,
  TOKEN_IDomNavigation,
  TOKEN_IDomKeyboard,
  TOKEN_IDomPrompt,
  TOKEN_IDomTheme,
  TOKEN_IDomUnhandledErrors,
];

// Checks ud_di() registered each token before faking it, so a fake cannot mask a gap.
function bootProductionGraph(initialPath = '/'): void {
  ud_di();
  for (const t of PLATFORM_TOKENS) {
    if (!isRegistered(t)) throw new Error(`ud_di() never registered ${String(t)}`);
  }
  registerSingleton(TOKEN_ILocalData, () => new InMemoryLocalData());
  registerSingleton(TOKEN_ILocalStorage, () => new InMemoryLocalStorage());
  registerSingleton(
    TOKEN_IDomNavigation,
    (r) => new InMemoryDomNavigation(r(TOKEN_IAppBus), initialPath),
  );
  registerSingleton(TOKEN_IDomKeyboard, (r) => new InMemoryDomKeyboard(r(TOKEN_IAppBus)));
  registerSingleton(TOKEN_IDomPrompt, () => new InMemoryDomPrompt());
  registerSingleton(TOKEN_IDomTheme, () => new InMemoryDomTheme());
  registerSingleton(TOKEN_IDomUnhandledErrors, () => new InMemoryDomUnhandledErrors());
}

describe('ud_di()', () => {
  afterEach(() => reset());

  it('every public token resolves without throwing', () => {
    bootProductionGraph();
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
    expect(() => resolve(TOKEN_IDomUnhandledErrors)).not.toThrow();
    expect(() => resolve(TOKEN_AppStore)).not.toThrow();
    expect(() => resolve(TOKEN_ThemeStore)).not.toThrow();
    expect(() => resolve(TOKEN_ToastStore)).not.toThrow();
    expect(() => resolve(TOKEN_AuditLogStore)).not.toThrow();
    expect(() => resolve(TOKEN_TodoListsStore)).not.toThrow();
  });

  it('the eager-resolve set in main.tsx satisfies the boot subscriber check', () => {
    bootProductionGraph();
    resolve(TOKEN_BusNarrator);
    resolve(TOKEN_AppStore);
    resolve(TOKEN_ThemeStore);
    resolve(TOKEN_ToastStore);
    resolve(TOKEN_AuditLogStore);
    resolve(TOKEN_TodoListsStore);

    expect(() => assertBootSubscribers(resolve(TOKEN_AppBus), undefined, 1)).not.toThrow();
  });

  it('the boot subscriber check fails when the eager-resolves are skipped', () => {
    bootProductionGraph();
    expect(() => assertBootSubscribers(resolve(TOKEN_AppBus))).toThrow(InvariantError);
  });

  // Deep-link regression: resolving AppStore before its subscribers drops the boot URL_CHANGED.
  it('a cold load of /list/<id> selects the list when boot order resolves subscribers first', () => {
    bootProductionGraph('/list/abc');
    const todoLists = resolve(TOKEN_TodoListsStore) as TodoListsStore;
    resolve(TOKEN_ThemeStore);
    resolve(TOKEN_ToastStore);
    resolve(TOKEN_AuditLogStore);
    resolve(TOKEN_AppStore); // publisher last: nav.start() now reaches the live subscriber

    expect(todoLists.currentListId).toBe('abc');
  });
});
