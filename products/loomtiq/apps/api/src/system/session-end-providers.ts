import { Logger, type Provider } from '@nestjs/common';
import { SessionEndPass, type SessionEndPassDeps } from '@loomtiq/access';
import { createDatabase, createPool } from '@loomtiq/db';
import { orgScopeResolver } from '@loomtiq/org';
import type { AppEnv } from '../env';
import { PassWorker } from './pass-worker';

/** The audit actor of the session pass. The id never changes. */
const SESSION_END_ACTOR = {
  type: 'system',
  id: '019e0000-0000-7000-8000-0000000e2107',
  label: 'system: session end',
} as const;

/** The pass uses one connection, and borrows one more for each scope read. */
const SESSION_END_POOL_MAX = 2;

const SESSION_END_INTERVAL_MS = 3_600_000;

export const SESSION_END_WORKER = Symbol('SESSION_END_WORKER');

const logger = new Logger('session-end');

/** The session pass has its own small pool, closed by its worker after the last pass. */
export function sessionEndProviders(
  env: AppEnv,
  shared: Pick<SessionEndPassDeps, 'catalogue' | 'identity' | 'tenants'>,
): Provider[] {
  const pool = createPool(env.DATABASE_URL, SESSION_END_POOL_MAX);
  const db = createDatabase(pool);
  const pass = new SessionEndPass({
    ...shared,
    db,
    resolver: orgScopeResolver(db),
    sessionKey: env.sessionKey,
    actor: SESSION_END_ACTOR,
    report: (message) => {
      logger.error(message);
    },
  });
  const worker = new PassWorker(pass, {
    name: 'session-end',
    intervalMs: SESSION_END_INTERVAL_MS,
    onStop: () => pool.end(),
  });
  return [{ provide: SESSION_END_WORKER, useValue: worker }];
}
