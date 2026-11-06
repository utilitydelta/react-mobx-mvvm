import { token } from '@/infrastructure/container';

// Where a re-thrown store error lands (rule 17). Error boundaries never see promise rejections.
export interface IDomUnhandledErrors {
  start(onError: (error: unknown) => void): void;
}

export const TOKEN_IDomUnhandledErrors = token<IDomUnhandledErrors>('IDomUnhandledErrors');

export class DomUnhandledErrors implements IDomUnhandledErrors {
  private started = false;

  start(onError: (error: unknown) => void): void {
    if (this.started) return;
    this.started = true;
    window.addEventListener('unhandledrejection', (e) => onError(e.reason));
    window.addEventListener('error', (e) => onError(e.error ?? e.message));
  }
}

/** Test fake: `report` delivers an error like an unhandled rejection. */
export class InMemoryDomUnhandledErrors implements IDomUnhandledErrors {
  private onError: ((error: unknown) => void) | undefined;

  start(onError: (error: unknown) => void): void {
    this.onError = onError;
  }

  report(error: unknown): void {
    this.onError?.(error);
  }
}
