import {
  Inject,
  Injectable,
  Module,
  type DynamicModule,
  type OnModuleDestroy,
} from '@nestjs/common';
import { createDatabase, createPool, type AppDatabase } from '@loomtiq/db';
import type { Pool } from 'pg';
import type { ProductionDeps } from './deps';
import { FloorController } from './floor.controller';
import { OrderController } from './order.controller';
import { ProductionController } from './production.controller';
import { RecipeController } from './recipe.controller';
import { PRODUCTION_DEPS, PRODUCTION_OWNS_POOL, PRODUCTION_POOL } from './tokens';

/** Without a pool of the host, the module makes its own and closes it at the end. */
export type ProductionModuleOptions = Omit<ProductionDeps, 'db'> & {
  readonly databaseUrl: string;
  readonly db?: AppDatabase;
  readonly pool?: Pool;
};

@Module({})
export class ProductionModule {
  static register(options: ProductionModuleOptions): DynamicModule {
    const { catalogue, resolver, ports } = options;
    const pool = options.pool ?? createPool(options.databaseUrl);
    const deps: ProductionDeps = {
      db: options.db ?? createDatabase(pool),
      catalogue,
      resolver,
      ports,
    };
    return {
      module: ProductionModule,
      controllers: [ProductionController, RecipeController, OrderController, FloorController],
      providers: [
        { provide: PRODUCTION_DEPS, useValue: deps },
        { provide: PRODUCTION_POOL, useValue: pool },
        { provide: PRODUCTION_OWNS_POOL, useValue: options.pool === undefined },
        ProductionPoolShutdown,
      ],
    };
  }
}

@Injectable()
class ProductionPoolShutdown implements OnModuleDestroy {
  constructor(
    @Inject(PRODUCTION_POOL) private readonly pool: Pool,
    @Inject(PRODUCTION_OWNS_POOL) private readonly ownsPool: boolean,
  ) {}

  onModuleDestroy(): Promise<void> {
    return this.ownsPool ? this.pool.end() : Promise.resolve();
  }
}
