import {
  Inject,
  Injectable,
  Module,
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
import { AUDIT_DATABASE_URL, HISTORY_AUTHORIZER, LIST_HISTORY, SCOPE_RESOLVER } from './tokens';

@Injectable()
export class AuditDatabaseService implements OnModuleDestroy {
  readonly db: AppDatabase;
  private readonly pool: Pool;

  constructor(@Inject(AUDIT_DATABASE_URL) databaseUrl: string) {
    this.pool = createPool(databaseUrl);
    this.db = createDatabase(this.pool);
  }

  onModuleDestroy(): Promise<void> {
    return this.pool.end();
  }
}

@Module({})
export class AuditModule {
  static register(options: {
    databaseUrl: string;
    authorizer: HistoryAuthorizer;
    resolver: ScopeResolver;
  }): DynamicModule {
    return {
      module: AuditModule,
      controllers: [AuditHistoryController],
      providers: [
        { provide: AUDIT_DATABASE_URL, useValue: options.databaseUrl },
        { provide: HISTORY_AUTHORIZER, useValue: options.authorizer },
        { provide: SCOPE_RESOLVER, useValue: options.resolver },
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
