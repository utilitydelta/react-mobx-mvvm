import { resolveSingleton, type Token } from './container';

// Not a React hook: a singleton lookup, safe on every render. Per-item stores arrive as props.
export function useResolve<T>(t: Token<T>): T {
  return resolveSingleton(t);
}
