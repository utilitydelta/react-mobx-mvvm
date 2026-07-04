import { describe, expect, it } from 'vitest';
import {
  ConflictError,
  DomainError,
  InvariantError,
  NotFoundError,
  ServerError,
  ValidationError,
  err,
  invariant,
  ok,
} from './errors';

describe('DomainError subclasses', () => {
  it('preserve name, tag, prototype chain, and cause', () => {
    const cases = [
      { ctor: () => new ServerError('upstream'), tag: 'ServerError' },
      { ctor: () => new ValidationError('email', 'must have @'), tag: 'ValidationError' },
      { ctor: () => new ConflictError('exists'), tag: 'ConflictError' },
      { ctor: () => new NotFoundError('user:42'), tag: 'NotFoundError' },
      { ctor: () => new InvariantError('impossible'), tag: 'InvariantError' },
    ];

    for (const { ctor, tag } of cases) {
      const e = ctor();
      expect(e).toBeInstanceOf(DomainError);
      expect(e).toBeInstanceOf(Error);
      expect(e.name).toBe(tag);
      expect(e.tag).toBe(tag);
    }

    const cause = new Error('underlying');
    expect(new ServerError('wrapped', { cause }).cause).toBe(cause);
  });

  it('ValidationError carries the field; NotFoundError carries what', () => {
    const v = new ValidationError('email', 'must have @');
    expect(v.field).toBe('email');
    const n = new NotFoundError('user:42');
    expect(n.what).toBe('user:42');
    expect(n.message).toBe('Not found: user:42');
  });
});

describe('invariant', () => {
  it('throws InvariantError on falsy and narrows the type on truthy', () => {
    expect(() => invariant(false, 'oh no')).toThrow(InvariantError);

    const maybe: string | undefined = 'x';
    invariant(maybe !== undefined, 'should narrow');
    // If TS narrowing failed, the next line is a type error.
    expect(maybe.length).toBe(1);
  });
});

describe('Result helpers', () => {
  it('ok and err produce a discriminated union', () => {
    const success = ok(42);
    const failure = err('nope');
    expect(success.ok).toBe(true);
    expect(failure.ok).toBe(false);
    if (success.ok) expect(success.value).toBe(42);
    if (!failure.ok) expect(failure.error).toBe('nope');
  });
});
