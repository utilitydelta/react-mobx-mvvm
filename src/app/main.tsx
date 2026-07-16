import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { resolve } from '@/infrastructure/container';
import { ud_di } from './di';
import { assertBootSubscribers } from './bootSubscribers';
import { type AppBus, TOKEN_IAppBus } from '@/services/AppBus';
import { TOKEN_BusNarrator } from '@/services/BusNarrator';
import { type MetricsRegistry, TOKEN_IMetrics } from '@/services/Metrics';
import { RingBufferTraceSink, TOKEN_ITrace, type Trace } from '@/services/Trace';
import { AppView } from '@/views/AppView';
import { ErrorBoundaryView } from '@/views/ErrorBoundaryView';
import { TOKEN_AppStore } from '@/views/AppStore';
import { TOKEN_ThemeStore } from '@/views/ThemeStore';
import { TOKEN_ToastStore } from '@/views/ToastStore';
import { TOKEN_AuditLogStore } from '@/views/AuditLogStore';
import { TOKEN_TodoListsStore } from '@/views/TodoListsStore';

import './index.css';

ud_di();

// Telemetry window hooks, armed for e2e (Playwright sets navigator.webdriver) or an explicit
// ?telemetry=1. Real visitors get a disarmed page: no ring buffer, no globals. Armed before
// anything resolves so the ring buffer captures the timeline from seq 0.
if (navigator.webdriver || new URLSearchParams(location.search).get('telemetry') === '1') {
  const ring = new RingBufferTraceSink();
  (resolve(TOKEN_ITrace) as Trace).addSink(ring);
  const w = window as unknown as { __telemetry?: RingBufferTraceSink; __metrics?: MetricsRegistry };
  w.__telemetry = ring;
  w.__metrics = resolve(TOKEN_IMetrics) as MetricsRegistry;
}

// Narrator first, before any store: constructor-time publishes (ThemeStore's THEME_CHANGED)
// land on the timeline, and each event is narrated before its handlers run.
resolve(TOKEN_BusNarrator);

// Subscribers before any publisher. AppStore's constructor calls nav.start(), which publishes
// URL_CHANGED; if TodoListsStore isn't alive yet that boot event drops silently and a
// deep-linked URL never selects its list (INVARIANTS rule 20).
resolve(TOKEN_ThemeStore);
resolve(TOKEN_ToastStore);
resolve(TOKEN_AuditLogStore);
resolve(TOKEN_TodoListsStore);

// Fail loud if a required subscriber was never wired, instead of dropping its events at runtime.
// narratorHandlers=1 pairs with the narrator resolve above: it discounts the narrator's own
// subscription, so a store-less event still fails here instead of hiding behind the narrator.
assertBootSubscribers(resolve(TOKEN_IAppBus) as AppBus, undefined, 1);

// Publisher last: nav.start() now reaches the live subscribers above.
resolve(TOKEN_AppStore);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundaryView>
      <AppView />
    </ErrorBoundaryView>
  </StrictMode>,
);
