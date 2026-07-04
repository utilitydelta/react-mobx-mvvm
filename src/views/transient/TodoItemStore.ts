import { makeAutoObservable } from 'mobx';
import { token } from '@/infrastructure/container';
import { type IAppBus } from '@/services/AppBus';
import { type ILocalData } from '@/services/LocalData';
import { ServerError } from '@/domain/errors';

export interface PlainTodoItem {
  id: string;
  listId: string;
  label: string;
  done: boolean;
}

export class TodoItemStore {
  private _listId = '';
  private _id = '';
  private _label = '';
  private _done = false;
  private _editing = false;
  private _saving = false;

  constructor(
    private bus: IAppBus,
    private localData: ILocalData,
  ) {
    makeAutoObservable(this);
  }

  init(listId: string, id: string, label: string, done: boolean): void {
    this._listId = listId;
    this._id = id;
    this._label = label;
    this._done = done;
  }

  get id(): string {
    return this._id;
  }
  get listId(): string {
    return this._listId;
  }
  get label(): string {
    return this._label;
  }
  get done(): boolean {
    return this._done;
  }
  get editing(): boolean {
    return this._editing;
  }
  get saving(): boolean {
    return this._saving;
  }

  toPlain(): PlainTodoItem {
    return { id: this._id, listId: this._listId, label: this._label, done: this._done };
  }

  toggleDone = async (): Promise<void> => {
    this._done = !this._done;
    this._saving = true;
    try {
      await this.localData.put('items', this._id, this.toPlain());
      await this.bus.todoPersisted({
        listId: this._listId,
        itemId: this._id,
        action: 'updated',
        label: this._label,
      });
    } catch (cause) {
      this._done = !this._done;
      if (cause instanceof ServerError) {
        this.bus.toast('error', `Could not save: ${cause.message}`);
      } else {
        throw cause;
      }
    } finally {
      this._saving = false;
    }
  };

  beginEdit = (): void => {
    this._editing = true;
  };

  cancelEdit = (): void => {
    this._editing = false;
  };

  commitEdit = async (next: string): Promise<void> => {
    const trimmed = next.trim();
    if (!trimmed || trimmed === this._label) {
      this._editing = false;
      return;
    }
    const prev = this._label;
    this._label = trimmed;
    this._editing = false;
    this._saving = true;
    try {
      await this.localData.put('items', this._id, this.toPlain());
      await this.bus.todoPersisted({
        listId: this._listId,
        itemId: this._id,
        action: 'updated',
        label: this._label,
      });
      this.bus.toast('success', 'Saved');
    } catch (cause) {
      this._label = prev;
      if (cause instanceof ServerError) {
        this.bus.toast('error', `Could not save: ${cause.message}`);
      } else {
        throw cause;
      }
    } finally {
      this._saving = false;
    }
  };

  remove = async (): Promise<void> => {
    await this.localData.delete('items', this._id);
  };
}

export const TOKEN_TodoItemStore = token<TodoItemStore>('TodoItemStore');
