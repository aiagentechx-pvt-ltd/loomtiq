import { eq, sql } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { defineTenantIsolation, type SeededTenant } from '@loomtiq/testing';
import type { WriteStamp } from '@loomtiq/write';
import {
  findGroup,
  findLedger,
  findParty,
  insertGroup,
  insertLedger,
  insertParty,
} from '../../infra/repository';
import { accountGroup, ledger, party } from '../../infra/schema';

function stampOf(tenant: SeededTenant): WriteStamp {
  return { tenantId: tenant.id, actorId: tenant.users.corporate.id, at: new Date(), version: 1 };
}

function companyOf(tenant: SeededTenant): string {
  const company = tenant.companies[0];
  if (!company) {
    throw new Error('tenant has no company');
  }
  return company.id;
}

/** Bump `version` through the app role, the way a write would. Returns rows changed. */
async function bump<T extends PgTable & { id: PgColumn; version: PgColumn }>(
  tx: AppDatabase,
  table: T,
  id: string,
): Promise<number> {
  const rows = await tx
    .update(table)
    .set({ version: sql`${table.version} + 1` } as never)
    .where(eq(table.id, id))
    .returning({ id: table.id });
  return rows.length;
}

/** The standard columns of a row that claims the victim tenant and its first company. */
function claiming(actor: SeededTenant, victim: SeededTenant) {
  return {
    id: uuidv7(),
    tenantId: victim.id,
    companyId: companyOf(victim),
    createdBy: actor.users.corporate.id,
    updatedBy: actor.users.corporate.id,
  };
}

async function groupIn(tx: AppDatabase, tenant: SeededTenant): Promise<string> {
  const id = uuidv7();
  await insertGroup(tx, {
    id,
    companyId: companyOf(tenant),
    number: '3200000',
    name: 'Sundry creditors',
    classification: '3',
    groupType: 'LG',
    parentId: null,
    stamp: stampOf(tenant),
  });
  return id;
}

async function controlIn(tx: AppDatabase, tenant: SeededTenant): Promise<string> {
  const groupId = await groupIn(tx, tenant);
  const id = uuidv7();
  await insertLedger(tx, {
    id,
    companyId: companyOf(tenant),
    kind: 'control',
    code: '320000001',
    name: 'Creditors',
    groupId,
    stamp: stampOf(tenant),
  });
  return id;
}

defineTenantIsolation({
  name: 'finance_core.account_group',
  schema: 'finance_core',
  table: 'account_group',
  ownership: 'company',
  insertOwn: (tx, tenant) => groupIn(tx, tenant),
  readById: (tx, id) => findGroup(tx, id),
  updateById: (tx, id) => bump(tx, accountGroup, id),
  async insertForeign(tx, actor, victim) {
    await tx.insert(accountGroup).values({
      ...claiming(actor, victim),
      number: '2100000',
      name: 'Foreign',
      classification: '2',
      groupType: 'DE',
    });
  },
});

defineTenantIsolation({
  name: 'finance_core.ledger',
  schema: 'finance_core',
  table: 'ledger',
  ownership: 'company',
  insertOwn: (tx, tenant) => controlIn(tx, tenant),
  readById: (tx, id) => findLedger(tx, id),
  updateById: (tx, id) => bump(tx, ledger, id),
  async insertForeign(tx, actor, victim) {
    await tx.insert(ledger).values({
      ...claiming(actor, victim),
      kind: 'general',
      code: '2100000001',
      name: 'Foreign',
      groupId: uuidv7(),
    });
  },
});

defineTenantIsolation({
  name: 'finance_core.party',
  schema: 'finance_core',
  table: 'party',
  ownership: 'company',
  async insertOwn(tx, tenant) {
    const controlAccountId = await controlIn(tx, tenant);
    const id = uuidv7();
    await insertParty(tx, {
      id,
      companyId: companyOf(tenant),
      partyType: 'creditor',
      code: 'C000001',
      name: 'Sunrise Yarns',
      controlAccountId,
      stamp: stampOf(tenant),
    });
    return id;
  },
  readById: (tx, id) => findParty(tx, id),
  updateById: (tx, id) => bump(tx, party, id),
  async insertForeign(tx, actor, victim) {
    await tx.insert(party).values({
      ...claiming(actor, victim),
      partyType: 'creditor',
      code: 'C000009',
      name: 'Foreign',
      controlAccountId: uuidv7(),
    });
  },
});
