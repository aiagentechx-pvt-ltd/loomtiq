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
import { GroupRegistry } from '@loomtiq/settings';
import type { ScopeResolver } from '@loomtiq/tenancy';
import type { Pool } from 'pg';
import { declaredGroups } from './groups';
import { orgHierarchy } from './org-hierarchy';
import { SettingsController, type SettingsHost } from './settings.controller';
import { SETTINGS_HOST, SETTINGS_OWNS_POOL, SETTINGS_POOL } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

export interface SettingsModuleOptions {
  databaseUrl: string;
  catalogue: PermissionCatalogue;
  resolver: ScopeResolver;
  db?: AppDatabase;
  pool?: Pool;
}

@Module({})
export class SettingsModule {
  static register(options: SettingsModuleOptions): DynamicModule {
    const ownsPool = options.pool === undefined;
    const pool = options.pool ?? createPool(options.databaseUrl);
    const host: SettingsHost = {
      db: options.db ?? createDatabase(pool),
      catalogue: options.catalogue,
      resolver: options.resolver,
      settings: { registry: new GroupRegistry(declaredGroups), hierarchy: orgHierarchy },
    };
    return {
      module: SettingsModule,
      controllers: [SettingsController],
      providers: [
        { provide: SETTINGS_HOST, useValue: host },
        { provide: SETTINGS_POOL, useValue: pool },
        { provide: SETTINGS_OWNS_POOL, useValue: ownsPool },
        { provide: APP_FILTER, useClass: WriteErrorFilter },
        SettingsPoolShutdown,
      ],
    };
  }
}

@Injectable()
class SettingsPoolShutdown implements OnModuleDestroy {
  constructor(
    @Inject(SETTINGS_POOL) private readonly pool: Pool,
    @Inject(SETTINGS_OWNS_POOL) private readonly ownsPool: boolean,
  ) {}

  onModuleDestroy(): Promise<void> {
    return this.ownsPool ? this.pool.end() : Promise.resolve();
  }
}
