import { packingListErrors, purchasingCommandErrors } from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { writeXlsx } from '@loomtiq/migration';
import { asUser } from '@loomtiq/testing';
import { deriveCommandId, executeCommand } from '@loomtiq/write';
import { commitPackingList } from '../../application/packing-list-commit';
import { readInboundBoard } from '../../application/read-board';
import { saveExpectedReceiptCommand } from '../../index';
import { findDeclaredPackages } from '../../infra/declared-package-repository';
import { expectedReceipt } from '../../infra/schema';
import {
  callerWith,
  createSeries,
  database,
  Directory,
  home,
  optionsFor,
  readerFor,
  UnitList,
} from './command-fixture';
import { insertOrder, insertOrderLine } from './purchasing-fixtures';

const directory = new Directory();
let orderCount = 0;
const supplierId = directory.add('SUP-P');
const itemA = directory.add('ITEM-A');
const at = () => ({ tenant: home().tenant, branchId: home().branch.id });
const headers = [
  'Purchase order',
  'Order line',
  'Item code',
  'Package number',
  'Package type',
  'Lot',
  'Quantity',
  'Unit',
  'Net weight',
  'Gross weight',
  'Weight unit',
];

async function openLine(orderedValue = '100') {
  return asUser(database, home().user, async (tx: AppDatabase) => {
    const number = `PO-${(orderCount += 1)}`;
    const purchaseOrderId = await insertOrder(tx, at(), {
      supplierId,
      number,
      status: 'confirmed',
    });
    return {
      number,
      lineId: await insertOrderLine(tx, at(), {
        purchaseOrderId,
        itemId: itemA,
        lineNumber: 1,
        orderedValue,
        orderedUnit: 'MTR',
      }),
    };
  });
}

async function commitOf(args: {
  document: string;
  order: string;
  packages: [string, string][];
  units?: UnitList;
  commandId?: string;
}) {
  const units = args.units ?? new UnitList();
  const base = readerFor(home().user, directory, () => Promise.resolve('2026-12-10'));
  const commandId =
    args.commandId ?? deriveCommandId(supplierId, `supplier_document:${args.document}`);
  return commitPackingList({
    reader: { ...base, ports: { ...base.ports, lookupUnits: units.lookup } },
    writer: await callerWith(home().user),
    options: optionsFor(home(), directory, { units }),
    payload: {
      commandId,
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
          ['Supplier document number', args.document],
          ['Document date', '2026-12-01'],
        ],
        headers,
        rows: args.packages.map(([name, qty]) => [
          args.order,
          '1',
          'ITEM-A',
          name,
          'box',
          null,
          qty,
          'MTR',
          null,
          null,
          null,
        ]),
        textColumns: [6],
      },
    ]),
  });
}

const receipts = () => asUser(database, home().user, (tx) => tx.select().from(expectedReceipt));

