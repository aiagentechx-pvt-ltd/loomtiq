import { eq } from 'drizzle-orm';
import { purchasingCommandErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { executeCommand } from '@loomtiq/write';
import {
  confirmPurchaseOrderCommand,
  saveExpectedReceiptCommand,
  savePurchaseOrderCommand,
} from '../../index';
import { expectedReceiptUnit } from '../../infra/declared-package-schema';
import { findDeclaredPackages } from '../../infra/declared-package-repository';
import { expectedReceipt, purchaseOrderLine } from '../../infra/schema';
import {
  callerWith,
  createSeries,
  database,
  Directory,
  home,
  leftBehind,
  optionsFor,
  orderBody,
  orderLineOf,
  readAs,
} from './command-fixture';

const directory = new Directory();
const supplierId = directory.add('SUP-1');
const itemId = directory.add('ITEM-1');

const packageOf = (label: string, value: string) => ({
  label,
  typeKey: 'box',
  quantity: { value, unit: 'H87' },
  lotCode: 'LOT-A',
  netWeight: { value: '10', unit: 'KGM' },
  grossWeight: { value: '11', unit: 'KGM' },
  attributes: [] as { code: string; value: string; unit: string | null; source: 'supplier' }[],
});

async function confirmedLine(): Promise<string> {
  const at = home();
  const caller = await callerWith(at.user);
  const options = optionsFor(at, directory);
  const saved = await executeCommand(
    caller,
    savePurchaseOrderCommand(options),
    orderBody({ supplierId, itemId }, { lines: [orderLineOf(itemId, '100', 'H87')] }),
  );
  await executeCommand(caller, confirmPurchaseOrderCommand(options), {
    commandId: uuidv7(),
    purchaseOrderId: saved.data.purchaseOrderId,
    expectedVersion: 1,
  });
  const lines = await readAs(at.user, (tx) =>
    tx
      .select()
      .from(purchaseOrderLine)
      .where(eq(purchaseOrderLine.purchaseOrderId, saved.data.purchaseOrderId)),
  );
  const lineId = lines[0]?.id;
  if (!lineId) {
    throw new Error('confirmed order has no line');
  }
  return lineId;
}

function receiptBody(lineId: string, value: string, units: object[]) {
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
    lines: [
      {
        purchaseOrderLineId: lineId,
        quantity: { value, unit: 'H87' },
        supplierLotCode: null,
        units,
      },
    ],
  };
}

async function saveReceipt(lineId: string, value: string, units: object[]) {
  const at = home();
  return executeCommand(
    await callerWith(at.user),
    saveExpectedReceiptCommand(optionsFor(at, directory)),
    receiptBody(lineId, value, units),
  );
}

describe('saving an expected receipt keeps its declared packages', () => {
  let lineId: string;

  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
    lineId = await confirmedLine();
  });

  it('PUR-T08g TC1 stores three packages of 4 H87 with lot, type, weights and codes', async () => {
    const saved = await saveReceipt(lineId, '12', [
      packageOf('R-1', '4'),
      packageOf('R-2', '4'),
      packageOf('R-3', '4'),
    ]);
    const stored = await readAs(home().user, (tx) =>
      findDeclaredPackages(tx, [saved.data.expectedReceiptId]),
    );
    expect(
      stored.packages
        .map((row) => [
          row.label,
          row.typeKey,
          row.lotCode,
          row.quantityValue,
          row.netWeightValue,
          row.packageCode,
        ])
        .sort(),
    ).toEqual([
      ['R-1', 'box', 'LOT-A', '4.000000', '10.000000', 'PKG-000001'],
      ['R-2', 'box', 'LOT-A', '4.000000', '10.000000', 'PKG-000002'],
      ['R-3', 'box', 'LOT-A', '4.000000', '10.000000', 'PKG-000003'],
    ]);
  });

  it('PUR-T08g TC7 saves a line with no packages as before', async () => {
    const saved = await saveReceipt(lineId, '12', []);
    const stored = await readAs(home().user, (tx) =>
      findDeclaredPackages(tx, [saved.data.expectedReceiptId]),
    );
    expect(stored.packages).toEqual([]);
  });

  it('PUR-T08g TC8 stores packages once when the save is replayed', async () => {
    const body = receiptBody(lineId, '12', [
      packageOf('R-1', '4'),
      packageOf('R-2', '4'),
      packageOf('R-3', '4'),
    ]);
    const at = home();
    const command = saveExpectedReceiptCommand(optionsFor(at, directory));
    const first = await executeCommand(await callerWith(at.user), command, body);
    expect(await executeCommand(await callerWith(at.user), command, body)).toEqual(first);
    const stored = await readAs(at.user, (tx) =>
      findDeclaredPackages(tx, [first.data.expectedReceiptId]),
    );
    expect(stored.packages).toHaveLength(3);
  });

  it('#297 TC3 refuses a non-mass weight and keeps no receipt and no packages', async () => {
    const at = home();
    const before = await leftBehind(at.user);
    const countsBefore = await readAs(at.user, async (tx) => ({
      receipts: (await tx.select().from(expectedReceipt)).length,
      packages: (await tx.select().from(expectedReceiptUnit)).length,
    }));
    await expect(
      saveReceipt(lineId, '4', [
        {
          ...packageOf('R-1', '4'),
          netWeight: { value: '10', unit: 'MTR' },
          grossWeight: { value: '11', unit: 'MTR' },
        },
      ]),
    ).rejects.toMatchObject({
      refusalCode: purchasingCommandErrors.unitNotAllowed.code,
      fields: [{ field: 'lines.0.units.0.netWeight' }],
    });
    expect(await leftBehind(at.user)).toEqual(before);
    expect(
      await readAs(at.user, async (tx) => ({
        receipts: (await tx.select().from(expectedReceipt)).length,
        packages: (await tx.select().from(expectedReceiptUnit)).length,
      })),
    ).toEqual(countsBefore);
  });
});
