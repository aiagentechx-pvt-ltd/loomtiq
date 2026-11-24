import { eq, sql } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { defineTenantIsolation, type SeededTenant } from '@loomtiq/testing';
import type { WriteStamp } from '@loomtiq/write';
import { findTicket, insertHistory, insertTicket, nextTicketValue } from '../../infra/repository';
import { ticket, ticketCounter, ticketHistory } from '../../infra/schema';

function stampOf(tenant: SeededTenant): WriteStamp {
  return { tenantId: tenant.id, actorId: tenant.users.corporate.id, at: new Date(), version: 1 };
}

async function ticketIn(tx: AppDatabase, tenant: SeededTenant): Promise<string> {
  const row = await insertTicket(tx, {
    id: uuidv7(),
    number: `TKT26/${uuidv7()}`,
    employeeCode: 'E-1',
    employeeName: 'Test Person',
    branchId: null,
    module: 'workforce',
    category: 'other',
    description: 'A description long enough.',
    priority: 'low',
    screen: null,
    recordRef: null,
    requestId: null,
    stamp: stampOf(tenant),
  });
  return row.id;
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

/** The standard columns of a row that claims the victim tenant. */
function claiming(actor: SeededTenant, victim: SeededTenant) {
  return {
    id: uuidv7(),
    tenantId: victim.id,
    createdBy: actor.users.corporate.id,
    updatedBy: actor.users.corporate.id,
  };
}

defineTenantIsolation({
  name: 'support.ticket',
  schema: 'support',
  table: 'ticket',
  ownership: 'tenant',
  insertOwn: (tx, tenant) => ticketIn(tx, tenant),
  readById: (tx, id) => findTicket(tx, id),
  updateById: (tx, id) => bump(tx, ticket, id),
  async insertForeign(tx, actor, victim) {
    await tx.insert(ticket).values({
      ...claiming(actor, victim),
      number: 'TKT26/foreign',
      employeeCode: 'E-9',
      employeeName: 'Foreign',
      module: 'workforce',
      category: 'other',
      description: 'A description long enough.',
      priority: 'low',
    });
  },
});

defineTenantIsolation({
  name: 'support.ticket_history',
  schema: 'support',
  table: 'ticket_history',
  ownership: 'tenant',
  async insertOwn(tx, tenant) {
    const row = await insertHistory(tx, {
      id: uuidv7(),
      ticketId: uuidv7(),
      status: 'open',
      note: null,
      byName: 'Test Person',
      stamp: stampOf(tenant),
    });
    return row.id;
  },
  async readById(tx, id) {
    const [found] = await tx.select().from(ticketHistory).where(eq(ticketHistory.id, id));
    return found;
  },
  updateById: (tx, id) => bump(tx, ticketHistory, id),
  async insertForeign(tx, actor, victim) {
    await tx.insert(ticketHistory).values({
      ...claiming(actor, victim),
      ticketId: uuidv7(),
      status: 'open',
      byName: 'Foreign',
    });
  },
});

defineTenantIsolation({
  name: 'support.ticket_counter',
  schema: 'support',
  table: 'ticket_counter',
  ownership: 'tenant',
  async insertOwn(tx, tenant) {
    const id = uuidv7();
    await nextTicketValue(tx, 'TKT26/iso', stampOf(tenant), id);
    return id;
  },
  async readById(tx, id) {
    const [found] = await tx.select().from(ticketCounter).where(eq(ticketCounter.id, id));
    return found;
  },
  updateById: (tx, id) => bump(tx, ticketCounter, id),
  async insertForeign(tx, actor, victim) {
    await tx
      .insert(ticketCounter)
      .values({ ...claiming(actor, victim), series: 'TKT26/foreign', lastValue: 1 });
  },
});
