import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { executeCommand, type CommandDefinition } from '@loomtiq/write';
import {
  changeStatusCommand,
  issueToProductionCommand,
  putAwayCommand,
  receiveStockCommand,
  returnFromProductionCommand,
  setInspectionRequiredCommand,
  transferCommand,
} from '../../index';
import { movement, movementLine, stockKey } from '../../infra/schema';
import {
  balanceOf,
  branchId,
  callerOf,
  clerk,
  countRows,
  ports,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';

const database = useTestDatabase();
useFixtureDatabase(database);

function qty(value: string, unit: string) {
  return { value, unit };
}

async function run<Input, Result>(
  command: CommandDefinition<Input, Result>,
  body: unknown,
  granted?: ReadonlySet<string>,
) {
  return executeCommand(await callerOf(clerk(), granted), command, body);
}

function placeBody(
  lines: unknown[],
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    commandId: uuidv7(),
    businessDate: '2026-12-02',
    lines,
    ...overrides,
  };
}

async function receiveAt(
  itemId: string,
  toLocationId: string,
  quantity: { value: string; unit: string; onBranch?: 0 | 1 },
) {
  const { onBranch = 0, ...entered } = quantity;
  return run(receiveStockCommand({ branchId: branchId(onBranch), ports }), {
    commandId: uuidv7(),
    businessDate: '2026-12-01',
    sourceDocument: null,
    lines: [{ itemId, variantId: null, quantity: entered, toLocationId }],
  });
}

