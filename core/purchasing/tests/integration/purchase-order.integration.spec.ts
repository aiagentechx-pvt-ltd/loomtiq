import { eq } from 'drizzle-orm';
import {
  documentNumberErrors,
  itemMasterMessages,
  purchasingCommandErrors,
  inventoryCommandErrors,
} from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { executeCommand } from '@loomtiq/write';
import {
  confirmPurchaseOrderCommand,
  savePurchaseOrderCommand,
  type PurchasingCommandOptions,
} from '../../index';
import { purchaseOrder, purchaseOrderLine } from '../../infra/schema';
import {
  callerWith,
  createSeries,
  database,
  Directory,
  home,
  optionsFor,
  orderBody,
  readAs,
} from './command-fixture';
import { insertOrder } from './purchasing-fixtures';

const directory = new Directory();
const supplierId = directory.add('SUP-1');
const itemId = directory.add('ITEM-1');
const parties = { supplierId, itemId };
const LINE_ID_IN_USE = 'A line id is already in use. Send a new line without an id.';

async function saveOrder(body: object, options?: PurchasingCommandOptions) {
  const at = home();
  const caller = await callerWith(at.user);
  return executeCommand(
    caller,
    savePurchaseOrderCommand(options ?? optionsFor(at, directory)),
    body,
  );
}

async function confirmOrder(purchaseOrderId: string, expectedVersion: number, granted?: string[]) {
  const at = home();
  const caller = await callerWith(at.user, granted);
  return executeCommand(caller, confirmPurchaseOrderCommand(optionsFor(at, directory)), {
    commandId: uuidv7(),
    purchaseOrderId,
    expectedVersion,
  });
}

function storedOrder(id: string) {
  return readAs(home().user, async (tx) => {
    const orders = await tx.select().from(purchaseOrder).where(eq(purchaseOrder.id, id));
    const lines = await tx
      .select()
      .from(purchaseOrderLine)
      .where(eq(purchaseOrderLine.purchaseOrderId, id));
    return { order: orders[0], lines };
  });
}

