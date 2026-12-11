import ExcelJS from 'exceljs';
import { packingListErrors, packingListLimits, purchasingCommandErrors } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { writeXlsx } from '@loomtiq/migration';
import { asUser } from '@loomtiq/testing';
import { deriveCommandId } from '@loomtiq/write';
import { previewPackingList } from '../../application/packing-list-preview';
import { expectedReceipt } from '../../infra/schema';
import { database, Directory, home, leftBehind, readerFor, UnitList } from './command-fixture';
import { insertOrder, insertOrderLine } from './purchasing-fixtures';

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

const workbook = (document: string | null, rows: (string | null)[][]) =>
  writeXlsx([
    {
      name: 'Packages',
      headerBlock: [
        ['Supplier document number', document],
        ['Document date', '2026-12-01'],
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
}) => [
  args.order,
  args.line,
  args.item,
  args.name,
  'box',
  null,
  args.qty,
  args.unit,
  null,
  null,
  null,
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

/** Write one quantity cell as a real spreadsheet number (float noise). */
async function withNumericQuantity(
  bytes: Uint8Array,
  packageName: string,
  quantity: number,
): Promise<Uint8Array> {
  const book = new ExcelJS.Workbook();
  // exceljs types ask for their own Buffer type but accept any byte buffer at runtime.
  await book.xlsx.load(Buffer.from(bytes) as never);
  const sheet = book.getWorksheet('Packages');
  if (sheet === undefined) throw new Error('Packages sheet missing');
  const quantityColumn = 7;
  let target: ExcelJS.Row | undefined;
  sheet.eachRow((row) => {
    if (row.getCell(4).text === packageName) target = row;
  });
  if (target === undefined) throw new Error(`Package ${packageName} missing`);
  target.getCell(quantityColumn).value = quantity;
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
    expect(preview.commandId).toBe(deriveCommandId(supplierId, 'supplier_document:PL-100'));
    expect(
      (await previewPackingList(reader, { payload: payloadOf(), fileBytes: clean })).commandId,
    ).toBe(preview.commandId);
    const replaces = '0199b2a0-7c31-7abc-8def-000000000099';
    expect(
      (await previewPackingList(reader, { payload: payloadOf({ replaces }), fileBytes: clean }))
        .commandId,
    ).toBe(deriveCommandId(supplierId, `supplier_document:PL-100:replaces:${replaces}`));
    expect(preview.rows[0]?.quantity?.unit).toBe('MTR');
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
    expect(preview.commandId).toBe(deriveCommandId(supplierId, 'supplier_document:PL-OTHER'));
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
    const body = await withNumericQuantity(textBody, 'P7', 0.30000000000000004);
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

  it('PUR-T10b TC8 writes no expected receipt and no command receipt', async () => {
    const first = await openLine({ itemId: itemA, lineNumber: 1, orderedUnit: 'MTR' });
    const reader = readerFor(home().user, directory);
    const beforeReceipts = await asUser(database, home().user, (tx) =>
      tx.select({ id: expectedReceipt.id }).from(expectedReceipt),
    );
    const beforeCommands = await leftBehind(home().user);
    await previewPackingList(reader, {
      payload: payloadOf(),
      fileBytes: await workbook('PL-CLEAN', [
        pkg({ order: first.number, line: '1', item: 'ITEM-A', name: 'P1', qty: '10', unit: 'MTR' }),
      ]),
    });
    expect(
      await asUser(database, home().user, (tx) =>
        tx.select({ id: expectedReceipt.id }).from(expectedReceipt),
      ),
    ).toEqual(beforeReceipts);
    expect(await leftBehind(home().user)).toEqual(beforeCommands);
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
});
