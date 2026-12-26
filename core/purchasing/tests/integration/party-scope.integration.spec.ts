import { eq } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import { uuidv7, withTenantTransaction, type AppDatabase } from '@loomtiq/db';
import { asUser, expectPostgres, type SeededTenant } from '@loomtiq/testing';
import {
  expectedReceiptUnit,
  expectedReceiptUnitAttribute,
  goodsReceiptPackageIssue,
  goodsReceiptPackageWeight,
} from '../../infra/declared-package-schema';
import { gatePass } from '../../infra/gate-pass-schema';
import {
  expectedReceiptLineClosure,
  expectedReceiptLineProgress,
} from '../../infra/line-progress-schema';
import { insertPackageIssue } from '../../infra/package-issue-repository';
import { lockOrderLines } from '../../infra/purchase-order-repository';
import {
  expectedReceipt,
  expectedReceiptLine,
  goodsReceipt,
  goodsReceiptDiscrepancy,
  goodsReceiptDiscrepancyPhoto,
  goodsReceiptLine,
  goodsReceiptWaitingCharge,
  purchaseOrder,
  purchaseOrderLine,
  supplierWaitingTerms,
} from '../../infra/schema';
import { goodsReceiptUnloadingEvent } from '../../infra/unloading-schema';
import { database } from './command-fixture';
import { explainSelect, insertSupplierUserRow } from './party-scope.sql-escape';
import { packageIssueBy } from './package-issue-fixture';
import { addWeighing } from './package-weight-fixture';
import {
  insertClosure,
  insertDeclaredAttribute,
  insertDeclaredPackage,
  insertDiscrepancy,
  insertLineProgress,
  insertExpectedLine,
  insertExpectedReceipt,
  insertGoodsReceipt,
  insertGoodsReceiptLine,
  insertOrder,
  insertOrderLine,
  insertPass,
  insertUnloadingEvent,
  insertWaitingCharge,
  insertWaitingTerms,
  writerAt,
} from './purchasing-fixtures';

const INSUFFICIENT_PRIVILEGE = '42501';

type IdentifiedTable = PgTable & { id: PgColumn };

/** The ten tables a supplier reads, by their own rows or through their parent row, and the eight it never reads. */
const readableTables = {
  purchase_order: purchaseOrder,
  purchase_order_line: purchaseOrderLine,
  expected_receipt: expectedReceipt,
  expected_receipt_line: expectedReceiptLine,
  expected_receipt_unit: expectedReceiptUnit,
  expected_receipt_unit_attribute: expectedReceiptUnitAttribute,
  goods_receipt: goodsReceipt,
  goods_receipt_line: goodsReceiptLine,
  gate_pass: gatePass,
  expected_receipt_line_progress: expectedReceiptLineProgress,
} satisfies Record<string, IdentifiedTable>;

const closedTables = {
  goods_receipt_discrepancy: goodsReceiptDiscrepancy,
  goods_receipt_discrepancy_photo: goodsReceiptDiscrepancyPhoto,
  goods_receipt_unloading_event: goodsReceiptUnloadingEvent,
  supplier_waiting_terms: supplierWaitingTerms,
  goods_receipt_waiting_charge: goodsReceiptWaitingCharge,
  goods_receipt_package_weight: goodsReceiptPackageWeight,
  goods_receipt_package_issue: goodsReceiptPackageIssue,
  expected_receipt_line_closure: expectedReceiptLineClosure,
} satisfies Record<string, IdentifiedTable>;

interface SupplierRows {
  supplierId: string;
  userId: string;
  visible: Record<string, string>;
}

function homeTenant(): SeededTenant {
  const tenant = database.fixture.tenants[0];
  if (!tenant) {
    throw new Error('the fixture needs a tenant');
  }
  return tenant;
}

/** A seeded user other than the corporate user that wrote the rows, to tell a change from none. */
function branchUserId(): string {
  const user = homeTenant().users.branch[0];
  if (!user) {
    throw new Error('the fixture needs a branch user');
  }
  return user.id;
}

function asStaff<T>(run: (tx: AppDatabase) => Promise<T>): Promise<T> {
  return asUser(database, homeTenant().users.corporate, run);
}

