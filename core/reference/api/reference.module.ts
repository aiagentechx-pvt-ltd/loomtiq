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
import { referenceWhereUsedRegistry, referenceWhereUsedProviders } from '../application/where-used';
import type { ReferenceDeps } from './deps';
import { ReferenceController } from './reference.controller';
import { REFERENCE_DEPS, REFERENCE_OWNS_POOL, REFERENCE_POOL } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

export interface ReferenceModuleOptions {
  databaseUrl: string;
  catalogue: PermissionCatalogue;
  resolver: ScopeResolver;
  db?: AppDatabase;
  pool?: Pool;
  /**
   * The host's shared where-used registry. This module adds its own providers to it.
   * Without one, the module builds a registry of its own providers.
   */
  whereUsed?: WhereUsedRegistry;
}

@Module({})
export class ReferenceModule {
  static register(options: ReferenceModuleOptions): DynamicModule {
    const ownsPool = options.pool === undefined;
    const pool = options.pool ?? createPool(options.databaseUrl);
    const db = options.db ?? createDatabase(pool);
    const whereUsed = options.whereUsed ?? referenceWhereUsedRegistry();
    whereUsed.register(referenceWhereUsedProviders);
    const deps: ReferenceDeps = {
      db,
      catalogue: options.catalogue,
      resolver: options.resolver,
      whereUsed,
    };
    return {
      module: ReferenceModule,
      controllers: [ReferenceController],
      providers: [
        { provide: REFERENCE_DEPS, useValue: deps },
        { provide: REFERENCE_POOL, useValue: pool },
        { provide: REFERENCE_OWNS_POOL, useValue: ownsPool },
        { provide: APP_FILTER, useClass: WriteErrorFilter },
        ReferencePoolShutdown,
      ],
    };
  }
}

@Injectable()
class ReferencePoolShutdown implements OnModuleDestroy {
  constructor(
    @Inject(REFERENCE_POOL) private readonly pool: Pool,
    @Inject(REFERENCE_OWNS_POOL) private readonly ownsPool: boolean,
  ) {}

  onModuleDestroy(): Promise<void> {
    if (!this.ownsPool) {
      return Promise.resolve();
    }
    return this.pool.end();
  }
}
