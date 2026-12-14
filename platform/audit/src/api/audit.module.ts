import {
  Inject,
  Injectable,
  Module,
  Optional,
  type DynamicModule,
  type OnModuleDestroy,
} from '@nestjs/common';
import { createDatabase, createPool, type AppDatabase } from '@loomtiq/db';
import type { ScopeResolver } from '@loomtiq/tenancy';
import type { Pool } from 'pg';
import {
  AuditHistoryController,
  listHistoryForPrincipal,
  type ListHistory,
} from './audit-history.controller';
import type { HistoryAuthorizer } from './authorizer';
import {
  AUDIT_DATABASE_URL,
  AUDIT_HOST_DATABASE,
  HISTORY_AUTHORIZER,
  LIST_HISTORY,
  SCOPE_RESOLVER,
} from './tokens';

/** A pool and database the host owns and closes itself. */
export interface AuditHostDatabase {
  readonly pool: Pool;
  readonly db: AppDatabase;
}

@Injectable()
export class AuditDatabaseService implements OnModuleDestroy {
  readonly db: AppDatabase;
  private readonly ownedPool: Pool | null;

  constructor(
    @Inject(AUDIT_DATABASE_URL) databaseUrl: string,
    @Optional() @Inject(AUDIT_HOST_DATABASE) host?: AuditHostDatabase,
  ) {
    if (host) {
      this.ownedPool = null;
      this.db = host.db;
      return;
    }
    this.ownedPool = createPool(databaseUrl);
    this.db = createDatabase(this.ownedPool);
  }

  async onModuleDestroy(): Promise<void> {
    await this.ownedPool?.end();
  }
}

@Module({})
export class AuditModule {
  static register(options: {
    databaseUrl: string;
    authorizer: HistoryAuthorizer;
    resolver: ScopeResolver;
    pool?: Pool;
    db?: AppDatabase;
  }): DynamicModule {
    return {
      module: AuditModule,
      controllers: [AuditHistoryController],
      providers: [
        { provide: AUDIT_DATABASE_URL, useValue: options.databaseUrl },
        { provide: HISTORY_AUTHORIZER, useValue: options.authorizer },
        { provide: SCOPE_RESOLVER, useValue: options.resolver },
        ...(options.pool && options.db
          ? [{ provide: AUDIT_HOST_DATABASE, useValue: { pool: options.pool, db: options.db } }]
          : []),
        AuditDatabaseService,
        {
          provide: LIST_HISTORY,
          inject: [AuditDatabaseService, SCOPE_RESOLVER],
          useFactory: (database: AuditDatabaseService, resolver: ScopeResolver): ListHistory =>
            listHistoryForPrincipal(database.db, resolver),
        },
      ],
    };
  }
}
