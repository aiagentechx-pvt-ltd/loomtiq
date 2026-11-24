import type { AppDatabase } from '@loomtiq/db';
import { beforeEach, describe, it } from 'vitest';
import { useTestDatabase, type TestDatabase } from './database';
import { TenantIsolationError } from './errors';
import { expectCheckViolation, expectHidden, expectNoRowChanged, asUser } from './scope';
import type { SeededTenant } from './seed';

export interface TenantIsolationSubject {
  /** `${schema}.${table}`, so a later drift job can compare registrations to pg_class. */
  name: string;
  schema: string;
  table: string;
  ownership: 'branch' | 'company' | 'tenant';
  insertOwn(tx: AppDatabase, tenant: SeededTenant): Promise<string>;
  readById(tx: AppDatabase, id: string): Promise<unknown>;
  /** Rows changed. A hidden id returns 0. Postgres does not raise for that update. */
  updateById(tx: AppDatabase, id: string): Promise<number>;
  /** Insert a row that claims the other tenant. WITH CHECK must reject it. */
  insertForeign(tx: AppDatabase, actor: SeededTenant, victim: SeededTenant): Promise<void>;
}

/**
 * Corporate cross-tenant proof for one repository.
 * A branch user's narrower list is not modelled here. Corporate is the widest scope in the tenant.
 */
export async function exerciseTenantIsolation(
  database: TestDatabase,
  subject: TenantIsolationSubject,
): Promise<void> {
  const tenantA = database.fixture.tenants[0];
  const tenantB = database.fixture.tenants[1];
  if (!tenantA || !tenantB) {
    throw new TenantIsolationError('the fixture needs two tenants');
  }
  const actor = tenantA.users.corporate;
  const owner = tenantB.users.corporate;
  const idA = await asUser(database, actor, (tx) => subject.insertOwn(tx, tenantA));
  const idB = await asUser(database, owner, (tx) => subject.insertOwn(tx, tenantB));

  await expectHidden(database, actor, (tx) => subject.readById(tx, idB));

  const before = await asUser(database, owner, (tx) => subject.readById(tx, idB));
  await expectNoRowChanged(
    database,
    actor,
    owner,
    (tx) => subject.updateById(tx, idB),
    (tx) => subject.readById(tx, idB),
    before,
  );

  await expectCheckViolation(() =>
    asUser(database, actor, (tx) => subject.insertForeign(tx, tenantA, tenantB)),
  );

  const own = await asUser(database, actor, (tx) => subject.readById(tx, idA));
  if (own === undefined || own === null) {
    throw new TenantIsolationError(`${subject.name} hid the caller's own row`);
  }
  const updated = await asUser(database, actor, (tx) => subject.updateById(tx, idA));
  if (updated !== 1) {
    throw new TenantIsolationError(`${subject.name} did not update the caller's own row`);
  }
}

/** Register the two-tenant suite. Call this from the module's integration test, not from platform code that would import the product. */
export function defineTenantIsolation(subject: TenantIsolationSubject): void {
  const database = useTestDatabase();
  describe(`tenant isolation ${subject.name}`, () => {
    beforeEach(async () => {
      await database.reset();
    });

    it('hides the other tenant and rejects writes', async () => {
      await exerciseTenantIsolation(database, subject);
    });
  });
}
