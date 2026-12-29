import { supplierPortalErrors, supplierPortalOrderDetailSchema } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, type SeededUser } from '@loomtiq/testing';
import { WriteErrorCode } from '@loomtiq/write';
import { readSupplierOrder } from '../../application/read-supplier-order';
import { database, Directory, home, readerFor } from './command-fixture';
import {
  insertGoodsReceipt,
  insertGoodsReceiptLine,
  insertOrder,
  insertOrderLine,
} from './purchasing-fixtures';
import { selectsRunBy } from './select-count';
import { userOfSupplier } from './supplier-user';

const directory = new Directory();
const ownSupplier = directory.add('SUP-0001');
const otherSupplier = directory.add('SUP-0002');
const itemId = directory.add('item_a');

interface PlacedLine {
  orderedValue: string;
  /** Accepted by a confirmed goods receipt. */
  received?: string;
  /** Accepted on a goods receipt that is still a draft. */
  receivedOnDraft?: string;
  unitPriceAmount?: string;
  unitPriceCurrency?: string;
}

interface PlacedOrder {
  number?: string;
  supplierId?: string;
  branchId?: string;
  status?: string;
  lines?: readonly PlacedLine[];
}

function placeOrder(placed: PlacedOrder = {}): Promise<string> {
  const { number = 'PO-00001', supplierId = ownSupplier, status = 'confirmed' } = placed;
  const { tenant, user, branch } = home();
  const writer = { tenant, branchId: placed.branchId ?? branch.id };
  return asUser(database, user, async (tx) => {
    const purchaseOrderId = await insertOrder(tx, writer, {
      supplierId,
      status,
      number,
      orderDate: '2026-12-01',
      note: 'Pay late if we can',
    });
    for (const [index, line] of (placed.lines ?? [{ orderedValue: '100' }]).entries()) {
      const purchaseOrderLineId = await insertOrderLine(tx, writer, {
        purchaseOrderId,
        itemId,
        lineNumber: index + 1,
        orderedValue: line.orderedValue,
        orderedUnit: 'KGM',
        expectedDate: '2026-12-10',
        note: 'Second source if late',
        unitPriceAmount: line.unitPriceAmount,
        unitPriceCurrency: line.unitPriceCurrency,
      });
      const receipts = [
        { status: 'confirmed', acceptedValue: line.received },
        { status: 'draft', acceptedValue: line.receivedOnDraft },
      ];
      for (const { status: receiptStatus, acceptedValue } of receipts) {
        if (acceptedValue === undefined) continue;
        const goodsReceiptId = await insertGoodsReceipt(tx, writer, {
          supplierId,
          status: receiptStatus,
        });
        await insertGoodsReceiptLine(tx, writer, {
          goodsReceiptId,
          purchaseOrderLineId,
          unit: 'KGM',
          acceptedValue,
        });
      }
    }
    return purchaseOrderId;
  });
}

function readAsSupplier(user: SeededUser, purchaseOrderId: string) {
  return readSupplierOrder(
    { ...readerFor(user, directory), partyId: ownSupplier },
    purchaseOrderId,
  );
}

const kilograms = (value: string) => ({ value, unit: 'KGM' });

