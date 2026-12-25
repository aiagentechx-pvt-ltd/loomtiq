import { and, asc, eq, inArray } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { parseDecimal, plainString } from '@loomtiq/decimal';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { WriteErrorCode } from '@loomtiq/write';
import {
  changeStatusCommand,
  putAwayCommand,
  receiveStockCommand,
  reverseMovementCommand,
  scrapCommand,
  setInspectionRequiredCommand,
  transferCommand,
} from '../../index';
import { balance, movement, movementLine, stockKey } from '../../infra/schema';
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

function reverseBody(movementId: string, overrides: Record<string, unknown> = {}) {
  return {
    commandId: uuidv7(),
    businessDate: '2026-12-04',
    reasonCode: 'correction',
    movementId,
    ...overrides,
  };
}

async function reverse(movementId: string, overrides: Record<string, unknown> = {}) {
  return runCommand(
    reverseMovementCommand({ branchId: branchId(), ports }),
    reverseBody(movementId, overrides),
  );
}

async function linesOf(movementId: string) {
  return asUser(database, clerk(), (tx) =>
    tx
      .select()
      .from(movementLine)
      .where(eq(movementLine.movementId, movementId))
      .orderBy(asc(movementLine.lineNumber)),
  );
}

async function noteOf(movementId: string) {
  const [stored] = await asUser(database, clerk(), (tx) =>
    tx.select({ note: movement.note }).from(movement).where(eq(movement.id, movementId)),
  );
  return stored?.note;
}

