import { entryDecimalsErrors, purchasingCommandErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { writeXlsx } from '@loomtiq/migration';
import { asUser } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { previewPackingList } from '../../application/packing-list-preview';
import { readOpenOrderLines } from '../../application/read-open-order-lines';
import { saveExpectedReceiptCommand, savePurchaseOrderCommand } from '../../index';
import {
  callerWith,
  createSeries,
  database,
  Directory,
  EntryLimits,
  home,
  leftBehind,
  optionsFor,
  orderBody,
  orderLineOf,
  otherBranch,
  type Home,
} from './command-fixture';
import { insertOrder, insertOrderLine } from './purchasing-fixtures';

const directory = new Directory();
const supplierId = directory.add('SUP-1');
const itemId = directory.add('ITEM-1');

const receiptLine = (purchaseOrderLineId: string, value: string, unit: string) => ({
  purchaseOrderLineId,
  quantity: { value, unit },
  supplierLotCode: null,
  units: [],
});

/** Confirmed order PO-1 of the supplier at the home branch, with one open line for each unit. */
async function openLines(units: readonly string[]): Promise<string[]> {
  const writer = { tenant: home().tenant, branchId: home().branch.id };
  return asUser(database, home().user, async (tx) => {
    const purchaseOrderId = await insertOrder(tx, writer, { supplierId, number: 'PO-1' });
    const lineIds: string[] = [];
    for (const [index, orderedUnit] of units.entries()) {
      lineIds.push(
        await insertOrderLine(tx, writer, {
          purchaseOrderId,
          itemId,
          lineNumber: index + 1,
          orderedValue: '100',
          orderedUnit,
        }),
      );
    }
    return lineIds;
  });
}

async function saveReceipt(limits: EntryLimits, lines: object[]) {
  const at = home();
  return executeCommand(
    await callerWith(at.user),
    saveExpectedReceiptCommand(optionsFor(at, directory, { limits })),
    {
      commandId: uuidv7(),
      expectedReceiptId: null,
      expectedVersion: null,
      supplierId,
      expectedArrivalDate: '2026-12-05',
      supplierDocumentRef: null,
      vehicleRef: null,
      replaces: null,
      source: null,
      lines,
    },
  );
}

async function saveOrder(limits: EntryLimits, value: string, at: Home = home()) {
  return executeCommand(
    await callerWith(at.user),
    savePurchaseOrderCommand(optionsFor(at, directory, { limits })),
    orderBody({ supplierId, itemId }, { lines: [orderLineOf(itemId, value, 'KGM')] }),
  );
}

const readerWith = (limits: EntryLimits) => {
  const { user, branch } = home();
  return {
    db: database.app,
    auth: { tenantId: user.tenantId, userId: user.id, assignment: user.assignment },
    resolver: database.resolver,
    ports: optionsFor(home(), directory, { limits }).ports,
    activeBranchId: branch.id,
  };
};

describe('purchasing in a branch connected to an external system', () => {
  let limits: EntryLimits;

  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
    limits = new EntryLimits().connect({ KGM: 2 });
  });

  it('#1292 TC1 refuses an over-precise order line and stores nothing', async () => {
    const before = await leftBehind(home().user);
    await expect(saveOrder(limits, '1.235')).rejects.toMatchObject({
      refusalCode: purchasingCommandErrors.tooManyDecimals.code,
      fields: [
        {
          field: 'lines.0.orderedQuantity',
          message: expect.stringContaining('(1.235 KGM, at most 2 decimals)'),
        },
      ],
    });
    expect(await leftBehind(home().user)).toEqual(before);
  });

  it('#1292 TC1 saves an order line with trailing zeros beyond the limit', async () => {
    await expect(saveOrder(limits, '1.230')).resolves.toBeDefined();
  });

  it('#1292 TC2 refuses only the receipt lines in a unit that is not mapped', async () => {
    const [kilos = '', metres = ''] = await openLines(['KGM', 'MTR']);
    await expect(
      saveReceipt(limits, [receiptLine(kilos, '1.23', 'KGM'), receiptLine(metres, '1', 'MTR')]),
    ).rejects.toMatchObject({
      refusalCode: entryDecimalsErrors.unitNotMapped.code,
      fields: [{ field: 'lines.1.quantity', message: expect.stringContaining('(MTR)') }],
    });
  });

  it('#1292 TC3 leaves another branch of the tenant to the unit list', async () => {
    await createSeries(otherBranch(), 'B-');
    await expect(saveOrder(limits, '1.234567', otherBranch())).resolves.toBeDefined();
  });

  it('#1292 TC5 refuses the packing list rows and keeps the one with a finer weight ready', async () => {
    await openLines(['KGM', 'MTR']);
    const row = (lineNumber: string, quantity: string, unit: string) => [
      'PO-1',
      lineNumber,
      'ITEM-1',
      `P-${quantity}-${unit}`,
      'box',
      quantity,
      unit,
      '1.23456',
      'KGM',
    ];
    const preview = await previewPackingList(readerWith(limits), {
      payload: {
        supplierId,
        expectedArrivalDate: '2026-12-10',
        vehicleRef: null,
        fileFormat: 'xlsx',
        decimalSeparator: '.',
        dateFormat: 'YYYY-MM-DD',
        mapping: { fields: {}, attributes: {} },
      },
      fileBytes: await writeXlsx([
        {
          name: 'Packages',
          headerBlock: [
            ['Supplier document number', 'PL-1'],
            ['Document date', '2026-12-01'],
          ],
          headers: [
            'Purchase order',
            'Order line',
            'Item code',
            'Package number',
            'Package type',
            'Quantity',
            'Unit',
            'Net weight',
            'Weight unit',
          ],
          rows: [row('1', '1.23', 'KGM'), row('1', '1.235', 'KGM'), row('2', '1', 'MTR')],
          textColumns: [5],
        },
      ]),
    });
    expect(preview.rows.map((shown) => shown.issues.map((issue) => issue.code))).toEqual([
      [],
      [purchasingCommandErrors.tooManyDecimals.code],
      [entryDecimalsErrors.unitNotMapped.code],
    ]);
    expect(preview.rows[0]?.unitDecimals).toBe(2);
  });

  it('#1292 TC6 gives the lower limit on an open line and still lists an unmapped one', async () => {
    await openLines(['KGM', 'MTR']);
    const page = await readOpenOrderLines(readerWith(limits), { supplierId });
    expect(page.rows.map((row) => [row.openQuantity.unit, row.unitDecimals])).toEqual([
      ['KGM', 2],
      ['MTR', 6],
    ]);
  });

  it('#1292 TC7 fails the save when the limit cannot be read and stores nothing', async () => {
    const before = await leftBehind(home().user);
    limits.read = () => Promise.reject(new Error('the limits are down'));
    await expect(saveOrder(limits, '1')).rejects.toThrow('the limits are down');
    expect(await leftBehind(home().user)).toEqual(before);
  });

  it('#1292 TC9 reads the limits once for a receipt of many lines', async () => {
    const lineIds = await openLines(['KGM', 'KGM', 'KGM']);
    await saveReceipt(
      limits,
      lineIds.map((lineId) => receiptLine(lineId, '1.23', 'KGM')),
    );
    expect(limits.calls).toBe(1);
  });
});
