// The pool shutdown providers, moved out of app.module.ts to keep it under the file-length limit.
import {
  Inject,
  Injectable,
  type OnApplicationShutdown,
  type OnModuleDestroy,
} from '@nestjs/common';
import type { Pool } from 'pg';

export const HEALTH_POOL = Symbol('HEALTH_POOL');
export const IAM_POOL = Symbol('IAM_POOL');
export const OPS_POOL = Symbol('OPS_POOL');
export const OPS_OWNS_POOL = Symbol('OPS_OWNS_POOL');

/**
 * Closes the IAM pool at application shutdown, which Nest runs after every
 * `onModuleDestroy`. The exit worker waits for its event in flight there, and that
 * event may still be calling IAM.
 */
@Injectable()
export class IamPoolShutdown implements OnApplicationShutdown {
  constructor(@Inject(IAM_POOL) private readonly pool: Pool | null) {}

  onApplicationShutdown(): Promise<void> {
    return this.pool?.end() ?? Promise.resolve();
  }
}

@Injectable()
export class OpsPoolShutdown implements OnModuleDestroy {
  constructor(
    @Inject(OPS_POOL) private readonly pool: Pool,
    @Inject(OPS_OWNS_POOL) private readonly ownsPool: boolean,
  ) {}

  onModuleDestroy(): Promise<void> {
    return this.ownsPool ? this.pool.end() : Promise.resolve();
  }
}

@Injectable()
export class HealthPoolShutdown implements OnModuleDestroy {
  constructor(@Inject(HEALTH_POOL) private readonly pool: Pool) {}

  /** A second close of the app (a test's afterAll after its own close) must not end the pool twice. */
  onModuleDestroy(): Promise<void> {
    return this.pool.ended ? Promise.resolve() : this.pool.end();
  }
}
