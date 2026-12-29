import { AuthErrorCode, PermissionCatalogue } from '@loomtiq/auth';
import { InMemoryObjectStorage } from '@loomtiq/files';
import { openOrderLinePageSchema, openOrderSuppliersSchema } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { asUser, type SeededUser } from '@loomtiq/testing';
import { PurchasingController } from '../../api/purchasing.controller';
import type { PurchasingRequest } from '../../api/request';
import { httpWriteFailure } from '../../api/write-error.filter';
import {
  readOpenOrderLines,
  readOpenOrderSuppliers,
} from '../../application/read-open-order-lines';
import { PurchasingRefusal } from '../../application/errors';
import type { PurchasingReadCaller } from '../../application/read-support';
import { permissions } from '../../index';
import { ALL_KEYS, database, Directory, home, optionsFor, readerFor } from './command-fixture';
import {
  insertExpectedLine,
  insertExpectedReceipt,
  insertGoodsReceipt,
  insertGoodsReceiptLine,
  insertLineProgress,
  insertOrder,
  insertOrderLine,
  type Writer,
} from './purchasing-fixtures';
import { selectsRunBy } from './select-count';

const directory = new Directory();
let orderCount = 0;
const supplierId = directory.add('SUP-B');
const itemId = directory.add('ITEM-1');

function homeWriter(): Writer {
  return { tenant: home().tenant, branchId: home().branch.id };
}

function inHome<T>(run: (tx: AppDatabase) => Promise<T>): Promise<T> {
  return asUser(database, home().user, run);
}

/** A confirmed order of the test supplier at the home branch with one open line; overrides shape the order or the line. */
async function openLine(
  line: { orderedValue?: string; orderedUnit?: string; status?: string; lineNumber?: number } = {},
  order: { supplierId?: string; status?: string; branchId?: string } = {},
) {
  return inHome(async (tx) => {
    const writer = { ...homeWriter(), ...(order.branchId ? { branchId: order.branchId } : {}) };
    const orderId = await insertOrder(tx, writer, {
      supplierId,
      number: `PO-${(orderCount += 1)}`,
      ...(order.supplierId ? { supplierId: order.supplierId } : {}),
      ...(order.status ? { status: order.status } : {}),
    });
    return insertOrderLine(tx, writer, {
      purchaseOrderId: orderId,
      itemId,
      orderedValue: '10',
      orderedUnit: 'MTR',
      ...line,
    });
  });
}

async function receive(lineId: string, accepted: string, status: 'confirmed' | 'draft') {
  await inHome(async (tx) => {
    const goodsReceiptId = await insertGoodsReceipt(tx, homeWriter(), { status, supplierId });
    await insertGoodsReceiptLine(tx, homeWriter(), {
      goodsReceiptId,
      purchaseOrderLineId: lineId,
      acceptedValue: accepted,
      unit: 'MTR',
    });
  });
}

/** An expected receipt of 1 on the line, with a confirmed goods receipt naming it when asked. */
async function declare(lineId: string, status: string, confirmed = false) {
  await inHome(async (tx) => {
    const expectedReceiptId = await insertExpectedReceipt(tx, homeWriter(), { status });
    await insertExpectedLine(tx, homeWriter(), { expectedReceiptId, purchaseOrderLineId: lineId });
    if (confirmed) {
      await insertGoodsReceipt(tx, homeWriter(), { status: 'confirmed', expectedReceiptId });
    }
  });
}

const linesOf = (query: object, caller?: PurchasingReadCaller) =>
  readOpenOrderLines(caller ?? readerFor(home().user, directory), { supplierId, ...query });

