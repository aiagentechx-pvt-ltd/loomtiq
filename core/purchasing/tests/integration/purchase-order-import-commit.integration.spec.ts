import { uuidv7 } from '@loomtiq/db';
import { orderImportErrors } from '@loomtiq/contracts';
import { writeXlsx } from '@loomtiq/migration';
import { executeCommand } from '@loomtiq/write';
import { commitPurchaseOrderImport } from '../../application/purchase-order-import-commit';
import { importPurchaseOrderCommand } from '../../index';
import { purchaseOrder, purchaseOrderLine } from '../../infra/schema';
import {
  ALL_KEYS,
  callerWith,
  createSeries,
  database,
  Directory,
  EntryLimits,
  home,
  optionsFor,
  orderLineOf,
  readAs,
  readerFor,
} from './command-fixture';

const directory = new Directory();
const supplierId = directory.add('SUP-1');
const itemId = directory.add('ITEM-1');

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

const payloadOf = () => ({
  sourceSystemKey: 'oms' as const,
  fileFormat: 'xlsx' as const,
  decimalSeparator: '.' as const,
  dateFormat: 'YYYY-MM-DD' as const,
});

const line = (args: { order: string; item?: string; qty?: string }) => [
  args.order,
  '2026-12-01',
  'SUP-1',
  null,
  args.item ?? 'ITEM-1',
  args.qty ?? '10',
  'EA',
  null,
  null,
  null,
];

const workbook = (rows: (string | null)[][]) =>
  writeXlsx([{ name: 'Orders', headers, rows, textColumns: [5, 8] }]);

async function commitOf(rows: (string | null)[][], limits = new EntryLimits()) {
  const reader = readerFor(home().user, directory);
  return commitPurchaseOrderImport({
    reader: { ...reader, ports: { ...reader.ports, entryDecimals: limits.read } },
    writer: await callerWith(home().user, ALL_KEYS),
    options: optionsFor(home(), directory, { limits }),
    payload: payloadOf(),
    fileBytes: await workbook(rows),
  });
}

const storedOrders = () => readAs(home().user, (tx) => tx.select().from(purchaseOrder));

