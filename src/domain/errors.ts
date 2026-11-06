export abstract class DomainError extends Error {
  abstract readonly tag: string;

  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    // name from tag, not constructor.name: the production build minifies class names.
    Object.defineProperty(this, 'name', { get: () => this.tag, configurable: true });
  }
}

export class ServerError extends DomainError {
  readonly tag = 'ServerError' as const;
}

export class ValidationError extends DomainError {
  readonly tag = 'ValidationError' as const;
  constructor(
    public readonly field: string,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
  }
}

export class InvariantError extends DomainError {
  readonly tag = 'InvariantError' as const;
}

export function invariant(condition: unknown, message: string): asserts condition {
  if (!condition) throw new InvariantError(message);
}
