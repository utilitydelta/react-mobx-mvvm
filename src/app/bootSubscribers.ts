import { type AppBus, type AppBusEvents, BUS_SUBSCRIBER_POLICY } from '@/services/AppBus';
import { InvariantError } from '@/domain/errors';

// The bus drops a publish with no handlers silently. These events must have one by boot (rule 20).
export const BOOT_REQUIRED_SUBSCRIBERS: readonly (keyof AppBusEvents)[] = (
  Object.keys(BUS_SUBSCRIBER_POLICY) as (keyof AppBusEvents)[]
).filter((event) => BUS_SUBSCRIBER_POLICY[event] === 'required');

// narratorHandlers discounts the BusNarrator's own subscription; main.tsx passes 1.
export function assertBootSubscribers(
  bus: AppBus,
  events: readonly (keyof AppBusEvents)[] = BOOT_REQUIRED_SUBSCRIBERS,
  narratorHandlers = 0,
): void {
  const missing = events.filter((event) => bus.handlerCount(event) <= narratorHandlers);
  if (missing.length > 0) {
    throw new InvariantError(
      `Boot subscriber check failed: no handler registered for ${missing.join(', ')}. ` +
        `A singleton that subscribes to the bus must be eager-resolved in main.tsx before render ` +
        `(see INVARIANTS rule 20).`,
    );
  }
}
