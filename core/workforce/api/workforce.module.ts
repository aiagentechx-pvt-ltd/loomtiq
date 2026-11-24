import {
  Inject,
  Injectable,
  Module,
  type DynamicModule,
  type OnModuleDestroy,
} from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import type { PermissionCatalogue } from '@loomtiq/auth';
import { createDatabase, createPool, type AppDatabase } from '@loomtiq/db';
import type { ScopeResolver } from '@loomtiq/tenancy';
import type { Pool } from 'pg';
import type { ExitPolicySource } from '../application/exit-policy';
import type { WorkforceDeps } from './deps';
import { EmployeeController } from './employee.controller';
import { HR_DEPS, HR_OWNS_POOL, HR_POOL } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

export interface WorkforceModuleOptions {
  databaseUrl: string;
  catalogue: PermissionCatalogue;
  resolver: ScopeResolver;
  db?: AppDatabase;
  pool?: Pool;
  /** Tenant settings replace the default `manual` policy through this. */
  exitPolicy?: ExitPolicySource;
}

@Module({})
export class WorkforceModule {
  static register(options: WorkforceModuleOptions): DynamicModule {
    const ownsPool = options.pool === undefined;
    const pool = options.pool ?? createPool(options.databaseUrl);
    const db = options.db ?? createDatabase(pool);
    const deps: WorkforceDeps = {
      db,
      catalogue: options.catalogue,
      resolver: options.resolver,
      ...(options.exitPolicy ? { exitPolicy: options.exitPolicy } : {}),
    };
    return {
      module: WorkforceModule,
      controllers: [EmployeeController],
      providers: [
        { provide: HR_DEPS, useValue: deps },
        { provide: HR_POOL, useValue: pool },
        { provide: HR_OWNS_POOL, useValue: ownsPool },
        { provide: APP_FILTER, useClass: WriteErrorFilter },
        WorkforcePoolShutdown,
      ],
    };
  }
}

@Injectable()
class WorkforcePoolShutdown implements OnModuleDestroy {
  constructor(
    @Inject(HR_POOL) private readonly pool: Pool,
    @Inject(HR_OWNS_POOL) private readonly ownsPool: boolean,
  ) {}

  onModuleDestroy(): Promise<void> {
    if (!this.ownsPool) {
      return Promise.resolve();
    }
    return this.pool.end();
  }
}
