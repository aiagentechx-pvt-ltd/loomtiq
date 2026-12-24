import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Loads the nearest `.env`. Not `loadDotEnv` of `@loomtiq/db`: that package loads `pg`, which
 * `start-tracing.ts` must patch first.
 */
export function loadDotEnv(start: string = process.cwd()): void {
  let dir = start;
  for (let depth = 0; depth < 8; depth += 1) {
    const candidate = resolve(dir, '.env');
    if (existsSync(candidate)) {
      process.loadEnvFile(candidate);
      return;
    }
    const parent = resolve(dir, '..');
    if (parent === dir) {
      return;
    }
    dir = parent;
  }
}
