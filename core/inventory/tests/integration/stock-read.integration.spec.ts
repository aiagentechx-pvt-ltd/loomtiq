import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { executeCommand, WriteError, WriteErrorCode } from '@loomtiq/write';
import {
  changeStatusCommand,
  readLocations,
  readLocationsByIds,
  readStock,
  readStockKeyLocationType,
  readStockLine,
  readStockStateLabels,
  readStockSummary,
  receiveStockCommand,
  setInspectionRequiredCommand,
} from '../../index';
import { balance, location, movementLine } from '../../infra/schema';
import { homeTenant, tenantBranchUser } from './branch-fixture';
import {
  branchId,
  callerOf,
  clerk,
  ports,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import { stockReadPorts, stockReaderOf } from './stock-read-fixture';

const readPorts = stockReadPorts();
const database = useTestDatabase();
useFixtureDatabase(database);

function readerOf(user = clerk()) {
  return stockReaderOf(database, user);
}

async function runReceive(body: unknown, options: { branch?: string } = {}) {
  return executeCommand(
    await callerOf(clerk()),
    receiveStockCommand({ branchId: options.branch ?? branchId(), ports }),
    body,
  );
}

async function runChange(body: unknown, options: { branch?: string } = {}) {
  return executeCommand(
    await callerOf(clerk()),
    changeStatusCommand({ branchId: options.branch ?? branchId(), ports }),
    body,
  );
}

async function toKeyOf(movementId: string) {
  const [row] = await asUser(database, clerk(), (tx) =>
    tx.select().from(movementLine).where(eq(movementLine.movementId, movementId)),
  );
  return row?.toStockKeyId ?? '';
}

function pieces(value: string, unit = 'NAR') {
  return { value, unit };
}

describe('stock reads', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  /** Two receipts (one held) and a partial release: available + remaining hold. */
  async function twoReceiptsAndRelease() {
    const kgItem = await seedItem({ unit: 'KGM' });
    const pieceItem = await seedItem({ unit: 'NAR' });
    await executeCommand(await callerOf(clerk()), setInspectionRequiredCommand, {
      commandId: uuidv7(),
      itemId: pieceItem,
      inspectionRequired: true,
    });
    const storage = await seedLocation('storage');
    await runReceive({
      commandId: uuidv7(),
      businessDate: '2026-12-02',
      sourceDocument: { type: 'goods_receipt', id: uuidv7(), code: 'GR-A' },
      lines: [
        {
          itemId: kgItem,
          variantId: null,
          quantity: pieces('5', 'KGM'),
          toLocationId: storage,
        },
      ],
    });
    const held = await runReceive({
      commandId: uuidv7(),
      businessDate: '2026-12-02',
      sourceDocument: { type: 'goods_receipt', id: uuidv7(), code: 'GR-B' },
      lines: [
        {
          itemId: pieceItem,
          variantId: null,
          quantity: pieces('10'),
          toLocationId: storage,
        },
      ],
    });
    const holdKeyId = held.data.lines[0]?.toStockKeyId ?? '';
    const released = await runChange({
      commandId: uuidv7(),
      businessDate: '2026-12-03',
      reasonCode: 'quality_release',
      dispositionId: uuidv7(),
      lines: [
        {
          stockKeyId: holdKeyId,
          quantity: pieces('4'),
          toStatus: 'available',
          toStatusReason: null,
        },
      ],
    });
    return {
      kgItem,
      pieceItem,
      storage,
      holdKeyId,
      availableKeyId: await toKeyOf(released.data.movementId),
    };
  }

  /** Receives ten pieces and seeds `reserved_base` the way INV-T15 TC6 does. */
  async function tenPiecesWithReserved(input: {
    reservedBase: string;
    inspectionRequired: boolean;
  }) {
    const itemId = await seedItem({ unit: 'NAR' });
    if (input.inspectionRequired) {
      await executeCommand(await callerOf(clerk()), setInspectionRequiredCommand, {
        commandId: uuidv7(),
        itemId,
        inspectionRequired: true,
      });
    }
    const posted = await runReceive({
      commandId: uuidv7(),
      businessDate: '2026-12-02',
      sourceDocument: null,
      lines: [
        {
          itemId,
          variantId: null,
          quantity: pieces('10'),
          toLocationId: await seedLocation('storage'),
        },
      ],
    });
    const stockKeyId = posted.data.lines[0]?.toStockKeyId ?? '';
    await asUser(database, clerk(), (tx) =>
      tx
        .update(balance)
        .set({ reservedBase: input.reservedBase })
        .where(eq(balance.stockKeyId, stockKeyId)),
    );
    return stockKeyId;
  }

  it('INV-T16 TC1 lists available and remaining hold with exact quantities', async () => {
    const seeded = await twoReceiptsAndRelease();
    const page = await readStock(readerOf(), readPorts, { pageSize: 50 });
    expect(page.rows).toHaveLength(3);
    const byKey = new Map(page.rows.map((row) => [row.stockKeyId, row]));
    expect(byKey.get(seeded.availableKeyId)).toMatchObject({
      onHand: { value: '4', unit: 'NAR' },
      reserved: { value: '0', unit: 'NAR' },
      availableToPromise: { value: '4', unit: 'NAR' },
      status: 'available',
    });
    expect(byKey.get(seeded.holdKeyId)).toMatchObject({
      onHand: { value: '6', unit: 'NAR' },
      reserved: { value: '0', unit: 'NAR' },
      availableToPromise: null,
      status: 'quality_hold',
      statusReason: 'awaiting_qc',
    });
    expect(page.rows.every((row) => row.location.type !== 'supplier')).toBe(true);
    expect(await readStockLine(readerOf(), readPorts, seeded.availableKeyId)).toMatchObject({
      stockKeyId: seeded.availableKeyId,
      onHand: { value: '4', unit: 'NAR' },
    });
  });

  it('MRI-T12 TC1 shows reserved and available-to-promise on available stock', async () => {
    const stockKeyId = await tenPiecesWithReserved({
      reservedBase: '4',
      inspectionRequired: false,
    });
    expect(await readStockLine(readerOf(), readPorts, stockKeyId)).toMatchObject({
      onHand: { value: '10', unit: 'NAR' },
      reserved: { value: '4', unit: 'NAR' },
      availableToPromise: { value: '6', unit: 'NAR' },
      status: 'available',
    });
  });

  it('MRI-T12 TC2 shows reserved on held stock with no available-to-promise', async () => {
    const stockKeyId = await tenPiecesWithReserved({
      reservedBase: '3',
      inspectionRequired: true,
    });
    expect(await readStockLine(readerOf(), readPorts, stockKeyId)).toMatchObject({
      onHand: { value: '10', unit: 'NAR' },
      reserved: { value: '3', unit: 'NAR' },
      availableToPromise: null,
      status: 'quality_hold',
    });
  });

  it('INV-T16 TC2 applies the pack rules from the port', async () => {
    const seeded = await twoReceiptsAndRelease();
    const page = await readStock(readerOf(), readPorts, { pageSize: 50 });
    expect(page.rows.find((row) => row.stockKeyId === seeded.holdKeyId)?.stateKey).toBe(
      'qc_pending',
    );
    expect(page.rows.find((row) => row.stockKeyId === seeded.availableKeyId)?.stateKey).toBe(
      'available',
    );
  });

  it('INV-T16 TC3 filters by status, location, item, search and stateKey', async () => {
    const seeded = await twoReceiptsAndRelease();
    const byStatus = await readStock(readerOf(), readPorts, {
      status: 'quality_hold',
      pageSize: 50,
    });
    expect(byStatus.rows.map((row) => row.stockKeyId)).toEqual([seeded.holdKeyId]);
    const byLocation = await readStock(readerOf(), readPorts, {
      locationId: seeded.storage,
      pageSize: 50,
    });
    expect(byLocation.rows).toHaveLength(3);
    expect(byLocation.rows.map((row) => row.stockKeyId)).toEqual(
      expect.arrayContaining([seeded.holdKeyId, seeded.availableKeyId]),
    );
    const byItem = await readStock(readerOf(), readPorts, {
      itemId: seeded.pieceItem,
      pageSize: 50,
    });
    expect(byItem.rows).toHaveLength(2);
    const bySearch = await readStock(readerOf(), readPorts, { search: 'ITEM', pageSize: 50 });
    expect(bySearch.rows.length).toBeGreaterThan(0);
    const matched: string[] = [];
    let token: string | undefined;
    do {
      const page = await readStock(readerOf(), readPorts, {
        stateKey: 'qc_pending',
        pageSize: 1,
        pageToken: token,
      });
      matched.push(...page.rows.map((row) => row.stockKeyId));
      token = page.nextPageToken ?? undefined;
    } while (token !== undefined);
    expect(matched).toEqual([seeded.holdKeyId]);
  });

  it('INV-T16 TC4 pages five lines without repeats or gaps', async () => {
    const storage = await seedLocation('storage');
    const ids: string[] = [];
    for (let index = 0; index < 5; index += 1) {
      const itemId = await seedItem({ unit: 'NAR' });
      const posted = await runReceive({
        commandId: uuidv7(),
        businessDate: '2026-12-02',
        sourceDocument: null,
        lines: [
          {
            itemId,
            variantId: null,
            quantity: pieces(String(index + 1)),
            toLocationId: storage,
          },
        ],
      });
      ids.push(posted.data.lines[0]?.toStockKeyId ?? '');
    }
    ids.sort();
    const first = await readStock(readerOf(), readPorts, { pageSize: 2 });
    const second = await readStock(readerOf(), readPorts, {
      pageSize: 2,
      pageToken: first.nextPageToken ?? undefined,
    });
    const third = await readStock(readerOf(), readPorts, {
      pageSize: 2,
      pageToken: second.nextPageToken ?? undefined,
    });
    expect(first.rows).toHaveLength(2);
    expect(second.rows).toHaveLength(2);
    expect(third.rows).toHaveLength(1);
    expect(third.nextPageToken).toBeNull();
    expect([...first.rows, ...second.rows, ...third.rows].map((row) => row.stockKeyId)).toEqual(
      ids,
    );
  });

  it('INV-T16 TC6 summarizes per state and unit', async () => {
    const seeded = await twoReceiptsAndRelease();
    const summary = await readStockSummary(readerOf(), readPorts, {});
    expect(summary.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          stateKey: 'available',
          quantity: { value: '5', unit: 'KGM' },
          stockLineCount: 1,
        }),
        expect.objectContaining({
          stateKey: 'available',
          quantity: { value: '4', unit: 'NAR' },
          stockLineCount: 1,
        }),
        expect.objectContaining({
          stateKey: 'qc_pending',
          quantity: { value: '6', unit: 'NAR' },
          stockLineCount: 1,
        }),
      ]),
    );
    const limited = await readStockSummary(readerOf(), readPorts, {
      locationId: seeded.storage,
    });
    expect(limited.rows).toHaveLength(3);
  });

  it('INV-T16 TC9 returns labels and locations', async () => {
    const receiving = await seedLocation('receiving');
    await seedLocation('storage');
    await runReceive({
      commandId: uuidv7(),
      businessDate: '2026-12-02',
      sourceDocument: null,
      lines: [
        {
          itemId: await seedItem({ unit: 'NAR' }),
          variantId: null,
          quantity: pieces('1'),
          toLocationId: receiving,
        },
      ],
    });
    expect(readStockStateLabels(readPorts).states.map((state) => state.key)).toEqual([
      'received',
      'qc_pending',
      'available',
    ]);
    const physical = await readLocations(readerOf(), {});
    expect(physical.rows.every((row) => row.type !== 'supplier')).toBe(true);
    expect(physical.nextPageToken).toBeNull();
    expect(physical.rows.map((row) => row.path)).toEqual(
      [...physical.rows.map((row) => row.path)].sort(),
    );
    const suppliers = await readLocations(readerOf(), { type: 'supplier' });
    expect(suppliers.rows).toHaveLength(1);
    const supplierId = suppliers.rows[0]?.id;
    if (supplierId === undefined) {
      throw new Error('expected a supplier location');
    }
    const byIds = await asUser(database, clerk(), (tx) =>
      readLocationsByIds(tx, [receiving, supplierId]),
    );
    expect(byIds.map((row) => row.id).sort()).toEqual([receiving, supplierId].sort());
    expect(byIds.map((row) => row.branchId)).toEqual([branchId(), branchId()]);
  });

  it('#1951 TC1 says of each place asked by id whether it is active', async () => {
    const [open, closed] = [await seedLocation('storage'), await seedLocation('storage')];
    await asUser(database, clerk(), (tx) =>
      tx.update(location).set({ active: false }).where(eq(location.id, closed)),
    );

    const places = await asUser(database, clerk(), (tx) => readLocationsByIds(tx, [open, closed]));

    expect(new Map(places.map(({ id, active }) => [id, active]))).toEqual(
      new Map([
        [open, true],
        [closed, false],
      ]),
    );
  });

  it('#1951 TC2 keeps the rows of the public list of places as they were', async () => {
    await seedLocation('storage');

    const { rows } = await readLocations(readerOf(), {});

    expect(Object.keys(rows[0] ?? {}).sort()).toEqual(['code', 'id', 'name', 'path', 'type']);
  });

  it('INV-T16 TC10 hides the other branch and the other tenant', async () => {
    const storage0 = await seedLocation('storage', 0);
    const storage1 = await seedLocation('storage', 1);
    await runReceive(
      {
        commandId: uuidv7(),
        businessDate: '2026-12-02',
        sourceDocument: null,
        lines: [
          {
            itemId: await seedItem({ unit: 'NAR' }),
            variantId: null,
            quantity: pieces('3'),
            toLocationId: storage0,
          },
        ],
      },
      { branch: branchId(0) },
    );
    await runReceive(
      {
        commandId: uuidv7(),
        businessDate: '2026-12-02',
        sourceDocument: null,
        lines: [
          {
            itemId: await seedItem({ unit: 'NAR' }),
            variantId: null,
            quantity: pieces('7'),
            toLocationId: storage1,
          },
        ],
      },
      { branch: branchId(1) },
    );
    const branchUser = tenantBranchUser(homeTenant(database), 0);
    const page = await readStock(readerOf(branchUser), readPorts, { pageSize: 50 });
    expect(page.rows).toHaveLength(1);
    expect(page.rows[0]?.onHand).toEqual({ value: '3', unit: 'NAR' });
    const locations = await readLocations(readerOf(branchUser), {});
    expect(locations.rows.every((row) => row.id !== storage1)).toBe(true);
    const otherTenant = database.fixture.tenants[1];
    if (!otherTenant) {
      throw new Error('the fixture needs a second tenant');
    }
    const otherPage = await readStock(readerOf(otherTenant.users.corporate), readPorts, {
      pageSize: 50,
    });
    expect(otherPage.rows).toHaveLength(0);
  });

  it('INV-T16 refuses a bad stock query with WRITE-001', async () => {
    try {
      await readStock(readerOf(), readPorts, { pageSize: 0 });
      expect.fail('expected WRITE-001');
    } catch (error) {
      expect(error).toBeInstanceOf(WriteError);
      if (!(error instanceof WriteError)) {
        throw error;
      }
      expect(error.code).toBe(WriteErrorCode.invalid);
    }
  });

  it('#75 TC5 returns the type of the location a stock key sits in', async () => {
    const seeded = await twoReceiptsAndRelease();
    const types = await asUser(database, clerk(), async (tx) => ({
      held: await readStockKeyLocationType(tx, seeded.holdKeyId),
      unknown: await readStockKeyLocationType(tx, uuidv7()),
    }));
    expect(types).toEqual({ held: 'storage', unknown: null });
  });
});
