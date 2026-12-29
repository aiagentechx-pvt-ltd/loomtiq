import {
  Inject,
  Injectable,
  Module,
  type DynamicModule,
  type OnModuleDestroy,
} from '@nestjs/common';
import type { PermissionCatalogue } from '@loomtiq/auth';
import { createDatabase, createPool, type AppDatabase } from '@loomtiq/db';
import type { ScopeResolver } from '@loomtiq/tenancy';
import type { Pool } from 'pg';
import type { QualityPorts } from '../application/ports';
import type { QualityDeps } from './deps';
import { MeasuresController } from './measures.controller';
import { QualityController } from './quality.controller';
import { QUALITY_DEPS, QUALITY_OWNS_POOL, QUALITY_POOL } from './tokens';

export interface QualityModuleOptions {
  databaseUrl: string;
  catalogue: PermissionCatalogue;
  resolver: ScopeResolver;
  /** The host wires one port object per module (inventory, master data, parties). */
  ports: QualityPorts;
  /** The file storage the files module uses, so the photo of a defect can be read back. */
  storage?: QualityDeps['storage'];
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
      ...(options.storage ? { storage: options.storage } : {}),
      ...(options.businessDateOf ? { businessDateOf: options.businessDateOf } : {}),
    };
    return {
      module: QualityModule,
      controllers: [QualityController, MeasuresController],
      providers: [
        { provide: QUALITY_DEPS, useValue: deps },
        { provide: QUALITY_POOL, useValue: pool },
        { provide: QUALITY_OWNS_POOL, useValue: ownsPool },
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
