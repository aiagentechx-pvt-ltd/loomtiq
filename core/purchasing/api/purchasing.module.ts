import {
  Inject,
  Injectable,
  Module,
  type DynamicModule,
  type OnModuleDestroy,
} from '@nestjs/common';
import type { PermissionCatalogue } from '@loomtiq/auth';
import type { ObjectStorage } from '@loomtiq/files';
import { createDatabase, createPool, type AppDatabase } from '@loomtiq/db';
import type { ScopeResolver } from '@loomtiq/tenancy';
import type { Pool } from 'pg';
import type { PurchasingPorts } from '../application/ports';
import type { PurchasingDeps } from './deps';
import { MeasuresController } from './measures.controller';
import { PurchaseOrderController } from './purchase-order.controller';
import { PurchasingController } from './purchasing.controller';
import { ReceivingDepthController } from './receiving-depth.controller';
import { SupplierClaimController } from './supplier-claim.controller';
import { SupplierPortalController } from './supplier-portal.controller';
import { PURCHASING_DEPS, PURCHASING_OWNS_POOL, PURCHASING_POOL } from './tokens';

export interface PurchasingModuleOptions {
  databaseUrl: string;
  catalogue: PermissionCatalogue;
  resolver: ScopeResolver;
  /** The host wires each port to the module that owns the data. */
  ports: PurchasingPorts;
  /** The file storage the files module uses, so a receipt's photos can be read back. */
  storage: ObjectStorage;
  /** The business date of a branch; the host decides where it comes from. */
  businessDateOf?: PurchasingDeps['businessDateOf'];
  /** The clock for the waiting status; the host decides where it comes from. */
  now?: PurchasingDeps['now'];
  db?: AppDatabase;
  pool?: Pool;
}

@Module({})
export class PurchasingModule {
  static register(options: PurchasingModuleOptions): DynamicModule {
    const ownsPool = options.pool === undefined;
    const pool = options.pool ?? createPool(options.databaseUrl);
    const deps: PurchasingDeps = {
      db: options.db ?? createDatabase(pool),
      catalogue: options.catalogue,
      resolver: options.resolver,
      ports: options.ports,
      storage: options.storage,
      ...(options.businessDateOf ? { businessDateOf: options.businessDateOf } : {}),
      ...(options.now ? { now: options.now } : {}),
    };
    return {
      module: PurchasingModule,
      controllers: [
        MeasuresController,
        PurchaseOrderController,
        PurchasingController,
        ReceivingDepthController,
        SupplierClaimController,
        SupplierPortalController,
      ],
      providers: [
        { provide: PURCHASING_DEPS, useValue: deps },
        { provide: PURCHASING_POOL, useValue: pool },
        { provide: PURCHASING_OWNS_POOL, useValue: ownsPool },
        PurchasingPoolShutdown,
      ],
    };
  }
}

@Injectable()
class PurchasingPoolShutdown implements OnModuleDestroy {
  constructor(
    @Inject(PURCHASING_POOL) private readonly pool: Pool,
    @Inject(PURCHASING_OWNS_POOL) private readonly ownsPool: boolean,
  ) {}

  onModuleDestroy(): Promise<void> {
    return this.ownsPool ? this.pool.end() : Promise.resolve();
  }
}
