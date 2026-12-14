import type { AppDatabase } from '@loomtiq/db';
import { createPool } from '@loomtiq/db';
import type { ScopeResolver } from '@loomtiq/tenancy';
import { drizzle } from 'drizzle-orm/node-postgres';

export interface CountingDatabase {
  db: AppDatabase;
  statements(): number;
  reset(): void;
  end(): Promise<void>;
}

export interface CountingResolver {
  resolver: ScopeResolver;
  calls(): number;
  reset(): void;
}

/** A database on its own pool whose logger counts every statement it sends, `begin` and `commit` included. */
export function countingDatabase(url: string, poolMax: number): CountingDatabase {
  const pool = createPool(url, poolMax);
  let statements = 0;
  const db: AppDatabase = drizzle(pool, { logger: { logQuery: () => (statements += 1) } });
  return {
    db,
    statements: () => statements,
    reset: () => {
      statements = 0;
    },
    end: () => pool.end(),
  };
}

/** Passes every `resolve` through to `inner` and counts it. */
export function countingResolver(inner: ScopeResolver): CountingResolver {
  let calls = 0;
  return {
    resolver: {
      resolve: (auth) => {
        calls += 1;
        return inner.resolve(auth);
      },
    },
    calls: () => calls,
    reset: () => {
      calls = 0;
    },
  };
}
