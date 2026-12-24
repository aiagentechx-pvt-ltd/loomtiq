import ExcelJS from 'exceljs';
import { eq } from 'drizzle-orm';
import {
  inventoryCommandMessages,
  masterPartyLimits,
  packingListErrors,
  packingListLimits,
  purchasingCommandErrors,
  purchasingMessages,
} from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { writeXlsx } from '@loomtiq/migration';
import { asUser } from '@loomtiq/testing';
import {
  previewPackingList,
  previewPackingListForCommit,
} from '../../application/packing-list-preview';
import { expectedReceipt, expectedReceiptLine } from '../../infra/schema';
import {
  database,
  Directory,
  home,
  leftBehind,
  otherBranch,
  readerFor,
  UnitList,
} from './command-fixture';
import { insertExpectedReceipt, insertOrder, insertOrderLine } from './purchasing-fixtures';

const directory = new Directory();
let orderCount = 0;
const supplierId = directory.add('SUP-P');
const otherSupplierId = directory.add('SUP-Q');
const itemA = directory.add('ITEM-A');
const itemB = directory.add('ITEM-B');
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

async function openLine(args: {
  itemId: string;
  lineNumber: number;
  orderedUnit: string;
  supplierId?: string;
  status?: 'confirmed' | 'draft';
  number?: string;
}) {
  return asUser(database, home().user, async (tx: AppDatabase) => {
    const number = args.number ?? `PO-${(orderCount += 1)}`;
    const purchaseOrderId = await insertOrder(tx, at(), {
      supplierId: args.supplierId ?? supplierId,
      number,
      status: args.status ?? 'confirmed',
    });
    const lineId = await insertOrderLine(tx, at(), {
      purchaseOrderId,
      itemId: args.itemId,
      lineNumber: args.lineNumber,
      orderedValue: '100',
      orderedUnit: args.orderedUnit,
    });
    return { lineId, number };
  });
}

const workbook = (
  document: string | null,
  rows: (string | null)[][],
  documentDate: string | null = '2026-12-01',
) =>
  writeXlsx([
    {
      name: 'Packages',
      headerBlock: [
        ['Supplier document number', document],
        ['Document date', documentDate],
      ],
      headers,
      rows,
      textColumns: [6],
    },
  ]);

const pkg = (args: {
  order: string;
  line: string | null;
  item: string;
  name: string;
  qty: string;
  unit: string;
  type?: string;
  net?: string | null;
  gross?: string | null;
  weightUnit?: string | null;
}) => [
  args.order,
  args.line,
  args.item,
  args.name,
  args.type ?? 'box',
  null,
  args.qty,
  args.unit,
  args.net ?? null,
  args.gross ?? null,
  args.weightUnit ?? null,
];

const payloadOf = (overrides: Record<string, unknown> = {}) => ({
  supplierId,
  expectedArrivalDate: '2026-12-10',
  vehicleRef: null,
  fileFormat: 'xlsx' as const,
  decimalSeparator: '.' as const,
  dateFormat: 'YYYY-MM-DD' as const,
  mapping: { fields: {}, attributes: {} },
  ...overrides,
});

async function assertPreviewWritesNothing(document: string, orderNumber: string) {
  const reader = readerFor(home().user, directory);
  const beforeReceipts = await asUser(database, home().user, (tx) =>
    tx.select({ id: expectedReceipt.id }).from(expectedReceipt),
  );
  const beforeCommands = await leftBehind(home().user);
  await previewPackingList(reader, {
    payload: payloadOf(),
    fileBytes: await workbook(document, [
      pkg({ order: orderNumber, line: '1', item: 'ITEM-A', name: 'P1', qty: '10', unit: 'MTR' }),
    ]),
  });
  expect(
    await asUser(database, home().user, (tx) =>
      tx.select({ id: expectedReceipt.id }).from(expectedReceipt),
    ),
  ).toEqual(beforeReceipts);
  expect(await leftBehind(home().user)).toEqual(beforeCommands);
}

/** Write one cell of a package's row as a spreadsheet holds it: a number with float noise, or a formula. */
async function withPackageCell(
  bytes: Uint8Array,
  packageName: string,
  { header, value }: { header: string; value: ExcelJS.CellValue },
): Promise<Uint8Array> {
  const book = new ExcelJS.Workbook();
  // exceljs types ask for their own Buffer type but accept any byte buffer at runtime.
  await book.xlsx.load(Buffer.from(bytes) as never);
  const sheet = book.getWorksheet('Packages');
  if (sheet === undefined) throw new Error('Packages sheet missing');
  let target: ExcelJS.Row | undefined;
  sheet.eachRow((row) => {
    if (row.getCell(4).text === packageName) target = row;
  });
  if (target === undefined) throw new Error(`Package ${packageName} missing`);
  target.getCell(headers.indexOf(header) + 1).value = value;
  const out = await book.xlsx.writeBuffer();
  return new Uint8Array(out);
}

