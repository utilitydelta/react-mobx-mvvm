import { afterEach, describe, expect, it } from 'vitest';
import {
  registerSingleton,
  registerTransient,
  reset,
  resolve,
  resolveSingleton,
  token,
} from './container';

afterEach(() => reset());

describe('container', () => {
  it('singleton returns the same instance every time', () => {
    const T = token<{ n: number }>('S');
    let calls = 0;
    registerSingleton(T, () => ({ n: ++calls }));
    expect(resolve(T)).toBe(resolve(T));
    expect(calls).toBe(1);
  });

  it('transient returns a fresh instance every time', () => {
    const T = token<{ n: number }>('T');
    let calls = 0;
    registerTransient(T, () => ({ n: ++calls }));
    expect(resolve(T)).not.toBe(resolve(T));
    expect(calls).toBe(2);
  });

  it('factory receives resolve so it can pull dependencies', () => {
    const DEP = token<{ kind: 'dep' }>('dep');
    const HOST = token<{ kind: 'host'; dep: { kind: 'dep' } }>('host');
    registerSingleton(DEP, () => ({ kind: 'dep' as const }));
    registerSingleton(HOST, (r) => ({ kind: 'host' as const, dep: r(DEP) }));
    expect(resolve(HOST).dep.kind).toBe('dep');
  });

  it('throws on circular dependency rather than recursing forever', () => {
    const A = token<unknown>('A');
    const B = token<unknown>('B');
    registerSingleton(A, (r) => ({ b: r(B) }));
    registerSingleton(B, (r) => ({ a: r(A) }));
    expect(() => resolve(A)).toThrow(/Circular dependency/);
  });

  it('throws on missing registration', () => {
    const T = token<unknown>('missing');
    expect(() => resolve(T)).toThrow(/No registration/);
  });

  it('resolveSingleton returns the cached singleton and refuses a transient', () => {
    const S = token<{ n: number }>('S');
    const T = token<{ n: number }>('T');
    registerSingleton(S, () => ({ n: 1 }));
    registerTransient(T, () => ({ n: 2 }));
    expect(resolveSingleton(S)).toBe(resolveSingleton(S));
    expect(() => resolveSingleton(T)).toThrow(/transient/);
  });
});
