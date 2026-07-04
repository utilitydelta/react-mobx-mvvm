import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { resolve } from '@/infrastructure/container';
import { ud_di } from './di';
import { assertBootSubscribers } from './bootSubscribers';
import { type AppBus, TOKEN_IAppBus } from '@/services/AppBus';
import { AppView } from '@/views/AppView';
import { ErrorBoundaryView } from '@/views/ErrorBoundaryView';
import { TOKEN_AppStore } from '@/views/AppStore';
import { TOKEN_ThemeStore } from '@/views/ThemeStore';
import { TOKEN_ToastStore } from '@/views/ToastStore';
import { TOKEN_AuditLogStore } from '@/views/AuditLogStore';
import { TOKEN_TodoListsStore } from '@/views/TodoListsStore';

import './index.css';

ud_di();

// Subscribers first, before any publisher. AppStore's constructor calls nav.start(), which
// publishes URL_CHANGED; if TodoListsStore isn't alive yet that boot event drops silently and a
// deep-linked URL never selects its list (INVARIANTS rule 20).
resolve(TOKEN_ThemeStore);
resolve(TOKEN_ToastStore);
resolve(TOKEN_AuditLogStore);
resolve(TOKEN_TodoListsStore);

// Fail loud if a required subscriber was never wired, instead of dropping its events at runtime.
assertBootSubscribers(resolve(TOKEN_IAppBus) as AppBus);

// Publisher last: nav.start() now reaches the live subscribers above.
resolve(TOKEN_AppStore);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundaryView>
      <AppView />
    </ErrorBoundaryView>
  </StrictMode>,
);
