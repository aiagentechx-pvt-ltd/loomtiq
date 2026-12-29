import {
  supplierPortalErrors,
  supplierPortalHomeSchema,
  supplierPortalOrderDetailSchema,
} from '@loomtiq/contracts';
import { asUser, type SeededUser } from '@loomtiq/testing';
import { WriteErrorCode } from '@loomtiq/write';
import { readSupplierOrder } from '../../application/read-supplier-order';
import { readSupplierPortalHome } from '../../application/read-supplier-portal-home';
import { database, Directory, home, readerFor } from './command-fixture';
import { insertOrder, insertOrderLine, insertWaitingTerms } from './purchasing-fixtures';
import { userOfSupplier } from './supplier-user';

const directory = new Directory();
const ownSupplier = directory.add('SUP-0001');
const otherSupplier = directory.add('SUP-0002');
const itemId = directory.add('item_a');

interface PlacedPrice {
  unitPriceAmount?: string | null;
  unitPriceCurrency?: string | null;
  orderedUnit?: string;
}

interface PlacedOrder {
  number?: string;
  supplierId?: string;
  price?: PlacedPrice;
}

function placeOrder(placed: PlacedOrder = {}): Promise<string> {
  const { number = 'PO-00001', supplierId = ownSupplier, price = {} } = placed;
  const { tenant, user, branch } = home();
  const writer = { tenant, branchId: branch.id };
  return asUser(database, user, async (tx) => {
    const purchaseOrderId = await insertOrder(tx, writer, {
      supplierId,
      status: 'confirmed',
      number,
      orderDate: '2026-12-01',
    });
    await insertOrderLine(tx, writer, {
      purchaseOrderId,
      itemId,
      lineNumber: 1,
      orderedValue: '100',
      orderedUnit: price.orderedUnit ?? 'MTR',
      expectedDate: '2026-12-10',
      unitPriceAmount: price.unitPriceAmount,
      unitPriceCurrency: price.unitPriceCurrency,
    });
    return purchaseOrderId;
  });
}

function readAsSupplier(user: SeededUser, purchaseOrderId: string, supplierId = ownSupplier) {
  return readSupplierOrder({ ...readerFor(user, directory), partyId: supplierId }, purchaseOrderId);
}

const storedPrice = {
  unitPriceAmount: '12.500000',
  unitPriceCurrency: 'EUR',
  orderedUnit: 'MTR',
};

describe('the price of a line on the supplier portal', () => {
  beforeEach(() => database.reset());

  it('#2122 TC1 reads the stored price of its own line', async () => {
    const user = await userOfSupplier(ownSupplier);
    const orderId = await placeOrder({ price: storedPrice });

    const order = supplierPortalOrderDetailSchema.parse(await readAsSupplier(user, orderId));

    expect(order.lines[0]?.unitPrice).toEqual({
      amount: '12.500000',
      currency: 'EUR',
      unit: 'MTR',
    });
  });

  it('#2122 TC2 reads a line with no price as null', async () => {
    const user = await userOfSupplier(ownSupplier);
    const orderId = await placeOrder();

    const order = supplierPortalOrderDetailSchema.parse(await readAsSupplier(user, orderId));

    expect(order.lines[0]?.unitPrice).toBeNull();
  });

  it.each([
    ['an amount and no currency', { unitPriceAmount: '12.500000', unitPriceCurrency: null }],
    ['a currency and no amount', { unitPriceAmount: null, unitPriceCurrency: 'EUR' }],
  ])('#2122 TC3 reads a line stored with %s as null', async (_case, price) => {
    const user = await userOfSupplier(ownSupplier);
    const orderId = await placeOrder({ price });

    const order = supplierPortalOrderDetailSchema.parse(await readAsSupplier(user, orderId));

    expect(order.lines[0]?.unitPrice).toBeNull();
  });

  it("#2122 TC4 hides another supplier's order and its price", async () => {
    const ownUser = await userOfSupplier(ownSupplier);
    const otherUser = await userOfSupplier(otherSupplier);
    const ownOrderId = await placeOrder({ price: storedPrice });
    const otherOrderId = await placeOrder({
      number: 'PO-00002',
      supplierId: otherSupplier,
      price: { unitPriceAmount: '99.000000', unitPriceCurrency: 'USD', orderedUnit: 'MTR' },
    });

    const ownOrder = supplierPortalOrderDetailSchema.parse(
      await readAsSupplier(ownUser, ownOrderId),
    );
    expect(ownOrder.lines[0]?.unitPrice).toEqual({
      amount: '12.500000',
      currency: 'EUR',
      unit: 'MTR',
    });
    expect(JSON.stringify(ownOrder)).not.toMatch(/99\.000000|USD/);

    const hidden = await readAsSupplier(ownUser, otherOrderId).then(
      () => undefined,
      (error: unknown) => error,
    );
    expect(hidden).toMatchObject({ code: WriteErrorCode.notFound });
    expect(hidden).toBeInstanceOf(Error);
    if (hidden instanceof Error) {
      expect(hidden.message).not.toMatch(/99\.000000|USD|12\.500000|EUR/);
    }

    const namedAsTheOther = await readAsSupplier(ownUser, otherOrderId, otherSupplier).then(
      () => undefined,
      (error: unknown) => error,
    );
    expect(namedAsTheOther).toMatchObject({ code: WriteErrorCode.notFound });

    const otherOrder = supplierPortalOrderDetailSchema.parse(
      await readAsSupplier(otherUser, otherOrderId, otherSupplier),
    );
    expect(otherOrder.lines[0]?.unitPrice).toEqual({
      amount: '99.000000',
      currency: 'USD',
      unit: 'MTR',
    });
    expect(JSON.stringify(otherOrder)).not.toMatch(/12\.500000|EUR/);
  });

  it('#2122 TC5 leaves out the total, the tax and the waiting charge', async () => {
    const user = await userOfSupplier(ownSupplier);
    const orderId = await placeOrder({ price: storedPrice });
    await asUser(database, home().user, (tx) =>
      insertWaitingTerms(
        tx,
        { tenant: home().tenant, branchId: home().branch.id },
        {
          supplierId: ownSupplier,
        },
      ),
    );

    const order = await readAsSupplier(user, orderId);
    const answer = JSON.stringify(order);

    expect(Object.keys(order).sort()).toEqual(['branchId', 'lines', 'orderDate', 'purchaseOrder']);
    expect(answer).not.toMatch(/total|tax|waitingCharge|rateAmount|freeMinutes|600\.00|BDT/i);
  });

  it('#2122 TC6 refuses a staff user', async () => {
    const orderId = await placeOrder({ price: storedPrice });

    await expect(
      readSupplierOrder({ ...readerFor(home().user, directory), partyId: null }, orderId),
    ).rejects.toMatchObject({ refusalCode: supplierPortalErrors.notASupplierUser.code });
  });

  it('#2122 TC7 leaves the price off the home read', async () => {
    const user = await userOfSupplier(ownSupplier);
    const orderId = await placeOrder({ price: storedPrice });

    const homeRead = supplierPortalHomeSchema.parse(
      await readSupplierPortalHome({ ...readerFor(user, directory), partyId: ownSupplier }),
    );

    expect(homeRead.orders.map((order) => order.purchaseOrder.id)).toContain(orderId);
    expect(JSON.stringify(homeRead)).not.toMatch(/unitPrice|12\.500000|EUR/);
  });
});