describe('committing a purchase order import', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
  });

  it('#289 TC1 a clean two-order file gives two confirmed orders, each created', async () => {
    const result = await commitOf([
      line({ order: '4500001' }),
      line({ order: '4500002', qty: '5' }),
    ]);
    expect(result.orders).toEqual([
      expect.objectContaining({
        orderNumber: '4500001',
        outcome: 'created',
        purchaseOrderId: expect.any(String),
        number: expect.stringMatching(/^PO-/),
        issue: null,
      }),
      expect.objectContaining({
        orderNumber: '4500002',
        outcome: 'created',
        purchaseOrderId: expect.any(String),
        number: expect.stringMatching(/^PO-/),
        issue: null,
      }),
    ]);
    expect(result.orders[0]?.purchaseOrderId).not.toBe(result.orders[1]?.purchaseOrderId);
    const stored = await storedOrders();
    expect(stored).toHaveLength(2);
    expect(stored.map((row) => row.status).sort()).toEqual(['confirmed', 'confirmed']);
    expect(stored.map((row) => row.sourceExternalId).sort()).toEqual(['4500001', '4500002']);
  });

  it('#289 TC2 the same file again: each replayed, none duplicated', async () => {
    const first = await commitOf([line({ order: '4500001' }), line({ order: '4500002' })]);
    const second = await commitOf([line({ order: '4500001' }), line({ order: '4500002' })]);
    expect(second.orders).toEqual([
      expect.objectContaining({
        orderNumber: '4500001',
        outcome: 'replayed',
        purchaseOrderId: first.orders[0]?.purchaseOrderId,
        number: first.orders[0]?.number,
        issue: null,
      }),
      expect.objectContaining({
        orderNumber: '4500002',
        outcome: 'replayed',
        purchaseOrderId: first.orders[1]?.purchaseOrderId,
        number: first.orders[1]?.number,
        issue: null,
      }),
    ]);
    expect(await storedOrders()).toHaveLength(2);
  });

  it('#1326 TC1 saves a price and a date whose headings differ in capitals and spaces', async () => {
    const otherHeaders = headers.map((header) => ` ${header.toUpperCase().replace(' ', '  ')} `);
    const priced = ['PO-H', '2026-12-01', 'SUP-1', 'USD', 'ITEM-1', '10', 'EA', '2026-12-20'];

    await commitPurchaseOrderImport({
      reader: readerFor(home().user, directory),
      writer: await callerWith(home().user, ALL_KEYS),
      options: optionsFor(home(), directory),
      payload: payloadOf(),
      fileBytes: await writeXlsx([
        { name: 'Orders', headers: otherHeaders, rows: [[...priced, '2.50', null]] },
      ]),
    });

    const lines = await readAs(home().user, (tx) => tx.select().from(purchaseOrderLine));
    expect(lines).toEqual([
      expect.objectContaining({
        expectedDate: '2026-12-20',
        unitPriceAmount: '2.500000',
        unitPriceCurrency: 'USD',
      }),
    ]);
  });

  it('#1292 TC5 replays an arrived order and takes a new one after the branch was connected', async () => {
    const arrived = line({ order: '4500001', qty: '1.235' });
    await commitOf([arrived]);

    const { orders } = await commitOf(
      [arrived, line({ order: '4500002', qty: '1.23' })],
      new EntryLimits().connect({ EA: 2 }),
    );

    expect(orders.map((order) => order.outcome)).toEqual(['replayed', 'created']);
  });

  it('#289 TC3 one refused row: order_rows_refused and nothing written', async () => {
    await expect(
      commitOf([line({ order: '4500001' }), line({ order: '4500002', item: 'GONE' })]),
    ).rejects.toMatchObject({
      refusalCode: orderImportErrors.rowsRefused.code,
    });
    expect(await storedOrders()).toHaveLength(0);
  });

  it('#289 TC4 one order failing on a race: the others arrive; the failed one is refused with its issue', async () => {
    const raced = { systemKey: 'oms', externalId: '4500002' };
    await executeCommand(
      await callerWith(home().user, ALL_KEYS),
      importPurchaseOrderCommand(optionsFor(home(), directory)),
      {
        commandId: uuidv7(),
        supplierId,
        orderDate: '2026-12-01',
        currency: null,
        note: null,
        source: raced,
        lines: [orderLineOf(itemId, '10', 'EA')],
      },
    );
    const result = await commitOf([line({ order: '4500001' }), line({ order: '4500002' })]);
    expect(result.orders).toEqual([
      expect.objectContaining({
        orderNumber: '4500001',
        outcome: 'created',
        purchaseOrderId: expect.any(String),
        number: expect.stringMatching(/^PO-/),
        issue: null,
      }),
      expect.objectContaining({
        orderNumber: '4500002',
        outcome: 'refused',
        purchaseOrderId: null,
        number: null,
        issue: {
          code: orderImportErrors.alreadyArrived.code,
          field: 'source.externalId',
          message: orderImportErrors.alreadyArrived.message,
          value: '4500002',
        },
      }),
    ]);
    const stored = await storedOrders();
    expect(stored).toHaveLength(2);
    expect(stored.map((row) => row.sourceExternalId).sort()).toEqual(['4500001', '4500002']);
  });

  it('#530 TC9 an order changed since its first import is refused as arrived, and the others still arrive', async () => {
    await commitOf([line({ order: '4500002', qty: '10' })]);

    const result = await commitOf([
      line({ order: '4500001' }),
      line({ order: '4500002', qty: '7' }),
      line({ order: '4500003' }),
    ]);

    expect(result.orders.map((order) => [order.orderNumber, order.outcome])).toEqual([
      ['4500001', 'created'],
      ['4500002', 'refused'],
      ['4500003', 'created'],
    ]);
    expect(result.orders[1]?.issue?.code).toBe(orderImportErrors.alreadyArrived.code);
    expect(await storedOrders()).toHaveLength(3);
  });
});
