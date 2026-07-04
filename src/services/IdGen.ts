import { token } from '@/infrastructure/container';

export interface IIdGen {
  next(): string;
}

export const TOKEN_IIdGen = token<IIdGen>('IIdGen');

export class IdGen implements IIdGen {
  next(): string {
    return crypto.randomUUID();
  }
}

/** Test fake: deterministic ids `id-1`, `id-2`, ... (prefix configurable). */
export class SequentialIdGen implements IIdGen {
  private n = 0;

  constructor(private prefix = 'id') {}

  next(): string {
    return `${this.prefix}-${++this.n}`;
  }
}
