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
import type { WhereUsedRegistry } from '@loomtiq/write';
import type { Pool } from 'pg';
import type { FinanceCoreDeps } from './deps';
import { FinanceCoreController } from './finance-core.controller';
import { FINANCE_CORE_DEPS, FINANCE_CORE_OWNS_POOL, FINANCE_CORE_POOL } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

export interface FinanceCoreModuleOptions {
  databaseUrl: string;
  catalogue: PermissionCatalogue;
  resolver: ScopeResolver;
  /** The host's registry. Register `financeCoreWhereUsedProviders` on it before the api starts. */
  whereUsed: WhereUsedRegistry;
  db?: AppDatabase;
  pool?: Pool;
}

@Module({})
export class FinanceCoreModule {
  static register(options: FinanceCoreModuleOptions): DynamicModule {
    const ownsPool = options.pool === undefined;
    const pool = options.pool ?? createPool(options.databaseUrl);
    const db = options.db ?? createDatabase(pool);
    const deps: FinanceCoreDeps = {
      db,
      catalogue: options.catalogue,
      resolver: options.resolver,
      whereUsed: options.whereUsed,
    };
    return {
      module: FinanceCoreModule,
      controllers: [FinanceCoreController],
      providers: [
        { provide: FINANCE_CORE_DEPS, useValue: deps },
        { provide: FINANCE_CORE_POOL, useValue: pool },
        { provide: FINANCE_CORE_OWNS_POOL, useValue: ownsPool },
        { provide: APP_FILTER, useClass: WriteErrorFilter },
        FinanceCorePoolShutdown,
      ],
    };
  }
}

@Injectable()
class FinanceCorePoolShutdown implements OnModuleDestroy {
  constructor(
    @Inject(FINANCE_CORE_POOL) private readonly pool: Pool,
    @Inject(FINANCE_CORE_OWNS_POOL) private readonly ownsPool: boolean,
  ) {}

  onModuleDestroy(): Promise<void> {
    return this.ownsPool ? this.pool.end() : Promise.resolve();
  }
}
