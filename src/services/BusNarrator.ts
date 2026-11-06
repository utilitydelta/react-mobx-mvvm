import { token } from '@/infrastructure/container';
import { type AppBus, type AppBusEvents, BUS_SUBSCRIBER_POLICY } from './AppBus';
import { type ITrace } from './Trace';

// Puts every bus event on the trace, and traces bus.zero_handlers when a 'required' event reaches
// nobody but the narrator. Resolve it before any store (main.tsx) so boot publishes are captured.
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
