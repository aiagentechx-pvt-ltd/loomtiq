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
import type { SiteLedger } from '../application/writes';
import type { OrgDeps } from './deps';
import { BranchController } from './branch.controller';
import { OrganisationController } from './organisation.controller';
import { CompanyController } from './company.controller';
import { CostCentreController } from './cost-centre.controller';
import { UnitController } from './unit.controller';
import { ORG_DEPS, ORG_OWNS_POOL, ORG_POOL } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

export interface OrgModuleOptions {
  databaseUrl: string;
  catalogue: PermissionCatalogue;
  resolver: ScopeResolver;
  db?: AppDatabase;
  pool?: Pool;
  /** Takes and gives back a plan unit for each active branch. See `SiteLedger`. */
  sites?: SiteLedger;
}

@Module({})
export class OrgModule {
  static register(options: OrgModuleOptions): DynamicModule {
    const ownsPool = options.pool === undefined;
    const pool = options.pool ?? createPool(options.databaseUrl);
    const db = options.db ?? createDatabase(pool);
    const deps: OrgDeps = {
      db,
      catalogue: options.catalogue,
      resolver: options.resolver,
      ...(options.sites ? { sites: options.sites } : {}),
    };
    return {
      module: OrgModule,
      controllers: [
        OrganisationController,
        CompanyController,
        BranchController,
        UnitController,
        CostCentreController,
      ],
      providers: [
        { provide: ORG_DEPS, useValue: deps },
        { provide: ORG_POOL, useValue: pool },
        { provide: ORG_OWNS_POOL, useValue: ownsPool },
        { provide: APP_FILTER, useClass: WriteErrorFilter },
        OrgPoolShutdown,
      ],
    };
  }
}

@Injectable()
class OrgPoolShutdown implements OnModuleDestroy {
  constructor(
    @Inject(ORG_POOL) private readonly pool: Pool,
    @Inject(ORG_OWNS_POOL) private readonly ownsPool: boolean,
  ) {}

  onModuleDestroy(): Promise<void> {
    if (!this.ownsPool) {
      return Promise.resolve();
    }
    return this.pool.end();
  }
}