describe('packing list preview', () => {
  beforeEach(async () => {
    await database.reset();
    orderCount = 0;
  });

  it('PUR-T10b TC1 ready rows sum by open line and keep a stable command id', async () => {
    const first = await openLine({ itemId: itemA, lineNumber: 1, orderedUnit: 'MTR' });
    const second = await openLine({ itemId: itemB, lineNumber: 1, orderedUnit: 'MTR' });
    const reader = readerFor(home().user, directory);
    const clean = await workbook('PL-100', [
      pkg({ order: first.number, line: '1', item: 'ITEM-A', name: 'P1', qty: '10', unit: 'MTR' }),
      pkg({ order: first.number, line: '1', item: 'ITEM-A', name: 'P2', qty: '15', unit: 'MTR' }),
      pkg({ order: first.number, line: '1', item: 'ITEM-A', name: 'P3', qty: '25', unit: 'MTR' }),
      pkg({ order: second.number, line: '1', item: 'ITEM-B', name: 'P4', qty: '20', unit: 'MTR' }),
      pkg({ order: second.number, line: '1', item: 'ITEM-B', name: 'P5', qty: '30', unit: 'MTR' }),
      pkg({ order: second.number, line: '1', item: 'ITEM-B', name: 'P6', qty: '40', unit: 'MTR' }),
    ]);
    const preview = await previewPackingList(reader, { payload: payloadOf(), fileBytes: clean });
    expect(preview.readyCount).toBe(6);
    expect(preview.lines).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          purchaseOrderLineId: first.lineId,
          quantity: { value: '50', unit: 'MTR' },
          packageCount: 3,
        }),
        expect.objectContaining({
          purchaseOrderLineId: second.lineId,
          quantity: { value: '90', unit: 'MTR' },
          packageCount: 3,
        }),
      ]),
    );
    expect(
      (await previewPackingList(reader, { payload: payloadOf(), fileBytes: clean })).commandId,
    ).toBe(preview.commandId);
    const replaces = '0199b2a0-7c31-7abc-8def-000000000099';
    const replacement = await previewPackingList(reader, {
      payload: payloadOf({ replaces }),
      fileBytes: clean,
    });
    const atOtherBranch = await previewPackingList(
      { ...reader, activeBranchId: otherBranch().branch.id },
      { payload: payloadOf(), fileBytes: clean },
    );
    const commandIds = [preview, replacement, atOtherBranch].map((shown) => shown.commandId);
    expect(commandIds).not.toContain(null);
    expect(new Set(commandIds).size).toBe(3);
    expect(preview.rows[0]?.quantity?.unit).toBe('MTR');
  });

  it('#1189 TC3 asks master data for the item codes of a long list in chunks', async () => {
    const itemCount = masterPartyLimits.lookupIdsMax + 1;
    const base = readerFor(home().user, directory);
    const lookupItemsByCode = vi.fn(base.ports.lookupItemsByCode);

    await previewPackingList(
      { ...base, ports: { ...base.ports, lookupItemsByCode } },
      {
        payload: payloadOf(),
        fileBytes: await workbook(
          'PL-CODES',
          Array.from({ length: itemCount }, (_, index) =>
            pkg({
              order: 'PO-1',
              line: '1',
              item: `ITEM-${index}`,
              name: `P${index}`,
              qty: '1',
              unit: 'MTR',
            }),
          ),
        ),
      },
    );

    const codesPerCall = lookupItemsByCode.mock.calls.map(([, codes]) => codes.length);
    expect(codesPerCall).toEqual([masterPartyLimits.lookupIdsMax, 1]);
  });

  it('PUR-T10b TC2 uses another document number and refuses another supplier’s open lines', async () => {
    const ours = await openLine({ itemId: itemA, lineNumber: 1, orderedUnit: 'MTR' });
    const theirs = await openLine({
      itemId: itemA,
      lineNumber: 1,
      orderedUnit: 'MTR',
      supplierId: otherSupplierId,
    });
    const reader = readerFor(home().user, directory);
    const preview = await previewPackingList(reader, {
      payload: payloadOf(),
      fileBytes: await workbook('PL-OTHER', [
        pkg({ order: ours.number, line: '1', item: 'ITEM-A', name: 'P1', qty: '10', unit: 'mtr' }),
        pkg({
          order: theirs.number,
          line: '1',
          item: 'ITEM-A',
          name: 'P2',
          qty: '10',
          unit: 'MTR',
        }),
      ]),
    });
    expect(preview.supplierDocumentNumber).toBe('PL-OTHER');
    expect(preview.rows[0]?.quantity).toEqual({ value: '10', unit: 'MTR' });
    expect(preview.rows[1]?.issues[0]?.code).toBe(packingListErrors.lineNotOpen.code);
  });

  it('PUR-T10b TC3 matches a blank line number to the only open line of that item', async () => {
    const first = await openLine({ itemId: itemA, lineNumber: 1, orderedUnit: 'MTR' });
    const reader = readerFor(home().user, directory);
    expect(
      (
        await previewPackingList(reader, {
          payload: payloadOf(),
          fileBytes: await workbook('PL-1', [
            pkg({
              order: first.number,
              line: null,
              item: 'ITEM-A',
              name: 'P1',
              qty: '10',
              unit: 'MTR',
            }),
          ]),
        })
      ).rows[0]?.purchaseOrderLineId,
    ).toBe(first.lineId);
  });

  it('PUR-T10b TC4 refuses ambiguous lines, two document numbers and an order that is not open', async () => {
    const reader = readerFor(home().user, directory);
    await asUser(database, home().user, async (tx) => {
      const purchaseOrderId = await insertOrder(tx, at(), { supplierId, number: 'PO-SHARED' });
      await insertOrderLine(tx, at(), {
        purchaseOrderId,
        itemId: itemA,
        lineNumber: 1,
        orderedValue: '100',
        orderedUnit: 'MTR',
      });
      await insertOrderLine(tx, at(), {
        purchaseOrderId,
        itemId: itemA,
        lineNumber: 2,
        orderedValue: '100',
        orderedUnit: 'MTR',
      });
    });
    expect(
      (
        await previewPackingList(reader, {
          payload: payloadOf(),
          fileBytes: await workbook('PL-2', [
            pkg({
              order: 'PO-SHARED',
              line: null,
              item: 'ITEM-A',
              name: 'P1',
              qty: '10',
              unit: 'MTR',
            }),
          ]),
        })
      ).rows[0]?.issues[0]?.code,
    ).toBe(packingListErrors.lineAmbiguous.code);

    const open = await openLine({ itemId: itemA, lineNumber: 1, orderedUnit: 'MTR' });
    const draft = await openLine({
      itemId: itemA,
      lineNumber: 1,
      orderedUnit: 'MTR',
      status: 'draft',
      number: 'PO-DRAFT',
    });
    const mixedDocs = await previewPackingList(reader, {
      payload: payloadOf(),
      fileBytes: await writeXlsx([
        {
          name: 'Packages',
          headerBlock: [
            ['Supplier document number', ''],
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
            'Supplier document number',
          ],
          rows: [
            [open.number, '1', 'ITEM-A', 'P1', 'box', '10', 'MTR', 'PL-A'],
            [open.number, '1', 'ITEM-A', 'P2', 'box', '10', 'MTR', 'PL-B'],
          ],
          textColumns: [5],
        },
      ]),
    });
    expect(
      mixedDocs.rows.every((row) =>
        row.issues.some((issue) => issue.code === packingListErrors.documentsDiffer.code),
      ),
    ).toBe(true);

    expect(
      (
        await previewPackingList(reader, {
          payload: payloadOf(),
          fileBytes: await workbook('PL-DRAFT', [
            pkg({
              order: draft.number,
              line: '1',
              item: 'ITEM-A',
              name: 'P1',
              qty: '10',
              unit: 'MTR',
            }),
          ]),
        })
      ).rows[0]?.issues[0]?.code,
    ).toBe(packingListErrors.lineNotOpen.code);

    expect(
      (
        await previewPackingList(reader, {
          payload: payloadOf(),
          fileBytes: await workbook('PL-LINE', [
            pkg({
              order: open.number,
              line: '1.5',
              item: 'ITEM-A',
              name: 'P1',
              qty: '10',
              unit: 'MTR',
            }),
            pkg({
              order: open.number,
              line: '0',
              item: 'ITEM-A',
              name: 'P2',
              qty: '10',
              unit: 'MTR',
            }),
            pkg({
              order: open.number,
              line: '1a',
              item: 'ITEM-A',
              name: 'P3',
              qty: '10',
              unit: 'MTR',
            }),
          ]),
        })
      ).rows.map((row) => row.issues[0]),
    ).toEqual([
      expect.objectContaining({
        code: packingListErrors.lineNotOpen.code,
        value: '1.5',
      }),
      expect.objectContaining({
        code: packingListErrors.lineNotOpen.code,
        value: '0',
      }),
      expect.objectContaining({
        code: packingListErrors.lineNotOpen.code,
        value: '1a',
      }),
    ]);
  });

  it('PUR-T10b TC5 refuses decimals, units, float noise and a missing document', async () => {
    const first = await openLine({ itemId: itemA, lineNumber: 1, orderedUnit: 'MTR' });
    const h87 = await openLine({ itemId: itemA, lineNumber: 1, orderedUnit: 'H87' });
    const reader = readerFor(home().user, directory);
    const textBody = await workbook('PL-BAD', [
      pkg({ order: h87.number, line: '1', item: 'ITEM-A', name: 'P1', qty: '12.5', unit: 'H87' }),
      pkg({ order: h87.number, line: '1', item: 'ITEM-A', name: 'P2', qty: '10', unit: 'KGM' }),
      pkg({ order: h87.number, line: '1', item: 'ITEM-A', name: 'P3', qty: '10', unit: 'BOX' }),
      pkg({ order: h87.number, line: '9', item: 'ITEM-A', name: 'P4', qty: '10', unit: 'H87' }),
      pkg({ order: h87.number, line: '1', item: 'ITEM-B', name: 'P5', qty: '10', unit: 'H87' }),
      pkg({
        order: first.number,
        line: '1',
        item: 'ITEM-A',
        name: 'P6',
        qty: '1.0000001',
        unit: 'MTR',
      }),
      pkg({
        order: first.number,
        line: '1',
        item: 'ITEM-A',
        name: 'P7',
        qty: '0.30000000000000004',
        unit: 'MTR',
      }),
    ]);
    const body = await withPackageCell(textBody, 'P7', {
      header: 'Quantity',
      value: 0.30000000000000004,
    });
    const bad = await previewPackingList(reader, { payload: payloadOf(), fileBytes: body });
    expect(bad.readyCount + bad.refusedCount).toBe(7);
    expect(bad.rows.flatMap((row) => row.issues.map((issue) => issue.code))).toEqual(
      expect.arrayContaining([
        purchasingCommandErrors.tooManyDecimals.code,
        purchasingCommandErrors.unitNotAllowed.code,
        purchasingCommandErrors.unitUnknown.code,
        packingListErrors.lineNotOpen.code,
        packingListErrors.itemMismatch.code,
      ]),
    );
    expect(bad.rows.some((row) => row.issues.some((i) => i.value === '12.5'))).toBe(true);
    expect(bad.rows.some((row) => row.issues.some((i) => i.value === '1.0000001'))).toBe(true);
    expect(bad.rows.some((row) => row.issues.some((i) => i.value === '0.30000000000000004'))).toBe(
      true,
    );
    expect(
      (
        await previewPackingList(reader, {
          payload: payloadOf(),
          fileBytes: await workbook(null, [
            pkg({
              order: h87.number,
              line: '1',
              item: 'ITEM-A',
              name: 'P1',
              qty: '10',
              unit: 'H87',
            }),
          ]),
        })
      ).rows[0]?.issues[0]?.code,
    ).toBe(packingListErrors.documentMissing.code);
  });

  it('PUR-T10b TC6 refuses a missing required column and keeps a retired open-line unit from blocking other rows', async () => {
    const reader = readerFor(home().user, directory);
    const good = await openLine({ itemId: itemA, lineNumber: 1, orderedUnit: 'MTR' });
    const retired = await openLine({ itemId: itemB, lineNumber: 1, orderedUnit: 'OLD' });
    const units = new UnitList();
    units.add('OLD', 0, false);
    const preview = await previewPackingList(
      {
        ...reader,
        ports: {
          ...reader.ports,
          lookupUnits: units.lookup,
        },
      },
      {
        payload: payloadOf(),
        fileBytes: await workbook('PL-UNIT', [
          pkg({
            order: good.number,
            line: '1',
            item: 'ITEM-A',
            name: 'P1',
            qty: '10',
            unit: 'MTR',
          }),
          pkg({
            order: retired.number,
            line: '1',
            item: 'ITEM-B',
            name: 'P2',
            qty: '10',
            unit: 'OLD',
          }),
        ]),
      },
    );
    expect(preview.rows[0]?.outcome).toBe('ready');
    expect(preview.rows[1]?.issues[0]?.code).toBe(purchasingCommandErrors.unitUnknown.code);

    const incomplete = await writeXlsx([
      {
        name: 'Packages',
        headerBlock: [
          ['Supplier document number', 'PL-MISS'],
          ['Document date', '2026-12-01'],
        ],
        headers: ['Purchase order', 'Item code'],
        rows: [['PO-1', 'ITEM-A']],
      },
    ]);
    const incompletePreview = await previewPackingList(reader, {
      payload: payloadOf(),
      fileBytes: incomplete,
    });
    expect(incompletePreview.rows[0]?.issues[0]?.code).toBe(
      packingListErrors.mappingIncomplete.code,
    );
    expect(incompletePreview.suggestedMapping).not.toBeNull();
    expect(incompletePreview.readyCount).toBe(0);

    const firstSheet = await writeXlsx([
      {
        name: 'Sheet1',
        headers: [
          'Purchase order',
          'Order line',
          'Item code',
          'Package number',
          'Package type',
          'Quantity',
          'Unit',
          'Supplier document number',
        ],
        rows: [[good.number, '1', 'ITEM-A', 'P1', 'box', '10', 'MTR', 'PL-SHEET']],
        textColumns: [5],
      },
    ]);
    expect(
      (
        await previewPackingList(reader, {
          payload: payloadOf(),
          fileBytes: firstSheet,
        })
      ).readyCount,
    ).toBe(1);
  });

  it('PUR-T10b TC7 refuses an oversized file and a file with too many rows', async () => {
    await expect(
      previewPackingList(readerFor(home().user, directory), {
        payload: payloadOf(),
        fileBytes: new Uint8Array(packingListLimits.fileBytesMax + 1),
      }),
    ).rejects.toMatchObject({ refusalCode: packingListErrors.fileTooLarge.code });

    const header =
      'Purchase order,Order line,Item code,Package number,Package type,Quantity,Unit,Supplier document number\n';
    const row = (n: number) => `PO-1,1,ITEM-A,P${n},box,10,MTR,PL-ROWS\n`;
    const lines = Array.from({ length: packingListLimits.rowsMax + 1 }, (_, i) => row(i + 1));
    const csv = new TextEncoder().encode(header + lines.join(''));
    await expect(
      previewPackingList(readerFor(home().user, directory), {
        payload: payloadOf({ fileFormat: 'csv' }),
        fileBytes: csv,
      }),
    ).rejects.toMatchObject({ code: 'WRITE-001', fields: [{ field: 'file' }] });
  });

  it('#1312 TC2 names the rows without a weight and leaves them ready', async () => {
    const { number } = await openLine({ itemId: itemA, lineNumber: 1, orderedUnit: 'MTR' });
    const row = { order: number, line: '1', item: 'ITEM-A', qty: '10', unit: 'MTR' };
    const fileBytes = await workbook('PL-1312', [
      pkg({ ...row, name: 'P1', net: '5', gross: '6', weightUnit: 'KGM' }),
      pkg({ ...row, name: 'P2', gross: '6', weightUnit: 'KGM' }),
      pkg({ ...row, name: 'P3' }),
    ]);

    const preview = await previewPackingList(readerFor(home().user, directory), {
      payload: payloadOf(),
      fileBytes,
    });

    expect(preview.missingValues).toEqual([
      { field: 'netWeight', rowNumbers: [5, 6] },
      { field: 'grossWeight', rowNumbers: [6] },
    ]);
    expect([preview.readyCount, preview.refusedCount]).toEqual([3, 0]);
  });

  it('#1312 TC3 names the row of a weight formula that was saved without its result', async () => {
    const { number } = await openLine({ itemId: itemA, lineNumber: 1, orderedUnit: 'MTR' });
    const calculated = pkg({
      order: number,
      line: '1',
      item: 'ITEM-A',
      name: 'P1',
      qty: '10',
      unit: 'MTR',
      net: '5',
      gross: '6',
      weightUnit: 'KGM',
    });
    const fileBytes = await withPackageCell(await workbook('PL-1312', [calculated]), 'P1', {
      header: 'Net weight',
      value: { formula: 'J4-1' },
    });

    const preview = await previewPackingList(readerFor(home().user, directory), {
      payload: payloadOf(),
      fileBytes,
    });

    expect(preview.missingValues).toEqual([{ field: 'netWeight', rowNumbers: [4] }]);
  });

  it('#1312 TC4 names nothing for the weight columns a file does not have', async () => {
    const { number } = await openLine({ itemId: itemA, lineNumber: 1, orderedUnit: 'MTR' });
    const weightColumns = 3;
    const row = pkg({
      order: number,
      line: '1',
      item: 'ITEM-A',
      name: 'P1',
      qty: '10',
      unit: 'MTR',
    });
    const fileBytes = await writeXlsx([
      {
        name: 'Packages',
        headerBlock: [['Supplier document number', 'PL-1312'], ['Document date']],
        headers: headers.slice(0, -weightColumns),
        rows: [row.slice(0, -weightColumns)],
      },
    ]);

    const preview = await previewPackingList(readerFor(home().user, directory), {
      payload: payloadOf(),
      fileBytes,
    });

    expect(preview.missingValues).toEqual([]);
    expect(preview.readyCount).toBe(1);
  });

  it('#1326 TC2 reads the weights and the document whose headings differ in capitals', async () => {
    const { number } = await openLine({ itemId: itemA, lineNumber: 1, orderedUnit: 'MTR' });
    const row = pkg({
      order: number,
      line: '1',
      item: 'ITEM-A',
      name: 'P1',
      qty: '10',
      unit: 'MTR',
      net: '5',
      gross: '6',
      weightUnit: 'KGM',
    });
    const fileBytes = await writeXlsx([
      {
        name: 'Packages',
        headerBlock: [
          ['SUPPLIER DOCUMENT NUMBER', 'PL-1326'],
          ['Document Date', '2026-12-01'],
        ],
        headers: [...headers.map((header) => header.toUpperCase()), 'Remarks'],
        rows: [[...row, 'fragile']],
      },
    ]);

    const preview = await previewPackingList(readerFor(home().user, directory), {
      payload: payloadOf(),
      fileBytes,
    });

    expect(preview).toMatchObject({
      supplierDocumentNumber: 'PL-1326',
      supplierDocumentDate: '2026-12-01',
      mapping: { fields: { netWeight: 'NET WEIGHT', grossWeight: 'GROSS WEIGHT' } },
      missingValues: [],
      unusedHeaders: ['Remarks'],
      readyCount: 1,
    });
  });

  it('#1326 TC2 reads an attribute whose heading differs in capitals', async () => {
    const { number } = await openLine({ itemId: itemA, lineNumber: 1, orderedUnit: 'MTR' });
    const row = { order: number, line: '1', item: 'ITEM-A', name: 'P1', qty: '10', unit: 'MTR' };
    const fileBytes = await writeXlsx([
      {
        name: 'Packages',
        headerBlock: [['Supplier document number', 'PL-1326'], ['Document date']],
        headers: [...headers, 'ACTUAL LENGTH (MTR)', 'Dyed on'],
        rows: [[...pkg({ ...row, type: 'roll' }), '12.5', '2026-12-01']],
      },
    ]);

    const { preview, readyPackages } = await previewPackingListForCommit(
      readerFor(home().user, directory),
      { payload: payloadOf(), fileBytes },
    );

    expect(preview.unusedHeaders).toEqual([]);
    expect(readyPackages.get(4)?.attributes).toContainEqual(
      expect.objectContaining({ code: 'actual_length', value: '12.5' }),
    );
  });

  it('#1326 TC2 reads a confirmed heading that the next file writes in capitals', async () => {
    const { number } = await openLine({ itemId: itemA, lineNumber: 1, orderedUnit: 'MTR' });
    const row = { order: number, line: '1', item: 'ITEM-A', qty: '10', unit: 'MTR' };
    const fileBytes = await writeXlsx([
      {
        name: 'Packages',
        headerBlock: [['Supplier document number', 'PL-1326'], ['Document date']],
        headers: headers.map((header) => (header === 'Net weight' ? 'NET WT' : header)),
        rows: [pkg({ ...row, name: 'P1', net: '5', gross: '6', weightUnit: 'KGM' })],
      },
    ]);

    const preview = await previewPackingList(readerFor(home().user, directory), {
      payload: payloadOf({ mapping: { fields: { netWeight: 'Net Wt' }, attributes: {} } }),
      fileBytes,
    });

    expect(preview.mapping.fields.netWeight).toBe('NET WT');
    expect(preview.missingValues).toEqual([]);
  });

  it.each([
    { stated: '2026-12-01', shown: '2026-12-01' },
    { stated: null, shown: null },
  ])('#1312 TC7 shows $shown for the document date $stated', async ({ stated, shown }) => {
    const { number } = await openLine({ itemId: itemA, lineNumber: 1, orderedUnit: 'MTR' });
    const row = pkg({
      order: number,
      line: '1',
      item: 'ITEM-A',
      name: 'P1',
      qty: '10',
      unit: 'MTR',
    });

    const preview = await previewPackingList(readerFor(home().user, directory), {
      payload: payloadOf(),
      fileBytes: await workbook('PL-1312', [row], stated),
    });

    expect(preview.supplierDocumentDate).toBe(shown);
  });

  it('PUR-T10b TC8 writes no expected receipt and no command receipt', async () => {
    const first = await openLine({ itemId: itemA, lineNumber: 1, orderedUnit: 'MTR' });
    await assertPreviewWritesNothing('PL-CLEAN', first.number);
  });

  it('PUR-T10b2 TC2 answers packing_list_mapping_incomplete with suggestedMapping and writes nothing', async () => {
    const reader = readerFor(home().user, directory);
    const beforeReceipts = await asUser(database, home().user, (tx) =>
      tx.select({ id: expectedReceipt.id }).from(expectedReceipt),
    );
    const beforeCommands = await leftBehind(home().user);
    const fileBytes = await writeXlsx([
      {
        name: 'Packages',
        headerBlock: [
          ['Supplier document number', 'PL-SUGGEST'],
          ['Document date', '2026-12-01'],
        ],
        headers: ['Purchase order', 'Item code', 'Package number', 'Package type', 'Qty', 'Unit'],
        rows: [['PO-1', 'ITEM-A', 'P1', 'box', '10', 'MTR']],
      },
    ]);
    const preview = await previewPackingList(reader, { payload: payloadOf(), fileBytes });
    expect(preview.suggestedMapping?.fields.quantity).toBe('Qty');
    expect(preview.rows.every((row) => row.outcome === 'refused')).toBe(true);
    expect(preview.rows[0]?.issues[0]?.code).toBe(packingListErrors.mappingIncomplete.code);
    expect(
      await asUser(database, home().user, (tx) =>
        tx.select({ id: expectedReceipt.id }).from(expectedReceipt),
      ),
    ).toEqual(beforeReceipts);
    expect(await leftBehind(home().user)).toEqual(beforeCommands);
  });

  it('PUR-T10b TC9 never matches another tenant’s open lines', async () => {
    const first = await openLine({ itemId: itemA, lineNumber: 1, orderedUnit: 'MTR' });
    const otherTenant = database.fixture.tenants[1]?.users.corporate;
    if (!otherTenant) {
      throw new Error('the fixture needs a second tenant');
    }
    const stranger = readerFor(otherTenant, directory);
    const preview = await previewPackingList(stranger, {
      payload: payloadOf(),
      fileBytes: await workbook('PL-TENANT', [
        pkg({ order: first.number, line: '1', item: 'ITEM-A', name: 'P1', qty: '10', unit: 'MTR' }),
      ]),
    });
    expect(preview.readyCount).toBe(0);
    expect(preview.rows[0]?.issues[0]?.code).toBe(packingListErrors.lineNotOpen.code);
  });

  it('PUR-T10c TC1 refuses unknown type, missing weight unit, length weight, zero weight, gross below net, repeat', async () => {
    const first = await openLine({ itemId: itemA, lineNumber: 1, orderedUnit: 'MTR' });
    const reader = readerFor(home().user, directory);
    const preview = await previewPackingList(reader, {
      payload: payloadOf(),
      fileBytes: await workbook('PL-PKG', [
        pkg({
          order: first.number,
          line: '1',
          item: 'ITEM-A',
          name: 'P1',
          qty: '10',
          unit: 'MTR',
          type: 'crate',
        }),
        pkg({
          order: first.number,
          line: '1',
          item: 'ITEM-A',
          name: 'P2',
          qty: '10',
          unit: 'MTR',
          net: '10',
        }),
        pkg({
          order: first.number,
          line: '1',
          item: 'ITEM-A',
          name: 'P3',
          qty: '10',
          unit: 'MTR',
          net: '10',
          weightUnit: 'MTR',
        }),
        pkg({
          order: first.number,
          line: '1',
          item: 'ITEM-A',
          name: 'P4',
          qty: '10',
          unit: 'MTR',
          net: '0',
          weightUnit: 'KGM',
        }),
        pkg({
          order: first.number,
          line: '1',
          item: 'ITEM-A',
          name: 'P5',
          qty: '10',
          unit: 'MTR',
          gross: '-1',
          weightUnit: 'KGM',
        }),
        pkg({
          order: first.number,
          line: '1',
          item: 'ITEM-A',
          name: 'P6',
          qty: '10',
          unit: 'MTR',
          net: '12',
          gross: '11',
          weightUnit: 'KGM',
        }),
        pkg({
          order: first.number,
          line: '1',
          item: 'ITEM-A',
          name: 'P7',
          qty: '10',
          unit: 'MTR',
        }),
        pkg({
          order: first.number,
          line: '1',
          item: 'ITEM-A',
          name: 'P7',
          qty: '10',
          unit: 'MTR',
        }),
      ]),
    });
    expect(preview.rows.map((row) => row.issues[0]?.code)).toEqual([
      purchasingCommandErrors.packageTypeUnknown.code,
      packingListErrors.weightUnitMissing.code,
      purchasingCommandErrors.unitNotAllowed.code,
      'invalid',
      'invalid',
      purchasingCommandErrors.grossBelowNet.code,
      undefined,
      'invalid',
    ]);
    expect(preview.rows[2]?.issues[0]).toMatchObject({ field: 'weightUnit', value: 'MTR' });
    expect(preview.rows[3]?.issues[0]).toMatchObject({
      field: 'netWeight',
      message: inventoryCommandMessages.quantityPositive,
      value: '0',
    });
    expect(preview.rows[4]?.issues[0]).toMatchObject({
      field: 'grossWeight',
      message: inventoryCommandMessages.quantityPositive,
      value: '-1',
    });
    expect(preview.rows[7]?.issues[0]?.message).toBe(purchasingMessages.packageNumberRepeated);
  });

  it('PUR-T10c TC1 refuses unknown, inactive and over-precise weight units and a lone gross without a unit', async () => {
    const first = await openLine({ itemId: itemA, lineNumber: 1, orderedUnit: 'MTR' });
    const units = new UnitList();
    units.add('OLD', 3, false);
    const baseReader = readerFor(home().user, directory);
    const reader = {
      ...baseReader,
      ports: {
        ...baseReader.ports,
        lookupUnits: units.lookup,
      },
    };
    const preview = await previewPackingList(reader, {
      payload: payloadOf(),
      fileBytes: await workbook('PL-WT', [
        pkg({
          order: first.number,
          line: '1',
          item: 'ITEM-A',
          name: 'P1',
          qty: '10',
          unit: 'MTR',
          net: '10',
          weightUnit: 'BOX',
        }),
        pkg({
          order: first.number,
          line: '1',
          item: 'ITEM-A',
          name: 'P2',
          qty: '10',
          unit: 'MTR',
          net: '10',
          weightUnit: 'OLD',
        }),
        pkg({
          order: first.number,
          line: '1',
          item: 'ITEM-A',
          name: 'P3',
          qty: '10',
          unit: 'MTR',
          net: '1.2345678',
          weightUnit: 'KGM',
        }),
        pkg({
          order: first.number,
          line: '1',
          item: 'ITEM-A',
          name: 'P4',
          qty: '10',
          unit: 'MTR',
          gross: '10',
        }),
      ]),
    });
    expect(preview.rows[0]?.issues[0]).toMatchObject({
      code: purchasingCommandErrors.unitUnknown.code,
      field: 'weightUnit',
      value: 'BOX',
    });
    expect(preview.rows[1]?.issues[0]).toMatchObject({
      code: purchasingCommandErrors.unitUnknown.code,
      field: 'weightUnit',
      value: 'OLD',
    });
    expect(preview.rows[2]?.issues[0]).toMatchObject({
      code: purchasingCommandErrors.tooManyDecimals.code,
      field: 'netWeight',
      value: '1.2345678',
    });
    expect(preview.rows[2]?.issues).toHaveLength(1);
    expect(preview.rows[3]?.issues[0]).toMatchObject({
      code: packingListErrors.weightUnitMissing.code,
      field: 'grossWeight',
      value: '10',
    });
  });

  it('PUR-T10c TC3 refuses 46 beyond tolerance and passes 45 with open and already declared', async () => {
    const first = await openLine({ itemId: itemA, lineNumber: 1, orderedUnit: 'MTR' });
    await asUser(database, home().user, async (tx) => {
      const expectedReceiptId = await insertExpectedReceipt(tx, at(), {
        supplierId,
        status: 'draft',
        supplierDocumentRef: 'OTHER-60',
      });
      await tx.insert(expectedReceiptLine).values({
        id: uuidv7(),
        tenantId: home().tenant.id,
        branchId: home().branch.id,
        createdBy: home().user.id,
        updatedBy: home().user.id,
        expectedReceiptId,
        purchaseOrderLineId: first.lineId,
        quantityValue: '60',
        quantityUnit: 'MTR',
      });
    });
    const reader = readerFor(home().user, directory);
    const over = await previewPackingList(reader, {
      payload: payloadOf(),
      fileBytes: await workbook('PL-OVER', [
        pkg({ order: first.number, line: '1', item: 'ITEM-A', name: 'P1', qty: '46', unit: 'MTR' }),
      ]),
    });
    expect(over.rows[0]?.issues[0]?.code).toBe(
      purchasingCommandErrors.declaredBeyondTolerance.code,
    );
    expect(over.rows[0]?.issues[0]?.message).toContain('46 MTR with 60 already declared, 100 open');
    expect(over.rows[0]?.issues[0]?.value).toBe('46');
    expect(over.lines[0]).toEqual(
      expect.objectContaining({
        openQuantity: { value: '100', unit: 'MTR' },
        alreadyDeclared: { value: '60', unit: 'MTR' },
      }),
    );

    const twoRows = await previewPackingList(reader, {
      payload: payloadOf(),
      fileBytes: await workbook('PL-OVER-2', [
        pkg({ order: first.number, line: '1', item: 'ITEM-A', name: 'P1', qty: '23', unit: 'MTR' }),
        pkg({ order: first.number, line: '1', item: 'ITEM-A', name: 'P2', qty: '23', unit: 'MTR' }),
      ]),
    });
    expect(twoRows.rows.map((row) => row.issues[0]?.code)).toEqual([
      purchasingCommandErrors.declaredBeyondTolerance.code,
      purchasingCommandErrors.declaredBeyondTolerance.code,
    ]);
    expect(twoRows.rows.map((row) => row.issues[0]?.value)).toEqual(['23', '23']);
    expect(twoRows.lines[0]).toEqual(
      expect.objectContaining({
        openQuantity: { value: '100', unit: 'MTR' },
        alreadyDeclared: { value: '60', unit: 'MTR' },
        packageCount: 2,
      }),
    );

    const within = await previewPackingList(reader, {
      payload: payloadOf(),
      fileBytes: await workbook('PL-OK', [
        pkg({ order: first.number, line: '1', item: 'ITEM-A', name: 'P1', qty: '45', unit: 'MTR' }),
      ]),
    });
    expect(within.readyCount).toBe(1);
    expect(within.lines[0]).toEqual(
      expect.objectContaining({
        openQuantity: { value: '100', unit: 'MTR' },
        alreadyDeclared: { value: '60', unit: 'MTR' },
      }),
    );
  });

  it('PUR-T10c TC4 fills liveReceipt for this document and clears it after void', async () => {
    const first = await openLine({ itemId: itemA, lineNumber: 1, orderedUnit: 'MTR' });
    const liveId = await asUser(database, home().user, (tx) =>
      insertExpectedReceipt(tx, at(), {
        supplierId,
        status: 'draft',
        supplierDocumentRef: 'PL-LIVE',
        number: 'ER-LIVE',
      }),
    );
    const reader = readerFor(home().user, directory);
    const file = await workbook('PL-LIVE', [
      pkg({ order: first.number, line: '1', item: 'ITEM-A', name: 'P1', qty: '10', unit: 'MTR' }),
    ]);
    const live = await previewPackingList(reader, { payload: payloadOf(), fileBytes: file });
    expect(live.liveReceipt).toEqual({ id: liveId, number: 'ER-LIVE', status: 'draft' });
    await asUser(database, home().user, (tx) =>
      tx.update(expectedReceipt).set({ status: 'voided' }).where(eq(expectedReceipt.id, liveId)),
    );
    expect(
      (await previewPackingList(reader, { payload: payloadOf(), fileBytes: file })).liveReceipt,
    ).toBeNull();
  });

  it('PUR-T10c TC5 writes no expected receipt and no command receipt', async () => {
    const first = await openLine({ itemId: itemA, lineNumber: 1, orderedUnit: 'MTR' });
    await assertPreviewWritesNothing('PL-CHECK', first.number);
  });

  it('#316 TC1 refuses a bad date, over-precise decimal and missing required attribute by name', async () => {
    const first = await openLine({ itemId: itemA, lineNumber: 1, orderedUnit: 'MTR' });
    const reader = readerFor(home().user, directory);
    const attributeHeaders = [...headers, 'Actual length (MTR)', 'Dyed on'];
    const rollRow = (
      name: string,
      length: string | null,
      dyedOn: string | null,
    ): (string | null)[] => [
      ...pkg({
        order: first.number,
        line: '1',
        item: 'ITEM-A',
        name,
        qty: '10',
        unit: 'MTR',
        type: 'roll',
      }),
      length,
      dyedOn,
    ];
    const preview = await previewPackingList(reader, {
      payload: payloadOf(),
      fileBytes: await writeXlsx([
        {
          name: 'Packages',
          headerBlock: [
            ['Supplier document number', 'PL-ATTR'],
            ['Document date', '2026-12-01'],
          ],
          headers: attributeHeaders,
          rows: [
            rollRow('P1', '12.5', '31/12/2026'),
            rollRow('P2', '1.1234567', '2026-12-01'),
            rollRow('P3', null, '2026-12-01'),
          ],
          textColumns: [6, 11],
        },
      ]),
    });
    expect(preview.rows[0]?.issues[0]).toMatchObject({
      code: purchasingCommandErrors.packageAttributeInvalid.code,
      field: 'dyed_on',
      value: '31/12/2026',
    });
    expect(preview.rows[1]?.issues[0]).toMatchObject({
      code: purchasingCommandErrors.packageAttributeInvalid.code,
      field: 'actual_length',
      value: '1.1234567',
    });
    expect(preview.rows[2]?.issues[0]).toMatchObject({
      code: purchasingCommandErrors.packageAttributeMissing.code,
      field: 'actual_length',
    });
  });

  it('#316 TC2 a clean row with every attribute stays ready with values exactly as in the file', async () => {
    const first = await openLine({ itemId: itemA, lineNumber: 1, orderedUnit: 'MTR' });
    const reader = readerFor(home().user, directory);
    const attributeHeaders = [...headers, 'Actual length (MTR)', 'Dyed on'];
    const preview = await previewPackingList(reader, {
      payload: payloadOf(),
      fileBytes: await writeXlsx([
        {
          name: 'Packages',
          headerBlock: [
            ['Supplier document number', 'PL-ATTR-OK'],
            ['Document date', '2026-12-01'],
          ],
          headers: attributeHeaders,
          rows: [
            [
              ...pkg({
                order: first.number,
                line: '1',
                item: 'ITEM-A',
                name: 'P1',
                qty: '10',
                unit: 'MTR',
                type: 'roll',
              }),
              '12.500000',
              '2026-12-01',
            ],
          ],
          textColumns: [6, 11],
        },
      ]),
    });
    expect(preview.readyCount).toBe(1);
    expect(preview.rows[0]?.outcome).toBe('ready');
    expect(preview.rows[0]?.issues).toEqual([]);
    expect(preview.rows[0]?.quantity).toEqual({ value: '10', unit: 'MTR' });
  });
});
