import { describe, expect, it } from 'vitest';
import { DomainError, InvariantError, ServerError, ValidationError, invariant } from './errors';

describe('DomainError subclasses', () => {
  it('keep name, tag, prototype chain and cause', () => {
    for (const [e, tag] of [
      [new ServerError('upstream'), 'ServerError'],
      [new ValidationError('email', 'must have @'), 'ValidationError'],
      [new InvariantError('impossible'), 'InvariantError'],
    ] as const) {
      expect(e).toBeInstanceOf(DomainError);
      expect(e.name).toBe(tag);
      expect(e.tag).toBe(tag);
    }
    const cause = new Error('underlying');
    expect(new ServerError('wrapped', { cause }).cause).toBe(cause);
    expect(new ValidationError('email', 'must have @').field).toBe('email');
  });

  it('takes its name from the tag, so a minified class still logs as ServerError', () => {
    const Anonymous = [
      class extends DomainError {
        readonly tag = 'Tagged' as const;
      },
    ][0]!;
    expect(Anonymous.name).toBe('');
    expect(new Anonymous('x').name).toBe('Tagged');
    expect(String(new ServerError('down'))).toBe('ServerError: down');
  });
});

describe('invariant', () => {
  it('throws InvariantError on falsy and narrows on truthy', () => {
    expect(() => invariant(false, 'oh no')).toThrow(InvariantError);
    const maybe: string | undefined = 'x';
    invariant(maybe !== undefined, 'should narrow');
    expect(maybe.length).toBe(1);
  });
});
