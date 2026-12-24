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
  private _draft = '';
  private _fieldError: string | undefined;
  private _saving = false;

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
  get draft(): string {
    return this._draft;
  }
  get fieldError(): string | undefined {
    return this._fieldError;
  }

  setDraft = (value: string): void => {
    this._draft = value;
    this._fieldError = undefined;
  };

  // Cleared before the save: a second Enter finds nothing to add, and newer typing is never wiped.
  submitDraft = async (): Promise<void> => {
    const label = this._draft;
    this._draft = '';
    this._fieldError = undefined;
    let saved = false;
    try {
      saved = await this.addItem(label);
    } catch (cause) {
      if (cause instanceof ValidationError) {
        this._fieldError = cause.message;
        return;
      }
      throw cause;
    } finally {
      if (!saved && this._draft === '') this._draft = label;
    }
  };

  toPlain(): PlainTodoList {
    return { id: this._id, name: this._name };
  }

  persist = async (): Promise<void> => {
    this._saving = true;
    try {
      await this.localData.put('lists', this._id, this.toPlain());
    } finally {
      this._saving = false;
    }
  };

  /** False when nothing was added. Refused while the list's own create could still roll back. */
  addItem = async (label: string): Promise<boolean> => {
    const trimmed = label.trim();
    if (!trimmed || this._saving) return false;
    if (trimmed.length > MAX_LABEL_LENGTH) {
      throw new ValidationError('label', `Too long (${trimmed.length}/${MAX_LABEL_LENGTH})`);
    }

    const item = this.makeItem();
    const itemId = this.idGen.next();
    item.init(this._id, itemId, trimmed, false);
    item.createStarted();
    this._items = [...this._items, item];
    try {
      await this.localData.put('items', itemId, item.toPlain());
    } catch (cause) {
      this._items = this._items.filter((i) => i.id !== itemId);
      if (cause instanceof ServerError) {
        this.bus.toast('error', `Could not add: ${cause.message}`);
        return false;
      }
      throw cause;
    }
    item.createSettled();
    await this.bus.todoPersisted({ listId: this._id, itemId, action: 'created', label: trimmed });
    this.bus.toast('success', 'Added');
    return true;
  };

  removeItem = async (itemId: string): Promise<void> => {
    const index = this._items.findIndex((i) => i.id === itemId);
    const removed = this._items[index];
    if (!removed || removed.saving) return;
    this._items = this._items.filter((i) => i !== removed);
    try {
      await removed.remove();
    } catch (cause) {
      // Re-insert only this item: a snapshot restore would resurrect concurrent rollbacks.
      const restored = [...this._items];
      restored.splice(Math.min(index, restored.length), 0, removed);
      this._items = restored;
      if (cause instanceof ServerError) {
        this.bus.toast('error', `Could not delete: ${cause.message}`);
        return;
      }
      throw cause;
    }
    await this.bus.todoPersisted({
      listId: this._id,
      itemId,
      action: 'deleted',
      label: removed.label,
    });
  };
}

export type TodoListFactory = () => TodoListStore;

export const TOKEN_TodoListStore = token<TodoListStore>('TodoListStore');
