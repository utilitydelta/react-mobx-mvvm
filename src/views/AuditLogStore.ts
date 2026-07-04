import { makeAutoObservable } from 'mobx';
import { token } from '@/infrastructure/container';
import { type IAppBus } from '@/services/AppBus';
import { type IClock } from '@/services/Clock';

export interface AuditEntry {
  at: number;
  message: string;
}

export class AuditLogStore {
  private _entries: AuditEntry[] = [];
  private _expanded = true;

  constructor(
    bus: IAppBus,
    private clock: IClock,
  ) {
    makeAutoObservable(this);
    bus.subscribe('TODO_PERSISTED', this.onTodoPersisted);
  }

  get entries(): readonly AuditEntry[] {
    return this._entries;
  }

  get expanded(): boolean {
    return this._expanded;
  }

  toggleExpanded = (): void => {
    this._expanded = !this._expanded;
  };

  clear = (): void => {
    this._entries = [];
  };

  private onTodoPersisted = async (data: {
    listId: string;
    itemId: string;
    action: 'created' | 'updated' | 'deleted';
    label: string;
  }): Promise<void> => {
    this._entries = [
      ...this._entries,
      { at: this.clock.now(), message: `${data.action} "${data.label}"` },
    ];
  };
}

export const TOKEN_AuditLogStore = token<AuditLogStore>('AuditLogStore');
