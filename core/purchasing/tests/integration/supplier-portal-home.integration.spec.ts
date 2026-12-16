import { supplierPortalErrors, supplierPortalHomeSchema } from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { asUser, type SeededUser } from '@loomtiq/testing';
import type { PurchasingReadCaller } from '../../application/read-support';
import { readSupplierPortalHome } from '../../application/read-supplier-portal-home';
import { database, Directory, home, readerFor } from './command-fixture';
import { insertSupplierUserRow } from './party-scope.sql-escape';
import {
  insertDeclaredPackage,
  insertExpectedLine,
  insertExpectedReceipt,
  insertGoodsReceipt,
  insertGoodsReceiptLine,
  insertOrder,
  insertOrderLine,
  insertPass,
} from './purchasing-fixtures';
import { selectsRunBy } from './select-count';

const directory = new Directory();
const supplierA = directory.add('SUP-0001');
const supplierB = directory.add('SUP-0002');
const itemA = directory.add('item_a');
const at = () => ({ tenant: home().tenant, branchId: home().branch.id });
let orderCount = 0;
let passCount = 0;

/** A signed-in supplier user for the supplier: an access row carrying it, and a session as that user. */
async function userOfSupplier(supplierId: string): Promise<SeededUser> {
  const { tenant, user } = home();
  const userId = uuidv7();
  await asUser(database, user, (tx) =>
    insertSupplierUserRow(tx, { tenantId: tenant.id, userId, supplierId }),
  );
  // The email mirrors the display name insertSupplierUserRow seeds for the user.
  return { ...user, id: userId, email: 'SUP-0001.asha' };
}

function callerOf(user: SeededUser, partyId: string): PurchasingReadCaller {
  return { ...readerFor(user, directory), partyId };
}

interface LineSpec {
  expectedDate?: string | null;
  /** Accepted by a confirmed goods receipt; 100 ordered, so '100' closes the line. */
  received?: string;
}

/** A confirmed order of the supplier with one line per spec; returns the order id, number and line ids. */
async function placeOrder(
  tx: AppDatabase,
  order: { supplierId: string; orderDate: string; lines: LineSpec[]; status?: string },
) {
  const { supplierId: forSupplier, orderDate, lines } = order;
  const number = `PO-${String((orderCount += 1)).padStart(5, '0')}`;
  const purchaseOrderId = await insertOrder(tx, at(), {
    supplierId: forSupplier,
    number,
    orderDate,
    status: order.status ?? 'confirmed',
  });
  const lineIds: string[] = [];
  for (const [index, spec] of lines.entries()) {
    const purchaseOrderLineId = await insertOrderLine(tx, at(), {
      purchaseOrderId,
      itemId: itemA,
      lineNumber: index + 1,
      orderedValue: '100',
      orderedUnit: 'KGM',
      expectedDate: spec.expectedDate ?? null,
    });
    lineIds.push(purchaseOrderLineId);
    if (spec.received !== undefined) {
      const goodsReceiptId = await insertGoodsReceipt(tx, at(), {
        supplierId: forSupplier,
        status: 'confirmed',
      });
      await insertGoodsReceiptLine(tx, at(), {
        goodsReceiptId,
        purchaseOrderLineId,
        unit: 'KGM',
        acceptedValue: spec.received,
      });
    }
  }
  return { number, lineIds };
}

/** An expected receipt of the supplier against one order line, with packages and, when asked, a gate pass. */
async function ship(
  tx: AppDatabase,
  options: {
    supplierId: string;
    lineId: string;
    status?: string;
    number?: string;
    arrival: string;
    packages?: number;
    pass?: boolean;
  },
) {
  const { supplierId: forSupplier, lineId } = options;
  const expectedReceiptId = await insertExpectedReceipt(tx, at(), {
    supplierId: forSupplier,
    status: options.status ?? 'submitted',
    number: options.number ?? null,
    expectedArrivalDate: options.arrival,
  });
  const expectedReceiptLineId = await insertExpectedLine(tx, at(), {
    expectedReceiptId,
    purchaseOrderLineId: lineId,
  });
  for (let index = 0; index < (options.packages ?? 0); index += 1) {
    await insertDeclaredPackage(tx, at(), { expectedReceiptId, expectedReceiptLineId });
  }
  if (options.pass) {
    const number = `GP-${String((passCount += 1)).padStart(5, '0')}`;
    await insertPass(tx, at(), {
      expectedReceiptId,
      number,
      passCode: `gp-0190a1b2-c3d4-4e5f-8a6b-${String(passCount).padStart(12, '0')}`,
    });
  }
  return expectedReceiptId;
}