describe('committing a packing list', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
    orderCount = 0;
  });

  it('#45 TC1 saves and submits one expected receipt with every package on the board', async () => {
    const first = await openLine();
    const result = await commitOf({
      document: 'PL-100',
      order: first.number,
      packages: [
        ['P1', '10'],
        ['P2', '15'],
      ],
    });
    expect(result.number).toMatch(/^ER-/);
    expect((await receipts())[0]).toMatchObject({
      id: result.expectedReceiptId,
      status: 'submitted',
      supplierDocumentRef: 'PL-100',
    });
    const packages = await asUser(database, home().user, (tx) =>
      findDeclaredPackages(tx, [result.expectedReceiptId]),
    );
    expect(packages.packages.map((row) => [row.label, row.quantityValue]).sort()).toEqual([
      ['P1', '10.000000'],
      ['P2', '15.000000'],
    ]);
    const board = await readInboundBoard(
      readerFor(home().user, directory, () => Promise.resolve('2026-12-10')),
      {},
    );
    expect(board.rows).toContainEqual(
      expect.objectContaining({ expectedReceiptId: result.expectedReceiptId, stage: 'expected' }),
    );
  });

  it('#45 TC2 and TC3 keep one receipt on replay and refuse a changed body', async () => {
    const first = await openLine();
    const once = await commitOf({
      document: 'PL-100',
      order: first.number,
      packages: [['P1', '10']],
    });
    expect(
      await commitOf({ document: 'PL-100', order: first.number, packages: [['P1', '10']] }),
    ).toEqual(once);
    expect(await receipts()).toHaveLength(1);
    await expect(
      commitOf({ document: 'PL-100', order: first.number, packages: [['P1', '11']] }),
    ).rejects.toMatchObject({ code: 'idempotency_conflict' });
  });

  it('#45 TC7 refuses inactive units, beyond tolerance, and a wrong command id', async () => {
    const first = await openLine();
    const units = new UnitList();
    units.add('MTR', 6, false);
    await expect(
      commitOf({ document: 'PL-UNIT', order: first.number, packages: [['P1', '10']], units }),
    ).rejects.toMatchObject({
      refusalCode: packingListErrors.rowsRefused.code,
      fields: [
        expect.objectContaining({
          message: expect.stringContaining(purchasingCommandErrors.unitUnknown.code),
        }),
      ],
    });
    const open = await openLine('10');
    await executeCommand(
      await callerWith(home().user),
      saveExpectedReceiptCommand(optionsFor(home(), directory)),
      {
        commandId: uuidv7(),
        expectedReceiptId: null,
        expectedVersion: null,
        supplierId,
        expectedArrivalDate: '2026-12-10',
        supplierDocumentRef: 'PL-DECL',
        vehicleRef: null,
        replaces: null,
        source: null,
        lines: [
          {
            purchaseOrderLineId: open.lineId,
            quantity: { value: '10', unit: 'MTR' },
            supplierLotCode: null,
            units: [],
          },
        ],
      },
    );
    await expect(
      commitOf({ document: 'PL-TOL', order: open.number, packages: [['P1', '1']] }),
    ).rejects.toMatchObject({
      refusalCode: packingListErrors.rowsRefused.code,
      fields: [
        expect.objectContaining({
          message: expect.stringContaining(purchasingCommandErrors.declaredBeyondTolerance.code),
        }),
      ],
    });
    await expect(
      commitOf({
        document: 'PL-CMD',
        order: (await openLine()).number,
        packages: [['P1', '10']],
        commandId: uuidv7(),
      }),
    ).rejects.toMatchObject({ code: 'WRITE-001', fields: [{ field: 'commandId' }] });
  });

  it('#45 TC8 finishes a draft when the file is sent again after a failed submit', async () => {
    const first = await openLine();
    const commandId = deriveCommandId(supplierId, 'supplier_document:PL-RETRY');
    const unit = {
      label: 'P1',
      typeKey: 'box',
      lotCode: null,
      quantity: { value: '10', unit: 'MTR' },
      netWeight: null,
      grossWeight: null,
      attributes: [],
    };
    await executeCommand(
      await callerWith(home().user),
      saveExpectedReceiptCommand(optionsFor(home(), directory)),
      {
        commandId,
        expectedReceiptId: null,
        expectedVersion: null,
        supplierId,
        expectedArrivalDate: '2026-12-10',
        supplierDocumentRef: 'PL-RETRY',
        vehicleRef: null,
        replaces: null,
        source: { systemKey: 'packing_list_file', externalId: 'PL-RETRY' },
        lines: [
          {
            purchaseOrderLineId: first.lineId,
            quantity: { value: '10', unit: 'MTR' },
            supplierLotCode: null,
            units: [unit],
          },
        ],
      },
    );
    const finished = await commitOf({
      document: 'PL-RETRY',
      order: first.number,
      packages: [['P1', '10']],
    });
    expect(finished.commandId).toBe(commandId);
    expect((await receipts())[0]).toMatchObject({ status: 'submitted', number: finished.number });
  });

  it("#45 TC1 stores each package's supplier attributes", async () => {
    const first = await openLine();
    const attributeHeaders = [...headers, 'Actual length (MTR)', 'Dyed on'];
    const commandId = deriveCommandId(supplierId, 'supplier_document:PL-ATTR-COMMIT');
    const result = await commitPackingList({
      reader: readerFor(home().user, directory, () => Promise.resolve('2026-12-10')),
      writer: await callerWith(home().user),
      options: optionsFor(home(), directory),
      payload: {
        commandId,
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
            ['Supplier document number', 'PL-ATTR-COMMIT'],
            ['Document date', '2026-12-01'],
          ],
          headers: attributeHeaders,
          rows: [
            [
              first.number,
              '1',
              'ITEM-A',
              'P1',
              'roll',
              null,
              '10',
              'MTR',
              null,
              null,
              null,
              '12.500000',
              '2026-12-01',
            ],
          ],
          textColumns: [6, 11],
        },
      ]),
    });
    const stored = await asUser(database, home().user, (tx) =>
      findDeclaredPackages(tx, [result.expectedReceiptId]),
    );
    expect(stored.packages).toEqual([
      expect.objectContaining({ label: 'P1', typeKey: 'roll', quantityValue: '10.000000' }),
    ]);
    expect(stored.attributes).toHaveLength(2);
    expect(stored.attributes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          attributeCode: 'actual_length',
          valueDecimal: '12.500000',
          valueUnit: 'MTR',
          source: 'supplier',
        }),
        expect.objectContaining({
          attributeCode: 'dyed_on',
          valueDate: '2026-12-01',
          source: 'supplier',
        }),
      ]),
    );
  });
});
