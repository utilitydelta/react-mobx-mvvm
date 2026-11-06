import { makeAutoObservable } from 'mobx';
import { token } from '@/infrastructure/container';
import { type IAppBus } from '@/services/AppBus';
import { type IDomTheme } from '@/services/DomTheme';
import { type ILocalStorage } from '@/services/LocalStorage';

const STORAGE_KEY = 'theme';

export class ThemeStore {
  private _theme: 'light' | 'dark' = 'light';

  constructor(
    private bus: IAppBus,
    private storage: ILocalStorage,
    private domTheme: IDomTheme,
  ) {
    makeAutoObservable(this);
    this.hydrate();
    bus.subscribe('KEY_DOWN', this.onKeyDown);
  }

  get theme(): 'light' | 'dark' {
    return this._theme;
  }

  get isDark(): boolean {
    return this._theme === 'dark';
  }

  toggle = (): void => {
    this.setTheme(this._theme === 'dark' ? 'light' : 'dark');
  };

  setTheme = (theme: 'light' | 'dark'): void => {
    this.apply(theme);
    this.storage.set(STORAGE_KEY, theme);
  };

  // Only an explicit choice is saved. Until then the theme follows the OS.
  private hydrate(): void {
    const stored = this.storage.get(STORAGE_KEY);
    if (stored === 'dark' || stored === 'light') {
      this.apply(stored);
      return;
    }
    this.apply(this.domTheme.systemPrefersDark() ? 'dark' : 'light');
    this.domTheme.onSystemPreferenceChanged((isDark) => {
      if (this.storage.get(STORAGE_KEY) === null) this.apply(isDark ? 'dark' : 'light');
    });
  }

  private apply(theme: 'light' | 'dark'): void {
    this._theme = theme;
    this.domTheme.applyDarkClass(theme === 'dark');
    this.bus.themeChanged(theme);
  }

  private onKeyDown = (data: { key: string; ctrl: boolean; meta: boolean }): void => {
    if (data.key === 'd' && !data.ctrl && !data.meta) {
      this.toggle();
    }
  };
}

export const TOKEN_ThemeStore = token<ThemeStore>('ThemeStore');
