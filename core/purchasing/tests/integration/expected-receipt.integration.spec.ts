import { eq } from 'drizzle-orm';
import { purchasingCommandErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { executeCommand } from '@loomtiq/write';
import {
  confirmPurchaseOrderCommand,
  saveExpectedReceiptCommand,
  savePurchaseOrderCommand,
  submitExpectedReceiptCommand,
} from '../../index';
import { expectedReceipt, expectedReceiptLine, purchaseOrderLine } from '../../infra/schema';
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

const directory = new Directory();
const supplierId = directory.add('SUP-1');
const otherSupplierId = directory.add('SUP-2');
const itemId = directory.add('ITEM-1');

interface OrderedLines {
  orderId: string;
  lineIds: string[];
}

async function placeOrder(confirm: boolean): Promise<OrderedLines> {
  const at = home();
  const caller = await callerWith(at.user);
  const options = optionsFor(at, directory);
  const saved = await executeCommand(
    caller,
    savePurchaseOrderCommand(options),
    orderBody({ supplierId, itemId }),
  );
  const orderId = saved.data.purchaseOrderId;
  if (confirm) {
    await executeCommand(caller, confirmPurchaseOrderCommand(options), {
      commandId: uuidv7(),
      purchaseOrderId: orderId,
      expectedVersion: 1,
    });
  }
  const lines = await readAs(at.user, (tx) =>
    tx.select().from(purchaseOrderLine).where(eq(purchaseOrderLine.purchaseOrderId, orderId)),
  );
  return {
    orderId,
    lineIds: lines.sort((a, b) => a.lineNumber - b.lineNumber).map((line) => line.id),
  };
}

function receiptBody(lineIds: string[], overrides = {}) {
  const line = (purchaseOrderLineId: string, value: string, unit: string) => ({
    purchaseOrderLineId,
    quantity: { value, unit },
    supplierLotCode: null,
    units: [],
  });
  return {
    commandId: uuidv7(),
    expectedReceiptId: null,
    expectedVersion: null,
    supplierId,
    expectedArrivalDate: '2026-12-05',
    supplierDocumentRef: null,
    vehicleRef: null,
    replaces: null,
    source: null,
    lines: [line(lineIds[0] ?? '', '0.1', 'EA'), line(lineIds[1] ?? '', '0.2', 'KG')],
    ...overrides,
  };
}

async function saveReceipt(body: object) {
  const at = home();
  return executeCommand(
    await callerWith(at.user),
    saveExpectedReceiptCommand(optionsFor(at, directory)),
    body,
  );
}

describe('purchasing expected receipt commands', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
  });

  it('PUR-T03 TC5 stores a draft against two order lines and submits it with a number', async () => {
    const { lineIds } = await placeOrder(true);
    const saved = await saveReceipt(receiptBody(lineIds));
    const id = saved.data.expectedReceiptId;
    const draft = await readAs(home().user, async (tx) => ({
      receipt: (await tx.select().from(expectedReceipt).where(eq(expectedReceipt.id, id)))[0],
      lines: await tx
        .select()
        .from(expectedReceiptLine)
        .where(eq(expectedReceiptLine.expectedReceiptId, id)),
    }));
    expect(draft.receipt).toMatchObject({ status: 'draft', number: null, version: 1 });
    expect(draft.lines.map((line) => [line.quantityValue, line.quantityUnit]).sort()).toEqual([
      ['0.100000', 'EA'],
      ['0.200000', 'KG'],
    ]);
    const at = home();
    const submitted = await executeCommand(
      await callerWith(at.user),
      submitExpectedReceiptCommand(optionsFor(at, directory)),
      { commandId: uuidv7(), expectedReceiptId: id, expectedVersion: 1 },
    );
    expect(submitted.data).toMatchObject({ expectedReceiptId: id, version: 2 });
    const stored = await readAs(at.user, (tx) =>
      tx.select().from(expectedReceipt).where(eq(expectedReceipt.id, id)),
    );
    expect(stored[0]).toMatchObject({
      status: 'submitted',
      submittedBy: 'buyer',
      number: 'ER-00001',
    });
  });

  it('PUR-T03 TC6 refuses lines that cannot be received against', async () => {
    const draftOrder = await placeOrder(false);
    const openOrder = await placeOrder(true);
    await readAs(home().user, (tx) =>
      tx
        .update(purchaseOrderLine)
        .set({ status: 'closed' })
        .where(eq(purchaseOrderLine.id, openOrder.lineIds[1] ?? '')),
    );
    const supplierMismatch = receiptBody(openOrder.lineIds, { supplierId: otherSupplierId });
    const declaredWithUnknownAttribute = {
      typeKey: 'box',
      label: 'Box 1',
      quantity: { value: '0.1', unit: 'EA' },
      attributes: [{ code: 'shade', value: 'A', source: 'supplier' as const }],
    };
    const refusals: Array<[object, string, string]> = [
      [
        receiptBody(draftOrder.lineIds),
        'lines.0.purchaseOrderLineId',
        purchasingCommandErrors.purchaseOrderNotOpen.message,
      ],
      [
        receiptBody(openOrder.lineIds),
        'lines.1.purchaseOrderLineId',
        purchasingCommandErrors.purchaseOrderLineClosed.message,
      ],
      [
        supplierMismatch,
        'lines.0.purchaseOrderLineId',
        purchasingCommandErrors.purchaseOrderNotOpen.message,
      ],
      [
        receiptBody([openOrder.lineIds[0] ?? ''], {
          lines: [
            {
              purchaseOrderLineId: openOrder.lineIds[0],
              quantity: { value: '0.1', unit: 'KG' },
              supplierLotCode: null,
              units: [],
            },
          ],
        }),
        'lines.0.purchaseOrderLineId',
        purchasingCommandErrors.unitNotAllowed.message,
      ],
      [
        receiptBody([openOrder.lineIds[0] ?? ''], {
          lines: [
            {
              purchaseOrderLineId: openOrder.lineIds[0],
              quantity: { value: '0.1', unit: 'EA' },
              supplierLotCode: null,
              units: [declaredWithUnknownAttribute],
            },
          ],
        }),
        'lines.0.units.0.attributes',
        `${purchasingCommandErrors.packageAttributeInvalid.message} (Box 1, shade)`,
      ],
    ];
    for (const [body, field, message] of refusals) {
      await expect(saveReceipt(body)).rejects.toMatchObject({
        code: 'WRITE-001',
        fields: [{ field, message }],
      });
    }
  });
});
