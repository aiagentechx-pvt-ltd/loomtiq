import { Inject, Injectable } from '@nestjs/common';
import { pingDatabase } from '@loomtiq/db';
import type { AppEnv } from '../env';

export const APP_ENV = Symbol('APP_ENV');

@Injectable()
export class HealthService {
  constructor(@Inject(APP_ENV) private readonly env: AppEnv) {}

  checkDatabase(): Promise<boolean> {
    return pingDatabase(this.env.DATABASE_URL);
  }
}
