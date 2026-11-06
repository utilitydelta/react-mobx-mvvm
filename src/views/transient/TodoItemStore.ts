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
  private _draft = '';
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

  // One write in flight per item, and the create counts as one (testing-tiers skill).
  createStarted(): void {
    this._saving = true;
  }

  createSettled(): void {
    this._saving = false;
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
  get draft(): string {
    return this._draft;
  }

  toPlain(): PlainTodoItem {
    return { id: this._id, listId: this._listId, label: this._label, done: this._done };
  }

  // Only the storage write rolls back; a failing TODO_PERSISTED subscriber must not undo it.
  toggleDone = async (): Promise<void> => {
    if (this._saving) return;
    this._done = !this._done;
    this._saving = true;
    try {
      await this.localData.put('items', this._id, this.toPlain());
    } catch (cause) {
      this._done = !this._done;
      if (cause instanceof ServerError) {
        this.bus.toast('error', `Could not save: ${cause.message}`);
        return;
      }
      throw cause;
    } finally {
      this._saving = false;
    }
    await this.bus.todoPersisted({
      listId: this._listId,
      itemId: this._id,
      action: 'updated',
      label: this._label,
    });
  };

  beginEdit = (): void => {
    if (this._saving) return;
    this._draft = this._label;
    this._editing = true;
  };

  setDraft = (value: string): void => {
    this._draft = value;
  };

  cancelEdit = (): void => {
    this._draft = this._label;
    this._editing = false;
  };

  // Enter then blur both commit; the editing guard makes the second a no-op.
  commitEdit = async (): Promise<void> => {
    if (!this._editing || this._saving) return;
    const trimmed = this._draft.trim();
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
    } catch (cause) {
      this._label = prev;
      if (cause instanceof ServerError) {
        this.bus.toast('error', `Could not save: ${cause.message}`);
        return;
      }
      throw cause;
    } finally {
      this._saving = false;
    }
    await this.bus.todoPersisted({
      listId: this._listId,
      itemId: this._id,
      action: 'updated',
      label: this._label,
    });
    this.bus.toast('success', 'Saved');
  };

  remove = async (): Promise<void> => {
    await this.localData.delete('items', this._id);
  };
}

export const TOKEN_TodoItemStore = token<TodoItemStore>('TodoItemStore');
