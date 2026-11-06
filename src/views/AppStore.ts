import { token } from '@/infrastructure/container';
import { type IAppBus } from '@/services/AppBus';
import { type IDomKeyboard } from '@/services/DomKeyboard';
import { type IDomNavigation } from '@/services/DomNavigation';
import { type IDomUnhandledErrors } from '@/services/DomUnhandledErrors';
import { type ILogger } from '@/services/Logger';

// Starts the document-level listeners. Resolved last in main.tsx (rule 20).
export class AppStore {
  constructor(
    nav: IDomNavigation,
    keyboard: IDomKeyboard,
    unhandled: IDomUnhandledErrors,
    private logger: ILogger,
    private bus: IAppBus,
  ) {
    unhandled.start(this.onUnhandled);
    keyboard.start();
    nav.start();
  }

  private onUnhandled = (error: unknown): void => {
    this.logger.error('Unhandled error', error);
    const message = error instanceof Error ? error.message : String(error);
    this.bus.toast('error', `Something went wrong: ${message}`);
  };
}

export const TOKEN_AppStore = token<AppStore>('AppStore');
