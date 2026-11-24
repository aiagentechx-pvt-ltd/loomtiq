import { eq, sql } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import { ownEmploymentSource } from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { defineTenantIsolation, type SeededTenant } from '@loomtiq/testing';
import type { WriteStamp } from '@loomtiq/write';
import {
  findAccessRequest,
  findEmployeeById,
  findEmploymentEvent,
  findReceipt,
  findSeparationByEmployee,
  insertAccessRequest,
  insertEmployee,
  insertEmploymentEvent,
  insertReceipt,
  insertSeparation,
} from '../../infra/repository';
import {
  accessRequest,
  employee,
  employmentEvent,
  externalEventReceipt,
  separation,
} from '../../infra/schema';

function stampOf(tenant: SeededTenant): WriteStamp {
  return { tenantId: tenant.id, actorId: tenant.users.corporate.id, at: new Date(), version: 1 };
}

async function hireIn(tx: AppDatabase, tenant: SeededTenant, code = tenant.code): Promise<string> {
  const row = await insertEmployee(tx, {
    id: uuidv7(),
    code,
    fullName: 'Test Person',
    designation: 'Tester',
    dateOfJoining: '2024-01-01',
    workEmail: null,
    mobile: null,
    companyId: uuidv7(),
    homeBranchId: uuidv7(),
    source: ownEmploymentSource,
    externalRef: null,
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

defineTenantIsolation({
  name: 'workforce.employee',
  schema: 'workforce',
  table: 'employee',
  ownership: 'tenant',
  insertOwn: (tx, tenant) => hireIn(tx, tenant),
  readById: (tx, id) => findEmployeeById(tx, id),
  updateById: (tx, id) => bump(tx, employee, id),
  async insertForeign(tx, _actor, victim) {
    await tx.insert(employee).values({
      id: uuidv7(),
      tenantId: victim.id,
      createdBy: victim.users.corporate.id,
      updatedBy: victim.users.corporate.id,
      code: 'foreign',
      fullName: 'Foreign',
      designation: 'Foreign',
      dateOfJoining: '2024-01-01',
      companyId: uuidv7(),
      homeBranchId: uuidv7(),
    });
  },
});

defineTenantIsolation({
  name: 'workforce.separation',
  schema: 'workforce',
  table: 'separation',
  ownership: 'tenant',
  async insertOwn(tx, tenant) {
    const employeeId = await hireIn(tx, tenant);
    const row = await insertSeparation(tx, {
      id: uuidv7(),
      employeeId,
      lastWorkingDay: '2026-11-15',
      reason: 'resigned',
      remarks: '',
      fnfStatus: 'pending',
      stamp: stampOf(tenant),
    });
    return row.id;
  },
  readById: async (tx, id) => {
    const rows = await tx.select().from(separation).where(eq(separation.id, id));
    return rows[0] ? findSeparationByEmployee(tx, rows[0].employeeId) : undefined;
  },
  updateById: (tx, id) => bump(tx, separation, id),
  async insertForeign(tx, _actor, victim) {
    await tx.insert(separation).values({
      id: uuidv7(),
      tenantId: victim.id,
      createdBy: victim.users.corporate.id,
      updatedBy: victim.users.corporate.id,
      employeeId: uuidv7(),
      lastWorkingDay: '2026-11-15',
      reason: 'resigned',
    });
  },
});

defineTenantIsolation({
  name: 'workforce.employment_event',
  schema: 'workforce',
  table: 'employment_event',
  ownership: 'tenant',
  async insertOwn(tx, tenant) {
    const employeeId = await hireIn(tx, tenant);
    const row = await insertEmploymentEvent(tx, {
      id: uuidv7(),
      employeeId,
      fromStatus: 'active',
      toStatus: 'inactive',
      reason: 'Left',
      effectiveOn: '2026-11-15',
      trigger: 'admin',
      stamp: stampOf(tenant),
    });
    return row.id;
  },
  readById: (tx, id) => findEmploymentEvent(tx, id),
  updateById: (tx, id) => bump(tx, employmentEvent, id),
  async insertForeign(tx, _actor, victim) {
    await tx.insert(employmentEvent).values({
      id: uuidv7(),
      tenantId: victim.id,
      createdBy: victim.users.corporate.id,
      updatedBy: victim.users.corporate.id,
      employeeId: uuidv7(),
      fromStatus: 'active',
      toStatus: 'inactive',
      reason: 'Left',
      effectiveOn: '2026-11-15',
      trigger: 'admin',
    });
  },
});

defineTenantIsolation({
  name: 'workforce.access_request',
  schema: 'workforce',
  table: 'access_request',
  ownership: 'tenant',
  async insertOwn(tx, tenant) {
    const employeeId = await hireIn(tx, tenant);
    const row = await insertAccessRequest(tx, {
      id: uuidv7(),
      employeeId,
      note: 'Plant manager, Riverside plant',
      stamp: stampOf(tenant),
    });
    return row.id;
  },
  readById: (tx, id) => findAccessRequest(tx, id),
  updateById: (tx, id) => bump(tx, accessRequest, id),
  async insertForeign(tx, _actor, victim) {
    await tx.insert(accessRequest).values({
      id: uuidv7(),
      tenantId: victim.id,
      createdBy: victim.users.corporate.id,
      updatedBy: victim.users.corporate.id,
      employeeId: uuidv7(),
      requestedBy: victim.users.corporate.id,
      note: 'Foreign',
    });
  },
});

defineTenantIsolation({
  name: 'workforce.external_event_receipt',
  schema: 'workforce',
  table: 'external_event_receipt',
  ownership: 'tenant',
  async insertOwn(tx, tenant) {
    const id = uuidv7();
    await insertReceipt(tx, {
      id,
      source: 'acme-hrms',
      eventId: id,
      kind: 'joined',
      employeeId: null,
      stamp: stampOf(tenant),
    });
    return id;
  },
  readById: async (tx, id) => findReceipt(tx, 'acme-hrms', id),
  updateById: (tx, id) => bump(tx, externalEventReceipt, id),
  async insertForeign(tx, _actor, victim) {
    await tx.insert(externalEventReceipt).values({
      id: uuidv7(),
      tenantId: victim.id,
      createdBy: victim.users.corporate.id,
      updatedBy: victim.users.corporate.id,
      source: 'acme-hrms',
      eventId: 'foreign',
      kind: 'joined',
    });
  },
});
