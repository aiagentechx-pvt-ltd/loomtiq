import { asc, inArray } from 'drizzle-orm';
import { allocationErrors, inventoryCommandErrors, stockCountErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { addDecimal, compareDecimal } from '@loomtiq/decimal';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import {
  issueAgainstRequestCommand,
  issueToProductionCommand,
  openStockCountCommand,
  releaseReservationsCommand,
  returnFromProductionCommand,
  reverseMovementCommand,
  transferCommand,
} from '../../index';
import { heldOf } from '../../application/release-reservations';
import { findReleasableReservations } from '../../infra/reservation-repository';
import { stockKey } from '../../infra/schema';
import { allocate, raise, receive, reservedAt } from './allocation-fixtures';
import { holdBalanceForUpdate, holdStockCountSeries } from './count-freeze-lock.sql-escape';
import {
  balanceOf,
  branchId,
  callerOf,
  clerk,
  ports,
  qty,
  receiveStockAt,
  runCommand,
  seedItem,
  seedLocation,
  seedMaterialRequestSeries,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import { seedStockCountSeries } from './stock-count-fixture';
import { stillPending } from './still-pending';

const database = useTestDatabase();
useFixtureDatabase(database);

const UNIT = 'KGM';
const BUSINESS_DATE = '2026-12-11';
const WAIT_MS = 250;
const holdPermissions = new Set([
  'inventory.allocation.cancel',
  'inventory.issue-production.save',
  'inventory.return-production.save',
]);
const countPermissions = new Set(['inventory.stock-count.save']);

beforeEach(async () => {
  await database.reset();
  unitCodeOf.clear();
  await seedMaterialRequestSeries();
  await seedStockCountSeries(database);
});

async function stockAt(itemId: string, locationId: string, quantity: string): Promise<string> {
  const received = await receiveStockAt(itemId, locationId, qty(quantity, UNIT));
  return received.data.lines[0]?.toStockKeyId ?? '';
}

function transferAll(stockKeyIds: readonly string[], toLocationId: string, quantity: string) {
  return runCommand(transferCommand({ branchId: branchId(), ports }), {
    commandId: uuidv7(),
    businessDate: BUSINESS_DATE,
    lines: stockKeyIds.map((stockKeyId) => ({
      stockKeyId,
      quantity: qty(quantity, UNIT),
      toLocationId,
    })),
  });
}

/** Starts the attempts while the balance is held, so that they queue for it, then lets it go. */
async function startTogether<Result>(
  heldKeyId: string,
  attempts: readonly (() => Promise<Result>)[],
) {
  const held = await holdBalanceForUpdate(database, clerk(), heldKeyId);
  const running = attempts.map((attempt) => attempt());
  try {
    const waiting = await Promise.all(running.map((attempt) => stillPending(attempt, WAIT_MS)));
    expect(waiting).toEqual(running.map(() => true));
  } finally {
    await held.release();
  }
  return Promise.allSettled(running);
}

async function issueHolds(requestId: string, reservationIds: readonly string[], quantity: string) {
  return executeCommand(
    await callerOf(clerk(), holdPermissions),
    issueAgainstRequestCommand({ branchId: branchId(), ports }),
    {
      commandId: uuidv7(),
      businessDate: BUSINESS_DATE,
      materialRequestId: requestId,
      lines: reservationIds.map((reservationId) => ({
        reservationId,
        quantity: qty(quantity, UNIT),
      })),
    },
  );
}

/** A request for two items, both held from storage. */
async function heldRequest() {
  const keyIds: string[] = [];
  const lines: { itemId: string; value: string }[] = [];
  for (const value of ['4', '3']) {
    const itemId = await seedItem({ unit: UNIT });
    keyIds.push(await receive(itemId, '10'));
    lines.push({ itemId, value });
  }
  const { requestId, lineIds, floor } = await raise(lines);
  return { requestId, floor, keyIds, reservationIds: await allocate(lineIds) };
}

describe('postings that meet on the same balances', () => {
  it('#529 TC5 two transfers that name the same keys in opposite order, onto keys neither has yet, both finish', async () => {
    const rackId = await seedLocation('storage');
    const benchId = await seedLocation('storage');
    const itemIds = [await seedItem({ unit: UNIT }), await seedItem({ unit: UNIT })];
    const firstKeyId = await stockAt(itemIds[0] ?? '', rackId, '10');
    const secondKeyId = await stockAt(itemIds[1] ?? '', rackId, '10');

    const outcomes = await startTogether(firstKeyId, [
      () => transferAll([firstKeyId, secondKeyId], benchId, '3'),
      () => transferAll([secondKeyId, firstKeyId], benchId, '4'),
    ]);

    expect(outcomes.map((outcome) => outcome.status)).toEqual(['fulfilled', 'fulfilled']);
    expect(await balanceOf(firstKeyId)).toBe('3.000000');
    expect(await balanceOf(secondKeyId)).toBe('3.000000');
  });

  it('#529 TC5 a transfer out and a transfer back of the same two keys both finish', async () => {
    const rackId = await seedLocation('storage');
    const benchId = await seedLocation('storage');
    const itemId = await seedItem({ unit: UNIT });
    const rackKeyId = await stockAt(itemId, rackId, '10');
    const benchKeyId = await stockAt(itemId, benchId, '10');

    const outcomes = await startTogether(rackKeyId, [
      () => transferAll([rackKeyId], benchId, '3'),
      () => transferAll([benchKeyId], rackId, '4'),
    ]);

    expect(outcomes.map((outcome) => outcome.status)).toEqual(['fulfilled', 'fulfilled']);
    expect(await balanceOf(rackKeyId)).toBe('11.000000');
    expect(await balanceOf(benchKeyId)).toBe('9.000000');
  });

  it('#529 TC6 of two transfers that want the last stock, one gets it and the other is refused', async () => {
    const rackId = await seedLocation('storage');
    const benchId = await seedLocation('storage');
    const keyId = await stockAt(await seedItem({ unit: UNIT }), rackId, '10');

    const outcomes = await startTogether(keyId, [
      () => transferAll([keyId], benchId, '7'),
      () => transferAll([keyId], benchId, '7'),
    ]);

    expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
    expect(outcomes.find((outcome) => outcome.status === 'rejected')).toMatchObject({
      reason: { refusalCode: inventoryCommandErrors.insufficientStock.code },
    });
    expect(await balanceOf(keyId)).toBe('3.000000');
  });

  it('#529 TC7 of a release and an issue of the same holds one wins, and the balances hold what the reservations do', async () => {
    const { requestId, keyIds, reservationIds } = await heldRequest();
    const release = async () =>
      executeCommand(
        await callerOf(clerk(), holdPermissions),
        releaseReservationsCommand({ branchId: branchId(), ports }),
        {
          commandId: uuidv7(),
          reasonCode: 'no_longer_needed',
          reservationIds: [...reservationIds].reverse(),
        },
      );

    const outcomes = await startTogether<unknown>(keyIds[0] ?? '', [
      release,
      () => issueHolds(requestId, reservationIds, '1'),
    ]);

    expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
    expect(outcomes.find((outcome) => outcome.status === 'rejected')).toMatchObject({
      reason: { refusalCode: allocationErrors.reservationNotOpen.code },
    });
    const reservations = await asUser(database, clerk(), (tx) =>
      findReleasableReservations(tx, reservationIds),
    );
    for (const keyId of keyIds) {
      const heldOnKey = reservations
        .filter((reservation) => reservation.stockKeyId === keyId)
        .reduce((total, reservation) => addDecimal(total, heldOf(reservation)), '0');
      const reserved = (await reservedAt(database, keyId)) ?? '';
      expect(compareDecimal(reserved, heldOnKey), `${reserved} and ${heldOnKey}`).toBe(0);
    }
  });

  it('#529 TC10 an issue against a request and a return onto the same keys both finish', async () => {
    const { requestId, floor, keyIds, reservationIds } = await heldRequest();
    const onFloor = await runCommand(issueToProductionCommand({ branchId: branchId(), ports }), {
      commandId: uuidv7(),
      businessDate: BUSINESS_DATE,
      sourceDocument: null,
      lines: keyIds.map((stockKeyId) => ({
        stockKeyId,
        quantity: qty('2', UNIT),
        toLocationId: floor,
      })),
    });
    const places = await asUser(database, clerk(), (tx) =>
      tx.select().from(stockKey).where(inArray(stockKey.id, keyIds)).orderBy(asc(stockKey.id)),
    );

    const outcomes = await startTogether<unknown>(keyIds[0] ?? '', [
      () => issueHolds(requestId, reservationIds, '1'),
      () =>
        runCommand(returnFromProductionCommand({ branchId: branchId(), ports }), {
          commandId: uuidv7(),
          businessDate: BUSINESS_DATE,
          sourceDocument: null,
          lines: onFloor.data.lines
            .map((line, index) => ({
              stockKeyId: line.toStockKeyId,
              quantity: qty('2', UNIT),
              toLocationId: places[index]?.locationId ?? '',
            }))
            .reverse(),
        }),
    ]);

    expect(outcomes.map((outcome) => outcome.status)).toEqual(['fulfilled', 'fulfilled']);
    for (const keyId of keyIds) {
      expect(await balanceOf(keyId)).toBe('9.000000');
    }
  });

  it('#529 TC11 a reversal waits for a count that is being opened at the place, then is refused', async () => {
    const rackId = await seedLocation('storage');
    const benchId = await seedLocation('storage');
    const keyId = await stockAt(await seedItem({ unit: UNIT }), rackId, '10');
    const moved = await transferAll([keyId], benchId, '3');
    const series = await holdStockCountSeries(database, clerk());
    const opening = executeCommand(
      await callerOf(clerk(), countPermissions),
      openStockCountCommand({ branchId: branchId(), ports }),
      {
        commandId: uuidv7(),
        businessDate: BUSINESS_DATE,
        locationIds: [rackId],
        itemIds: [],
        blind: false,
      },
    );
    expect(await stillPending(opening, WAIT_MS)).toBe(true);

    const reversal = runCommand(reverseMovementCommand({ branchId: branchId(), ports }), {
      commandId: uuidv7(),
      businessDate: BUSINESS_DATE,
      reasonCode: 'correction',
      movementId: moved.data.movementId,
    });
    try {
      expect(await stillPending(reversal, WAIT_MS)).toBe(true);
    } finally {
      await series.release();
    }

    await opening;
    await expect(reversal).rejects.toMatchObject({
      refusalCode: stockCountErrors.stockFrozen.code,
    });
    expect(await balanceOf(keyId)).toBe('7.000000');
  });
});
