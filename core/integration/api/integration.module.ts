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
import type { IntegrationHttpPorts } from '../application/ports';
import { AdapterController } from './adapter.controller';
import { ConnectionController } from './connection.controller';
import { DeliveryController } from './delivery.controller';
import type { IntegrationDeps } from './deps';
import { HealthController } from './health.controller';
import { IntegrationController } from './integration.controller';
import { MappingController } from './mapping.controller';
import { ReconciliationController } from './reconciliation.controller';
import { INTEGRATION_DEPS, INTEGRATION_OWNS_POOL, INTEGRATION_POOL } from './tokens';

export interface IntegrationModuleOptions {
  databaseUrl: string;
  catalogue: PermissionCatalogue;
  resolver: ScopeResolver;
  /** The host wires each port to the module that owns the data. */
  ports: IntegrationHttpPorts;
  db?: AppDatabase;
  pool?: Pool;
}

@Module({})
export class IntegrationModule {
  static register(options: IntegrationModuleOptions): DynamicModule {
    const ownsPool = options.pool === undefined;
    const pool = options.pool ?? createPool(options.databaseUrl);
    const deps: IntegrationDeps = {
      db: options.db ?? createDatabase(pool),
      catalogue: options.catalogue,
      resolver: options.resolver,
      ports: options.ports,
    };
    return {
      module: IntegrationModule,
      controllers: [
        IntegrationController,
        AdapterController,
        ConnectionController,
        MappingController,
        DeliveryController,
        HealthController,
        ReconciliationController,
      ],
      providers: [
        { provide: INTEGRATION_DEPS, useValue: deps },
        { provide: INTEGRATION_POOL, useValue: pool },
        { provide: INTEGRATION_OWNS_POOL, useValue: ownsPool },
        IntegrationPoolShutdown,
      ],
    };
  }
}

@Injectable()
class IntegrationPoolShutdown implements OnModuleDestroy {
  constructor(
    @Inject(INTEGRATION_POOL) private readonly pool: Pool,
    @Inject(INTEGRATION_OWNS_POOL) private readonly ownsPool: boolean,
  ) {}

  onModuleDestroy(): Promise<void> {
    return this.ownsPool ? this.pool.end() : Promise.resolve();
  }
}
