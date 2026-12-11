import { eq } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { uuidv7 } from '@loomtiq/db';
import {
  asUser,
  defineTenantIsolation,
  expectCheckViolation,
  expectHidden,
  expectPostgres,
  useTestDatabase,
  type SeededTenant,
  type SeededUser,
  type TenantIsolationSubject,
} from '@loomtiq/testing';
import { applyItemChange, locationPath } from '../../index';
import { insertLocation } from '../../infra/location-repository';
import { materialRequest, materialRequestLine } from '../../infra/material-request-schema';
import { homeTenant, tenantBranchId, tenantBranchUser } from './branch-fixture';
import { sampleItem, sampleVariant } from './item-copy-fixtures';

const database = useTestDatabase();
const home = () => homeTenant(database);

interface Writer {
  tenant: SeededTenant;
  user: SeededUser;
  branchId: string;
}

function writerAt(tenant: SeededTenant, branchIndex: 0 | 1): Writer {
  return {
    tenant,
    user: tenant.users.corporate,
    branchId: tenantBranchId(tenant, branchIndex),
  };
}

function stamp(writer: Writer) {
  return {
    tenantId: writer.tenant.id,
    branchId: writer.branchId,
    createdBy: writer.user.id,
    updatedBy: writer.user.id,
  };
}

async function putItem(writer: Writer): Promise<{ itemId: string; variantId: string }> {
  const item = sampleItem({ code: `item_a_${uuidv7().slice(-6)}` });
  const variant = sampleVariant(item.id, { code: 'var_a' });
  await asUser(database, writer.user, (tx) =>
    applyItemChange({
      tx,
      tenantId: writer.tenant.id,
      change: { item, variant },
    }),
  );
  return { itemId: item.id, variantId: variant.id };
}

async function putLocation(writer: Writer, code = 'prod_a'): Promise<string> {
  const id = uuidv7();
  await asUser(database, writer.user, (tx) =>
    insertLocation(tx, {
      id,
      branchId: writer.branchId,
      parentId: null,
      locationType: 'production',
      code,
      name: code,
      path: locationPath(null, code),
      tenantId: writer.tenant.id,
      actorId: writer.user.id,
      at: new Date(),
    }),
  );
  return id;
}

async function insertRequest(
  tx: AppDatabase,
  writer: Writer,
  overrides: Partial<typeof materialRequest.$inferInsert> & { toLocationId: string },
): Promise<string> {
  const id = overrides.id ?? uuidv7();
  await tx.insert(materialRequest).values({
    ...stamp(writer),
    id,
    number: overrides.number ?? `MR-${id.slice(-6)}`,
    state: 'open',
    forDocumentType: null,
    forDocumentId: null,
    forDocumentCode: null,
    neededBy: '2026-12-15',
    raisedOn: '2026-12-10',
    note: null,
    cancelReasonCode: null,
    raisedByName: 'Sample Clerk',
    ...overrides,
  });
  return id;
}

async function insertLine(
  tx: AppDatabase,
  writer: Writer,
  overrides: Partial<typeof materialRequestLine.$inferInsert> & {
    materialRequestId: string;
    itemId: string;
  },
): Promise<string> {
  const id = overrides.id ?? uuidv7();
  await tx.insert(materialRequestLine).values({
    ...stamp(writer),
    id,
    lineNo: 1,
    variantId: null,
    requestedQuantityValue: '10',
    requestedQuantityUnit: 'EA',
    requestedBase: '10',
    ...overrides,
  });
  return id;
}

async function seedRequestWithLines(
  writer: Writer,
  lineCount: number,
): Promise<{ requestId: string; lineIds: string[] }> {
  const { itemId } = await putItem(writer);
  const toLocationId = await putLocation(writer);
  return asUser(database, writer.user, async (tx) => {
    const requestId = await insertRequest(tx, writer, { toLocationId });
    const lineIds: string[] = [];
    for (let lineNo = 1; lineNo <= lineCount; lineNo += 1) {
      lineIds.push(
        await insertLine(tx, writer, {
          materialRequestId: requestId,
          itemId,
          lineNo,
          requestedQuantityValue: String(lineNo),
          requestedBase: String(lineNo),
        }),
      );
    }
    return { requestId, lineIds };
  });
}