/** Supplier A: two open orders, one fully received order and three expected receipts; supplier B has its own. */
async function seedBoth() {
  return asUser(database, home().user, async (tx) => {
    const older = await placeOrder(tx, {
      supplierId: supplierA,
      orderDate: '2026-11-20',
      lines: [{ expectedDate: '2026-12-10' }, { expectedDate: '2026-12-05' }],
    });
    const newer = await placeOrder(tx, {
      supplierId: supplierA,
      orderDate: '2026-12-01',
      lines: [{ received: '100' }, { expectedDate: null }],
    });
    await placeOrder(tx, {
      supplierId: supplierA,
      orderDate: '2026-12-02',
      lines: [{ received: '100' }],
    });
    const other = await placeOrder(tx, {
      supplierId: supplierB,
      orderDate: '2026-12-03',
      lines: [{ expectedDate: '2026-12-04' }],
    });
    const [olderLine = ''] = older.lineIds;
    const [, newerOpen = ''] = newer.lineIds;
    const [otherLine = ''] = other.lineIds;
    const voided = await ship(tx, {
      supplierId: supplierA,
      lineId: olderLine,
      status: 'voided',
      arrival: '2026-12-20',
    });
    const passed = await ship(tx, {
      supplierId: supplierA,
      lineId: olderLine,
      arrival: '2026-12-08',
      packages: 2,
      pass: true,
    });
    const waiting = await ship(tx, {
      supplierId: supplierA,
      lineId: newerOpen,
      arrival: '2026-12-12',
      packages: 1,
    });
    await ship(tx, {
      supplierId: supplierB,
      lineId: otherLine,
      arrival: '2026-12-15',
      packages: 3,
      pass: true,
    });
    return { older, newer, other, voided, passed, waiting };
  });
}

