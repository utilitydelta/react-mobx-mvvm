import { token } from '@/infrastructure/container';
import { type AppBus, type AppBusEvents, BUS_SUBSCRIBER_POLICY } from './AppBus';
import { type ITrace } from './Trace';

/**
 * Feeds every bus event onto the trace timeline. Takes the concrete AppBus for handlerCount:
 * when a 'required' event (BUS_SUBSCRIBER_POLICY) reaches nobody but the narrator (count 1),
 * the publish would have been rule 20's silent drop, so bus.zero_handlers makes it visible at
 * runtime. 'quiet-ok' events never alarm; a false alarm on a designed-quiet event is exactly
 * the confident wrong diagnosis the narrator exists to prevent.
 *
 * Resolve it in main.tsx before every store: constructor-time publishes (ThemeStore's
 * THEME_CHANGED) land on the timeline, and each event is narrated before its handlers run, so
 * synchronous nested publishes read in causal order. assertBootSubscribers takes the narrator's
 * subscriptions into account via its narratorHandlers offset.
 */
export class BusNarrator {
  constructor(bus: AppBus, trace: ITrace) {
    for (const event of Object.keys(BUS_SUBSCRIBER_POLICY) as (keyof AppBusEvents)[]) {
      bus.subscribe(event, (data) => {
        trace.event(`bus.${event}`, data);
        if (BUS_SUBSCRIBER_POLICY[event] === 'required' && bus.handlerCount(event) === 1) {
          trace.event('bus.zero_handlers', { event });
        }
      });
    }
  }
}

export const TOKEN_BusNarrator = token<BusNarrator>('BusNarrator');
