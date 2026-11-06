import { isObservableObject } from 'mobx';
import { describe, expect, it, vi } from 'vitest';

import { AppBus } from '@/services/AppBus';
import { FakeClock } from '@/services/Clock';
import { InMemoryDomPrompt } from '@/services/DomPrompt';
import { InMemoryDomTheme } from '@/services/DomTheme';
import { SequentialIdGen } from '@/services/IdGen';
import { InMemoryLocalData } from '@/services/LocalData';
import { InMemoryLocalStorage } from '@/services/LocalStorage';
import { SilentLogger } from '@/services/Logger';
import { NoopMetrics } from '@/services/Metrics';
import { AuditLogStore } from './AuditLogStore';
import { ThemeStore } from './ThemeStore';
import { ToastStore } from './ToastStore';
import { TodoListsStore } from './TodoListsStore';
import { TodoItemStore } from './transient/TodoItemStore';
import { TodoListStore } from './transient/TodoListStore';

// Store tests pass without makeAutoObservable; the UI would not re-render. AppStore holds no state.
describe('every stateful store is observable', () => {
  const bus = new AppBus(new SilentLogger(), new NoopMetrics());
  const data = new InMemoryLocalData();
  const idGen = new SequentialIdGen();
  const item = () => new TodoItemStore(bus, data);
  const list = () => new TodoListStore(bus, data, idGen, item);
  const nav = { push: vi.fn(), path: '/', start: vi.fn(), reload: vi.fn() };

  const stores: Array<[string, () => object]> = [
    ['AuditLogStore', () => new AuditLogStore(bus, new FakeClock())],
    ['ThemeStore', () => new ThemeStore(bus, new InMemoryLocalStorage(), new InMemoryDomTheme())],
    ['ToastStore', () => new ToastStore(bus, idGen)],
    [
      'TodoListsStore',
      () => new TodoListsStore(bus, idGen, nav, new InMemoryDomPrompt(), data, list),
    ],
    ['TodoListStore', list],
    ['TodoItemStore', item],
  ];

  it.each(stores)('%s', (_name, make) => {
    expect(isObservableObject(make())).toBe(true);
  });
});
