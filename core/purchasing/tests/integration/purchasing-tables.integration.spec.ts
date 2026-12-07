import { eq } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  asUser,
  defineAppendOnlyTenantIsolation,
  defineTenantIsolation,
  expectPostgres,
  useTestDatabase,
  type AppendOnlyTenantIsolationSubject,
  type SeededTenant,
  type TenantIsolationSubject,
} from '@loomtiq/testing';
import {
  expectedReceipt,
  expectedReceiptLine,
  goodsReceipt,
  goodsReceiptDiscrepancy,
  goodsReceiptLine,
  goodsReceiptUnloadingEvent,
  goodsReceiptWaitingCharge,
  purchaseOrder,
  purchaseOrderLine,
  supplierWaitingTerms,
} from '../../infra/schema';
import {
  insertDiscrepancy,
  insertDocumentChain,
  insertGoodsReceipt,
  insertGoodsReceiptLine,
  insertOrder,
  insertOrderLine,
  insertUnloadingEvent,
  insertWaitingCharge,
  insertWaitingTerms,
  writerAt,
  type DocumentChain,
} from './purchasing-fixtures';

const database = useTestDatabase();

function homeTenant(): SeededTenant {
  const tenant = database.fixture.tenants[0];
  if (!tenant) {
    throw new Error('the fixture needs a tenant');
  }
  return tenant;
}

function inTenant<T>(tenant: SeededTenant, run: (tx: AppDatabase) => Promise<T>): Promise<T> {
  return asUser(database, tenant.users.corporate, run);
}

type IdentifiedTable = PgTable & { id: PgColumn; updatedBy: PgColumn };

function isolationSubject(
  table: IdentifiedTable,
  name: string,
  pickId: (chain: DocumentChain) => string,
): TenantIsolationSubject {
  return {
    name: `purchasing.${name}`,
    schema: 'purchasing',
    table: name,
    ownership: 'branch',
    insertOwn: async (tx, tenant) => pickId(await insertDocumentChain(tx, writerAt(tenant, 0))),
    readById: async (tx, id) => (await tx.select().from(table).where(eq(table.id, id)))[0] ?? null,
    updateById: async (tx, id) =>
      (
        await tx
          .update(table)
          .set({ updatedBy: homeTenant().users.corporate.id })
          .where(eq(table.id, id))
          .returning({ id: table.id })
      ).length,
    insertForeign: async (tx, _actor, victim) => {
      await insertDocumentChain(tx, writerAt(victim, 0));
    },
  };
}

defineTenantIsolation(isolationSubject(purchaseOrder, 'purchase_order', (chain) => chain.orderId));
defineTenantIsolation(
  isolationSubject(purchaseOrderLine, 'purchase_order_line', (chain) => chain.orderLineId),
);
defineTenantIsolation(
  isolationSubject(expectedReceipt, 'expected_receipt', (chain) => chain.expectedReceiptId),
);
defineTenantIsolation(
  isolationSubject(expectedReceiptLine, 'expected_receipt_line', (chain) => chain.expectedLineId),
);
defineTenantIsolation(isolationSubject(goodsReceipt, 'goods_receipt', (chain) => chain.receiptId));
defineTenantIsolation(
  isolationSubject(goodsReceiptLine, 'goods_receipt_line', (chain) => chain.receiptLineId),
);
defineTenantIsolation(
  isolationSubject(
    goodsReceiptDiscrepancy,
    'goods_receipt_discrepancy',
    (chain) => chain.discrepancyId,
  ),
);

