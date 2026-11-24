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
import type { ObjectPresigner, ObjectStorage } from '@loomtiq/files';
import type { ScopeResolver } from '@loomtiq/tenancy';
import type { Pool } from 'pg';
import type { SupportDeps } from './deps';
import { SupportController } from './support.controller';
import { SUPPORT_DEPS, SUPPORT_OWNS_POOL, SUPPORT_POOL } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

export interface SupportModuleOptions {
  databaseUrl: string;
  catalogue: PermissionCatalogue;
  resolver: ScopeResolver;
  /** The file storage the files module uses, so a ticket's attachments can be read back. */
  storage: ObjectStorage;
  presigner: ObjectPresigner;
  /** True when the storage is the local adapter, which the API reads itself. */
  local: boolean;
  db?: AppDatabase;
  pool?: Pool;
}

@Module({})
export class SupportModule {
  static register(options: SupportModuleOptions): DynamicModule {
    const ownsPool = options.pool === undefined;
    const pool = options.pool ?? createPool(options.databaseUrl);
    const deps: SupportDeps = {
      db: options.db ?? createDatabase(pool),
      catalogue: options.catalogue,
      resolver: options.resolver,
      download: { storage: options.storage, presigner: options.presigner, local: options.local },
    };
    return {
      module: SupportModule,
      controllers: [SupportController],
      providers: [
        { provide: SUPPORT_DEPS, useValue: deps },
        { provide: SUPPORT_POOL, useValue: pool },
        { provide: SUPPORT_OWNS_POOL, useValue: ownsPool },
        { provide: APP_FILTER, useClass: WriteErrorFilter },
        SupportPoolShutdown,
      ],
    };
  }
}

@Injectable()
class SupportPoolShutdown implements OnModuleDestroy {
  constructor(
    @Inject(SUPPORT_POOL) private readonly pool: Pool,
    @Inject(SUPPORT_OWNS_POOL) private readonly ownsPool: boolean,
  ) {}

  onModuleDestroy(): Promise<void> {
    return this.ownsPool ? this.pool.end() : Promise.resolve();
  }
}