function requestSubject(): TenantIsolationSubject {
  return {
    name: 'inventory.material_request',
    schema: 'inventory',
    table: 'material_request',
    ownership: 'branch',
    insertOwn: async (tx, tenant) => {
      const writer = writerAt(tenant, 0);
      const locationId = uuidv7();
      await insertLocation(tx, {
        id: locationId,
        branchId: writer.branchId,
        parentId: null,
        locationType: 'production',
        code: 'ISO',
        name: 'Isolation',
        path: 'ISO',
        tenantId: tenant.id,
        actorId: tenant.users.corporate.id,
        at: new Date(),
      });
      return insertRequest(tx, writer, {
        toLocationId: locationId,
        number: `MR-ISO-${uuidv7().slice(-4)}`,
      });
    },
    readById: async (tx, id) =>
      (await tx.select().from(materialRequest).where(eq(materialRequest.id, id)))[0] ?? null,
    updateById: async (tx, id) =>
      (
        await tx
          .update(materialRequest)
          .set({ note: 'Touched' })
          .where(eq(materialRequest.id, id))
          .returning({ id: materialRequest.id })
      ).length,
    insertForeign: async (tx, _actor, victim) => {
      const writer = writerAt(victim, 0);
      const locationId = uuidv7();
      await insertLocation(tx, {
        id: locationId,
        branchId: writer.branchId,
        parentId: null,
        locationType: 'production',
        code: 'FOR',
        name: 'Foreign',
        path: 'FOR',
        tenantId: victim.id,
        actorId: victim.users.corporate.id,
        at: new Date(),
      });
      await insertRequest(tx, writer, {
        toLocationId: locationId,
        number: `MR-FOR-${uuidv7().slice(-4)}`,
      });
    },
  };
}

function requestLineSubject(): TenantIsolationSubject {
  return {
    name: 'inventory.material_request_line',
    schema: 'inventory',
    table: 'material_request_line',
    ownership: 'branch',
    insertOwn: async (tx, tenant) => {
      const writer = writerAt(tenant, 0);
      const item = sampleItem({ code: `iso_${uuidv7().slice(-6)}` });
      await applyItemChange({
        tx,
        tenantId: tenant.id,
        change: { item, variant: null },
      });
      const locationId = uuidv7();
      await insertLocation(tx, {
        id: locationId,
        branchId: writer.branchId,
        parentId: null,
        locationType: 'production',
        code: 'LIN',
        name: 'Line',
        path: 'LIN',
        tenantId: tenant.id,
        actorId: tenant.users.corporate.id,
        at: new Date(),
      });
      const requestId = await insertRequest(tx, writer, {
        toLocationId: locationId,
        number: `MR-LIN-${uuidv7().slice(-4)}`,
      });
      return insertLine(tx, writer, { materialRequestId: requestId, itemId: item.id });
    },
    readById: async (tx, id) =>
      (await tx.select().from(materialRequestLine).where(eq(materialRequestLine.id, id)))[0] ??
      null,
    updateById: async (tx, id) =>
      (
        await tx
          .update(materialRequestLine)
          .set({ requestedQuantityUnit: 'KG' })
          .where(eq(materialRequestLine.id, id))
          .returning({ id: materialRequestLine.id })
      ).length,
    insertForeign: async (tx, _actor, victim) => {
      const writer = writerAt(victim, 0);
      const item = sampleItem({ code: `for_${uuidv7().slice(-6)}` });
      await applyItemChange({
        tx,
        tenantId: victim.id,
        change: { item, variant: null },
      });
      const locationId = uuidv7();
      await insertLocation(tx, {
        id: locationId,
        branchId: writer.branchId,
        parentId: null,
        locationType: 'production',
        code: 'FLN',
        name: 'Foreign line',
        path: 'FLN',
        tenantId: victim.id,
        actorId: victim.users.corporate.id,
        at: new Date(),
      });
      const requestId = await insertRequest(tx, writer, {
        toLocationId: locationId,
        number: `MR-FLN-${uuidv7().slice(-4)}`,
      });
      await insertLine(tx, writer, { materialRequestId: requestId, itemId: item.id });
    },
  };
}

defineTenantIsolation(requestSubject());
defineTenantIsolation(requestLineSubject());

