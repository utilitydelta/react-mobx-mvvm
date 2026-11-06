import { registerSingleton, registerTransient, resolve } from '@/infrastructure/container';

import { AppBus, TOKEN_AppBus, TOKEN_IAppBus } from '@/services/AppBus';
import { BusNarrator, TOKEN_BusNarrator } from '@/services/BusNarrator';
import { Clock, TOKEN_IClock } from '@/services/Clock';
import { DomKeyboard, TOKEN_IDomKeyboard } from '@/services/DomKeyboard';
import { DomNavigation, TOKEN_IDomNavigation } from '@/services/DomNavigation';
import { DomPrompt, TOKEN_IDomPrompt } from '@/services/DomPrompt';
import { DomTheme, TOKEN_IDomTheme } from '@/services/DomTheme';
import { DomUnhandledErrors, TOKEN_IDomUnhandledErrors } from '@/services/DomUnhandledErrors';
import { IdGen, TOKEN_IIdGen } from '@/services/IdGen';
import { LocalData, TOKEN_ILocalData } from '@/services/LocalData';
import { LocalStorage, TOKEN_ILocalStorage } from '@/services/LocalStorage';
import { Logger, TOKEN_ILogger } from '@/services/Logger';
import {
  APP_METRICS,
  MetricsRegistry,
  TOKEN_IMetrics,
  TOKEN_MetricsRegistry,
} from '@/services/Metrics';
import { ConsoleTraceSink, TOKEN_ITrace, TOKEN_Trace, Trace } from '@/services/Trace';

import { AppStore, TOKEN_AppStore } from '@/views/AppStore';
import { AuditLogStore, TOKEN_AuditLogStore } from '@/views/AuditLogStore';
import { ThemeStore, TOKEN_ThemeStore } from '@/views/ThemeStore';
import { ToastStore, TOKEN_ToastStore } from '@/views/ToastStore';
import { TodoListsStore, TOKEN_TodoListsStore } from '@/views/TodoListsStore';
import { TodoItemStore, TOKEN_TodoItemStore } from '@/views/transient/TodoItemStore';
import { TodoListStore, TOKEN_TodoListStore } from '@/views/transient/TodoListStore';

// The only place register* is called.
export function ud_di(): void {
  registerSingleton(TOKEN_ILogger, () => new Logger());
  registerSingleton(TOKEN_MetricsRegistry, () => new MetricsRegistry(APP_METRICS));
  registerSingleton(TOKEN_IMetrics, (r) => r(TOKEN_MetricsRegistry));
  registerSingleton(TOKEN_Trace, (r) => new Trace(new ConsoleTraceSink(r(TOKEN_ILogger))));
  registerSingleton(TOKEN_ITrace, (r) => r(TOKEN_Trace));
  registerSingleton(TOKEN_AppBus, (r) => new AppBus(r(TOKEN_ILogger), r(TOKEN_IMetrics)));
  registerSingleton(TOKEN_IAppBus, (r) => r(TOKEN_AppBus));
  registerSingleton(TOKEN_BusNarrator, (r) => new BusNarrator(r(TOKEN_AppBus), r(TOKEN_ITrace)));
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
  registerSingleton(TOKEN_IDomUnhandledErrors, () => new DomUnhandledErrors());

  registerSingleton(
    TOKEN_AppStore,
    (r) =>
      new AppStore(
        r(TOKEN_IDomNavigation),
        r(TOKEN_IDomKeyboard),
        r(TOKEN_IDomUnhandledErrors),
        r(TOKEN_ILogger),
        r(TOKEN_IAppBus),
      ),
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
