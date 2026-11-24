import type { AppDatabase } from '@loomtiq/db';
import {
  requireScopedRow,
  ScopedRecordNotFoundError,
  withScopedTransaction,
  type UntrustedRequestScope,
  type VerifiedAuthContext,
} from '@loomtiq/tenancy';
import type { TestDatabase } from './database';
import { RejectedTestTokenError, TenantIsolationError } from './errors';
import { postgresCode } from './postgres-error';
import type { SeededUser } from './seed';
import { requireTestToken } from './token';

export interface EndpointCall {
  auth: VerifiedAuthContext;
  token: string;
  tx: AppDatabase;
}

export interface EndpointInvoker {
  request(input: {
    method: string;
    path: string;
    token: string;
    body?: unknown;
  }): Promise<{ status: number; body: unknown }>;
}

function poison(database: TestDatabase, user: SeededUser): UntrustedRequestScope {
  const other =
    database.fixture.tenants.find((tenant) => tenant.id !== user.tenantId) ??
    database.fixture.tenants[0];
  if (!other) {
    return {};
  }
  const companyId = other.companies[0]?.id;
  const branchId = other.branches[0]?.id;
  return {
    tenantId: other.id,
    tenant_id: other.id,
    companyId,
    companyIds: other.companies.map((company) => company.id),
    branchId,
    branchIds: other.branches.map((branch) => branch.id),
    userId: other.users.corporate.id,
  };
}

function toAuth(user: SeededUser): VerifiedAuthContext {
  return {
    tenantId: user.tenantId,
    userId: user.id,
    assignment: user.assignment,
  };
}

/**
 * Run `run` inside `withScopedTransaction` for this user.
 * The request object is filled with the other tenant's ids. The wrapper ignores it.
 */
export function asUser<T>(
  database: TestDatabase,
  user: SeededUser,
  run: (tx: AppDatabase) => Promise<T>,
): Promise<T> {
  return withScopedTransaction(
    database.app,
    toAuth(user),
    database.resolver,
    run,
    poison(database, user),
  );
}

/**
 * Check a bearer token, then open that user's scoped transaction.
 * Pass `token` to present a foreign issuer. Otherwise the harness issuer signs one.
 */
export async function asEndpoint<T>(
  database: TestDatabase,
  user: SeededUser,
  run: (call: EndpointCall) => Promise<T>,
  token?: string,
): Promise<T> {
  const bearer =
    token ??
    (await database.issuer.issueAccessToken({
      id: user.id,
      tenantId: user.tenantId,
      email: user.email,
    }));
  await requireTestToken(database.issuer, bearer, user);
  const auth = toAuth(user);
  return asUser(database, user, (tx) => run({ auth, token: bearer, tx }));
}

export async function expectHidden(
  database: TestDatabase,
  user: SeededUser,
  read: (tx: AppDatabase) => Promise<unknown>,
): Promise<void> {
  await asUser(database, user, async (tx) => {
    const row = await read(tx);
    if (row !== undefined && row !== null) {
      throw new TenantIsolationError(
        `expected the row to be invisible, saw ${JSON.stringify(row)}`,
      );
    }
    try {
      requireScopedRow(row);
    } catch (error) {
      if (error instanceof ScopedRecordNotFoundError) {
        return;
      }
      throw error;
    }
    throw new TenantIsolationError('expected ScopedRecordNotFoundError');
  });
}

export async function expectNoRowChanged<T>(
  database: TestDatabase,
  actor: SeededUser,
  owner: SeededUser,
  write: (tx: AppDatabase) => Promise<number>,
  read: (tx: AppDatabase) => Promise<T>,
  before: T,
): Promise<void> {
  const updated = await asUser(database, actor, (tx) => write(tx));
  if (updated !== 0) {
    throw new TenantIsolationError(`expected 0 rows changed, got ${updated}`);
  }
  const after = await asUser(database, owner, (tx) => read(tx));
  if (JSON.stringify(after) !== JSON.stringify(before)) {
    throw new TenantIsolationError('a hidden write changed the owner row');
  }
}

/** The insert must fail WITH CHECK (42501). The error has to leave the transaction so it rolls back. */
export async function expectCheckViolation(run: () => Promise<unknown>): Promise<void> {
  try {
    await run();
  } catch (error) {
    if (error instanceof RejectedTestTokenError) {
      throw error;
    }
    if (postgresCode(error) === '42501') {
      return;
    }
    throw error;
  }
  throw new TenantIsolationError('expected SQLSTATE 42501');
}