defineTenantIsolation({
  name: 'purchasing.supplier_waiting_terms',
  schema: 'purchasing',
  table: 'supplier_waiting_terms',
  ownership: 'branch',
  insertOwn: (tx, tenant) => insertWaitingTerms(tx, writerAt(tenant, 0)),
  readById: async (tx, id) =>
    (await tx.select().from(supplierWaitingTerms).where(eq(supplierWaitingTerms.id, id)))[0] ??
    null,
  updateById: async (tx, id) =>
    (
      await tx
        .update(supplierWaitingTerms)
        .set({ updatedBy: homeTenant().users.corporate.id })
        .where(eq(supplierWaitingTerms.id, id))
        .returning({ id: supplierWaitingTerms.id })
    ).length,
  insertForeign: async (tx, _actor, victim) => {
    await insertWaitingTerms(tx, writerAt(victim, 0));
  },
});

async function insertOwnEvent(tx: AppDatabase, tenant: SeededTenant): Promise<string> {
  const writer = writerAt(tenant, 0);
  const chain = await insertDocumentChain(tx, writer);
  return insertUnloadingEvent(tx, writer, { goodsReceiptId: chain.receiptId });
}

const unloadingEventSubject: AppendOnlyTenantIsolationSubject = {
  name: 'purchasing.goods_receipt_unloading_event',
  schema: 'purchasing',
  table: 'goods_receipt_unloading_event',
  ownership: 'branch',
  insertOwn: insertOwnEvent,
  readById: async (tx, id) =>
    (
      await tx
        .select()
        .from(goodsReceiptUnloadingEvent)
        .where(eq(goodsReceiptUnloadingEvent.id, id))
    )[0] ?? null,
  attemptUpdateById: async (tx, id) =>
    tx
      .update(goodsReceiptUnloadingEvent)
      .set({ byName: 'Someone Else' })
      .where(eq(goodsReceiptUnloadingEvent.id, id)),
  insertForeign: async (tx, _actor, victim) => {
    await insertOwnEvent(tx, victim);
  },
};

defineAppendOnlyTenantIsolation(unloadingEventSubject);

async function insertOwnCharge(tx: AppDatabase, tenant: SeededTenant): Promise<string> {
  const writer = writerAt(tenant, 0);
  const chain = await insertDocumentChain(tx, writer);
  return insertWaitingCharge(tx, writer, { goodsReceiptId: chain.receiptId });
}

const waitingChargeSubject: AppendOnlyTenantIsolationSubject = {
  name: 'purchasing.goods_receipt_waiting_charge',
  schema: 'purchasing',
  table: 'goods_receipt_waiting_charge',
  ownership: 'branch',
  insertOwn: insertOwnCharge,
  readById: async (tx, id) =>
    (
      await tx.select().from(goodsReceiptWaitingCharge).where(eq(goodsReceiptWaitingCharge.id, id))
    )[0] ?? null,
  attemptUpdateById: async (tx, id) =>
    tx
      .update(goodsReceiptWaitingCharge)
      .set({ chargeableMinutes: 0 })
      .where(eq(goodsReceiptWaitingCharge.id, id)),
  insertForeign: async (tx, _actor, victim) => {
    await insertOwnCharge(tx, victim);
  },
};

defineAppendOnlyTenantIsolation(waitingChargeSubject);

