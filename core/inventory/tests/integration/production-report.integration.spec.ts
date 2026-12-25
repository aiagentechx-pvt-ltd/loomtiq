import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import {
  issueToProductionCommand,
  PRODUCTION_ORDER_DOCUMENT_TYPE,
  productionReportCommand,
} from '../../index';
import {
  balance,
  itemVariantCopy,
  location,
  movement,
  movementLine,
  stockKey,
} from '../../infra/schema';
import {
  balanceOf,
  branchId,
  clerk,
  countRows,
  ports,
  qty,
  receiveStockAt,
  runCommand,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';

const database = useTestDatabase();
useFixtureDatabase(database);

function cutOrder(code: string) {
  return { type: 'cut_order', id: null, code };
}

function reportBody(
  parts: {
    consumed?: unknown[];
    produced?: unknown[];
    sourceDocument?: { type: string; id: string | null; code: string };
  },
  overrides: Record<string, unknown> = {},
) {
  return {
    commandId: uuidv7(),
    businessDate: '2026-12-03',
    sourceDocument: parts.sourceDocument ?? cutOrder('CO-100'),
    consumed: parts.consumed ?? [],
    produced: parts.produced ?? [],
    ...overrides,
  };
}

function asProduced(line: {
  itemId: string;
  toLocationId: string;
  quantity: { value: string; unit: string };
  status?: 'available' | 'quality_hold';
}) {
  return { ...line, variantId: null, status: line.status ?? 'available' };
}

/** Receive into storage, then issue onto a production floor (WIP setup for INV-T26). */
async function issueOntoFloor(input: {
  itemId: string;
  storageId: string;
  floorId: string;
  quantity: { value: string; unit: string };
}) {
  const received = await receiveStockAt(input.itemId, input.storageId, input.quantity);
  const storageKeyId = received.data.lines[0]?.toStockKeyId ?? '';
  const issued = await runCommand(issueToProductionCommand({ branchId: branchId(), ports }), {
    commandId: uuidv7(),
    businessDate: '2026-12-02',
    sourceDocument: null,
    lines: [
      {
        stockKeyId: storageKeyId,
        quantity: input.quantity,
        toLocationId: input.floorId,
      },
    ],
  });
  return issued.data.lines[0]?.toStockKeyId ?? '';
}

async function postReport(body: unknown) {
  return runCommand(productionReportCommand({ branchId: branchId(), ports }), body);
}

describe('production report', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('#1480 TC5 posts a report against a production order that a command sends, because only the public routes refuse it', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const floor = await seedLocation('production');
    const orderId = uuidv7();
    const reported = await postReport(
      reportBody({
        sourceDocument: { type: PRODUCTION_ORDER_DOCUMENT_TYPE, id: orderId, code: 'PO-1' },
        produced: [asProduced({ itemId, toLocationId: floor, quantity: qty('5', 'NAR') })],
      }),
    );
    const [posted] = await asUser(database, clerk(), (tx) =>
      tx.select().from(movement).where(eq(movement.id, reported.data.movementId)),
    );
    expect(posted).toMatchObject({
      sourceDocumentType: 'production_order',
      sourceDocumentId: orderId,
    });
  });

  it('INV-T26 TC1 consumes two WIP items and produces panels in one movement', async () => {
    const clothId = await seedItem({ unit: 'MTR' });
    const labelId = await seedItem({ unit: 'NAR' });
    const panelId = await seedItem({ unit: 'NAR' });
    const storage = await seedLocation('storage');
    const cutting = await seedLocation('production');
    const sewing = await seedLocation('production');
    const clothWip = await issueOntoFloor({
      itemId: clothId,
      storageId: storage,
      floorId: cutting,
      quantity: qty('12.5', 'MTR'),
    });
    const labelWip = await issueOntoFloor({
      itemId: labelId,
      storageId: storage,
      floorId: cutting,
      quantity: qty('40', 'NAR'),
    });

    const { data: posted } = await postReport(
      reportBody({
        sourceDocument: cutOrder('CO-CUT-7'),
        consumed: [
          { stockKeyId: clothWip, quantity: qty('12.5', 'MTR') },
          { stockKeyId: labelWip, quantity: qty('40', 'NAR') },
        ],
        produced: [
          asProduced({ itemId: panelId, toLocationId: sewing, quantity: qty('40', 'NAR') }),
        ],
      }),
    );

    expect(posted.lineIds).toHaveLength(3);
    expect(posted.consumed).toHaveLength(2);
    expect(posted.produced).toHaveLength(1);
    expect(posted.consumed[0]).toMatchObject({ fromStockKeyId: clothWip });
    expect(posted.consumed[1]).toMatchObject({ fromStockKeyId: labelWip });
    expect(await balanceOf(clothWip)).toBe('0.000000');
    expect(await balanceOf(labelWip)).toBe('0.000000');
    const panelKeyId = posted.produced[0]?.toStockKeyId ?? '';
    expect(posted.produced[0]).toMatchObject({ itemId: panelId });
    expect(await balanceOf(panelKeyId)).toBe('40.000000');

    const [header] = await asUser(database, clerk(), (tx) =>
      tx.select().from(movement).where(eq(movement.id, posted.movementId)),
    );
    expect(header).toMatchObject({
      movementType: 'production',
      sourceDocumentType: 'cut_order',
      sourceDocumentCode: 'CO-CUT-7',
    });
    const lines = await asUser(database, clerk(), (tx) =>
      tx
        .select()
        .from(movementLine)
        .where(eq(movementLine.movementId, posted.movementId))
        .orderBy(movementLine.lineNumber),
    );
    expect(lines).toHaveLength(3);
    expect(lines.map((line) => line.lineNumber)).toEqual([1, 2, 3]);

    const outputs = await asUser(database, clerk(), (tx) =>
      tx.select().from(location).where(eq(location.locationType, 'production_output')),
    );
    expect(outputs).toHaveLength(1);
    const [panelKey] = await asUser(database, clerk(), (tx) =>
      tx.select().from(stockKey).where(eq(stockKey.id, panelKeyId)),
    );
    expect(panelKey?.locationId).toBe(sewing);
  });

  it('INV-T26 TC2 posts a report with only output or only consumption', async () => {
    const panelId = await seedItem({ unit: 'NAR' });
    const sewing = await seedLocation('production');
    const outputOnly = await postReport(
      reportBody({
        produced: [
          asProduced({ itemId: panelId, toLocationId: sewing, quantity: qty('10', 'NAR') }),
        ],
      }),
    );
    expect(outputOnly.data.consumed).toHaveLength(0);
    expect(outputOnly.data.produced).toHaveLength(1);
    expect(await balanceOf(outputOnly.data.produced[0]?.toStockKeyId ?? '')).toBe('10.000000');

    const clothId = await seedItem({ unit: 'MTR' });
    const storage = await seedLocation('storage');
    const cutting = await seedLocation('production');
    const clothWip = await issueOntoFloor({
      itemId: clothId,
      storageId: storage,
      floorId: cutting,
      quantity: qty('5', 'MTR'),
    });
    const consumeOnly = await postReport(
      reportBody({
        consumed: [{ stockKeyId: clothWip, quantity: qty('5', 'MTR') }],
      }),
    );
    expect(consumeOnly.data.consumed).toHaveLength(1);
    expect(consumeOnly.data.produced).toHaveLength(0);
    expect(await balanceOf(clothWip)).toBe('0.000000');
  });

  it('INV-T26 TC3 refuses storage consumption and rolls back on insufficient stock', async () => {
    const clothId = await seedItem({ unit: 'MTR' });
    const panelId = await seedItem({ unit: 'NAR' });
    const storage = await seedLocation('storage');
    const cutting = await seedLocation('production');
    const sewing = await seedLocation('production');
    const received = await receiveStockAt(clothId, storage, qty('8', 'MTR'));
    const storageKeyId = received.data.lines[0]?.toStockKeyId ?? '';
    const beforeRoute = await countRows(movement);
    await expect(
      postReport(
        reportBody({
          consumed: [{ stockKeyId: storageKeyId, quantity: qty('1', 'MTR') }],
          produced: [
            asProduced({ itemId: panelId, toLocationId: sewing, quantity: qty('1', 'NAR') }),
          ],
        }),
      ),
    ).rejects.toMatchObject({
      fields: [
        {
          field: 'consumed.0.stockKeyId',
          message: expect.stringContaining('cannot go between these locations'),
        },
      ],
    });
    expect(await countRows(movement)).toBe(beforeRoute);

    const clothWip = await issueOntoFloor({
      itemId: clothId,
      storageId: storage,
      floorId: cutting,
      quantity: qty('3', 'MTR'),
    });
    const beforeStock = await countRows(movement);
    await expect(
      postReport(
        reportBody({
          consumed: [{ stockKeyId: clothWip, quantity: qty('9', 'MTR') }],
          produced: [
            asProduced({ itemId: panelId, toLocationId: sewing, quantity: qty('1', 'NAR') }),
          ],
        }),
      ),
    ).rejects.toMatchObject({
      fields: [{ field: 'consumed.0.quantity' }],
    });
    expect(await countRows(movement)).toBe(beforeStock);
    expect(await balanceOf(clothWip)).toBe('3.000000');
  });

  it('INV-T26 TC4 posts output on quality_hold at a quality location', async () => {
    const panelId = await seedItem({ unit: 'NAR' });
    const quality = await seedLocation('quality');
    const { data: posted } = await postReport(
      reportBody({
        produced: [
          asProduced({
            itemId: panelId,
            toLocationId: quality,
            quantity: qty('6', 'NAR'),
            status: 'quality_hold',
          }),
        ],
      }),
    );
    const keyId = posted.produced[0]?.toStockKeyId ?? '';
    expect(await balanceOf(keyId)).toBe('6.000000');
    const [key] = await asUser(database, clerk(), (tx) =>
      tx.select().from(stockKey).where(eq(stockKey.id, keyId)),
    );
    expect(key).toMatchObject({ status: 'quality_hold', locationId: quality });
  });

  it('INV-T35 TC4c refuses a variant of another item on production output and stores nothing', async () => {
    const panelId = await seedItem({ unit: 'NAR' });
    const otherItemId = await seedItem({ unit: 'NAR' });
    const [otherVariant] = await asUser(database, clerk(), (tx) =>
      tx.select().from(itemVariantCopy).where(eq(itemVariantCopy.itemId, otherItemId)),
    );
    expect(otherVariant?.id).toBeTruthy();
    const foreignVariantId = otherVariant?.id ?? '';
    const sewing = await seedLocation('production');
    const movementsBefore = await countRows(movement);
    const balancesBefore = await countRows(balance);
    const keysBefore = await countRows(stockKey);
    await expect(
      postReport(
        reportBody({
          produced: [
            {
              ...asProduced({
                itemId: panelId,
                toLocationId: sewing,
                quantity: qty('1', 'NAR'),
              }),
              variantId: foreignVariantId,
            },
          ],
        }),
      ),
    ).rejects.toMatchObject({
      fields: [
        { field: 'produced.0.variantId', message: expect.stringContaining(foreignVariantId) },
      ],
    });
    expect(await countRows(movement)).toBe(movementsBefore);
    expect(await countRows(balance)).toBe(balancesBefore);
    expect(await countRows(stockKey)).toBe(keysBefore);
  });

  it('INV-T26 TC5 refuses another branch and replays the same command id', async () => {
    const clothId = await seedItem({ unit: 'MTR' });
    const panelId = await seedItem({ unit: 'NAR' });
    const homeStorage = await seedLocation('storage');
    const homeFloor = await seedLocation('production');
    const elsewhereFloor = await seedLocation('production', 1);
    const clothWip = await issueOntoFloor({
      itemId: clothId,
      storageId: homeStorage,
      floorId: homeFloor,
      quantity: qty('4', 'MTR'),
    });

    await expect(
      postReport(
        reportBody({
          consumed: [{ stockKeyId: clothWip, quantity: qty('1', 'MTR') }],
          produced: [
            asProduced({
              itemId: panelId,
              toLocationId: elsewhereFloor,
              quantity: qty('1', 'NAR'),
            }),
          ],
        }),
      ),
    ).rejects.toMatchObject({
      fields: [{ field: 'toLocationId' }],
    });
    expect(await balanceOf(clothWip)).toBe('4.000000');

    const body = reportBody({
      consumed: [{ stockKeyId: clothWip, quantity: qty('2', 'MTR') }],
      produced: [
        asProduced({ itemId: panelId, toLocationId: homeFloor, quantity: qty('2', 'NAR') }),
      ],
    });
    const first = await postReport(body);
    const replay = await postReport(body);
    expect(replay.data).toEqual(first.data);
    expect(replay.data.produced[0]?.toStockKeyId).toBe(first.data.produced[0]?.toStockKeyId);
    const productions = await asUser(database, clerk(), (tx) =>
      tx.select().from(movement).where(eq(movement.movementType, 'production')),
    );
    expect(productions).toHaveLength(1);
    await expect(
      postReport(
        reportBody(
          {
            consumed: [{ stockKeyId: clothWip, quantity: qty('1', 'MTR') }],
            produced: [
              asProduced({
                itemId: panelId,
                toLocationId: homeFloor,
                quantity: qty('1', 'NAR'),
              }),
            ],
          },
          { commandId: body.commandId },
        ),
      ),
    ).rejects.toMatchObject({ code: 'idempotency_conflict' });
  });
});