/** A transaction as a user id, with the tenant's branches and companies, as a request sets it. */
function asSession<T>(userId: string, run: (tx: AppDatabase) => Promise<T>): Promise<T> {
  const tenant = homeTenant();
  return withTenantTransaction(
    database.app,
    {
      tenantId: tenant.id,
      branchIds: tenant.branches.map((branch) => branch.id),
      companyIds: tenant.companies.map((company) => company.id),
      userId,
    },
    run,
  );
}

/** One supplier's rows in all eighteen tables, written as staff, plus the supplier's user. */
async function seedSupplier(): Promise<SupplierRows> {
  const supplierId = uuidv7();
  const userId = uuidv7();
  const tenant = homeTenant();
  const writer = writerAt(tenant, 0);
  const rows = await asStaff(async (tx) => {
    const orderId = await insertOrder(tx, writer, { supplierId });
    const orderLineId = await insertOrderLine(tx, writer, { purchaseOrderId: orderId });
    const expectedReceiptId = await insertExpectedReceipt(tx, writer, { supplierId });
    const expectedLineId = await insertExpectedLine(tx, writer, {
      expectedReceiptId,
      purchaseOrderLineId: orderLineId,
    });
    const unitId = await insertDeclaredPackage(tx, writer, {
      expectedReceiptId,
      expectedReceiptLineId: expectedLineId,
    });
    const receiptId = await insertGoodsReceipt(tx, writer, { supplierId, expectedReceiptId });
    const receiptLineId = await insertGoodsReceiptLine(tx, writer, {
      goodsReceiptId: receiptId,
      purchaseOrderLineId: orderLineId,
    });
    const discrepancyId = await insertDiscrepancy(tx, writer, {
      goodsReceiptLineId: receiptLineId,
    });
    const actor = tenant.users.corporate.id;
    await tx.insert(goodsReceiptDiscrepancyPhoto).values({
      tenantId: tenant.id,
      branchId: writer.branchId,
      createdBy: actor,
      updatedBy: actor,
      id: uuidv7(),
      goodsReceiptDiscrepancyId: discrepancyId,
      attachmentId: uuidv7(),
    });
    await insertUnloadingEvent(tx, writer, { goodsReceiptId: receiptId });
    await insertWaitingTerms(tx, writer, { supplierId });
    await insertWaitingCharge(tx, writer, { goodsReceiptId: receiptId });
    await insertPackageIssue(
      tx,
      packageIssueBy(writer, { goodsReceiptId: receiptId, expectedReceiptUnitId: unitId }),
    );
    await insertClosure(tx, writer, { expectedReceiptId, expectedReceiptLineId: expectedLineId });
    return {
      receiptId,
      unitId,
      visible: {
        purchase_order: orderId,
        purchase_order_line: orderLineId,
        expected_receipt: expectedReceiptId,
        expected_receipt_line: expectedLineId,
        expected_receipt_unit: unitId,
        expected_receipt_unit_attribute: await insertDeclaredAttribute(tx, writer, {
          expectedReceiptUnitId: unitId,
        }),
        goods_receipt: receiptId,
        goods_receipt_line: receiptLineId,
        gate_pass: await insertPass(tx, writer, {
          expectedReceiptId,
          number: `GP-${receiptId}`,
          passCode: `gp-${receiptId}`,
        }),
        expected_receipt_line_progress: await insertLineProgress(tx, writer, {
          expectedReceiptId,
          expectedReceiptLineId: expectedLineId,
        }),
      },
    };
  });
  await addWeighing(rows.receiptId, rows.unitId, { result: 'within' });
  await asStaff((tx) => insertSupplierUserRow(tx, { tenantId: tenant.id, userId, supplierId }));
  return { supplierId, userId, visible: rows.visible };
}

async function idsIn(tx: AppDatabase, table: IdentifiedTable): Promise<string[]> {
  return (await tx.select({ id: table.id }).from(table)).map((row) => String(row.id));
}