describe('open order lines', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('PUR-T08c TC1 gives ordered less confirmed accepted as open, with each unit decimals', async () => {
    const meters = await openLine();
    const pieces = await openLine({ orderedValue: '4', orderedUnit: 'H87', lineNumber: 2 });
    await receive(meters, '2.5', 'confirmed');
    await receive(meters, '3', 'draft');

    const page = await linesOf({});

    const byLine = new Map(page.rows.map((row) => [row.purchaseOrderLineId, row]));
    expect(byLine.get(meters)).toMatchObject({
      openQuantity: { value: '7.5', unit: 'MTR' },
      unitDecimals: 6,
      item: { id: itemId },
    });
    expect(byLine.get(meters)?.purchaseOrder.number).toMatch(/^PO-\d+$/);
    expect(byLine.get(pieces)).toMatchObject({
      openQuantity: { value: '4', unit: 'H87' },
      unitDecimals: 0,
    });
  });

  it('PUR-T08c TC2 leaves out received, closed and cancelled lines, draft orders, other suppliers and other branches', async () => {
    const wanted = await openLine();
    const fullyReceived = await openLine({ lineNumber: 2 });
    await receive(fullyReceived, '10', 'confirmed');
    await openLine({ status: 'closed', lineNumber: 3 });
    await openLine({ status: 'cancelled', lineNumber: 4 });
    await openLine({}, { status: 'draft' });
    await openLine({}, { supplierId: directory.add('SUP-OTHER') });
    const elsewhere = home().tenant.branches.find((branch) => branch.id !== home().branch.id);
    if (!elsewhere) {
      throw new Error('the fixture needs a second branch');
    }
    await openLine({}, { branchId: elsewhere.id });

    const page = await linesOf({});

    expect(page.rows.map((row) => row.purchaseOrderLineId)).toEqual([wanted]);
  });

  it('PUR-T08c TC3 walks every line once with a page of one, in as many selects for one line as for three', async () => {
    const created = [
      await openLine(),
      await openLine({ lineNumber: 2 }),
      await openLine({ lineNumber: 3 }),
    ];
    const walked: string[] = [];
    let pageToken: string | undefined;
    do {
      const page = await linesOf({ pageSize: 1, ...(pageToken ? { pageToken } : {}) });
      walked.push(...page.rows.map((row) => row.purchaseOrderLineId));
      pageToken = page.nextPageToken ?? undefined;
    } while (pageToken);

    expect(walked).toEqual([...created].sort());
    const selectsForOne = await selectsOfRead({ pageSize: 1 });
    expect(selectsForOne).toBeGreaterThan(0);
    expect(await selectsOfRead({ pageSize: 3 })).toBe(selectsForOne);
  });

  it('PUR-T08c TC4 refuses the whole read with unit_unknown naming the unit and the line', async () => {
    await openLine();
    const strange = await openLine({ orderedUnit: 'ZZZ', lineNumber: 2 });

    const refused = await linesOf({}).catch((error: unknown) => error);

    expect(refused).toBeInstanceOf(PurchasingRefusal);
    if (!(refused instanceof PurchasingRefusal)) {
      return;
    }
    expect(httpWriteFailure(refused).status).toBe(422);
    expect(refused.refusalCode).toBe('unit_unknown');
    expect(refused.fields).toEqual([
      {
        field: `purchaseOrderLines.${strange}`,
        message: expect.stringContaining('ZZZ on line 2'),
      },
    ]);
  });

  it('PUR-T08c TC5 lists each active supplier with open lines once, by name', async () => {
    const aaa = directory.add('SUP-A');
    const inactive = directory.add('SUP-DEAD', false);
    const noLines = directory.add('SUP-IDLE');
    await openLine();
    await openLine({ lineNumber: 2 });
    await openLine({}, { supplierId: aaa });
    await openLine({}, { supplierId: inactive });
    const received = await openLine({}, { supplierId: noLines });
    await receive(received, '10', 'confirmed');

    const suppliers = await readOpenOrderSuppliers(readerFor(home().user, directory));

    expect(suppliers.rows.map((row) => row.name)).toEqual(['SUP-A', 'SUP-B']);
  });

  it('PUR-T08c TC6 refuses both reads without an active branch and shows another tenant nothing', async () => {
    await openLine();
    const noBranch = { ...readerFor(home().user, directory), activeBranchId: null };
    const otherTenant = database.fixture.tenants[1]?.users.corporate;
    if (!otherTenant) {
      throw new Error('the fixture needs a second tenant');
    }

    await expect(readOpenOrderSuppliers(noBranch)).rejects.toMatchObject({
      code: AuthErrorCode.outsideScope,
    });
    await expect(linesOf({}, noBranch)).rejects.toMatchObject({ code: AuthErrorCode.outsideScope });
    expect((await linesOf({}, readerFor(otherTenant, directory))).rows).toEqual([]);
    expect((await readOpenOrderSuppliers(readerFor(otherTenant, directory))).rows).toEqual([]);
  });

  it('PUR-T08c TC7 answers through the routes in the contract shape and refuses a bad supplier id as a field error', async () => {
    await openLine();
    const catalogue = new PermissionCatalogue();
    catalogue.register(permissions);
    const controller = new PurchasingController({
      db: database.app,
      catalogue,
      resolver: database.resolver,
      ports: optionsFor(home(), directory).ports,
      storage: new InMemoryObjectStorage(),
    });
    const request = requestOf(home().user);

    const lines = await controller.openOrderLines(request, { supplierId });
    const suppliers = await controller.openOrderSuppliers(request);

    expect(openOrderLinePageSchema.safeParse(lines.data).success).toBe(true);
    expect(openOrderSuppliersSchema.safeParse(suppliers.data).success).toBe(true);
    await expect(
      controller.openOrderLines(request, { supplierId: 'not-an-id' }),
    ).rejects.toMatchObject({ code: 'WRITE-001', fields: [{ field: 'supplierId' }] });
  });

  it('PUR-T08c Q23 shows what live expected receipts already declare, not voided or received ones', async () => {
    const lineId = await openLine();
    await declare(lineId, 'submitted');
    await declare(lineId, 'draft');
    await declare(lineId, 'voided');
    await declare(lineId, 'submitted', true);

    const [row] = (await linesOf({})).rows;

    expect(row?.declaredOnOtherExpectedReceipts).toEqual({ value: '2', unit: 'MTR' });
    expect(row?.openQuantity).toEqual({ value: '10', unit: 'MTR' });
  });

  it('#2093 TC6 shows the rest of a delivery received in part, in as many selects as before', async () => {
    const lineId = await openLine();
    const selectsBefore = await selectsOfRead({});
    await inHome(async (tx) => {
      const expectedReceiptId = await insertExpectedReceipt(tx, homeWriter());
      const expectedReceiptLineId = await insertExpectedLine(tx, homeWriter(), {
        expectedReceiptId,
        purchaseOrderLineId: lineId,
        quantityValue: '86',
      });
      await insertGoodsReceipt(tx, homeWriter(), { status: 'confirmed', expectedReceiptId });
      await insertLineProgress(tx, homeWriter(), { expectedReceiptId, expectedReceiptLineId });
    });

    const [row] = (await linesOf({})).rows;

    expect(row?.declaredOnOtherExpectedReceipts).toEqual({ value: '4', unit: 'MTR' });
    expect(await selectsOfRead({})).toBe(selectsBefore);
  });
});

function requestOf(user: SeededUser): PurchasingRequest {
  return {
    accessPrincipal: {
      loginId: user.email,
      permissions: new Set(ALL_KEYS),
      auth: { tenantId: user.tenantId, userId: user.id, assignment: user.assignment },
      activeBranchId: home().branch.id,
    },
  };
}

/** How many selects the lines read runs in its transaction. */
async function selectsOfRead(query: object): Promise<number> {
  return selectsRunBy((db) => linesOf(query, { ...readerFor(home().user, directory), db }));
}
