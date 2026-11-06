import { NoopMetrics } from '@/services/Metrics';
import { beforeEach, describe, expect, it } from 'vitest';
import { ThemeStore } from './ThemeStore';
import { AppBus } from '@/services/AppBus';
import { SilentLogger } from '@/services/Logger';
import { InMemoryDomTheme } from '@/services/DomTheme';
import { InMemoryLocalStorage } from '@/services/LocalStorage';

describe('ThemeStore', () => {
  let bus: AppBus;
  let storage: InMemoryLocalStorage;
  let domTheme: InMemoryDomTheme;

  function newStore(): ThemeStore {
    return new ThemeStore(bus, storage, domTheme);
  }

  beforeEach(() => {
    bus = new AppBus(new SilentLogger(), new NoopMetrics());
    storage = new InMemoryLocalStorage();
    domTheme = new InMemoryDomTheme();
  });

  it('hydrate prefers the stored value, falling back to systemPrefersDark', () => {
    // Fresh storage per case: hydrate() writes back what it picks, polluting the next one.
    const make = (stored: 'light' | 'dark' | null, systemDark: boolean) => {
      const s = new InMemoryLocalStorage();
      if (stored) s.set('theme', stored);
      const dt = new InMemoryDomTheme();
      dt.systemDark = systemDark;
      return new ThemeStore(new AppBus(new SilentLogger(), new NoopMetrics()), s, dt).theme;
    };
    expect(make('dark', false)).toBe('dark');
    expect(make(null, true)).toBe('dark');
    expect(make(null, false)).toBe('light');
  });

  it('setTheme persists the choice, applies the class, and publishes THEME_CHANGED', () => {
    const seen: Array<'light' | 'dark'> = [];
    bus.subscribe('THEME_CHANGED', (d) => {
      seen.push(d.theme);
    });
    const store = newStore();

    store.setTheme('dark');

    expect(storage.get('theme')).toBe('dark');
    expect(domTheme.lastApplied).toBe(true);
    expect(seen).toContain('dark');
  });

  it('KEY_DOWN "d" toggles; modifiers suppress it', () => {
    const store = newStore();
    store.setTheme('light');

    bus.keyDown({
      key: 'd',
      ctrl: true,
      meta: false,
      shift: false,
      alt: false,
      preventDefault: () => {},
    });
    expect(store.theme).toBe('light');

    bus.keyDown({
      key: 'd',
      ctrl: false,
      meta: false,
      shift: false,
      alt: false,
      preventDefault: () => {},
    });
    expect(store.theme).toBe('dark');
  });

  it('toggle flips light and dark, and isDark follows', () => {
    const store = newStore();
    expect(store.theme).toBe('light');
    expect(store.isDark).toBe(false);
    store.toggle();
    expect(store.theme).toBe('dark');
    expect(store.isDark).toBe(true);
    expect(domTheme.lastApplied).toBe(true);
    store.toggle();
    expect(store.theme).toBe('light');
    expect(domTheme.lastApplied).toBe(false);
  });

  it('ignores a stored value that is not a theme', () => {
    storage.set('theme', 'purple');
    domTheme.systemDark = true;
    expect(newStore().theme).toBe('dark');
    storage.set('theme', 'purple');
    domTheme.systemDark = false;
    expect(newStore().theme).toBe('light');
  });

  it('follows the OS without saving it, until the user picks a theme', () => {
    domTheme.systemDark = true;
    const store = newStore();
    expect(store.theme).toBe('dark');
    expect(storage.get('theme')).toBeNull();

    domTheme.triggerSystemChange(false);
    expect(store.theme).toBe('light');

    store.setTheme('dark');
    domTheme.triggerSystemChange(false);
    expect(store.theme).toBe('dark');
    expect(storage.get('theme')).toBe('dark');
  });
});