describe('purchasing purchase order commands', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
  });

  it('PUR-T03 TC1 stores a draft with exact quantities, then confirms it with a number', async () => {
    const saved = await saveOrder(orderBody(parties));
    const draft = await storedOrder(saved.data.purchaseOrderId);
    expect(draft.order).toMatchObject({ status: 'draft', number: null, version: 1 });
    expect(
      draft.lines.map((line) => [
        line.lineNumber,
        line.orderedValue,
        line.orderedUnit,
        line.status,
      ]),
    ).toEqual([
      [1, '0.100000', 'EA', 'open'],
      [2, '0.200000', 'KG', 'open'],
    ]);
    const confirmed = await confirmOrder(saved.data.purchaseOrderId, 1);
    expect(confirmed.data).toMatchObject({ status: 'confirmed', revision: 1 });
    const stored = await storedOrder(saved.data.purchaseOrderId);
    expect(stored.order).toMatchObject({ status: 'confirmed', number: 'PO-00001', version: 2 });
  });

  it('PUR-T03 TC1 numbers orders one after another and leaves no gap after a rollback', async () => {
    const first = await saveOrder(orderBody(parties));
    const second = await saveOrder(orderBody(parties));
    const third = await saveOrder(orderBody(parties));
    await confirmOrder(first.data.purchaseOrderId, 1);
    const at = home();
    const real = confirmPurchaseOrderCommand(optionsFor(at, directory));
    const failing = {
      ...real,
      handle: async (session: Parameters<typeof real.handle>[0]) => {
        await real.handle(session);
        throw new Error('the confirm fails after taking a number');
      },
    };
    await expect(
      executeCommand(await callerWith(at.user), failing, {
        commandId: uuidv7(),
        purchaseOrderId: second.data.purchaseOrderId,
        expectedVersion: 1,
      }),
    ).rejects.toThrow('fails after');
    await confirmOrder(third.data.purchaseOrderId, 1);
    expect((await storedOrder(second.data.purchaseOrderId)).order?.number).toBeNull();
    expect((await storedOrder(third.data.purchaseOrderId)).order?.number).toBe('PO-00002');
  });

  it('#370 TC3 refuses to confirm an order whose number another order holds, and leaves it a draft', async () => {
    const at = home();
    await readAs(at.user, (tx) =>
      insertOrder(tx, { tenant: at.tenant, branchId: at.branch.id }, { number: 'PO-00001' }),
    );
    const saved = await saveOrder(orderBody(parties));
    await expect(confirmOrder(saved.data.purchaseOrderId, 1)).rejects.toMatchObject({
      refusalCode: documentNumberErrors.numberTaken.code,
      fields: [{ field: 'number', message: expect.stringContaining('purchase_order PO-00001') }],
    });
    const stored = await storedOrder(saved.data.purchaseOrderId);
    expect(stored.order).toMatchObject({ status: 'draft', number: null, version: 1 });
  });

  it('PUR-T03 TC2 replays the same command once and refuses a changed body', async () => {
    const body = orderBody(parties);
    const first = await saveOrder(body);
    expect(await saveOrder(body)).toEqual(first);
    const rows = await readAs(home().user, (tx) => tx.select().from(purchaseOrder));
    expect(rows).toHaveLength(1);
    await expect(saveOrder({ ...body, note: 'changed' })).rejects.toMatchObject({
      code: 'idempotency_conflict',
    });
    const confirmBody = {
      commandId: uuidv7(),
      purchaseOrderId: first.data.purchaseOrderId,
      expectedVersion: 1,
    };
    const caller = await callerWith(home().user);
    const command = confirmPurchaseOrderCommand(optionsFor(home(), directory));
    const confirmed = await executeCommand(caller, command, confirmBody);
    expect(await executeCommand(caller, command, confirmBody)).toEqual(confirmed);
    await expect(
      executeCommand(caller, command, { ...confirmBody, expectedVersion: 2 }),
    ).rejects.toMatchObject({ code: 'idempotency_conflict' });
  });

  it('PUR-T03 TC3 refuses an inactive or unknown supplier and item, a variant and an existing id', async () => {
    const inactiveSupplier = directory.add('SUP-OFF', false);
    const inactiveItem = directory.add('ITEM-OFF', false);
    const refusals: Array<[object, string, string]> = [
      [
        orderBody({ supplierId: inactiveSupplier, itemId }),
        'supplierId',
        purchasingCommandErrors.supplierInactive.message,
      ],
      [
        orderBody({ supplierId: uuidv7(), itemId }),
        'supplierId',
        purchasingCommandErrors.supplierInactive.message,
      ],
      [
        orderBody({ supplierId, itemId: inactiveItem }),
        'lines.0.itemId',
        itemMasterMessages.itemInactive,
      ],
      [
        orderBody({ supplierId, itemId: uuidv7() }),
        'lines.0.itemId',
        itemMasterMessages.itemInactive,
      ],
      [
        orderBody(parties, {
          lines: [{ ...orderBody(parties).lines[0], variantId: uuidv7() }],
        }),
        'lines.0.variantId',
        inventoryCommandErrors.notSupportedYet.message,
      ],
      [
        orderBody(parties, { purchaseOrderId: uuidv7(), expectedVersion: 1 }),
        'purchaseOrderId',
        inventoryCommandErrors.notSupportedYet.message,
      ],
    ];
    for (const [body, field, message] of refusals) {
      await expect(saveOrder(body)).rejects.toMatchObject({
        code: 'WRITE-001',
        fields: [{ field, message }],
      });
    }
    expect(await readAs(home().user, (tx) => tx.select().from(purchaseOrder))).toHaveLength(0);
  });

  it('#1110 TC1 refuses an order whose line id is already stored, and stores nothing', async () => {
    const [firstLine] = orderBody(parties).lines;
    const lineId = uuidv7();
    const body = () => orderBody(parties, { lines: [{ ...firstLine, lineId }] });
    const saved = await saveOrder(body());
    await expect(saveOrder(body())).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'lines', message: LINE_ID_IN_USE }],
    });
    const orders = await readAs(home().user, (tx) => tx.select().from(purchaseOrder));
    expect(orders.map((order) => order.id)).toEqual([saved.data.purchaseOrderId]);
    expect((await storedOrder(saved.data.purchaseOrderId)).lines).toMatchObject([{ id: lineId }]);
  });

  it('PUR-T03 TC4 refuses a stale version, a second confirm and a caller without approve', async () => {
    const saved = await saveOrder(orderBody(parties));
    const id = saved.data.purchaseOrderId;
    await expect(confirmOrder(id, 5)).rejects.toMatchObject({ code: 'WRITE-003' });
    await expect(confirmOrder(id, 1, ['purchasing.purchase-order.save'])).rejects.toMatchObject({
      code: 'AUTH-005',
    });
    await confirmOrder(id, 1);
    await expect(confirmOrder(id, 2)).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [
        { field: 'purchaseOrderId', message: purchasingCommandErrors.purchaseOrderNotOpen.message },
      ],
    });
  });
});