describe('Purchasing party scope (SUP-U01)', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('SUP-U01 TC1 #2087 TC4 a supplier user reads only its own supplier rows in the ten tables', async () => {
    const supplierA = await seedSupplier();
    const supplierB = await seedSupplier();
    for (const [name, table] of Object.entries(readableTables)) {
      const seen = await asSession(supplierA.userId, (tx) => idsIn(tx, table));
      expect({ name, seen }).toEqual({ name, seen: [supplierA.visible[name]] });
    }
    expect(supplierB.visible.purchase_order).not.toBe(supplierA.visible.purchase_order);
  });

  it('SUP-U01 TC2 #1749 TC2 #2086 TC8 a supplier user reads no row in the eight closed tables', async () => {
    const supplier = await seedSupplier();
    await seedSupplier();
    for (const [name, table] of Object.entries(closedTables)) {
      const seen = await asSession(supplier.userId, (tx) => idsIn(tx, table));
      expect({ name, seen }).toEqual({ name, seen: [] });
    }
  });

  it('#1749 TC2 the database refuses a package issue written by a supplier user', async () => {
    const supplier = await seedSupplier();
    const issue = packageIssueBy(writerAt(homeTenant(), 0), {
      goodsReceiptId: supplier.visible.goods_receipt,
      expectedReceiptUnitId: supplier.visible.expected_receipt_unit,
    });

    await expectPostgres(INSUFFICIENT_PRIVILEGE, () =>
      asSession(supplier.userId, (tx) => insertPackageIssue(tx, issue)),
    );
  });

  it('#2086 TC8 the database refuses a closed rest written by a supplier user', async () => {
    const supplier = await seedSupplier();

    await expectPostgres(INSUFFICIENT_PRIVILEGE, () =>
      asSession(supplier.userId, (tx) =>
        insertClosure(tx, writerAt(homeTenant(), 0), {
          expectedReceiptId: supplier.visible.expected_receipt,
          expectedReceiptLineId: supplier.visible.expected_receipt_line,
        }),
      ),
    );
  });

  it('#2087 TC4 a supplier user cannot write the progress of its own line', async () => {
    const supplier = await seedSupplier();
    const ownProgress = eq(
      expectedReceiptLineProgress.id,
      supplier.visible.expected_receipt_line_progress,
    );

    await expectPostgres(INSUFFICIENT_PRIVILEGE, () =>
      asSession(supplier.userId, (tx) =>
        insertLineProgress(tx, writerAt(homeTenant(), 0), {
          expectedReceiptId: supplier.visible.expected_receipt,
          expectedReceiptLineId: supplier.visible.expected_receipt_line,
        }),
      ),
    );
    // The policies hide the row from an update and a delete, so they change nothing and raise no error.
    const changed = await asSession(supplier.userId, async (tx) => ({
      updated: await tx
        .update(expectedReceiptLineProgress)
        .set({ stillExpectedValue: '0' })
        .where(ownProgress)
        .returning({ id: expectedReceiptLineProgress.id }),
      deleted: await tx
        .delete(expectedReceiptLineProgress)
        .where(ownProgress)
        .returning({ id: expectedReceiptLineProgress.id }),
    }));
    expect(changed).toEqual({ updated: [], deleted: [] });
  });

  it('SUP-U01 TC3 the database refuses an expected receipt for another supplier and a line under it', async () => {
    const supplierA = await seedSupplier();
    const supplierB = await seedSupplier();
    const writer = writerAt(homeTenant(), 0);
    await expectPostgres(INSUFFICIENT_PRIVILEGE, () =>
      asSession(supplierA.userId, (tx) =>
        insertExpectedReceipt(tx, writer, { supplierId: supplierB.supplierId }),
      ),
    );
    await expectPostgres(INSUFFICIENT_PRIVILEGE, () =>
      asSession(supplierA.userId, (tx) =>
        insertExpectedLine(tx, writer, {
          expectedReceiptId: supplierB.visible.expected_receipt,
          purchaseOrderLineId: supplierA.visible.purchase_order_line,
        }),
      ),
    );
    const ownId = await asSession(supplierA.userId, async (tx) => {
      const receiptId = await insertExpectedReceipt(tx, writer, {
        supplierId: supplierA.supplierId,
      });
      await insertExpectedLine(tx, writer, {
        expectedReceiptId: receiptId,
        purchaseOrderLineId: supplierA.visible.purchase_order_line,
      });
      return receiptId;
    });
    const seen = await asSession(supplierA.userId, (tx) => idsIn(tx, expectedReceipt));
    expect(seen).toContain(ownId);
  });

  it('SUP-U01 TC3b a supplier user cannot change a purchase order or a goods receipt', async () => {
    const supplier = await seedSupplier();
    const original = homeTenant().users.corporate.id;
    const attempted = branchUserId();
    // The update policy's using clause hides the row, so the update changes nothing and raises no error.
    const changed = await asSession(supplier.userId, async (tx) => ({
      purchaseOrders: await tx
        .update(purchaseOrder)
        .set({ updatedBy: attempted })
        .where(eq(purchaseOrder.id, supplier.visible.purchase_order))
        .returning({ id: purchaseOrder.id }),
      goodsReceipts: await tx
        .update(goodsReceipt)
        .set({ updatedBy: attempted })
        .where(eq(goodsReceipt.id, supplier.visible.goods_receipt))
        .returning({ id: goodsReceipt.id }),
    }));
    expect(changed.purchaseOrders).toHaveLength(0);
    expect(changed.goodsReceipts).toHaveLength(0);
    const stored = await asStaff(async (tx) => ({
      purchaseOrders: await tx
        .select({ updatedBy: purchaseOrder.updatedBy })
        .from(purchaseOrder)
        .where(eq(purchaseOrder.id, supplier.visible.purchase_order)),
      goodsReceipts: await tx
        .select({ updatedBy: goodsReceipt.updatedBy })
        .from(goodsReceipt)
        .where(eq(goodsReceipt.id, supplier.visible.goods_receipt)),
    }));
    expect(stored.purchaseOrders).toEqual([{ updatedBy: original }]);
    expect(stored.goodsReceipts).toEqual([{ updatedBy: original }]);
  });

  it('SUP-U01 TC3c a supplier user locks its own order lines and cannot change them', async () => {
    const supplier = await seedSupplier();
    const other = await seedSupplier();
    const locked = await asSession(supplier.userId, (tx) =>
      lockOrderLines(tx, [supplier.visible.purchase_order_line, other.visible.purchase_order_line]),
    );
    expect([...locked.keys()]).toEqual([supplier.visible.purchase_order_line]);
    await expectPostgres(INSUFFICIENT_PRIVILEGE, () =>
      asSession(supplier.userId, (tx) =>
        tx
          .update(purchaseOrderLine)
          .set({ updatedBy: homeTenant().users.corporate.id })
          .where(eq(purchaseOrderLine.id, supplier.visible.purchase_order_line)),
      ),
    );
  });

  it('SUP-U01 TC3d a supplier user changes and deletes its own expected receipt rows only', async () => {
    const supplier = await seedSupplier();
    const other = await seedSupplier();
    const actor = homeTenant().users.corporate.id;
    const changed = await asSession(supplier.userId, async (tx) => ({
      ownReceiptUpdated: (
        await tx
          .update(expectedReceipt)
          .set({ updatedBy: actor })
          .where(eq(expectedReceipt.id, supplier.visible.expected_receipt))
          .returning({ id: expectedReceipt.id })
      ).length,
      otherReceiptUpdated: (
        await tx
          .update(expectedReceipt)
          .set({ updatedBy: actor })
          .where(eq(expectedReceipt.id, other.visible.expected_receipt))
          .returning({ id: expectedReceipt.id })
      ).length,
      otherPassDeleted: (
        await tx
          .delete(gatePass)
          .where(eq(gatePass.id, other.visible.gate_pass))
          .returning({ id: gatePass.id })
      ).length,
      ownPassDeleted: (
        await tx
          .delete(gatePass)
          .where(eq(gatePass.id, supplier.visible.gate_pass))
          .returning({ id: gatePass.id })
      ).length,
    }));
    expect(changed).toEqual({
      ownReceiptUpdated: 1,
      otherReceiptUpdated: 0,
      otherPassDeleted: 0,
      ownPassDeleted: 1,
    });
  });

  it('SUP-U01 TC4 staff and a user id with no access row read every row', async () => {
    await seedSupplier();
    await seedSupplier();
    const everyTable = { ...readableTables, ...closedTables };
    for (const [name, table] of Object.entries(everyTable)) {
      const asStaffIds = await asStaff((tx) => idsIn(tx, table));
      const unknownIds = await asSession(uuidv7(), (tx) => idsIn(tx, table));
      expect({ name, count: asStaffIds.length }).toEqual({ name, count: 2 });
      expect({ name, unknownIds: unknownIds.sort() }).toEqual({
        name,
        unknownIds: asStaffIds.sort(),
      });
    }
  });

  it('SUP-U01 TC5 the session supplier is read once per statement as an InitPlan', async () => {
    const supplier = await seedSupplier();
    const plan = await asSession(supplier.userId, (tx) => explainSelect(tx, 'expected_receipt'));
    expect(plan).toContain('InitPlan');
  });
});
