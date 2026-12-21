import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { pingPool } from '@loomtiq/db';
import { HEALTH_POOL } from '../pool-shutdown';

@Injectable()
export class HealthService {
  constructor(@Inject(HEALTH_POOL) private readonly pool: Pool) {}

  checkDatabase(): Promise<boolean> {
    return pingPool(this.pool);
  }
}
