import ExcelJS from 'exceljs';
import {
  itemMasterMessages,
  orderImportErrors,
  orderImportLimits,
  purchasingCommandErrors,
} from '@loomtiq/contracts';
import { writeXlsx } from '@loomtiq/migration';
import { executeCommand } from '@loomtiq/write';
import { previewPurchaseOrderImport } from '../../application/purchase-order-import-preview';
import { importPurchaseOrderCommand, purchaseOrderSourceCommandId } from '../../index';
import { purchaseOrder } from '../../infra/schema';
import {
  ALL_KEYS,
  callerWith,
  createSeries,
  database,
  Directory,
  home,
  leftBehind,
  optionsFor,
  orderLineOf,
  readAs,
  readerFor,
  UnitList,
} from './command-fixture';

const directory = new Directory();
const supplierId = directory.add('SUP-1');
directory.add('SUP-OFF', false);
const itemId = directory.add('ITEM-1');
directory.add('ITEM-OFF', false);

const headers = [
  'Order number',
  'Order date',
  'Supplier',
  'Currency',
  'Item code',
  'Quantity',
  'Unit',
  'Expected date',
  'Unit price',
  'Line note',
];
const payloadOf = (overrides: Record<string, unknown> = {}) => ({
  sourceSystemKey: 'oms' as const,
  fileFormat: 'xlsx' as const,
  decimalSeparator: '.' as const,
  dateFormat: 'YYYY-MM-DD' as const,
  ...overrides,
});
const workbook = (rows: (string | null)[][]) =>
  writeXlsx([{ name: 'Orders', headers, rows, textColumns: [5, 8] }]);
const line = (args: {
  order: string;
  date: string;
  supplier: string;
  item: string;
  qty: string;
  unit: string;
}) => [
  args.order,
  args.date,
  args.supplier,
  null,
  args.item,
  args.qty,
  args.unit,
  null,
  null,
  null,
];

