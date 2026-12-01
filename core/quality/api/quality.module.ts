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
import type { QualityPorts } from '../application/ports';
import type { QualityDeps } from './deps';
import { QualityController } from './quality.controller';
import { QUALITY_DEPS, QUALITY_OWNS_POOL, QUALITY_POOL } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

export interface QualityModuleOptions {
  databaseUrl: string;
  catalogue: PermissionCatalogue;
  resolver: ScopeResolver;
  /** The host wires one port object per module (inventory, master data, parties). */
  ports: QualityPorts;
  businessDateOf?: QualityDeps['businessDateOf'];
  db?: AppDatabase;
  pool?: Pool;
}

@Module({})
export class QualityModule {
  static register(options: QualityModuleOptions): DynamicModule {
    const ownsPool = options.pool === undefined;
    const pool = options.pool ?? createPool(options.databaseUrl);
    const deps: QualityDeps = {
      db: options.db ?? createDatabase(pool),
      catalogue: options.catalogue,
      resolver: options.resolver,
      ports: options.ports,
      ...(options.businessDateOf ? { businessDateOf: options.businessDateOf } : {}),
    };
    return {
      module: QualityModule,
      controllers: [QualityController],
      providers: [
        { provide: QUALITY_DEPS, useValue: deps },
        { provide: QUALITY_POOL, useValue: pool },
        { provide: QUALITY_OWNS_POOL, useValue: ownsPool },
        { provide: APP_FILTER, useClass: WriteErrorFilter },
        QualityPoolShutdown,
      ],
    };
  }
}

@Injectable()
class QualityPoolShutdown implements OnModuleDestroy {
  constructor(
    @Inject(QUALITY_POOL) private readonly pool: Pool,
    @Inject(QUALITY_OWNS_POOL) private readonly ownsPool: boolean,
  ) {}

  async onModuleDestroy(): Promise<void> {
    if (this.ownsPool) {
      await this.pool.end();
    }
  }
}