describe('purchasing tables', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('PUR-T02 TC5 stores exact quantities and units on two lines', async () => {
    const tenant = homeTenant();
    const writer = writerAt(tenant, 0);
    const orderId = await inTenant(tenant, async (tx) => {
      const id = await insertOrder(tx, writer);
      await insertOrderLine(tx, writer, { purchaseOrderId: id, lineNumber: 1 });
      await insertOrderLine(tx, writer, {
        purchaseOrderId: id,
        lineNumber: 2,
        orderedValue: '0.2',
        orderedUnit: 'KG',
      });
      return id;
    });
    const lines = await inTenant(tenant, (tx) =>
      tx.select().from(purchaseOrderLine).where(eq(purchaseOrderLine.purchaseOrderId, orderId)),
    );
    const stored = lines
      .map((line) => [line.lineNumber, line.orderedValue, line.orderedUnit])
      .sort();
    expect(stored).toEqual([
      [1, '0.100000', 'EA'],
      [2, '0.200000', 'KG'],
    ]);
  });

  it('PUR-T02 TC5 refuses a repeated line number, a bad status, a zero quantity and a blank unit', async () => {
    const tenant = homeTenant();
    const writer = writerAt(tenant, 0);
    const orderId = await inTenant(tenant, async (tx) => {
      const id = await insertOrder(tx, writer);
      await insertOrderLine(tx, writer, { purchaseOrderId: id });
      return id;
    });
    const addLine = (overrides: Partial<typeof purchaseOrderLine.$inferInsert>) =>
      inTenant(tenant, (tx) =>
        insertOrderLine(tx, writer, { purchaseOrderId: orderId, lineNumber: 2, ...overrides }),
      );
    await expectPostgres('23505', () => addLine({ lineNumber: 1 }));
    await expectPostgres('23514', () => addLine({ status: 'done' }));
    await expectPostgres('23514', () => addLine({ orderedValue: '0' }));
    await expectPostgres('23514', () => addLine({ orderedUnit: ' ' }));
    await expectPostgres('23514', () =>
      inTenant(tenant, (tx) => insertOrder(tx, writer, { status: 'done' })),
    );
  });

  it('PUR-T02 TC5 keeps an order number unique within a tenant only', async () => {
    const tenant = homeTenant();
    const other = database.fixture.tenants[1];
    if (!other) {
      throw new Error('the fixture needs a second tenant');
    }
    await inTenant(tenant, (tx) => insertOrder(tx, writerAt(tenant, 0), { number: 'PO-1' }));
    await expectPostgres('23505', () =>
      inTenant(tenant, (tx) => insertOrder(tx, writerAt(tenant, 1), { number: 'PO-1' })),
    );
    await inTenant(other, (tx) => insertOrder(tx, writerAt(other, 0), { number: 'PO-1' }));
  });

  it('PUR-T02 TC6 refuses a line that names an order of another branch', async () => {
    const tenant = homeTenant();
    const orderId = await inTenant(tenant, (tx) => insertOrder(tx, writerAt(tenant, 0)));
    await expectPostgres('23503', () =>
      inTenant(tenant, (tx) =>
        insertOrderLine(tx, writerAt(tenant, 1), { purchaseOrderId: orderId }),
      ),
    );
  });

  it('PUR-T02 TC6 refuses deleting an order that has lines', async () => {
    const tenant = homeTenant();
    const writer = writerAt(tenant, 0);
    const orderId = await inTenant(tenant, async (tx) => {
      const id = await insertOrder(tx, writer);
      await insertOrderLine(tx, writer, { purchaseOrderId: id });
      return id;
    });
    await expectPostgres('23001', () =>
      inTenant(tenant, (tx) => tx.delete(purchaseOrder).where(eq(purchaseOrder.id, orderId))),
    );
  });

  it('PUR-T02 TC7 refuses a discrepancy kind outside the contract list', async () => {
    const tenant = homeTenant();
    const writer = writerAt(tenant, 0);
    const lineId = await inTenant(tenant, async (tx) => {
      const orderId = await insertOrder(tx, writer);
      const orderLineId = await insertOrderLine(tx, writer, { purchaseOrderId: orderId });
      const receiptId = await insertGoodsReceipt(tx, writer);
      return insertGoodsReceiptLine(tx, writer, {
        goodsReceiptId: receiptId,
        purchaseOrderLineId: orderLineId,
      });
    });
    await expectPostgres('23514', () =>
      inTenant(tenant, (tx) =>
        insertDiscrepancy(tx, writer, { goodsReceiptLineId: lineId, kind: 'lost' }),
      ),
    );
    await inTenant(tenant, (tx) => insertDiscrepancy(tx, writer, { goodsReceiptLineId: lineId }));
  });

  it('PUR-T02 TC7 allows a draft receipt and a confirmed one without a number', async () => {
    const tenant = homeTenant();
    const writer = writerAt(tenant, 0);
    await inTenant(tenant, async (tx) => {
      await insertGoodsReceipt(tx, writer, { status: 'draft', number: null });
      await insertGoodsReceipt(tx, writer, { status: 'confirmed', number: null });
    });
    await expectPostgres('23514', () =>
      inTenant(tenant, (tx) => insertGoodsReceipt(tx, writer, { status: 'posted' })),
    );
  });

  it('#65 TC6 refuses to delete an unloading event', async () => {
    const tenant = homeTenant();
    const eventId = await inTenant(tenant, (tx) => insertOwnEvent(tx, tenant));
    await expectPostgres('42501', () =>
      inTenant(tenant, (tx) =>
        tx.delete(goodsReceiptUnloadingEvent).where(eq(goodsReceiptUnloadingEvent.id, eventId)),
      ),
    );
  });

  it('#65 TC2 refuses a reason on any action but a pause, and a pause without one', async () => {
    const tenant = homeTenant();
    const writer = writerAt(tenant, 0);
    const goodsReceiptId = await inTenant(tenant, (tx) => insertGoodsReceipt(tx, writer));
    const add = (overrides: Partial<typeof goodsReceiptUnloadingEvent.$inferInsert>) =>
      inTenant(tenant, (tx) => insertUnloadingEvent(tx, writer, { goodsReceiptId, ...overrides }));
    await expectPostgres('23514', () => add({ action: 'start', reason: 'tea' }));
    await expectPostgres('23514', () => add({ action: 'pause', reason: null }));
    await add({ action: 'pause', reason: 'tea' });
  });

  it('#120 TC11 refuses to delete a waiting charge', async () => {
    const tenant = homeTenant();
    const chargeId = await inTenant(tenant, (tx) => insertOwnCharge(tx, tenant));
    await expectPostgres('42501', () =>
      inTenant(tenant, (tx) =>
        tx.delete(goodsReceiptWaitingCharge).where(eq(goodsReceiptWaitingCharge.id, chargeId)),
      ),
    );
  });

  it('#120 TC12 keeps one charge per visit and refuses a negative amount or two currencies', async () => {
    const tenant = homeTenant();
    const writer = writerAt(tenant, 0);
    const gateVisitId = uuidv7();
    const goodsReceiptId = await inTenant(tenant, async (tx) => {
      return (await insertDocumentChain(tx, writer)).receiptId;
    });
    const add = (overrides: Partial<typeof goodsReceiptWaitingCharge.$inferInsert>) =>
      inTenant(tenant, (tx) => insertWaitingCharge(tx, writer, { goodsReceiptId, ...overrides }));
    await add({ gateVisitId });
    await expectPostgres('23505', () => add({ gateVisitId }));
    await expectPostgres('23514', () => add({ amountAmount: '-1.00' }));
    await expectPostgres('23514', () => add({ chargeableMinutes: -1 }));
    await expectPostgres('23514', () => add({ amountCurrency: 'USD' }));
  });

  it('#118 TC10 keeps one row of terms per supplier and branch, and refuses a bad currency or minutes', async () => {
    const tenant = homeTenant();
    const supplierId = uuidv7();
    const add = (
      branchIndex: 0 | 1,
      overrides: Partial<typeof supplierWaitingTerms.$inferInsert>,
    ) =>
      inTenant(tenant, (tx) =>
        insertWaitingTerms(tx, writerAt(tenant, branchIndex), { supplierId, ...overrides }),
      );
    await add(0, {});
    await add(1, {});
    await expectPostgres('23505', () => add(0, {}));
    await expectPostgres('23514', () => add(1, { supplierId: uuidv7(), freeMinutes: 1441 }));
    await expectPostgres('23514', () => add(1, { supplierId: uuidv7(), freeMinutes: -1 }));
    await expectPostgres('23514', () => add(1, { supplierId: uuidv7(), rateCurrency: 'bdt' }));
    await expectPostgres('23514', () => add(1, { supplierId: uuidv7(), rateAmount: '-1.00' }));
  });
});
