import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { resolve } from '@/infrastructure/container';
import { ud_di } from './di';
import { assertBootSubscribers } from './bootSubscribers';
import { TOKEN_AppBus } from '@/services/AppBus';
import { TOKEN_BusNarrator } from '@/services/BusNarrator';
import { type MetricsRegistry, TOKEN_MetricsRegistry } from '@/services/Metrics';
import { RingBufferTraceSink, TOKEN_Trace } from '@/services/Trace';
import { AppView } from '@/views/AppView';
import { ErrorBoundaryView } from '@/views/ErrorBoundaryView';
import { TOKEN_AppStore } from '@/views/AppStore';
import { TOKEN_ThemeStore } from '@/views/ThemeStore';
import { TOKEN_ToastStore } from '@/views/ToastStore';
import { TOKEN_AuditLogStore } from '@/views/AuditLogStore';
import { TOKEN_TodoListsStore } from '@/views/TodoListsStore';

import './index.css';

ud_di();

// Telemetry globals for e2e (navigator.webdriver) or ?telemetry=1 only. Armed before any resolve.
if (navigator.webdriver || new URLSearchParams(location.search).get('telemetry') === '1') {
  const ring = new RingBufferTraceSink();
  resolve(TOKEN_Trace).addSink(ring);
  const w = window as unknown as { __telemetry?: RingBufferTraceSink; __metrics?: MetricsRegistry };
  w.__telemetry = ring;
  w.__metrics = resolve(TOKEN_MetricsRegistry);
}

// Boot order is load-bearing (INVARIANTS rule 20): narrator, subscribers, check, publisher last.
resolve(TOKEN_BusNarrator);

resolve(TOKEN_ThemeStore);
resolve(TOKEN_ToastStore);
resolve(TOKEN_AuditLogStore);
resolve(TOKEN_TodoListsStore);

assertBootSubscribers(resolve(TOKEN_AppBus), undefined, 1);

// AppStore starts navigation, which publishes the initial URL_CHANGED.
resolve(TOKEN_AppStore);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundaryView>
      <AppView />
    </ErrorBoundaryView>
  </StrictMode>,
);