describe('purchase order import preview', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
  });

  it('#288 TC1 refuses unknown, inactive and too-precise codes on the row and writes nothing', async () => {
    const reader = readerFor(home().user, directory);
    const before = await leftBehind(home().user);
    const beforeOrders = await readAs(home().user, (tx) => tx.select().from(purchaseOrder));
    const preview = await previewPurchaseOrderImport(
      { ...reader, ports: { ...reader.ports, lookupUnits: new UnitList().lookup } },
      {
        payload: payloadOf(),
        fileBytes: await workbook([
          line({
            order: 'PO-U',
            date: '2026-12-01',
            supplier: 'NOPE',
            item: 'ITEM-1',
            qty: '10',
            unit: 'EA',
          }),
          line({
            order: 'PO-I',
            date: '2026-12-01',
            supplier: 'SUP-OFF',
            item: 'ITEM-1',
            qty: '10',
            unit: 'EA',
          }),
          line({
            order: 'PO-X',
            date: '2026-12-01',
            supplier: 'SUP-1',
            item: 'GONE',
            qty: '10',
            unit: 'EA',
          }),
          line({
            order: 'PO-Y',
            date: '2026-12-01',
            supplier: 'SUP-1',
            item: 'ITEM-OFF',
            qty: '10',
            unit: 'EA',
          }),
          line({
            order: 'PO-Z',
            date: '2026-12-01',
            supplier: 'SUP-1',
            item: 'ITEM-1',
            qty: '10',
            unit: 'BOX',
          }),
          line({
            order: 'PO-P',
            date: '2026-12-01',
            supplier: 'SUP-1',
            item: 'ITEM-1',
            qty: '1.5',
            unit: 'H87',
          }),
        ]),
      },
    );
    expect(preview.rows.map((row) => row.issues[0])).toEqual([
      expect.objectContaining({
        code: orderImportErrors.supplierUnknown.code,
        field: 'supplierCode',
        value: 'NOPE',
      }),
      expect.objectContaining({
        code: purchasingCommandErrors.supplierInactive.code,
        field: 'supplierCode',
        value: 'SUP-OFF',
      }),
      expect.objectContaining({
        code: orderImportErrors.itemUnknown.code,
        field: 'itemCode',
        value: 'GONE',
      }),
      expect.objectContaining({
        code: 'invalid',
        field: 'itemCode',
        message: itemMasterMessages.itemInactive,
        value: 'ITEM-OFF',
      }),
      expect.objectContaining({
        code: purchasingCommandErrors.unitUnknown.code,
        field: 'unit',
        value: 'BOX',
      }),
      expect.objectContaining({
        code: purchasingCommandErrors.tooManyDecimals.code,
        field: 'quantity',
        value: '1.5',
      }),
    ]);
    expect(await leftBehind(home().user)).toEqual(before);
    expect(await readAs(home().user, (tx) => tx.select().from(purchaseOrder))).toEqual(
      beforeOrders,
    );
  });

  it("#288 TC3 shows already_arrived with the existing order number; another system's id is not", async () => {
    const source = { systemKey: 'oms', externalId: '4500001' };
    const imported = await executeCommand(
      await callerWith(home().user, ALL_KEYS),
      importPurchaseOrderCommand(optionsFor(home(), directory)),
      {
        commandId: purchaseOrderSourceCommandId(source),
        supplierId,
        orderDate: '2026-12-01',
        currency: null,
        note: null,
        source,
        lines: [orderLineOf(itemId, '10', 'EA')],
      },
    );
    const otherSource = { systemKey: 'erp', externalId: '4500001' };
    await executeCommand(
      await callerWith(home().user, ALL_KEYS),
      importPurchaseOrderCommand(optionsFor(home(), directory)),
      {
        commandId: purchaseOrderSourceCommandId(otherSource),
        supplierId,
        orderDate: '2026-12-01',
        currency: null,
        note: null,
        source: otherSource,
        lines: [orderLineOf(itemId, '10', 'EA')],
      },
    );
    const preview = await previewPurchaseOrderImport(readerFor(home().user, directory), {
      payload: payloadOf(),
      fileBytes: await workbook([
        line({
          order: '4500001',
          date: '2026-12-01',
          supplier: 'SUP-1',
          item: 'ITEM-1',
          qty: '10',
          unit: 'EA',
        }),
      ]),
    });
    expect(preview.alreadyArrivedCount).toBe(1);
    expect(preview.orders[0]).toEqual(
      expect.objectContaining({
        orderNumber: '4500001',
        outcome: 'already_arrived',
        existingOrder: { id: imported.data.purchaseOrderId, number: imported.data.number },
      }),
    );
    const otherSystemPreview = await previewPurchaseOrderImport(readerFor(home().user, directory), {
      payload: payloadOf({ sourceSystemKey: 'wms' }),
      fileBytes: await workbook([
        line({
          order: '4500001',
          date: '2026-12-01',
          supplier: 'SUP-1',
          item: 'ITEM-1',
          qty: '10',
          unit: 'EA',
        }),
      ]),
    });
    expect(otherSystemPreview.alreadyArrivedCount).toBe(0);
    expect(otherSystemPreview.orders[0]).toEqual(
      expect.objectContaining({ orderNumber: '4500001', outcome: 'new', existingOrder: null }),
    );
  });

  it('#288 TC4 refuses too large, unreadable, missing column and over-limit files', async () => {
    const reader = readerFor(home().user, directory);
    await expect(
      previewPurchaseOrderImport(reader, {
        payload: payloadOf(),
        fileBytes: new Uint8Array(orderImportLimits.fileBytesMax + 1),
      }),
    ).rejects.toMatchObject({ refusalCode: orderImportErrors.fileTooLarge.code });
    await expect(
      previewPurchaseOrderImport(reader, {
        payload: payloadOf(),
        fileBytes: new Uint8Array([1, 2, 3]),
      }),
    ).rejects.toMatchObject({ refusalCode: orderImportErrors.fileUnreadable.code });
    await expect(
      previewPurchaseOrderImport(reader, {
        payload: payloadOf(),
        fileBytes: await writeXlsx([
          {
            name: 'Orders',
            headers: ['Order number', 'Order date', 'Supplier', 'Item code'],
            rows: [['PO-1', '2026-12-01', 'SUP-1', 'ITEM-1']],
          },
        ]),
      }),
    ).rejects.toMatchObject({ refusalCode: orderImportErrors.columnMissing.code });
    const header =
      'Order number,Order date,Supplier,Currency,Item code,Quantity,Unit,Expected date,Unit price,Line note\n';
    const rows = Array.from(
      { length: orderImportLimits.ordersMax + 1 },
      (_, i) => `PO-${i + 1},2026-12-01,SUP-1,,ITEM-1,10,EA,,,\n`,
    );
    await expect(
      previewPurchaseOrderImport(reader, {
        payload: payloadOf({ fileFormat: 'csv' }),
        fileBytes: new TextEncoder().encode(header + rows.join('')),
      }),
    ).rejects.toMatchObject({ refusalCode: orderImportErrors.tooManyOrders.code });
  });

  it('#1312 TC3 names the row of a price formula that was saved without its result', async () => {
    const book = new ExcelJS.Workbook();
    const priced = ['PO-F', '2026-12-01', 'SUP-1', 'USD', 'ITEM-1', '10', 'EA', '2026-12-20'];
    book.addWorksheet('Orders').addRows([headers, [...priced, { formula: '5/2' }]]);

    const preview = await previewPurchaseOrderImport(readerFor(home().user, directory), {
      payload: payloadOf(),
      fileBytes: new Uint8Array(await book.xlsx.writeBuffer()),
    });

    expect(preview.missingValues).toEqual([{ field: 'unitPrice', rowNumbers: [2] }]);
    expect(preview.readyCount).toBe(1);
  });

  it('#1326 TC1 reads a price and a date whose headings differ in capitals and spaces', async () => {
    const otherHeadings = headers.map((header) => ` ${header.toUpperCase().replace(' ', '  ')} `);
    const priced = ['PO-H', '2026-12-01', 'SUP-1', 'USD', 'ITEM-1', '10', 'EA', '2026-12-20'];
    const fileBytes = await writeXlsx([
      { name: 'Orders', headers: otherHeadings, rows: [[...priced, '2.50', null]] },
    ]);

    const preview = await previewPurchaseOrderImport(readerFor(home().user, directory), {
      payload: payloadOf(),
      fileBytes,
    });

    expect(preview.readyCount).toBe(1);
    expect(preview.missingValues).toEqual([]);
    expect(preview.unusedHeadings).toEqual([]);
  });

  it('#288 TC5 writes no purchase order and no command receipt', async () => {
    const reader = readerFor(home().user, directory);
    const beforeOrders = await readAs(home().user, (tx) => tx.select().from(purchaseOrder));
    const beforeCommands = await leftBehind(home().user);
    const preview = await previewPurchaseOrderImport(reader, {
      payload: payloadOf(),
      fileBytes: await workbook([
        line({
          order: 'PO-NEW',
          date: '2026-12-01',
          supplier: 'SUP-1',
          item: 'ITEM-1',
          qty: '10',
          unit: 'EA',
        }),
      ]),
    });
    expect(preview.readyCount).toBe(1);
    expect(preview.newOrderCount).toBe(1);
    expect(await readAs(home().user, (tx) => tx.select().from(purchaseOrder))).toEqual(
      beforeOrders,
    );
    expect(await leftBehind(home().user)).toEqual(beforeCommands);
  });
});
