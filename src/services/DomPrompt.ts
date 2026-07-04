import { token } from '@/infrastructure/container';

export interface IDomPrompt {
  /** Returns the entered string, or null if the user cancelled. */
  ask(message: string): string | null;
}

export const TOKEN_IDomPrompt = token<IDomPrompt>('IDomPrompt');

export class DomPrompt implements IDomPrompt {
  ask(message: string): string | null {
    return window.prompt(message);
  }
}

export class InMemoryDomPrompt implements IDomPrompt {
  /** Set this in tests to control what `ask` returns. Null = user cancelled. */
  next: string | null = '';
  asked: string[] = [];

  ask(message: string): string | null {
    this.asked.push(message);
    return this.next;
  }
}
