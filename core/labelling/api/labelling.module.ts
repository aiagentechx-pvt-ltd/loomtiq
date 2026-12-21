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
import type { LabellingPorts } from '../application/ports';
import type { LabellingDeps } from './deps';
import { LabellingController } from './labelling.controller';
import { LABELLING_DEPS, LABELLING_OWNS_POOL, LABELLING_POOL } from './tokens';

export interface LabellingModuleOptions {
  databaseUrl: string;
  catalogue: PermissionCatalogue;
  resolver: ScopeResolver;
  /** The host wires each port; the allowed networks come from the deployment's environment. */
  ports: LabellingPorts;
  db?: AppDatabase;
  pool?: Pool;
}

@Module({})
export class LabellingModule {
  static register(options: LabellingModuleOptions): DynamicModule {
    const ownsPool = options.pool === undefined;
    const pool = options.pool ?? createPool(options.databaseUrl);
    const deps: LabellingDeps = {
      db: options.db ?? createDatabase(pool),
      catalogue: options.catalogue,
      resolver: options.resolver,
      ports: options.ports,
    };
    return {
      module: LabellingModule,
      controllers: [LabellingController],
      providers: [
        { provide: LABELLING_DEPS, useValue: deps },
        { provide: LABELLING_POOL, useValue: pool },
        { provide: LABELLING_OWNS_POOL, useValue: ownsPool },
        LabellingPoolShutdown,
      ],
    };
  }
}

@Injectable()
class LabellingPoolShutdown implements OnModuleDestroy {
  constructor(
    @Inject(LABELLING_POOL) private readonly pool: Pool,
    @Inject(LABELLING_OWNS_POOL) private readonly ownsPool: boolean,
  ) {}

  onModuleDestroy(): Promise<void> {
    return this.ownsPool ? this.pool.end() : Promise.resolve();
  }
}
