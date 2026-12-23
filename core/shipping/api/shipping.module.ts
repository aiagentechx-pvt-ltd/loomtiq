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
import type { ShippingPorts } from '../application/ports';
import type { ShippingDeps } from './deps';
import { ShippingController } from './shipping.controller';
import { SHIPPING_DEPS, SHIPPING_OWNS_POOL, SHIPPING_POOL } from './tokens';

export interface ShippingModuleOptions {
  databaseUrl: string;
  catalogue: PermissionCatalogue;
  resolver: ScopeResolver;
  /** The host wires one port object for the owners of stock and company data. */
  ports: ShippingPorts;
  businessDateOf: ShippingDeps['businessDateOf'];
  personNames: ShippingDeps['personNames'];
  branchNames: ShippingDeps['branchNames'];
  db?: AppDatabase;
  pool?: Pool;
}

@Module({})
export class ShippingModule {
  static register(options: ShippingModuleOptions): DynamicModule {
    const ownsPool = options.pool === undefined;
    const pool = options.pool ?? createPool(options.databaseUrl);
    const deps: ShippingDeps = {
      db: options.db ?? createDatabase(pool),
      catalogue: options.catalogue,
      resolver: options.resolver,
      ports: options.ports,
      businessDateOf: options.businessDateOf,
      personNames: options.personNames,
      branchNames: options.branchNames,
    };
    return {
      module: ShippingModule,
      controllers: [ShippingController],
      providers: [
        { provide: SHIPPING_DEPS, useValue: deps },
        { provide: SHIPPING_POOL, useValue: pool },
        { provide: SHIPPING_OWNS_POOL, useValue: ownsPool },
        ShippingPoolShutdown,
      ],
    };
  }
}

@Injectable()
class ShippingPoolShutdown implements OnModuleDestroy {
  constructor(
    @Inject(SHIPPING_POOL) private readonly pool: Pool,
    @Inject(SHIPPING_OWNS_POOL) private readonly ownsPool: boolean,
  ) {}

  async onModuleDestroy(): Promise<void> {
    if (this.ownsPool) {
      await this.pool.end();
    }
  }
}
