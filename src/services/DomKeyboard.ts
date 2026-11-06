import { token } from '@/infrastructure/container';
import { type IAppBus } from './AppBus';

export interface IDomKeyboard {
  start(): void;
}

export const TOKEN_IDomKeyboard = token<IDomKeyboard>('IDomKeyboard');

export class DomKeyboard implements IDomKeyboard {
  private started = false;

  constructor(private bus: IAppBus) {}

  start(): void {
    if (this.started) return;
    this.started = true;
    document.addEventListener('keydown', this.onKeyDown);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (this.isFromFormControl(e.target)) return;
    this.bus.keyDown({
      key: e.key,
      ctrl: e.ctrlKey,
      meta: e.metaKey,
      shift: e.shiftKey,
      alt: e.altKey,
      preventDefault: () => e.preventDefault(),
    });
  };

  private isFromFormControl(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (target.isContentEditable) return true;
    return false;
  }
}

/** Test fake: `press` publishes KEY_DOWN the way a real keydown outside a form control would. */
export class InMemoryDomKeyboard implements IDomKeyboard {
  private started = false;

  constructor(private bus: IAppBus) {}

  start(): void {
    this.started = true;
  }

  /** Test helper; not on the interface. Ignored until start(), like a listener not yet attached. */
  press(
    key: string,
    mods: { ctrl?: boolean; meta?: boolean; shift?: boolean; alt?: boolean } = {},
  ): void {
    if (!this.started) return;
    this.bus.keyDown({
      key,
      ctrl: mods.ctrl ?? false,
      meta: mods.meta ?? false,
      shift: mods.shift ?? false,
      alt: mods.alt ?? false,
      preventDefault: () => {},
    });
  }
}