describe('placement', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('INV-T23 TC1 puts away part of a receiving balance onto a storage rack', async () => {
    const itemId = await seedItem({ unit: 'KGM' });
    const receiving = await seedLocation('receiving');
    const rack = await seedLocation('storage');
    const received = await receiveAt(itemId, receiving, qty('50', 'KGM'));
    const fromKeyId = received.data.lines[0]?.toStockKeyId ?? '';
    const { data: placed } = await run(
      putAwayCommand({ branchId: branchId(), ports }),
      placeBody([{ stockKeyId: fromKeyId, quantity: qty('30', 'KGM'), toLocationId: rack }]),
    );
    expect(await balanceOf(fromKeyId)).toBe('20.000000');
    expect(await balanceOf(placed.lines[0]?.toStockKeyId ?? '')).toBe('30.000000');
    expect(placed.lines[0]).toMatchObject({ fromStockKeyId: fromKeyId });
    const posted = await asUser(database, clerk(), (tx) =>
      tx.select().from(movement).where(eq(movement.movementType, 'put_away')),
    );
    expect(posted).toHaveLength(1);
    const lines = await asUser(database, clerk(), (tx) =>
      tx.select().from(movementLine).where(eq(movementLine.movementId, placed.movementId)),
    );
    expect(lines).toHaveLength(1);
  });

  it('INV-T23 TC2 transfers between racks keeping status and reason, and reuses the to key', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const firstRack = await seedLocation('storage');
    const secondRack = await seedLocation('storage');
    const thirdRack = await seedLocation('storage');
    await run(setInspectionRequiredCommand, {
      commandId: uuidv7(),
      itemId,
      inspectionRequired: true,
    });
    const received = await receiveAt(itemId, firstRack, qty('10', 'NAR'));
    const holdKeyId = received.data.lines[0]?.toStockKeyId ?? '';
    const released = await run(changeStatusCommand({ branchId: branchId(), ports }), {
      commandId: uuidv7(),
      businessDate: '2026-12-02',
      reasonCode: 'quality_release',
      dispositionId: uuidv7(),
      lines: [
        {
          stockKeyId: holdKeyId,
          quantity: qty('10', 'NAR'),
          toStatus: 'available',
          toStatusReason: 'customer_hold',
        },
      ],
    });
    const fromKeyId = (await asUser(database, clerk(), (tx) =>
      tx.select().from(movementLine).where(eq(movementLine.movementId, released.data.movementId)),
    ))[0]?.toStockKeyId ?? '';
    const first = await run(
      transferCommand({ branchId: branchId(), ports }),
      placeBody([{ stockKeyId: fromKeyId, quantity: qty('4', 'NAR'), toLocationId: secondRack }]),
    );
    const toKeyId = first.data.lines[0]?.toStockKeyId ?? '';
    const [toKey] = await asUser(database, clerk(), (tx) =>
      tx.select().from(stockKey).where(eq(stockKey.id, toKeyId)),
    );
    expect(toKey).toMatchObject({ status: 'available', statusReason: 'customer_hold' });
    await run(
      transferCommand({ branchId: branchId(), ports }),
      placeBody([{ stockKeyId: toKeyId, quantity: qty('1', 'NAR'), toLocationId: thirdRack }]),
    );
    const second = await run(
      transferCommand({ branchId: branchId(), ports }),
      placeBody([{ stockKeyId: fromKeyId, quantity: qty('2', 'NAR'), toLocationId: secondRack }]),
    );
    expect(second.data.lines[0]?.toStockKeyId).toBe(toKeyId);
  });

  it('INV-T23 TC3 issues available stock to production and refuses held stock', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const storage = await seedLocation('storage');
    const floor = await seedLocation('production');
    const available = await receiveAt(itemId, storage, qty('8', 'NAR'));
    const availableKeyId = available.data.lines[0]?.toStockKeyId ?? '';
    const { data: issued } = await run(
      issueToProductionCommand({ branchId: branchId(), ports }),
      placeBody(
        [{ stockKeyId: availableKeyId, quantity: qty('5', 'NAR'), toLocationId: floor }],
        { sourceDocument: { type: 'job', id: null, code: 'JOB-1' } },
      ),
    );
    expect(await balanceOf(availableKeyId)).toBe('3.000000');
    expect(await balanceOf(issued.lines[0]?.toStockKeyId ?? '')).toBe('5.000000');
    const posted = await asUser(database, clerk(), (tx) =>
      tx.select().from(movement).where(eq(movement.id, issued.movementId)),
    );
    expect(posted[0]).toMatchObject({
      sourceDocumentType: 'job',
      sourceDocumentCode: 'JOB-1',
    });

    const holdItem = await seedItem({ unit: 'NAR' });
    await run(setInspectionRequiredCommand, {
      commandId: uuidv7(),
      itemId: holdItem,
      inspectionRequired: true,
    });
    const held = await receiveAt(holdItem, storage, qty('4', 'NAR'));
    const holdKeyId = held.data.lines[0]?.toStockKeyId ?? '';
    const before = await countRows(movement);
    await expect(
      run(
        issueToProductionCommand({ branchId: branchId(), ports }),
        placeBody([{ stockKeyId: holdKeyId, quantity: qty('1', 'NAR'), toLocationId: floor }]),
      ),
    ).rejects.toMatchObject({
      fields: [{ field: 'lines.0.stockKeyId', message: expect.stringContaining('status_not_allowed') }],
    });
    expect(await countRows(movement)).toBe(before);
    expect(await balanceOf(holdKeyId)).toBe('4.000000');
  });

  it('INV-T23 TC4 returns end-bits from production with exact decimals', async () => {
    const itemId = await seedItem({ unit: 'MTR', decimals: 1 });
    const storage = await seedLocation('storage');
    const floor = await seedLocation('production');
    const received = await receiveAt(itemId, storage, qty('10.0', 'MTR'));
    const storageKeyId = received.data.lines[0]?.toStockKeyId ?? '';
    const issued = await run(
      issueToProductionCommand({ branchId: branchId(), ports }),
      placeBody([{ stockKeyId: storageKeyId, quantity: qty('10.0', 'MTR'), toLocationId: floor }]),
    );
    const wipKeyId = issued.data.lines[0]?.toStockKeyId ?? '';
    const { data: returned } = await run(
      returnFromProductionCommand({ branchId: branchId(), ports }),
      placeBody([{ stockKeyId: wipKeyId, quantity: qty('2.5', 'MTR'), toLocationId: storage }]),
    );
    expect(await balanceOf(wipKeyId)).toBe('7.500000');
    expect(await balanceOf(returned.lines[0]?.toStockKeyId ?? '')).toBe('2.500000');
  });

  it('INV-T23 TC5 refuses insufficient stock on the second line and stores neither', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const storage = await seedLocation('storage');
    const rack = await seedLocation('storage');
    const first = await receiveAt(itemId, storage, qty('5', 'NAR'));
    const second = await receiveAt(itemId, await seedLocation('storage'), qty('2', 'NAR'));
    const firstKeyId = first.data.lines[0]?.toStockKeyId ?? '';
    const secondKeyId = second.data.lines[0]?.toStockKeyId ?? '';
    const beforeMovements = await countRows(movement);
    const beforeLines = await countRows(movementLine);
    await expect(
      run(
        transferCommand({ branchId: branchId(), ports }),
        placeBody([
          { stockKeyId: firstKeyId, quantity: qty('3', 'NAR'), toLocationId: rack },
          { stockKeyId: secondKeyId, quantity: qty('5', 'NAR'), toLocationId: rack },
        ]),
      ),
    ).rejects.toMatchObject({
      fields: [
        {
          field: 'lines.1.quantity',
          message: expect.stringContaining(`${secondKeyId} has 2 unreserved`),
        },
      ],
    });
    expect(await countRows(movement)).toBe(beforeMovements);
    expect(await countRows(movementLine)).toBe(beforeLines);
    expect(await balanceOf(firstKeyId)).toBe('5.000000');
    expect(await balanceOf(secondKeyId)).toBe('2.000000');
  });

  it('INV-T23 TC6 refuses a route outside the movement type', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const storage = await seedLocation('storage');
    const receiving = await seedLocation('receiving');
    const received = await receiveAt(itemId, storage, qty('3', 'NAR'));
    const storageKeyId = received.data.lines[0]?.toStockKeyId ?? '';
    await expect(
      run(
        putAwayCommand({ branchId: branchId(), ports }),
        placeBody([
          { stockKeyId: storageKeyId, quantity: qty('1', 'NAR'), toLocationId: receiving },
        ]),
      ),
    ).rejects.toMatchObject({
      fields: [
        {
          field: 'lines.0.toLocationId',
          message: expect.stringContaining('storage to receiving'),
        },
      ],
    });
    const left = await receiveAt(itemId, storage, qty('2', 'NAR'));
    const leftKeyId = left.data.lines[0]?.toStockKeyId ?? '';
    const otherStorage = await seedLocation('storage');
    await expect(
      run(
        issueToProductionCommand({ branchId: branchId(), ports }),
        placeBody([
          { stockKeyId: leftKeyId, quantity: qty('1', 'NAR'), toLocationId: otherStorage },
        ]),
      ),
    ).rejects.toMatchObject({
      fields: [
        {
          field: 'lines.0.toLocationId',
          message: expect.stringContaining('storage to storage'),
        },
      ],
    });
  });

  it('INV-T23 TC7 refuses another branch and replays the same command id', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const homeStorage = await seedLocation('storage');
    const homeRack = await seedLocation('storage');
    const elsewhere = await seedLocation('storage', 1);
    const home = await receiveAt(itemId, homeStorage, qty('6', 'NAR'));
    const other = await receiveAt(itemId, elsewhere, { ...qty('4', 'NAR'), onBranch: 1 });
    const homeKeyId = home.data.lines[0]?.toStockKeyId ?? '';
    const otherKeyId = other.data.lines[0]?.toStockKeyId ?? '';
    await expect(
      run(
        transferCommand({ branchId: branchId(), ports }),
        placeBody([{ stockKeyId: otherKeyId, quantity: qty('1', 'NAR'), toLocationId: homeRack }]),
      ),
    ).rejects.toMatchObject({
      fields: [{ field: 'lines.0.stockKeyId' }],
    });
    expect(await balanceOf(otherKeyId)).toBe('4.000000');

    const body = placeBody([
      { stockKeyId: homeKeyId, quantity: qty('2', 'NAR'), toLocationId: homeRack },
    ]);
    const first = await run(transferCommand({ branchId: branchId(), ports }), body);
    const replay = await run(transferCommand({ branchId: branchId(), ports }), body);
    expect(replay.data).toEqual(first.data);
    const transfers = await asUser(database, clerk(), (tx) =>
      tx.select().from(movement).where(eq(movement.movementType, 'transfer')),
    );
    expect(transfers).toHaveLength(1);
    const changed = placeBody(
      [{ stockKeyId: homeKeyId, quantity: qty('3', 'NAR'), toLocationId: homeRack }],
      { commandId: body.commandId },
    );
    await expect(
      run(transferCommand({ branchId: branchId(), ports }), changed),
    ).rejects.toMatchObject({ code: 'idempotency_conflict' });
  });
});