describe('reversal', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it.each([
    ['#1641 TC1 keeps the note', { note: 'Counted twice' }, 'Counted twice'],
    ['#1641 TC2 stores no note when none was given', {}, null],
  ])('%s', async (_name, given, stored) => {
    const received = await receiveStockAt(
      await seedItem({ unit: 'KGM' }),
      await seedLocation('storage'),
      qty('10', 'KGM'),
    );

    const { data: reversed } = await reverse(received.data.movementId, given);

    expect(await noteOf(reversed.movementId)).toBe(stored);
  });

  it('INV-T27 TC1 reverses a two-line transfer and nets each key to zero', async () => {
    const itemId = await seedItem({ unit: 'KGM' });
    const rackA = await seedLocation('storage');
    const rackB = await seedLocation('storage');
    const received = await receiveStockAt(itemId, rackA, qty('10', 'KGM'));
    const keyA = received.data.lines[0]?.toStockKeyId ?? '';
    const secondItem = await seedItem({ unit: 'NAR' });
    const receivedB = await receiveStockAt(secondItem, rackA, qty('4', 'NAR'));
    const keyA2 = receivedB.data.lines[0]?.toStockKeyId ?? '';

    const { data: transferred } = await runCommand(
      transferCommand({ branchId: branchId(), ports }),
      {
        commandId: uuidv7(),
        businessDate: '2026-12-02',
        lines: [
          { stockKeyId: keyA, quantity: qty('6', 'KGM'), toLocationId: rackB },
          { stockKeyId: keyA2, quantity: qty('4', 'NAR'), toLocationId: rackB },
        ],
      },
    );
    const transferLines = await linesOf(transferred.movementId);
    expect(transferLines).toHaveLength(2);
    const keyB1 = transferLines[0]?.toStockKeyId ?? '';
    const keyB2 = transferLines[1]?.toStockKeyId ?? '';
    expect(await balanceOf(keyA)).toBe('4.000000');
    expect(await balanceOf(keyB1)).toBe('6.000000');
    expect(await balanceOf(keyA2)).toBe('0.000000');
    expect(await balanceOf(keyB2)).toBe('4.000000');

    const { data: reversed } = await reverse(transferred.movementId);
    const reverseLines = await linesOf(reversed.movementId);
    expect(reverseLines).toHaveLength(2);
    expect(reverseLines[0]).toMatchObject({
      fromStockKeyId: keyB1,
      toStockKeyId: keyA,
      quantityValue: '6.000000',
      baseQuantity: '6.000000',
    });
    expect(reverseLines[1]).toMatchObject({
      fromStockKeyId: keyB2,
      toStockKeyId: keyA2,
      quantityValue: '4.000000',
      baseQuantity: '4.000000',
    });
    const [header] = await asUser(database, clerk(), (tx) =>
      tx.select().from(movement).where(eq(movement.id, reversed.movementId)),
    );
    expect(header).toMatchObject({
      movementType: 'reversal',
      reversalOf: transferred.movementId,
      reasonCode: 'correction',
      businessDate: '2026-12-04',
    });

    expect(await balanceOf(keyA)).toBe('10.000000');
    expect(await balanceOf(keyB1)).toBe('0.000000');
    expect(await balanceOf(keyA2)).toBe('4.000000');
    expect(await balanceOf(keyB2)).toBe('0.000000');

    const both = await asUser(database, clerk(), (tx) =>
      tx
        .select()
        .from(movementLine)
        .where(inArray(movementLine.movementId, [transferred.movementId, reversed.movementId])),
    );
    const net = new Map<string, ReturnType<typeof parseDecimal>>();
    for (const line of both) {
      const qtyBase = parseDecimal(line.baseQuantity);
      net.set(
        line.fromStockKeyId,
        (net.get(line.fromStockKeyId) ?? parseDecimal('0')).minus(qtyBase),
      );
      net.set(line.toStockKeyId, (net.get(line.toStockKeyId) ?? parseDecimal('0')).plus(qtyBase));
    }
    for (const [, total] of net) {
      expect(plainString(total)).toBe('0');
    }
  });

  it('INV-T27 TC2 reverses a scrap back to the place and status it left', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const bin = await seedLocation('storage');
    const onHand = await receiveStockAt(itemId, bin, qty('5', 'NAR'));
    const availableId = onHand.data.lines[0]?.toStockKeyId ?? '';
    const toDamaged = await runCommand(changeStatusCommand({ branchId: branchId(), ports }), {
      commandId: uuidv7(),
      businessDate: '2026-12-02',
      reasonCode: 'write_off',
      dispositionId: null,
      lines: [
        {
          stockKeyId: availableId,
          quantity: qty('5', 'NAR'),
          toStatus: 'damaged',
          toStatusReason: null,
        },
      ],
    });
    const damagedId = (await linesOf(toDamaged.data.movementId))[0]?.toStockKeyId ?? '';
    const scrapResult = await runCommand(scrapCommand({ branchId: branchId(), ports }), {
      commandId: uuidv7(),
      businessDate: '2026-12-03',
      reasonCode: 'write_off',
      lines: [{ stockKeyId: damagedId, quantity: qty('5', 'NAR') }],
    });
    expect(await balanceOf(damagedId)).toBe('0.000000');
    const sinkKeyId = (await linesOf(scrapResult.data.movementId))[0]?.toStockKeyId ?? '';

    const undone = await reverse(scrapResult.data.movementId);
    expect((await linesOf(undone.data.movementId))[0]).toMatchObject({
      fromStockKeyId: sinkKeyId,
      toStockKeyId: damagedId,
    });
    expect(await balanceOf(damagedId)).toBe('5.000000');
    const [restored] = await asUser(database, clerk(), (tx) =>
      tx.select().from(stockKey).where(eq(stockKey.id, damagedId)),
    );
    expect(restored).toMatchObject({ status: 'damaged', locationId: bin });
  });

  it('INV-T27 TC3 refuses a second reversal and lets only one concurrent reversal succeed', async () => {
    const itemId = await seedItem({ unit: 'KGM' });
    const rackA = await seedLocation('storage');
    const rackB = await seedLocation('storage');
    const received = await receiveStockAt(itemId, rackA, qty('8', 'KGM'));
    const keyA = received.data.lines[0]?.toStockKeyId ?? '';
    const { data: transferred } = await runCommand(
      transferCommand({ branchId: branchId(), ports }),
      {
        commandId: uuidv7(),
        businessDate: '2026-12-02',
        lines: [{ stockKeyId: keyA, quantity: qty('8', 'KGM'), toLocationId: rackB }],
      },
    );

    await reverse(transferred.movementId);
    const beforeSecond = await countRows(movement);
    await expect(reverse(transferred.movementId)).rejects.toMatchObject({
      fields: [
        {
          field: 'movementId',
          message: expect.stringContaining('cannot be reversed'),
        },
      ],
    });
    expect(await countRows(movement)).toBe(beforeSecond);

    const item2 = await seedItem({ unit: 'NAR' });
    const received2 = await receiveStockAt(item2, rackA, qty('3', 'NAR'));
    const key2 = received2.data.lines[0]?.toStockKeyId ?? '';
    const { data: otherTransfer } = await runCommand(
      transferCommand({ branchId: branchId(), ports }),
      {
        commandId: uuidv7(),
        businessDate: '2026-12-02',
        lines: [{ stockKeyId: key2, quantity: qty('3', 'NAR'), toLocationId: rackB }],
      },
    );
    const outcomes = await Promise.allSettled([
      reverse(otherTransfer.movementId),
      reverse(otherTransfer.movementId),
    ]);
    expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
    const refused = outcomes.find((outcome) => outcome.status === 'rejected');
    expect(refused?.status === 'rejected' && JSON.stringify(refused.reason)).toContain(
      'cannot be reversed',
    );
    const reversals = await asUser(database, clerk(), (tx) =>
      tx
        .select()
        .from(movement)
        .where(
          and(
            eq(movement.movementType, 'reversal'),
            eq(movement.reversalOf, otherTransfer.movementId),
          ),
        ),
    );
    expect(reversals).toHaveLength(1);
  });

  it('INV-T27 TC4 refuses a sourced receipt, a disposition status change, and a reversal', async () => {
    const itemId = await seedItem({ unit: 'KGM' });
    const storage = await seedLocation('storage');

    const { data: sourced } = await runCommand(
      receiveStockCommand({ branchId: branchId(), ports }),
      {
        commandId: uuidv7(),
        businessDate: '2026-12-01',
        sourceDocument: { type: 'goods_receipt', id: uuidv7(), code: 'GR-1' },
        lines: [{ itemId, variantId: null, quantity: qty('2', 'KGM'), toLocationId: storage }],
      },
    );
    const afterSourced = {
      movements: await countRows(movement),
      keys: await countRows(stockKey),
      balances: await countRows(balance),
    };
    await expect(reverse(sourced.movementId)).rejects.toMatchObject({
      fields: [{ field: 'movementId', message: expect.stringContaining('cannot be reversed') }],
    });
    expect(await countRows(movement)).toBe(afterSourced.movements);
    expect(await countRows(stockKey)).toBe(afterSourced.keys);
    expect(await countRows(balance)).toBe(afterSourced.balances);

    const holdItem = await seedItem({ unit: 'NAR' });
    await runCommand(setInspectionRequiredCommand, {
      commandId: uuidv7(),
      itemId: holdItem,
      inspectionRequired: true,
    });
    const held = await receiveStockAt(holdItem, storage, qty('2', 'NAR'));
    const holdKey = held.data.lines[0]?.toStockKeyId ?? '';
    const released = await runCommand(changeStatusCommand({ branchId: branchId(), ports }), {
      commandId: uuidv7(),
      businessDate: '2026-12-02',
      reasonCode: 'quality_release',
      dispositionId: uuidv7(),
      lines: [
        {
          stockKeyId: holdKey,
          quantity: qty('2', 'NAR'),
          toStatus: 'available',
          toStatusReason: null,
        },
      ],
    });
    const afterDisposition = {
      movements: await countRows(movement),
      keys: await countRows(stockKey),
      balances: await countRows(balance),
    };
    await expect(reverse(released.data.movementId)).rejects.toMatchObject({
      fields: [{ field: 'movementId', message: expect.stringContaining('cannot be reversed') }],
    });
    expect(await countRows(movement)).toBe(afterDisposition.movements);
    expect(await countRows(stockKey)).toBe(afterDisposition.keys);
    expect(await countRows(balance)).toBe(afterDisposition.balances);

    const rackB = await seedLocation('storage');
    const transferItem = await seedItem({ unit: 'KGM' });
    const transferReceive = await receiveStockAt(transferItem, storage, qty('1', 'KGM'));
    const transferKey = transferReceive.data.lines[0]?.toStockKeyId ?? '';
    const { data: transferred } = await runCommand(
      transferCommand({ branchId: branchId(), ports }),
      {
        commandId: uuidv7(),
        businessDate: '2026-12-02',
        lines: [{ stockKeyId: transferKey, quantity: qty('1', 'KGM'), toLocationId: rackB }],
      },
    );
    const { data: firstReverse } = await reverse(transferred.movementId);
    const afterReverse = {
      movements: await countRows(movement),
      keys: await countRows(stockKey),
      balances: await countRows(balance),
    };
    await expect(reverse(firstReverse.movementId)).rejects.toMatchObject({
      fields: [{ field: 'movementId', message: expect.stringContaining('cannot be reversed') }],
    });
    expect(await countRows(movement)).toBe(afterReverse.movements);
    expect(await countRows(stockKey)).toBe(afterReverse.keys);
    expect(await countRows(balance)).toBe(afterReverse.balances);
  });

  it('INV-T27 TC5 refuses reversing a put-away after the stock moved on', async () => {
    const itemId = await seedItem({ unit: 'KGM' });
    const receiving = await seedLocation('receiving');
    const rack = await seedLocation('storage');
    const elsewhere = await seedLocation('storage');
    const received = await receiveStockAt(itemId, receiving, qty('9', 'KGM'));
    const receivingKey = received.data.lines[0]?.toStockKeyId ?? '';
    const { data: putAway } = await runCommand(putAwayCommand({ branchId: branchId(), ports }), {
      commandId: uuidv7(),
      businessDate: '2026-12-02',
      lines: [{ stockKeyId: receivingKey, quantity: qty('9', 'KGM'), toLocationId: rack }],
    });
    const putAwayLines = await linesOf(putAway.movementId);
    const rackKey = putAwayLines[0]?.toStockKeyId ?? '';
    await runCommand(transferCommand({ branchId: branchId(), ports }), {
      commandId: uuidv7(),
      businessDate: '2026-12-03',
      lines: [{ stockKeyId: rackKey, quantity: qty('9', 'KGM'), toLocationId: elsewhere }],
    });
    const movementsBefore = await countRows(movement);
    const keysBefore = await countRows(stockKey);
    const balancesBefore = await countRows(balance);
    const rackBefore = await balanceOf(rackKey);
    await expect(reverse(putAway.movementId)).rejects.toMatchObject({
      fields: [
        {
          field: 'lines.0.quantity',
          message: expect.stringContaining('unreserved'),
        },
      ],
    });
    expect(await countRows(movement)).toBe(movementsBefore);
    expect(await countRows(stockKey)).toBe(keysBefore);
    expect(await countRows(balance)).toBe(balancesBefore);
    expect(await balanceOf(rackKey)).toBe(rackBefore);
    expect(await balanceOf(receivingKey)).toBe('0.000000');
  });

  it('INV-T27 TC6 refuses another branch and replays the same command id', async () => {
    const itemId = await seedItem({ unit: 'KGM' });
    const homeRack = await seedLocation('storage');
    const elsewhereRack = await seedLocation('storage', 1);
    const homeReceive = await receiveStockAt(itemId, homeRack, qty('5', 'KGM'));
    const homeKey = homeReceive.data.lines[0]?.toStockKeyId ?? '';
    const { data: homeTransfer } = await runCommand(
      transferCommand({ branchId: branchId(), ports }),
      {
        commandId: uuidv7(),
        businessDate: '2026-12-02',
        lines: [
          {
            stockKeyId: homeKey,
            quantity: qty('2', 'KGM'),
            toLocationId: await seedLocation('storage'),
          },
        ],
      },
    );

    const otherItem = await seedItem({ unit: 'NAR' });
    const otherReceive = await receiveStockAt(otherItem, elsewhereRack, {
      ...qty('3', 'NAR'),
      onBranch: 1,
    });
    const otherKey = otherReceive.data.lines[0]?.toStockKeyId ?? '';
    const { data: otherTransfer } = await runCommand(
      transferCommand({ branchId: branchId(1), ports }),
      {
        commandId: uuidv7(),
        businessDate: '2026-12-02',
        lines: [
          {
            stockKeyId: otherKey,
            quantity: qty('3', 'NAR'),
            toLocationId: await seedLocation('storage', 1),
          },
        ],
      },
    );
    const before = await countRows(movement);
    await expect(reverse(otherTransfer.movementId)).rejects.toMatchObject({
      code: WriteErrorCode.notFound,
    });
    expect(await countRows(movement)).toBe(before);

    const body = reverseBody(homeTransfer.movementId);
    const first = await runCommand(reverseMovementCommand({ branchId: branchId(), ports }), body);
    const replay = await runCommand(reverseMovementCommand({ branchId: branchId(), ports }), body);
    expect(replay.data).toEqual(first.data);
    await expect(
      runCommand(reverseMovementCommand({ branchId: branchId(), ports }), {
        ...body,
        reasonCode: 'other_reason',
      }),
    ).rejects.toMatchObject({ code: 'idempotency_conflict' });
  });

  it('INV-T35 TC3 labels the reversal base quantity with the item base unit', async () => {
    const itemId = await seedItem({ unit: 'KGM', decimals: 3 });
    const rackA = await seedLocation('storage');
    const rackB = await seedLocation('storage');
    const received = await receiveStockAt(itemId, rackA, qty('2', 'KGM'));
    const keyA = received.data.lines[0]?.toStockKeyId ?? '';
    const resolvedUnits: string[] = [];
    const trackingPorts = {
      unitCodes: async (tx: unknown, ids: readonly string[]) => {
        const codes = await ports.unitCodes(tx as never, ids);
        for (const id of ids) {
          const code = codes.get(id);
          if (code !== undefined) {
            resolvedUnits.push(code);
          }
        }
        return codes;
      },
      entryDecimals: ports.entryDecimals,
      companyOfBranch: ports.companyOfBranch,
      branchToday: ports.branchToday,
      trackingDefinitions: ports.trackingDefinitions,
    };
    const { data: transferred } = await runCommand(
      transferCommand({ branchId: branchId(), ports }),
      {
        commandId: uuidv7(),
        businessDate: '2026-12-02',
        lines: [{ stockKeyId: keyA, quantity: qty('1500', 'GRM'), toLocationId: rackB }],
      },
    );
    const transferLine = (await linesOf(transferred.movementId))[0];
    expect(transferLine).toMatchObject({
      quantityValue: '1500.000000',
      quantityUnit: 'GRM',
      baseQuantity: '1.500000',
    });

    const { data: reversed } = await runCommand(
      reverseMovementCommand({ branchId: branchId(), ports: trackingPorts }),
      reverseBody(transferred.movementId),
    );
    const reverseLine = (await linesOf(reversed.movementId))[0];
    expect(reverseLine).toMatchObject({
      quantityValue: '1500.000000',
      quantityUnit: 'GRM',
      baseQuantity: '1.500000',
    });
    expect(resolvedUnits).toContain('KGM');
  });
});
