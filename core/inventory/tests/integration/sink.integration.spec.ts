import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import {
  adjustCommand,
  changeStatusCommand,
  generalIssueCommand,
  scrapCommand,
  setInspectionRequiredCommand,
  shipCommand,
} from '../../index';
import { location, movement, movementLine, stockKey } from '../../infra/schema';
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

function scrapBody(stockKeyId: string, quantity: { value: string; unit: string }, reasonCode: string) {
  return {
    commandId: uuidv7(),
    businessDate: '2026-12-03',
    reasonCode,
    lines: [{ stockKeyId, quantity }],
  };
}

async function toKeyOf(movementId: string) {
  const [line] = await asUser(database, clerk(), (tx) =>
    tx.select().from(movementLine).where(eq(movementLine.movementId, movementId)),
  );
  return line?.toStockKeyId ?? '';
}

describe('sink', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('INV-T24 TC1 scraps damaged stock to the branch scrap location', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const storage = await seedLocation('storage');
    const received = await receiveStockAt(itemId, storage, qty('5', 'NAR'));
    const availableKeyId = received.data.lines[0]?.toStockKeyId ?? '';
    const damaged = await runCommand(changeStatusCommand({ branchId: branchId(), ports }), {
      commandId: uuidv7(),
      businessDate: '2026-12-02',
      reasonCode: 'write_off',
      dispositionId: null,
      lines: [
        {
          stockKeyId: availableKeyId,
          quantity: qty('5', 'NAR'),
          toStatus: 'damaged',
          toStatusReason: null,
        },
      ],
    });
    const damagedKeyId = await toKeyOf(damaged.data.movementId);
    const { data: scrapped } = await runCommand(
      scrapCommand({ branchId: branchId(), ports }),
      scrapBody(damagedKeyId, qty('3', 'NAR'), 'write_off'),
    );
    expect(await balanceOf(damagedKeyId)).toBe('2.000000');
    const posted = await asUser(database, clerk(), (tx) =>
      tx.select().from(movement).where(eq(movement.id, scrapped.movementId)),
    );
    expect(posted[0]).toMatchObject({ movementType: 'scrap', reasonCode: 'write_off' });
    const lines = await asUser(database, clerk(), (tx) =>
      tx.select().from(movementLine).where(eq(movementLine.movementId, scrapped.movementId)),
    );
    expect(lines).toHaveLength(1);
    const scrapPlaces = await asUser(database, clerk(), (tx) =>
      tx.select().from(location).where(eq(location.locationType, 'scrap')),
    );
    expect(scrapPlaces).toHaveLength(1);
    const [sinkKey] = await asUser(database, clerk(), (tx) =>
      tx.select().from(stockKey).where(eq(stockKey.id, lines[0]?.toStockKeyId ?? '')),
    );
    expect(sinkKey?.locationId).toBe(scrapPlaces[0]?.id);
  });

  it('INV-T24 TC2 issues available stock to consumption and refuses blocked', async () => {
    const itemId = await seedItem({ unit: 'KGM' });
    const storage = await seedLocation('storage');
    const received = await receiveStockAt(itemId, storage, qty('5', 'KGM'));
    const availableKeyId = received.data.lines[0]?.toStockKeyId ?? '';
    const { data: issued } = await runCommand(
      generalIssueCommand({ branchId: branchId(), ports }),
      {
        commandId: uuidv7(),
        businessDate: '2026-12-03',
        reasonCode: 'sample',
        lines: [{ stockKeyId: availableKeyId, quantity: qty('1.25', 'KGM') }],
      },
    );
    expect(await balanceOf(availableKeyId)).toBe('3.750000');
    const posted = await asUser(database, clerk(), (tx) =>
      tx.select().from(movement).where(eq(movement.id, issued.movementId)),
    );
    expect(posted[0]).toMatchObject({
      movementType: 'issue_general',
      reasonCode: 'sample',
    });

    const blockedItem = await seedItem({ unit: 'NAR' });
    const blockedReceive = await receiveStockAt(blockedItem, storage, qty('2', 'NAR'));
    const availableBlocked = blockedReceive.data.lines[0]?.toStockKeyId ?? '';
    const blocked = await runCommand(changeStatusCommand({ branchId: branchId(), ports }), {
      commandId: uuidv7(),
      businessDate: '2026-12-02',
      reasonCode: 'hold',
      dispositionId: null,
      lines: [
        {
          stockKeyId: availableBlocked,
          quantity: qty('2', 'NAR'),
          toStatus: 'blocked',
          toStatusReason: null,
        },
      ],
    });
    const blockedKeyId = await toKeyOf(blocked.data.movementId);
    const before = await countRows(movement);
    await expect(
      runCommand(generalIssueCommand({ branchId: branchId(), ports }), {
        commandId: uuidv7(),
        businessDate: '2026-12-03',
        reasonCode: 'sample',
        lines: [{ stockKeyId: blockedKeyId, quantity: qty('1', 'NAR') }],
      }),
    ).rejects.toMatchObject({
      fields: [
        { field: 'lines.0.stockKeyId', message: expect.stringContaining('status_not_allowed') },
      ],
    });
    expect(await countRows(movement)).toBe(before);
    expect(await balanceOf(blockedKeyId)).toBe('2.000000');
  });

  it('INV-T24 TC3 ships with a source document and refuses quality hold', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const storage = await seedLocation('storage');
    const received = await receiveStockAt(itemId, storage, qty('4', 'NAR'));
    const availableKeyId = received.data.lines[0]?.toStockKeyId ?? '';
    const sourceDocument = { type: 'dispatch', id: uuidv7(), code: 'DN-9' };
    const { data: shipped } = await runCommand(shipCommand({ branchId: branchId(), ports }), {
      commandId: uuidv7(),
      businessDate: '2026-12-03',
      sourceDocument,
      lines: [{ stockKeyId: availableKeyId, quantity: qty('2', 'NAR') }],
    });
    expect(await balanceOf(availableKeyId)).toBe('2.000000');
    const posted = await asUser(database, clerk(), (tx) =>
      tx.select().from(movement).where(eq(movement.id, shipped.movementId)),
    );
    expect(posted[0]).toMatchObject({
      movementType: 'ship',
      sourceDocumentType: 'dispatch',
      sourceDocumentCode: 'DN-9',
      sourceDocumentId: sourceDocument.id,
    });

    const holdItem = await seedItem({ unit: 'NAR' });
    await runCommand(setInspectionRequiredCommand, {
      commandId: uuidv7(),
      itemId: holdItem,
      inspectionRequired: true,
    });
    const held = await receiveStockAt(holdItem, storage, qty('3', 'NAR'));
    const holdKeyId = held.data.lines[0]?.toStockKeyId ?? '';
    const before = await countRows(movement);
    await expect(
      runCommand(shipCommand({ branchId: branchId(), ports }), {
        commandId: uuidv7(),
        businessDate: '2026-12-03',
        sourceDocument: { type: 'dispatch', id: uuidv7(), code: 'DN-10' },
        lines: [{ stockKeyId: holdKeyId, quantity: qty('1', 'NAR') }],
      }),
    ).rejects.toMatchObject({
      fields: [
        { field: 'lines.0.stockKeyId', message: expect.stringContaining('status_not_allowed') },
      ],
    });
    expect(await countRows(movement)).toBe(before);
    expect(await balanceOf(holdKeyId)).toBe('3.000000');
  });

  it('INV-T24 TC4 adjusts down and up on two keys in one movement', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const firstRack = await seedLocation('storage');
    const secondRack = await seedLocation('storage');
    const first = await receiveStockAt(itemId, firstRack, qty('10', 'NAR'));
    const second = await receiveStockAt(itemId, secondRack, qty('1', 'NAR'));
    const firstKeyId = first.data.lines[0]?.toStockKeyId ?? '';
    const secondKeyId = second.data.lines[0]?.toStockKeyId ?? '';
    const { data: adjusted } = await runCommand(adjustCommand({ branchId: branchId(), ports }), {
      commandId: uuidv7(),
      businessDate: '2026-12-03',
      reasonCode: 'count_variance',
      lines: [
        { stockKeyId: firstKeyId, quantity: qty('-2', 'NAR') },
        { stockKeyId: secondKeyId, quantity: qty('5', 'NAR') },
      ],
    });
    expect(await balanceOf(firstKeyId)).toBe('8.000000');
    expect(await balanceOf(secondKeyId)).toBe('6.000000');
    const lines = await asUser(database, clerk(), (tx) =>
      tx
        .select()
        .from(movementLine)
        .where(eq(movementLine.movementId, adjusted.movementId))
        .orderBy(movementLine.lineNumber),
    );
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ fromStockKeyId: firstKeyId });
    expect(lines[0]?.quantityValue).toMatch(/^2(\.0+)?$/);
    expect(lines[0]?.toStockKeyId).not.toBe(firstKeyId);
    expect(lines[1]).toMatchObject({ toStockKeyId: secondKeyId });
    expect(lines[1]?.quantityValue).toMatch(/^5(\.0+)?$/);
    expect(lines[1]?.fromStockKeyId).not.toBe(secondKeyId);
  });

  it('INV-T24 TC5 refuses a negative adjustment larger than the balance', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const storage = await seedLocation('storage');
    const received = await receiveStockAt(itemId, storage, qty('3', 'NAR'));
    const keyId = received.data.lines[0]?.toStockKeyId ?? '';
    const beforeMovements = await countRows(movement);
    const beforeLines = await countRows(movementLine);
    await expect(
      runCommand(adjustCommand({ branchId: branchId(), ports }), {
        commandId: uuidv7(),
        businessDate: '2026-12-03',
        reasonCode: 'count_variance',
        lines: [{ stockKeyId: keyId, quantity: qty('-4', 'NAR') }],
      }),
    ).rejects.toMatchObject({
      fields: [
        {
          field: 'lines.0.quantity',
          message: expect.stringContaining(`${keyId} has 3 unreserved`),
        },
      ],
    });
    expect(await countRows(movement)).toBe(beforeMovements);
    expect(await countRows(movementLine)).toBe(beforeLines);
    expect(await balanceOf(keyId)).toBe('3.000000');
  });

  it('INV-T24 TC6 reuses the scrap location on a second scrap', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const storage = await seedLocation('storage');
    const received = await receiveStockAt(itemId, storage, qty('4', 'NAR'));
    const keyId = received.data.lines[0]?.toStockKeyId ?? '';
    await runCommand(
      scrapCommand({ branchId: branchId(), ports }),
      scrapBody(keyId, qty('1', 'NAR'), 'write_off'),
    );
    await runCommand(
      scrapCommand({ branchId: branchId(), ports }),
      scrapBody(keyId, qty('1', 'NAR'), 'write_off'),
    );
    const scrapPlaces = await asUser(database, clerk(), (tx) =>
      tx.select().from(location).where(eq(location.locationType, 'scrap')),
    );
    expect(scrapPlaces).toHaveLength(1);
  });

  it('INV-T24 TC7 refuses another branch and replays the same command id', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const homeStorage = await seedLocation('storage');
    const elsewhere = await seedLocation('storage', 1);
    const home = await receiveStockAt(itemId, homeStorage, qty('6', 'NAR'));
    const other = await receiveStockAt(itemId, elsewhere, { ...qty('4', 'NAR'), onBranch: 1 });
    const homeKeyId = home.data.lines[0]?.toStockKeyId ?? '';
    const otherKeyId = other.data.lines[0]?.toStockKeyId ?? '';
    await expect(
      runCommand(
        scrapCommand({ branchId: branchId(), ports }),
        scrapBody(otherKeyId, qty('1', 'NAR'), 'write_off'),
      ),
    ).rejects.toMatchObject({
      fields: [{ field: 'lines.0.stockKeyId' }],
    });
    expect(await balanceOf(otherKeyId)).toBe('4.000000');

    const body = scrapBody(homeKeyId, qty('2', 'NAR'), 'write_off');
    const first = await runCommand(scrapCommand({ branchId: branchId(), ports }), body);
    const replay = await runCommand(scrapCommand({ branchId: branchId(), ports }), body);
    expect(replay.data).toEqual(first.data);
    const scraps = await asUser(database, clerk(), (tx) =>
      tx.select().from(movement).where(eq(movement.movementType, 'scrap')),
    );
    expect(scraps).toHaveLength(1);
    await expect(
      runCommand(scrapCommand({ branchId: branchId(), ports }), {
        ...scrapBody(homeKeyId, qty('3', 'NAR'), 'write_off'),
        commandId: body.commandId,
      }),
    ).rejects.toMatchObject({ code: 'idempotency_conflict' });
  });
});
