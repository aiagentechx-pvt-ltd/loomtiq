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
import type { InventoryDeps, InventoryHttpPorts } from './deps';
import { AllocationController } from './allocation.controller';
import { HandlingUnitController } from './handling-unit.controller';
import { InventoryController } from './inventory.controller';
import { MaterialRequestController } from './material-request.controller';
import { MovementController } from './movement.controller';
import { StockCountController } from './stock-count.controller';
import { INVENTORY_DEPS, INVENTORY_OWNS_POOL, INVENTORY_POOL } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

export interface InventoryModuleOptions {
  databaseUrl: string;
  catalogue: PermissionCatalogue;
  resolver: ScopeResolver;
  /** Write and read ports; the host wires each member. */
  ports: InventoryHttpPorts;
  businessDateOf?: InventoryDeps['businessDateOf'];
  db?: AppDatabase;
  pool?: Pool;
}

@Module({})
export class InventoryModule {
  static register(options: InventoryModuleOptions): DynamicModule {
    const ownsPool = options.pool === undefined;
    const pool = options.pool ?? createPool(options.databaseUrl);
    const deps: InventoryDeps = {
      db: options.db ?? createDatabase(pool),
      catalogue: options.catalogue,
      resolver: options.resolver,
      ports: options.ports,
      ...(options.businessDateOf ? { businessDateOf: options.businessDateOf } : {}),
    };
    return {
      module: InventoryModule,
      controllers: [
        InventoryController,
        MovementController,
        HandlingUnitController,
        MaterialRequestController,
        StockCountController,
        AllocationController,
      ],
      providers: [
        { provide: INVENTORY_DEPS, useValue: deps },
        { provide: INVENTORY_POOL, useValue: pool },
        { provide: INVENTORY_OWNS_POOL, useValue: ownsPool },
        { provide: APP_FILTER, useClass: WriteErrorFilter },
        InventoryPoolShutdown,
      ],
    };
  }
}

@Injectable()
class InventoryPoolShutdown implements OnModuleDestroy {
  constructor(
    @Inject(INVENTORY_POOL) private readonly pool: Pool,
    @Inject(INVENTORY_OWNS_POOL) private readonly ownsPool: boolean,
  ) {}

  onModuleDestroy(): Promise<void> {
    return this.ownsPool ? this.pool.end() : Promise.resolve();
  }
}