describe('inventory material request tables', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('MRI-T03 TC1 stores a request with two lines and reads both back', async () => {
    const writer = writerAt(home(), 0);
    const { requestId, lineIds } = await seedRequestWithLines(writer, 2);
    const rows = await asUser(database, writer.user, (tx) =>
      tx
        .select()
        .from(materialRequestLine)
        .where(eq(materialRequestLine.materialRequestId, requestId)),
    );
    expect(rows.map((row) => row.id).sort()).toEqual([...lineIds].sort());
    expect(rows.map((row) => [row.lineNo, row.requestedBase]).sort()).toEqual([
      [1, '1.000000'],
      [2, '2.000000'],
    ]);
  });

  it('MRI-T03 TC2 refuses an unknown state, a type without a code, a zero base and a cancel without a reason', async () => {
    const writer = writerAt(home(), 0);
    const { itemId } = await putItem(writer);
    const toLocationId = await putLocation(writer);
    const addRequest = (overrides: Partial<typeof materialRequest.$inferInsert>) =>
      asUser(database, writer.user, (tx) =>
        insertRequest(tx, writer, { toLocationId, ...overrides }),
      );
    await expectPostgres('23514', () => addRequest({ state: 'draft' }));
    await expectPostgres('23514', () =>
      addRequest({ forDocumentType: 'job', forDocumentCode: null }),
    );
    await expectPostgres('23514', () => addRequest({ state: 'cancelled', cancelReasonCode: null }));
    const requestId = await asUser(database, writer.user, (tx) =>
      insertRequest(tx, writer, { toLocationId }),
    );
    await expectPostgres('23514', () =>
      asUser(database, writer.user, (tx) =>
        insertLine(tx, writer, {
          materialRequestId: requestId,
          itemId,
          requestedBase: '0',
        }),
      ),
    );
  });

  it('MRI-T03 TC3 refuses the same line number twice on one request', async () => {
    const writer = writerAt(home(), 0);
    const { itemId } = await putItem(writer);
    const toLocationId = await putLocation(writer);
    const requestId = await asUser(database, writer.user, (tx) =>
      insertRequest(tx, writer, { toLocationId }),
    );
    await asUser(database, writer.user, (tx) =>
      insertLine(tx, writer, { materialRequestId: requestId, itemId, lineNo: 1 }),
    );
    await expectPostgres('23505', () =>
      asUser(database, writer.user, (tx) =>
        insertLine(tx, writer, { materialRequestId: requestId, itemId, lineNo: 1 }),
      ),
    );
  });

  it('MRI-T03 TC4 refuses a place in another branch and an unknown item', async () => {
    const tenant = home();
    const writer = writerAt(tenant, 0);
    const otherBranch = writerAt(tenant, 1);
    const foreignPlace = await putLocation(otherBranch, 'prod_b');
    await expectPostgres('23503', () =>
      asUser(database, writer.user, (tx) =>
        insertRequest(tx, writer, { toLocationId: foreignPlace }),
      ),
    );
    const toLocationId = await putLocation(writer, 'prod_c');
    const requestId = await asUser(database, writer.user, (tx) =>
      insertRequest(tx, writer, { toLocationId }),
    );
    await expectPostgres('23503', () =>
      asUser(database, writer.user, (tx) =>
        insertLine(tx, writer, { materialRequestId: requestId, itemId: uuidv7() }),
      ),
    );
  });

  it('MRI-T03 TC6 keeps one branch user out of the other branch request', async () => {
    const tenant = home();
    const firstUser = tenantBranchUser(tenant, 0);
    const secondUser = tenantBranchUser(tenant, 1);
    const secondBranch = tenantBranchId(tenant, 1);
    const corporateOnSecond: Writer = {
      tenant,
      user: tenant.users.corporate,
      branchId: secondBranch,
    };
    const { requestId } = await seedRequestWithLines(corporateOnSecond, 1);
    await expectHidden(
      database,
      firstUser,
      async (tx) =>
        (await tx.select().from(materialRequest).where(eq(materialRequest.id, requestId)))[0] ??
        null,
    );
    const secondWriter: Writer = { tenant, user: secondUser, branchId: secondBranch };
    const ownPlace = await putLocation(secondWriter, 'prod_own');
    const ownId = await asUser(database, secondUser, (tx) =>
      insertRequest(tx, secondWriter, {
        toLocationId: ownPlace,
        number: `MR-OWN-${uuidv7().slice(-4)}`,
      }),
    );
    const seen = await asUser(
      database,
      secondUser,
      async (tx) =>
        (await tx.select().from(materialRequest).where(eq(materialRequest.id, ownId)))[0] ?? null,
    );
    expect(seen?.id).toBe(ownId);
    await expectCheckViolation(() =>
      asUser(database, firstUser, (tx) =>
        insertRequest(
          tx,
          { tenant, user: firstUser, branchId: secondBranch },
          { toLocationId: ownPlace, number: `MR-BAD-${uuidv7().slice(-4)}` },
        ),
      ),
    );
  });

  it('MRI-T03 TC9 refuses deleting a request that still has lines', async () => {
    const writer = writerAt(home(), 0);
    const { requestId } = await seedRequestWithLines(writer, 1);
    await expectPostgres('23001', () =>
      asUser(database, writer.user, (tx) =>
        tx.delete(materialRequest).where(eq(materialRequest.id, requestId)),
      ),
    );
  });
});
