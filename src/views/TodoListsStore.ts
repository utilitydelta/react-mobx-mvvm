import { makeAutoObservable } from 'mobx';
import { token } from '@/infrastructure/container';
import { type IAppBus } from '@/services/AppBus';
import { type IIdGen } from '@/services/IdGen';
import { type IDomNavigation } from '@/services/DomNavigation';
import { type IDomPrompt } from '@/services/DomPrompt';
import { type ILocalData } from '@/services/LocalData';
import { type PlainTodoItem } from './transient/TodoItemStore';
import { type PlainTodoList, type TodoListFactory, TodoListStore } from './transient/TodoListStore';

const LIST_PATH = /^\/list\/([^/]+)/;

export class TodoListsStore {
  private _lists: TodoListStore[] = [];
  private _currentListId: string | undefined;
  private _isHydrating = true;

  constructor(
    private bus: IAppBus,
    private idGen: IIdGen,
    private nav: IDomNavigation,
    private prompt: IDomPrompt,
    private localData: ILocalData,
    private makeList: TodoListFactory,
  ) {
    makeAutoObservable(this);
    bus.subscribe('URL_CHANGED', this.onUrlChanged);
    bus.subscribe('KEY_DOWN', this.onKeyDown);
    void this.hydrate();
  }

  get lists(): readonly TodoListStore[] {
    return this._lists;
  }

  get currentListId(): string | undefined {
    return this._currentListId;
  }

  get currentList(): TodoListStore | undefined {
    if (!this._currentListId) return undefined;
    return this._lists.find((l) => l.id === this._currentListId);
  }

  get isHydrating(): boolean {
    return this._isHydrating;
  }

  selectList = (id: string): void => {
    this.nav.push(`/list/${id}`);
  };

  addList = async (name: string): Promise<void> => {
    const trimmed = name.trim() || 'Untitled list';
    const list = this.makeList();
    const id = this.idGen.next();
    list.init(id, trimmed);
    this._lists = [...this._lists, list];
    await list.persist();
    this.nav.push(`/list/${id}`);
    this.bus.toast('info', `New list: ${trimmed}`);
  };

  private hydrate = async (): Promise<void> => {
    const [plainLists, plainItems] = await Promise.all([
      this.localData.all<PlainTodoList>('lists'),
      this.localData.all<PlainTodoItem>('items'),
    ]);

    if (plainLists.length === 0) {
      await this.seed();
      this._isHydrating = false;
      return;
    }

    const itemsByList = new Map<string, PlainTodoItem[]>();
    for (const p of plainItems) {
      const list = itemsByList.get(p.listId) ?? [];
      list.push(p);
      itemsByList.set(p.listId, list);
    }

    this._lists = plainLists.map((p) => {
      const list = this.makeList();
      list.hydrate(p, itemsByList.get(p.id) ?? []);
      return list;
    });
    this._isHydrating = false;
  };

  private seed = async (): Promise<void> => {
    const created: TodoListStore[] = [];
    for (const name of ['Groceries', 'Reading']) {
      const list = this.makeList();
      list.init(this.idGen.next(), name);
      created.push(list);
      await list.persist();
    }
    this._lists = created;
  };

  private onUrlChanged = (data: { path: string }): void => {
    const match = LIST_PATH.exec(data.path);
    this._currentListId = match ? match[1] : undefined;
  };

  private onKeyDown = (data: { key: string; ctrl: boolean; meta: boolean }): void => {
    if (data.key === 'n' && !data.ctrl && !data.meta) {
      const name = this.prompt.ask('New list name?');
      if (name !== null) void this.addList(name);
    }
  };
}

export const TOKEN_TodoListsStore = token<TodoListsStore>('TodoListsStore');
