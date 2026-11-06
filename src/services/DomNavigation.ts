import { token } from '@/infrastructure/container';
import { type IAppBus } from './AppBus';
import { type ILogger } from './Logger';

export interface IDomNavigation {
  push(path: string): void;
  get path(): string;
  start(): void;
  reload(): void;
}

export const TOKEN_IDomNavigation = token<IDomNavigation>('IDomNavigation');

export class DomNavigation implements IDomNavigation {
  private started = false;

  constructor(
    private bus: IAppBus,
    private logger: ILogger,
  ) {}

  start(): void {
    if (this.started) return;
    this.started = true;
    window.addEventListener('popstate', () => {
      this.bus.urlChanged(this.path);
    });
    this.logger.info('DomNavigation started at', this.path);
    this.bus.urlChanged(this.path);
  }

  push(path: string): void {
    this.logger.debug('nav.push', path);
    history.pushState(null, '', path);
    this.bus.urlChanged(path);
  }

  reload(): void {
    window.location.reload();
  }

  get path(): string {
    return window.location.pathname + window.location.search;
  }
}

/** Test fake: the URL is a field. Publishes URL_CHANGED exactly where the real one does. */
export class InMemoryDomNavigation implements IDomNavigation {
  private started = false;

  constructor(
    private bus: IAppBus,
    private _path = '/',
  ) {}

  start(): void {
    if (this.started) return;
    this.started = true;
    this.bus.urlChanged(this._path);
  }

  push(path: string): void {
    this._path = path;
    this.bus.urlChanged(path);
  }

  reload(): void {}

  get path(): string {
    return this._path;
  }
}
