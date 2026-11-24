import type { z } from 'zod';
import type { AuditActor } from '@loomtiq/audit';
import { AuthError, AuthErrorCode, type PermissionCatalogue } from '@loomtiq/auth';
import type { AppDatabase } from '@loomtiq/db';
import { allocate, NumberingError, saveSeries } from '@loomtiq/numbering';
import type { ResolvedScope, ScopeResolver, VerifiedAuthContext } from '@loomtiq/tenancy';
import {
  fieldsFromIssues,
  WriteError,
  WriteErrorCode,
  type WhereUsedRegistry,
  type WriteCaller,
  type WriteStamp,
} from '@loomtiq/write';
import { financeMessages } from '@loomtiq/contracts';

/** What a read needs. Rows are filtered by the session's company scope in the database. */
export interface FinanceCaller {
  readonly db: AppDatabase;
  readonly auth: VerifiedAuthContext;
  readonly resolver: ScopeResolver;
}

/** What a write needs on top: the catalogue, the keys the user holds, and the where-used providers. */
export interface FinanceWriteDeps extends FinanceCaller {
  readonly catalogue: PermissionCatalogue;
  readonly granted: ReadonlySet<string>;
  readonly actor: AuditActor;
  readonly whereUsed: WhereUsedRegistry;
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function invalid(field: string, message: string): WriteError {
  return new WriteError(WriteErrorCode.invalid, message, { fields: [{ field, message }] });
}

/** A query that does not parse is a `WRITE-001` naming the field, not a server error. */
export function parseQuery<T extends z.ZodType>(schema: T, query: unknown): z.output<T> {
  const parsed = schema.safeParse(query);
  if (!parsed.success) {
    throw new WriteError(WriteErrorCode.invalid, 'The request is not valid.', {
      fields: fieldsFromIssues(parsed.error.issues),
    });
  }
  return parsed.data;
}

/** The company a create is for comes from the route, never the body (the write pipeline strips scope keys). */
export function companyArgument(value: string): string {
  if (!UUID.test(value)) {
    throw invalid('companyId', financeMessages.companyOutOfScope);
  }
  return value;
}

export function pageOf(query: { page: number; pageSize: number }): {
  limit: number;
  offset: number;
} {
  return { limit: query.pageSize, offset: (query.page - 1) * query.pageSize };
}

/** Only a corporate or company assignment writes finance masters. */
export function assertWriter(auth: VerifiedAuthContext): void {
  if (auth.assignment.level !== 'corporate' && auth.assignment.level !== 'company') {
    throw new AuthError(
      AuthErrorCode.outsideScope,
      'Finance masters are written at corporate or company level.',
    );
  }
}

/** The company a new row names must be in the session's scope. */
export function assertCompanyInScope(scope: ResolvedScope, companyId: string): void {
  if (!scope.companyIds.includes(companyId)) {
    throw invalid('companyId', financeMessages.companyOutOfScope);
  }
}

export async function writeCaller(deps: FinanceWriteDeps): Promise<WriteCaller> {
  const scope = await deps.resolver.resolve(deps.auth);
  return {
    db: deps.db,
    catalogue: deps.catalogue,
    resolver: deps.resolver,
    auth: deps.auth,
    granted: deps.granted,
    scope,
    actor: deps.actor,
    whereUsed: deps.whereUsed,
  };
}

export interface CodeSeries {
  /** Names the series within the company. */
  readonly documentType: string;
  readonly prefix: string;
  readonly template: string;
  readonly maxLength: number;
}

/**
 * Takes the next code of a series, making the series first if the company has none. The counter
 * moves in the write's own transaction, so a refused write leaves no gap. A series that has run
 * out of room (`maxLength`) is refused on `field`.
 */
export async function nextCode(
  tx: AppDatabase,
  stamp: WriteStamp,
  companyId: string,
  series: CodeSeries,
  field: string,
): Promise<string> {
  try {
    await saveSeries(tx, {
      tenantId: stamp.tenantId,
      actorId: stamp.actorId,
      companyId,
      documentType: series.documentType,
      prefix: series.prefix,
      template: series.template,
      maxLength: series.maxLength,
    });
    const { number } = await allocate(tx, { companyId, documentType: series.documentType });
    return number;
  } catch (error) {
    if (error instanceof NumberingError && error.code === 'number_too_long') {
      throw invalid(field, financeMessages.noFreeSerial);
    }
    throw error;
  }
}