describe('the supplier portal home read', () => {
  beforeEach(async () => {
    await database.reset();
    orderCount = 0;
    passCount = 0;
  });

  it('SUP-U03 TC1 shows the supplier its two open orders and its two shipments, one with its gate pass', async () => {
    const user = await userOfSupplier(supplierA);
    const seeded = await seedBoth();
    const result = supplierPortalHomeSchema.parse(
      await readSupplierPortalHome(callerOf(user, supplierA)),
    );
    expect(result.supplier).toEqual({ id: supplierA, code: 'SUP-0001', name: 'SUP-0001' });
    expect(result.orders).toEqual([
      expect.objectContaining({
        purchaseOrder: { id: expect.any(String), number: seeded.newer.number },
        orderDate: '2026-12-01',
        lineCount: 2,
        openLineCount: 1,
        nextExpectedDate: null,
      }),
      expect.objectContaining({
        purchaseOrder: { id: expect.any(String), number: seeded.older.number },
        orderDate: '2026-11-20',
        lineCount: 2,
        openLineCount: 2,
        nextExpectedDate: '2026-12-05',
      }),
    ]);
    expect(result.shipments).toEqual([
      expect.objectContaining({
        expectedReceipt: expect.objectContaining({ id: seeded.waiting, status: 'submitted' }),
        expectedArrivalDate: '2026-12-12',
        purchaseOrderNumbers: [seeded.newer.number],
        packageCount: 1,
        gatePass: null,
      }),
      expect.objectContaining({
        expectedReceipt: expect.objectContaining({ id: seeded.passed, status: 'submitted' }),
        expectedArrivalDate: '2026-12-08',
        purchaseOrderNumbers: [seeded.older.number],
        packageCount: 2,
        gatePass: expect.objectContaining({ number: 'GP-00001' }),
      }),
    ]);
  });

  it('SUP-U03 TC2 shows none of supplier B documents to supplier A, at the same branch', async () => {
    const user = await userOfSupplier(supplierA);
    const seeded = await seedBoth();
    const result = await readSupplierPortalHome(callerOf(user, supplierA));
    const orderNumbers = result.orders.map((order) => order.purchaseOrder.number);
    expect(orderNumbers).not.toContain(seeded.other.number);
    const shipmentOrders = result.shipments.flatMap((shipment) => shipment.purchaseOrderNumbers);
    expect(shipmentOrders).not.toContain(seeded.other.number);
    expect(result.shipments.map((shipment) => shipment.expectedReceipt.id)).not.toContain(
      seeded.voided,
    );
  });

  it('SUP-U03 TC3 refuses a staff caller with not_a_supplier_user', async () => {
    await seedBoth();
    await expect(
      readSupplierPortalHome({ ...readerFor(home().user, directory), partyId: null }),
    ).rejects.toMatchObject({ refusalCode: supplierPortalErrors.notASupplierUser.code });
  });

  it('SUP-U03 TC4 runs the same number of statements for one order and shipment and for several', async () => {
    const user = await userOfSupplier(supplierA);
    const countSelects = () =>
      selectsRunBy((db) => readSupplierPortalHome({ ...callerOf(user, supplierA), db }));
    await asUser(database, home().user, async (tx) => {
      const one = await placeOrder(tx, {
        supplierId: supplierA,
        orderDate: '2026-12-01',
        lines: [{ expectedDate: '2026-12-10' }],
      });
      const [lineId = ''] = one.lineIds;
      await ship(tx, {
        supplierId: supplierA,
        lineId,
        arrival: '2026-12-08',
        packages: 1,
      });
    });
    const withOne = await countSelects();
    await seedBoth();
    const withSeveral = await countSelects();
    expect(withOne).toBeGreaterThan(0);
    expect(withSeveral).toBe(withOne);
  });

  it('SUP-U03 TC5 keeps an order with a partly received line open and counts the line as open', async () => {
    const user = await userOfSupplier(supplierA);
    const placed = await asUser(database, home().user, (tx) =>
      placeOrder(tx, {
        supplierId: supplierA,
        orderDate: '2026-12-01',
        lines: [{ received: '40' }],
      }),
    );
    const result = await readSupplierPortalHome(callerOf(user, supplierA));
    expect(result.orders).toEqual([
      expect.objectContaining({
        purchaseOrder: { id: expect.any(String), number: placed.number },
        lineCount: 1,
        openLineCount: 1,
      }),
    ]);
  });

  it('SUP-U03 TC6 lists neither a cancelled order nor a closed order with untouched lines', async () => {
    const user = await userOfSupplier(supplierA);
    await asUser(database, home().user, async (tx) => {
      for (const status of ['cancelled', 'closed']) {
        await placeOrder(tx, {
          supplierId: supplierA,
          orderDate: '2026-12-01',
          lines: [{ expectedDate: '2026-12-10' }],
          status,
        });
      }
    });
    const result = await readSupplierPortalHome(callerOf(user, supplierA));
    expect(result.orders).toEqual([]);
  });

  it('SUP-U03 TC7 lists a draft shipment with no number and a received one, not a voided one', async () => {
    const user = await userOfSupplier(supplierA);
    const shipped = await asUser(database, home().user, async (tx) => {
      const placed = await placeOrder(tx, {
        supplierId: supplierA,
        orderDate: '2026-12-01',
        lines: [{ expectedDate: '2026-12-10' }],
      });
      const [lineId = ''] = placed.lineIds;
      const draft = await ship(tx, {
        supplierId: supplierA,
        lineId,
        status: 'draft',
        arrival: '2026-12-09',
      });
      const received = await ship(tx, {
        supplierId: supplierA,
        lineId,
        status: 'received',
        number: 'ER-00001',
        arrival: '2026-12-08',
      });
      await ship(tx, {
        supplierId: supplierA,
        lineId,
        status: 'voided',
        number: 'ER-00002',
        arrival: '2026-12-07',
      });
      return { draft, received };
    });
    const result = await readSupplierPortalHome(callerOf(user, supplierA));
    expect(result.shipments).toEqual([
      expect.objectContaining({
        expectedReceipt: { id: shipped.draft, number: null, status: 'draft' },
      }),
      expect.objectContaining({
        expectedReceipt: { id: shipped.received, number: 'ER-00001', status: 'received' },
      }),
    ]);
  });
});