describe('one order on the supplier portal', () => {
  beforeEach(() => database.reset());

  it('#1815 TC1 reads an order of its own', async () => {
    const user = await userOfSupplier(ownSupplier);
    const orderId = await placeOrder({
      lines: [
        { orderedValue: '100', received: '40.5', receivedOnDraft: '10' },
        { orderedValue: '20', received: '25' },
        { orderedValue: '7.25' },
      ],
    });

    const order = supplierPortalOrderDetailSchema.parse(await readAsSupplier(user, orderId));

    expect(order).toMatchObject({
      purchaseOrder: { id: orderId, number: 'PO-00001' },
      branchId: home().branch.id,
      orderDate: '2026-12-01',
    });
    const quantities = order.lines.map(({ orderedQuantity, receivedQuantity, openQuantity }) => [
      orderedQuantity,
      receivedQuantity,
      openQuantity,
    ]);
    expect(quantities).toEqual([
      [kilograms('100'), kilograms('40.5'), kilograms('59.5')],
      [kilograms('20'), kilograms('25'), kilograms('0')],
      [kilograms('7.25'), kilograms('0'), kilograms('7.25')],
    ]);
    expect(order.lines[0]).toMatchObject({
      lineNumber: 1,
      item: { id: itemId, code: 'item_a' },
      expectedDate: '2026-12-10',
      status: 'open',
    });
  });

  it("#1815 TC1 shows the line price and leaves out the buyer's notes", async () => {
    const user = await userOfSupplier(ownSupplier);
    const order = await readAsSupplier(
      user,
      await placeOrder({
        lines: [{ orderedValue: '100', unitPriceAmount: '12.500000', unitPriceCurrency: 'EUR' }],
      }),
    );

    expect(Object.keys(order).sort()).toEqual(['branchId', 'lines', 'orderDate', 'purchaseOrder']);
    expect(order.lines[0]?.unitPrice).toEqual({
      amount: '12.500000',
      currency: 'EUR',
      unit: 'KGM',
    });
    expect(JSON.stringify(order)).not.toMatch(/Pay late|Second source/i);
  });

  it('#1815 TC1 runs as many selects for one line as for three', async () => {
    const user = await userOfSupplier(ownSupplier);
    const line = { orderedValue: '10', received: '1' };
    const selectsFor = async (number: string, lines: PlacedLine[]) => {
      const orderId = await placeOrder({ number, lines });
      const reader = { ...readerFor(user, directory), partyId: ownSupplier };
      return selectsRunBy((db) => readSupplierOrder({ ...reader, db }, orderId));
    };

    const selectsForOne = await selectsFor('PO-00001', [line]);
    expect(selectsForOne).toBeGreaterThan(0);
    expect(await selectsFor('PO-00002', [line, line, line])).toBe(selectsForOne);
  });

  it('#1815 TC2 hides the orders of others', async () => {
    const [branchUser] = home().tenant.users.branch;
    if (branchUser?.assignment.level !== 'branch') {
      throw new Error('the fixture needs a user of one branch');
    }
    const homeBranchId = branchUser.assignment.branchId;
    const elsewhere = home().tenant.branches.find((branch) => branch.id !== homeBranchId);
    if (!elsewhere) {
      throw new Error('the fixture needs a second branch');
    }
    const user = await userOfSupplier(ownSupplier, branchUser);
    const atHome = await placeOrder({ branchId: homeBranchId });
    const ofOtherSupplier = await placeOrder({
      number: 'PO-00002',
      supplierId: otherSupplier,
      branchId: homeBranchId,
    });
    const atOtherBranch = await placeOrder({ number: 'PO-00003', branchId: elsewhere.id });

    await expect(readAsSupplier(user, atHome)).resolves.toMatchObject({ branchId: homeBranchId });
    for (const hidden of [ofOtherSupplier, atOtherBranch]) {
      await expect(readAsSupplier(user, hidden)).rejects.toMatchObject({
        code: WriteErrorCode.notFound,
      });
    }
  });

  it.each([
    ['is unknown', uuidv7()],
    ['is not a UUID', 'PO-00001'],
  ])('#1815 TC2 answers not found for an id that %s', async (_case, orderId) => {
    const user = await userOfSupplier(ownSupplier);

    await expect(readAsSupplier(user, orderId)).rejects.toMatchObject({
      code: WriteErrorCode.notFound,
    });
  });

  it.each(['draft', 'cancelled', 'closed'])(
    '#1815 TC3 hides an order that is not confirmed: %s',
    async (status) => {
      const user = await userOfSupplier(ownSupplier);
      const orderId = await placeOrder({ status });

      await expect(readAsSupplier(user, orderId)).rejects.toMatchObject({
        code: WriteErrorCode.notFound,
      });
    },
  );

  it('#1815 TC4 is closed to staff', async () => {
    const orderId = await placeOrder();

    await expect(
      readSupplierOrder({ ...readerFor(home().user, directory), partyId: null }, orderId),
    ).rejects.toMatchObject({ refusalCode: supplierPortalErrors.notASupplierUser.code });
  });
});
