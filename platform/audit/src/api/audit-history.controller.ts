import {
  BadRequestException,
  Controller,
  ForbiddenException,
  Get,
  Inject,
  Param,
  Query,
} from '@nestjs/common';
import { Authenticated } from '@loomtiq/auth';
import type { AppDatabase } from '@loomtiq/db';
import {
  verifiedAuthOnly,
  withScopedTransaction,
  type ScopeResolver,
  type VerifiedAuthContext,
} from '@loomtiq/tenancy';
import { listRecordHistory } from '../application/list-history';
import { AuditInputError } from '../domain/errors';
import type { HistoryPage, HistoryQuery } from '../domain/history';
import type { HistoryAuthorizer } from './authorizer';
import { HISTORY_AUTHORIZER, LIST_HISTORY } from './tokens';

export type ListHistory = (auth: VerifiedAuthContext, query: HistoryQuery) => Promise<HistoryPage>;

export function listHistoryForPrincipal(db: AppDatabase, resolver: ScopeResolver): ListHistory {
  return async (auth, query) => {
    const scope = await resolver.resolve(verifiedAuthOnly(auth));
    return withScopedTransaction(db, auth, resolver, (tx) =>
      listRecordHistory(tx, query, scope.branchIds),
    );
  };
}

@Controller('audit/records')
export class AuditHistoryController {
  constructor(
    @Inject(HISTORY_AUTHORIZER) private readonly authorizer: HistoryAuthorizer,
    @Inject(LIST_HISTORY) private readonly listHistory: ListHistory,
  ) {}

  @Get(':module/:entity/:entityId/history')
  @Authenticated()
  async history(
    @Param('module') module: string,
    @Param('entity') entity: string,
    @Param('entityId') entityId: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ): Promise<HistoryPage> {
    const auth = await this.authorizer.authorize({ module, entity, entityId });
    if (!auth) {
      throw new ForbiddenException();
    }
    try {
      return await this.listHistory(auth, { module, entity, entityId, cursor, limit });
    } catch (error) {
      if (error instanceof AuditInputError) {
        throw new BadRequestException(error.message);
      }
      throw error;
    }
  }
}
