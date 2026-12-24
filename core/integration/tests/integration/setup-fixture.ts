import { sql } from 'drizzle-orm';
import type { PgInsertValue } from 'drizzle-orm/pg-core';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { useTestDatabase, type SeededTenant } from '@loomtiq/testing';
import { stampInsert } from '@loomtiq/write';
import { connection, flow, intakeCursor, unitMapping } from '../../infra/schema';

export const database = useTestDatabase();

export const savedAt = new Date('2026-12-21T10:00:00Z');

export function home(): SeededTenant {
  const tenant = database.fixture.tenants[0];
  if (!tenant) {
    throw new Error('the fixture needs a tenant');
  }
  return tenant;
}

export function branchOf(tenant: SeededTenant, position = 0): string {
  const branch = tenant.branches[position];
  if (!branch) {
    throw new Error(`tenant ${tenant.id} has no branch at position ${position}`);
  }
  return branch.id;
}

/** The columns every row of a branch table carries. */
export function rowOf(tenant: SeededTenant) {
  return {
    ...stampInsert({
      tenantId: tenant.id,
      actorId: tenant.users.corporate.id,
      at: savedAt,
      version: 1,
    }),
    id: uuidv7(),
    branchId: branchOf(tenant),
  };
}

type NewConnection = Partial<Omit<PgInsertValue<typeof connection>, 'id'>>;
type NewFlow = Partial<Omit<PgInsertValue<typeof flow>, 'id'>>;
type NewUnitMapping = Partial<Omit<PgInsertValue<typeof unitMapping>, 'id'>>;
type NewIntakeCursor = Partial<Omit<PgInsertValue<typeof intakeCursor>, 'id'>>;

/** The active connection of the tenant's first branch, unless the test names another. */
export async function insertConnection(
  tx: AppDatabase,
  tenant: SeededTenant,
  overrides: NewConnection = {},
): Promise<string> {
  const row = {
    ...rowOf(tenant),
    name: 'Connection A',
    adapterKey: 'adapter_a',
    settings: { folder: 'outbound' },
    sandbox: true,
    state: 'active' as const,
    sendsInParallelMax: 1,
    retryWaitsMinutes: [1, 5, 15, 60, 240],
    adapterTimeoutSeconds: 60,
    ...overrides,
  };
  await tx.insert(connection).values(row);
  return row.id;
}

/** A goods receipt flow that was never switched on. */
export async function insertFlow(
  tx: AppDatabase,
  tenant: SeededTenant,
  overrides: NewFlow & { connectionId: string },
): Promise<string> {
  const row = {
    ...rowOf(tenant),
    flowKey: 'goods_receipt' as const,
    state: 'off' as const,
    ...overrides,
  };
  await tx.insert(flow).values(row);
  return row.id;
}

/** Unit H87 kept as `PC` without decimals, in the first version of the set. */
export async function insertUnitMapping(
  tx: AppDatabase,
  tenant: SeededTenant,
  overrides: NewUnitMapping & { connectionId: string },
): Promise<string> {
  const row = {
    ...rowOf(tenant),
    setVersion: 1,
    unitCode: 'H87',
    externalUnitCode: 'PC',
    decimals: 0,
    savedAt,
    savedById: tenant.users.corporate.id,
    savedByName: 'Clerk A',
    ...overrides,
  };
  await tx.insert(unitMapping).values(row);
  return row.id;
}

export async function insertIntakeCursor(
  tx: AppDatabase,
  tenant: SeededTenant,
  overrides: NewIntakeCursor & { connectionId: string },
): Promise<string> {
  const row = { ...rowOf(tenant), readUpTo: savedAt, ...overrides };
  await tx.insert(intakeCursor).values(row);
  return row.id;
}

/** A value the column's type does not list, sent as it is so that the database has to refuse it. */
export const unlisted = (value: string) => sql.param(value).getSQL();
