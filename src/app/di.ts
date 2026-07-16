import { registerSingleton, registerTransient, resolve } from '@/infrastructure/container';

import { AppBus, TOKEN_IAppBus } from '@/services/AppBus';
import { BusNarrator, TOKEN_BusNarrator } from '@/services/BusNarrator';
import { Clock, TOKEN_IClock } from '@/services/Clock';
import { DomKeyboard, TOKEN_IDomKeyboard } from '@/services/DomKeyboard';
import { DomNavigation, TOKEN_IDomNavigation } from '@/services/DomNavigation';
import { DomPrompt, TOKEN_IDomPrompt } from '@/services/DomPrompt';
import { DomTheme, TOKEN_IDomTheme } from '@/services/DomTheme';
import { IdGen, TOKEN_IIdGen } from '@/services/IdGen';
import { LocalData, TOKEN_ILocalData } from '@/services/LocalData';
import { LocalStorage, TOKEN_ILocalStorage } from '@/services/LocalStorage';
import { Logger, TOKEN_ILogger } from '@/services/Logger';
import { APP_METRICS, MetricsRegistry, TOKEN_IMetrics } from '@/services/Metrics';
import { ConsoleTraceSink, TOKEN_ITrace, Trace } from '@/services/Trace';

import { AppStore, TOKEN_AppStore } from '@/views/AppStore';
import { AuditLogStore, TOKEN_AuditLogStore } from '@/views/AuditLogStore';
import { ThemeStore, TOKEN_ThemeStore } from '@/views/ThemeStore';
import { ToastStore, TOKEN_ToastStore } from '@/views/ToastStore';
import { TodoListsStore, TOKEN_TodoListsStore } from '@/views/TodoListsStore';
import { TodoItemStore, TOKEN_TodoItemStore } from '@/views/transient/TodoItemStore';
import { TodoListStore, TOKEN_TodoListStore } from '@/views/transient/TodoListStore';

// The ONLY place register* is called. The dependency graph is visible here.
export function ud_di(): void {
  registerSingleton(TOKEN_ILogger, () => new Logger());
  registerSingleton(TOKEN_IMetrics, () => new MetricsRegistry(APP_METRICS));
  registerSingleton(TOKEN_ITrace, (r) => new Trace(new ConsoleTraceSink(r(TOKEN_ILogger))));
  registerSingleton(TOKEN_IAppBus, (r) => new AppBus(r(TOKEN_ILogger), r(TOKEN_IMetrics)));
  registerSingleton(
    TOKEN_BusNarrator,
    (r) => new BusNarrator(r(TOKEN_IAppBus) as AppBus, r(TOKEN_ITrace)),
  );
  registerSingleton(TOKEN_IClock, () => new Clock());
  registerSingleton(TOKEN_IIdGen, () => new IdGen());
  registerSingleton(TOKEN_ILocalStorage, () => new LocalStorage());
  registerSingleton(TOKEN_IDomTheme, () => new DomTheme());
  registerSingleton(
    TOKEN_ILocalData,
    (r) => new LocalData(r(TOKEN_IClock), r(TOKEN_ILogger), r(TOKEN_IMetrics)),
  );
  registerSingleton(
    TOKEN_IDomNavigation,
    (r) => new DomNavigation(r(TOKEN_IAppBus), r(TOKEN_ILogger)),
  );
  registerSingleton(TOKEN_IDomKeyboard, (r) => new DomKeyboard(r(TOKEN_IAppBus)));
  registerSingleton(TOKEN_IDomPrompt, () => new DomPrompt());

  registerSingleton(
    TOKEN_AppStore,
    (r) => new AppStore(r(TOKEN_IDomNavigation), r(TOKEN_IDomKeyboard)),
  );
  registerSingleton(
    TOKEN_ThemeStore,
    (r) => new ThemeStore(r(TOKEN_IAppBus), r(TOKEN_ILocalStorage), r(TOKEN_IDomTheme)),
  );
  registerSingleton(TOKEN_ToastStore, (r) => new ToastStore(r(TOKEN_IAppBus), r(TOKEN_IIdGen)));
  registerSingleton(
    TOKEN_AuditLogStore,
    (r) => new AuditLogStore(r(TOKEN_IAppBus), r(TOKEN_IClock)),
  );

  registerTransient(
    TOKEN_TodoItemStore,
    (r) => new TodoItemStore(r(TOKEN_IAppBus), r(TOKEN_ILocalData)),
  );
  registerTransient(
    TOKEN_TodoListStore,
    (r) =>
      new TodoListStore(r(TOKEN_IAppBus), r(TOKEN_ILocalData), r(TOKEN_IIdGen), () =>
        resolve(TOKEN_TodoItemStore),
      ),
  );
  registerSingleton(
    TOKEN_TodoListsStore,
    (r) =>
      new TodoListsStore(
        r(TOKEN_IAppBus),
        r(TOKEN_IIdGen),
        r(TOKEN_IDomNavigation),
        r(TOKEN_IDomPrompt),
        r(TOKEN_ILocalData),
        () => resolve(TOKEN_TodoListStore),
      ),
  );
}
