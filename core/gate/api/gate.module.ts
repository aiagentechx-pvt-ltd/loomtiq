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
import type { GatePorts } from '../application/ports';
import type { GateDeps } from './deps';
import { GateController } from './gate.controller';
import { GATE_DEPS, GATE_OWNS_POOL, GATE_POOL } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

export interface GateModuleOptions {
  databaseUrl: string;
  catalogue: PermissionCatalogue;
  resolver: ScopeResolver;
  /** The host wires each port to the module that owns the data. */
  ports: GatePorts;
  db?: AppDatabase;
  pool?: Pool;
}

@Module({})
export class GateModule {
  static register(options: GateModuleOptions): DynamicModule {
    const ownsPool = options.pool === undefined;
    const pool = options.pool ?? createPool(options.databaseUrl);
    const deps: GateDeps = {
      db: options.db ?? createDatabase(pool),
      catalogue: options.catalogue,
      resolver: options.resolver,
      ports: options.ports,
    };
    return {
      module: GateModule,
      controllers: [GateController],
      providers: [
        { provide: GATE_DEPS, useValue: deps },
        { provide: GATE_POOL, useValue: pool },
        { provide: GATE_OWNS_POOL, useValue: ownsPool },
        { provide: APP_FILTER, useClass: WriteErrorFilter },
        GatePoolShutdown,
      ],
    };
  }
}

@Injectable()
class GatePoolShutdown implements OnModuleDestroy {
  constructor(
    @Inject(GATE_POOL) private readonly pool: Pool,
    @Inject(GATE_OWNS_POOL) private readonly ownsPool: boolean,
  ) {}

  onModuleDestroy(): Promise<void> {
    return this.ownsPool ? this.pool.end() : Promise.resolve();
  }
}
