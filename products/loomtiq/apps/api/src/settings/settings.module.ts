import {
  Inject,
  Injectable,
  Module,
  type DynamicModule,
  type OnModuleDestroy,
} from '@nestjs/common';
import type { PermissionCatalogue } from '@loomtiq/auth';
import { createDatabase, createPool, type AppDatabase } from '@loomtiq/db';
import type { SettingsDeps } from '@loomtiq/settings';
import type { ScopeResolver } from '@loomtiq/tenancy';
import type { Pool } from 'pg';
import type { StandardWithPlan } from './sampling-numbers';
import { SamplingNumbersController } from './sampling-numbers.controller';
import { SettingsController } from './settings.controller';
import type { SettingsHost } from './signed-in';
import type { StandardWithLimits } from './standard-limits';
import { StandardLimitsController } from './standard-limits.controller';
import {
  SETTINGS_HOST,
  SETTINGS_OWNS_POOL,
  SETTINGS_POOL,
  STANDARDS_WITH_LIMITS,
  STANDARDS_WITH_PLAN,
} from './tokens';

export interface SettingsModuleOptions {
  databaseUrl: string;
  catalogue: PermissionCatalogue;
  resolver: ScopeResolver;
  /** The settings quality's `tenantLimits` and `tenantSampling` ports read too: pass `modulePorts.settings`, never a second registry. */
  settings: SettingsDeps;
  standardsWithLimits: readonly StandardWithLimits[];
  /** Without one, the routes of the sampling numbers are not there. */
  standardsWithPlan: readonly StandardWithPlan[];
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
      settings: options.settings,
    };
    return {
      module: SettingsModule,
      controllers: [
        SettingsController,
        StandardLimitsController,
        ...(options.standardsWithPlan.length > 0 ? [SamplingNumbersController] : []),
      ],
      providers: [
        { provide: SETTINGS_HOST, useValue: host },
        { provide: STANDARDS_WITH_LIMITS, useValue: options.standardsWithLimits },
        { provide: STANDARDS_WITH_PLAN, useValue: options.standardsWithPlan },
        { provide: SETTINGS_POOL, useValue: pool },
        { provide: SETTINGS_OWNS_POOL, useValue: ownsPool },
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
