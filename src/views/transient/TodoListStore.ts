import { makeAutoObservable } from 'mobx';
import { token } from '@/infrastructure/container';
import { type IAppBus } from '@/services/AppBus';
import { type ILocalData } from '@/services/LocalData';
import { type IIdGen } from '@/services/IdGen';
import { type PlainTodoItem, type TodoItemStore } from './TodoItemStore';
import { ServerError, ValidationError } from '@/domain/errors';

export interface PlainTodoList {
  id: string;
  name: string;
}

export type TodoItemFactory = () => TodoItemStore;

const MAX_LABEL_LENGTH = 80;

export class TodoListStore {
  private _id = '';
  private _name = '';
  private _items: TodoItemStore[] = [];

  constructor(
    private bus: IAppBus,
    private localData: ILocalData,
    private idGen: IIdGen,
    private makeItem: TodoItemFactory,
  ) {
    makeAutoObservable(this);
  }

  init(id: string, name: string): void {
    this._id = id;
    this._name = name;
  }

  hydrate(plain: PlainTodoList, plainItems: PlainTodoItem[]): void {
    this._id = plain.id;
    this._name = plain.name;
    this._items = plainItems.map((p) => {
      const item = this.makeItem();
      item.init(p.listId, p.id, p.label, p.done);
      return item;
    });
  }

  get id(): string {
    return this._id;
  }
  get name(): string {
    return this._name;
  }
  get items(): readonly TodoItemStore[] {
    return this._items;
  }
  get remaining(): number {
    return this._items.filter((i) => !i.done).length;
  }

  toPlain(): PlainTodoList {
    return { id: this._id, name: this._name };
  }

  persist = async (): Promise<void> => {
    await this.localData.put('lists', this._id, this.toPlain());
  };

  addItem = async (label: string): Promise<void> => {
    const trimmed = label.trim();
    if (!trimmed) return;
    if (trimmed.length > MAX_LABEL_LENGTH) {
      throw new ValidationError('label', `Too long (${trimmed.length}/${MAX_LABEL_LENGTH})`);
    }

    const item = this.makeItem();
    const itemId = this.idGen.next();
    item.init(this._id, itemId, trimmed, false);
    this._items = [...this._items, item];
    try {
      await this.localData.put('items', itemId, item.toPlain());
      await this.bus.todoPersisted({
        listId: this._id,
        itemId,
        action: 'created',
        label: trimmed,
      });
      this.bus.toast('success', 'Added');
    } catch (cause) {
      this._items = this._items.filter((i) => i.id !== itemId);
      if (cause instanceof ServerError) {
        this.bus.toast('error', `Could not add: ${cause.message}`);
        return;
      }
      throw cause;
    }
  };

  removeItem = async (itemId: string): Promise<void> => {
    const removed = this._items.find((i) => i.id === itemId);
    if (!removed) return;
    const prev = this._items;
    this._items = this._items.filter((i) => i.id !== itemId);
    try {
      await removed.remove();
      await this.bus.todoPersisted({
        listId: this._id,
        itemId,
        action: 'deleted',
        label: removed.label,
      });
    } catch (cause) {
      this._items = prev;
      if (cause instanceof ServerError) {
        this.bus.toast('error', `Could not delete: ${cause.message}`);
        return;
      }
      throw cause;
    }
  };
}

export type TodoListFactory = () => TodoListStore;

export const TOKEN_TodoListStore = token<TodoListStore>('TodoListStore');
