import { eq } from 'drizzle-orm';
import { inventoryCommandErrors, purchaseOrderPageSchema } from '@loomtiq/contracts';
import { asUser } from '@loomtiq/testing';
import { readPurchaseOrders } from '../../application/read-purchase-orders';
import type { PurchasingReadCaller } from '../../application/read-support';
import { purchaseOrderLine } from '../../infra/schema';
import { database, Directory, home, readerFor } from './command-fixture';
import {
  insertGoodsReceipt,
  insertGoodsReceiptLine,
  insertOrder,
  insertOrderLine,
  writerAt,
} from './purchasing-fixtures';
import { selectsRunBy } from './select-count';

const directory = new Directory();
const supplierId = directory.add('SUP-LIST');
const otherSupplierId = directory.add('SUP-OTHER');
const itemId = directory.add('ITEM-1');
let nextNumber = 0;

function listAs(query: object, caller: PurchasingReadCaller = readerFor(home().user, directory)) {
  return readPurchaseOrders(caller, query);
}

async function idsOf(query: object, caller?: PurchasingReadCaller) {
  return (await listAs(query, caller)).rows.map((row) => row.id);
}

/** Inserts a listed purchase order (and one line) at the home branch, or branch 1 when asked. */
async function placeListedOrder(fields: {
  number?: string | null;
  status?: string;
  supplierId?: string;
  otherBranch?: boolean;
  sourceSystemKey?: string;
  sourceExternalId?: string | null;
  orderedValue?: string;
}): Promise<string> {
  const writer = fields.otherBranch
    ? writerAt(home().tenant, 1)
    : { tenant: home().tenant, branchId: home().branch.id };
  return asUser(database, home().user, async (tx) => {
    nextNumber += 1;
    const orderId = await insertOrder(tx, writer, {
      supplierId: fields.supplierId ?? supplierId,
      number: fields.number === null ? null : (fields.number ?? `PO-L${nextNumber}`),
      status: fields.status ?? 'confirmed',
      ...(fields.sourceSystemKey ? { sourceSystemKey: fields.sourceSystemKey } : {}),
      ...(fields.sourceExternalId !== undefined
        ? { sourceExternalId: fields.sourceExternalId }
        : {}),
    });
    await insertOrderLine(tx, writer, {
      purchaseOrderId: orderId,
      itemId,
      orderedValue: fields.orderedValue ?? '10',
      orderedUnit: 'EA',
    });
    return orderId;
  });
}

async function acceptOnOrder(
  orderId: string,
  accepted: string,
  status: 'confirmed' | 'draft',
): Promise<void> {
  const writer = { tenant: home().tenant, branchId: home().branch.id };
  await asUser(database, home().user, async (tx) => {
    const [line] = await tx
      .select({ id: purchaseOrderLine.id })
      .from(purchaseOrderLine)
      .where(eq(purchaseOrderLine.purchaseOrderId, orderId));
    if (!line) {
      throw new Error(`order ${orderId} has no line`);
    }
    const goodsReceiptId = await insertGoodsReceipt(tx, writer, { status, supplierId });
    await insertGoodsReceiptLine(tx, writer, {
      goodsReceiptId,
      purchaseOrderLineId: line.id,
      acceptedValue: accepted,
      unit: 'EA',
    });
  });
}

describe('purchase order list', () => {
  beforeEach(async () => {
    await database.reset();
    nextNumber = 0;
  });

  it('#290 TC1 filters by order number, external number, supplier and status, and pages by cursor', async () => {
    const byNumber = await placeListedOrder({ number: 'PO-SEARCH-1' });
    const byExternal = await placeListedOrder({
      number: 'PO-OTHER',
      sourceSystemKey: 'import',
      sourceExternalId: 'EXT-7788',
    });
    const draft = await placeListedOrder({ number: 'PO-DRAFT', status: 'draft' });
    const otherSupplier = await placeListedOrder({
      number: 'PO-SUP-OTHER',
      supplierId: otherSupplierId,
    });
    await placeListedOrder({ number: 'PO-SKIP' });

    expect(await idsOf({ search: 'po-search-1' })).toEqual([byNumber]);
    expect(await idsOf({ search: 'ext-7788' })).toEqual([byExternal]);
    expect(await idsOf({ status: 'draft' })).toEqual([draft]);
    expect(await idsOf({ supplierId })).toEqual(
      expect.arrayContaining([byNumber, byExternal, draft]),
    );
    expect(await idsOf({ supplierId })).not.toContain(otherSupplier);

    const walked: string[] = [];
    let pageToken: string | undefined;
    do {
      const page = await listAs({ pageSize: 2, ...(pageToken ? { pageToken } : {}) });
      walked.push(...page.rows.map((row) => row.id));
      pageToken = page.nextPageToken ?? undefined;
    } while (pageToken);
    expect(walked).toEqual([...walked].sort());
    expect(walked).toHaveLength(5);

    const one = await selectsRunBy((db) =>
      listAs({ pageSize: 1 }, { ...readerFor(home().user, directory), db }),
    );
    expect(one).toBeGreaterThan(0);
    expect(
      await selectsRunBy((db) =>
        listAs({ pageSize: 3 }, { ...readerFor(home().user, directory), db }),
      ),
    ).toBe(one);
  });

  it('#290 TC2 puts receipt progress and source on each row', async () => {
    const none = await placeListedOrder({ number: 'PO-NONE' });
    const partly = await placeListedOrder({ number: 'PO-PART' });
    const full = await placeListedOrder({
      number: 'PO-FULL',
      sourceSystemKey: 'import',
      sourceExternalId: 'EXT-FULL',
    });
    await acceptOnOrder(partly, '4', 'confirmed');
    await acceptOnOrder(full, '10', 'confirmed');
    await acceptOnOrder(none, '3', 'draft');

    const byId = new Map((await listAs({})).rows.map((row) => [row.id, row]));
    expect(byId.get(none)).toMatchObject({
      receiptProgress: 'not_received',
      source: null,
      lineCount: 1,
    });
    expect(byId.get(partly)).toMatchObject({ receiptProgress: 'partly_received', source: null });
    expect(byId.get(full)).toMatchObject({
      receiptProgress: 'fully_received',
      source: { systemKey: 'import', externalId: 'EXT-FULL' },
    });
    expect(purchaseOrderPageSchema.safeParse(await listAs({})).success).toBe(true);
  });

  it('#290 TC3 shows a branch user only that branch and another tenant nothing', async () => {
    const homeOrder = await placeListedOrder({ number: 'PO-HOME' });
    const branchUser = home().tenant.users.branch[1];
    const otherTenant = database.fixture.tenants[1]?.users.corporate;
    if (!branchUser || !otherTenant) {
      throw new Error('the fixture needs a branch user and a second tenant');
    }
    await placeListedOrder({ number: 'PO-ELSE', otherBranch: true });

    expect(await idsOf({})).toContain(homeOrder);
    expect(await idsOf({}, readerFor(branchUser, directory))).not.toContain(homeOrder);
    expect(await idsOf({}, readerFor(otherTenant, directory))).toEqual([]);
  });

  it('#290 TC4 refuses the receiptProgress filter as not supported yet', async () => {
    await placeListedOrder({ number: 'PO-FILTER' });
    await expect(listAs({ receiptProgress: 'not_received' })).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [
        { field: 'receiptProgress', message: inventoryCommandErrors.notSupportedYet.message },
      ],
    });
  });
});
