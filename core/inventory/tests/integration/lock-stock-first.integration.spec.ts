import { eq } from 'drizzle-orm';
import { allocationErrors, inventoryCommandErrors, stockCountLimits } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { deriveCommandId, executeCommand } from '@loomtiq/write';
import {
  adjustCommand,
  changeStatusCommand,
  finishCountingCommand,
  issueAgainstRequestCommand,
  issueHandlingUnitsToProductionCommand,
  issueUnitsAgainstRequestCommand,
  lockStockToChangeStatus,
  lockStockToProduce,
  lockStockToShip,
  openStockCountCommand,
  postStockCountCommand,
  raiseMaterialRequestCommand,
  recordCountedQuantitiesCommand,
  releaseReservationsCommand,
  returnHandlingUnitsFromProductionCommand,
  scrapCommand,
  setTrackingDimensionsCommand,
  shipCommand,
  shipHandlingUnitsCommand,
  transferCommand,
  unpackCommand,
} from '../../index';
import { movementLine } from '../../infra/schema';
import { allocate, reservedAt } from './allocation-fixtures';
import { homeTenant, tenantBranchUser } from './branch-fixture';
import { DAY, factoryAt, nar, receiveAt, unitItem, unitReads } from './handling-unit-fixtures';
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
import { meetBetweenPostings, runTogether } from './meet-between-postings';
import { stillPending } from './still-pending';
import {
  COUNT_EDIT,
  COUNT_SAVE,
  finishBody,
  openBody,
  postBody,
  readStoredCount,
  readStoredLines,
  receiveMany,
  recordAllLines,
  seedStockCountSeries,
} from './stock-count-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);

const UNIT = 'KGM';
const WAIT_MS = 250;
const TWO_BATCHES_TIMEOUT_MS = 60_000;
const kgm = (value: string) => qty(value, UNIT);

beforeEach(async () => {
  await database.reset();
  unitCodeOf.clear();
  await seedMaterialRequestSeries();
  await seedStockCountSeries(database);
});

/** An item kept in handling units, in kilograms. */
async function rollItem(): Promise<string> {
  const itemId = await seedItem({ unit: UNIT });
  await runCommand(setTrackingDimensionsCommand, {
    commandId: uuidv7(),
    itemId,
    lotTracked: false,
    expiryRequired: false,
    handlingUnitTracked: true,
  });
  return itemId;
}

/** Receives 50 kilograms into a new unit. */
async function receiveRoll(itemId: string, placeId: string, code: string) {
  const { data: received } = await receiveAt(0, [
    {
      itemId,
      variantId: null,
      quantity: kgm('50'),
      toLocationId: placeId,
      handlingUnit: { code, typeKey: 'type_box', parent: null },
    },
  ]);
  const unit = await unitReads(database).storedUnit(code);
  return { unitId: unit.id, stockKeyId: received.lines[0]?.toStockKeyId ?? '' };
}

/** 50 kilograms of the item on a key without a unit. */
async function unpackedStock(itemId: string, placeId: string): Promise<string> {
  const { stockKeyId } = await receiveRoll(itemId, placeId, 'UNPACKED');
  const { data: unpacked } = await runCommand(
    unpackCommand(factoryAt()),
    { commandId: uuidv7(), businessDate: DAY, lines: [{ stockKeyId, quantity: kgm('50') }] },
    new Set(['inventory.unpack.save']),
  );
  return unpacked.lines[0]?.toStockKeyId ?? '';
}

function scrap(stockKeyIds: readonly string[]) {
  return runCommand(scrapCommand(factoryAt()), {
    commandId: uuidv7(),
    businessDate: DAY,
    reasonCode: 'damaged',
    lines: stockKeyIds.map((stockKeyId) => ({ stockKeyId, quantity: kgm('1') })),
  });
}

function transfer(stockKeyIds: readonly string[], toLocationId: string, unit = UNIT) {
  return runCommand(transferCommand(factoryAt()), {
    commandId: uuidv7(),
    businessDate: DAY,
    lines: stockKeyIds.map((stockKeyId) => ({
      stockKeyId,
      quantity: qty('1', unit),
      toLocationId,
    })),
  });
}

async function toKeyOfLine(lineId: string): Promise<string> {
  const [line] = await asUser(database, clerk(), (tx) =>
    tx
      .select({ toStockKeyId: movementLine.toStockKeyId })
      .from(movementLine)
      .where(eq(movementLine.id, lineId)),
  );
  return line?.toStockKeyId ?? '';
}

describe('commands that post more than once', () => {
  /** An open request for 40 kilograms held on loose stock, and a roll that can cover it alone. */
  async function requestHeldOnLooseStock() {
    const itemId = await rollItem();
    const store = await seedLocation('storage');
    const floor = await seedLocation('production');
    const looseKeyId = await unpackedStock(itemId, store);
    const roll = await receiveRoll(itemId, store, 'ROLL-1');
    // The roll has been on the floor before, so its key there exists and sorts after the loose key.
    const moveUnit = { businessDate: DAY, sourceDocument: null };
    const { data: onFloor } = await runCommand(issueHandlingUnitsToProductionCommand(factoryAt()), {
      ...moveUnit,
      commandId: uuidv7(),
      lines: [{ handlingUnitId: roll.unitId, toLocationId: floor }],
    });
    await runCommand(returnHandlingUnitsFromProductionCommand(factoryAt()), {
      ...moveUnit,
      commandId: uuidv7(),
      lines: [{ handlingUnitId: roll.unitId, toLocationId: store }],
    });
    const { data: request } = await runCommand(raiseMaterialRequestCommand(factoryAt()), {
      commandId: uuidv7(),
      businessDate: DAY,
      neededBy: '2026-12-20',
      toLocationId: floor,
      lines: [{ itemId, variantId: null, quantity: kgm('40') }],
    });
    const requestLineId = request.lineIds[0] ?? '';
    const reservationIds = await allocate([requestLineId]);
    expect(await reservedAt(database, looseKeyId)).toBe('40.000000');
    const commandId = uuidv7();
    const issueRollBody = {
      businessDate: DAY,
      materialRequestId: request.materialRequestId,
      lines: [{ requestLineId, handlingUnitId: roll.unitId }],
    };
    return {
      looseKeyId,
      floorKeyId: onFloor.lines[0]?.toStockKeyId ?? '',
      reservationIds,
      rollMovement: {
        commandId: deriveCommandId(commandId, 'issue_handling_units'),
        stockKeyId: roll.stockKeyId,
      },
      issueRoll: () =>
        runCommand(issueUnitsAgainstRequestCommand(factoryAt()), {
          ...issueRollBody,
          commandId,
        }),
      issueRollBody,
      floor,
    };
  }

  it('#1233 TC1 an issue of a roll with a hold left over and a scrap of the same stock both finish', async () => {
    const held = await requestHeldOnLooseStock();

    const outcome = await meetBetweenPostings(database, held.rollMovement, {
      command: held.issueRoll,
      other: () => scrap([held.looseKeyId, held.floorKeyId]),
    });

    expect(outcome).toMatchObject({
      commandOutcome: { status: 'fulfilled' },
      otherOutcome: { status: 'fulfilled' },
    });
    expect(await reservedAt(database, held.looseKeyId)).toBe('0.000000');
    expect(await balanceOf(held.looseKeyId)).toBe('49.000000');
    expect(await balanceOf(held.floorKeyId)).toBe('49.000000');
  });

  it('#1233 TC1 an issue of a roll finishes, and a release of its leftover hold is refused as no longer open', async () => {
    const held = await requestHeldOnLooseStock();

    const outcome = await meetBetweenPostings(database, held.rollMovement, {
      command: held.issueRoll,
      other: () =>
        runCommand(
          releaseReservationsCommand(factoryAt()),
          {
            commandId: uuidv7(),
            reasonCode: 'no_longer_needed',
            reservationIds: held.reservationIds,
          },
          new Set(['inventory.allocation.cancel']),
        ),
    });

    expect(outcome).toMatchObject({
      commandOutcome: { status: 'fulfilled' },
      otherOutcome: {
        status: 'rejected',
        reason: { refusalCode: allocationErrors.reservationNotOpen.code },
      },
    });
    expect(await reservedAt(database, held.looseKeyId)).toBe('0.000000');
  });

  /**
   * A roll covered the first line and left its hold, made first, open. The issue of the second line
   * closes the request.
   */
  async function requestWithLeftoverHold() {
    const covered = await rollItem();
    const lastItemId = await seedItem({ unit: UNIT });
    const store = await seedLocation('storage');
    const floor = await seedLocation('production');
    const leftoverKeyId = await unpackedStock(covered, store);
    const { data: received } = await receiveStockAt(lastItemId, store, kgm('50'));
    const otherKeyId = received.lines[0]?.toStockKeyId ?? '';
    const roll = await receiveRoll(covered, store, 'ROLL-1');
    const { data: request } = await runCommand(raiseMaterialRequestCommand(factoryAt()), {
      commandId: uuidv7(),
      businessDate: DAY,
      neededBy: '2026-12-20',
      toLocationId: floor,
      lines: [covered, lastItemId].map((itemId) => ({
        itemId,
        variantId: null,
        quantity: kgm('40'),
      })),
    });
    const { materialRequestId, lineIds } = request;
    const [coveredLineId = '', lastLineId = ''] = lineIds;
    const [leftoverId = ''] = await allocate([coveredLineId]);
    const [lastLineHoldId = ''] = await allocate([lastLineId]);
    await runCommand(issueUnitsAgainstRequestCommand(factoryAt()), {
      commandId: uuidv7(),
      businessDate: DAY,
      materialRequestId,
      lines: [{ requestLineId: coveredLineId, handlingUnitId: roll.unitId }],
    });
    const commandId = uuidv7();
    return {
      leftoverKeyId,
      leftoverId,
      otherKeyId,
      issueMovement: {
        commandId: deriveCommandId(commandId, 'issue_production'),
        stockKeyId: otherKeyId,
      },
      issueLastLine: () =>
        runCommand(issueAgainstRequestCommand(factoryAt()), {
          commandId,
          businessDate: DAY,
          materialRequestId,
          lines: [{ reservationId: lastLineHoldId, quantity: kgm('40') }],
        }),
    };
  }

  it('#1739 an issue from a hold that closes the request and a scrap of the stock left over both finish', async () => {
    const held = await requestWithLeftoverHold();

    const outcome = await meetBetweenPostings(database, held.issueMovement, {
      command: held.issueLastLine,
      other: () => scrap([held.leftoverKeyId, held.otherKeyId]),
    });

    expect(outcome).toMatchObject({
      commandOutcome: { status: 'fulfilled' },
      otherOutcome: { status: 'fulfilled' },
    });
    expect(await reservedAt(database, held.leftoverKeyId)).toBe('0.000000');
    expect(await balanceOf(held.leftoverKeyId)).toBe('49.000000');
    expect(await balanceOf(held.otherKeyId)).toBe('9.000000');
  });

  it('#1739 an issue from a hold closes the request, and a release of the hold left over is refused as no longer open', async () => {
    const held = await requestWithLeftoverHold();

    const outcome = await meetBetweenPostings(database, held.issueMovement, {
      command: held.issueLastLine,
      other: () =>
        runCommand(
          releaseReservationsCommand(factoryAt()),
          {
            commandId: uuidv7(),
            reasonCode: 'no_longer_needed',
            reservationIds: [held.leftoverId],
          },
          new Set(['inventory.allocation.cancel']),
        ),
    });

    expect(outcome).toMatchObject({
      commandOutcome: { status: 'fulfilled' },
      otherOutcome: {
        status: 'rejected',
        reason: { refusalCode: allocationErrors.reservationNotOpen.code },
      },
    });
    expect(await reservedAt(database, held.leftoverKeyId)).toBe('0.000000');
  });

  it('#1704 TC2 a command that locked its stock first issues a roll, and a scrap of the stock that was held waits for it', async () => {
    const { issueRollBody, floor, looseKeyId, floorKeyId } = await requestHeldOnLooseStock();
    const commandId = uuidv7();
    let scrapped: Promise<unknown> = Promise.resolve();

    await runTogether(commandId, async (session) => {
      await lockStockToProduce(session, {
        branchId: branchId(),
        materialRequestId: issueRollBody.materialRequestId,
        moved: [],
        movedUnits: issueRollBody.lines.map(({ handlingUnitId }) => ({
          handlingUnitId,
          toLocationId: floor,
        })),
        consumedKeyIds: [],
        produced: [],
      });
      scrapped = scrap([looseKeyId, floorKeyId]);
      expect(await stillPending(scrapped, WAIT_MS)).toBe(true);
      await session.executeNested(issueUnitsAgainstRequestCommand(factoryAt()), {
        ...issueRollBody,
        commandId: deriveCommandId(commandId, 'issue'),
      });
    });
    await scrapped;

    expect(await reservedAt(database, looseKeyId)).toBe('0.000000');
    expect(await balanceOf(looseKeyId)).toBe('49.000000');
    expect(await balanceOf(floorKeyId)).toBe('49.000000');
  });

  describe('a count posted in two batches', () => {
    interface CountedKeys {
      readonly firstBatchKeyId: string;
      readonly lastBatchKeyId: string;
      /** In the last batch too, in a box. */
      readonly boxedKeyId: string;
      readonly otherPlaceId: string;
    }

    const adjust = (changes: readonly { stockKeyId: string; by: string }[]) =>
      runCommand(adjustCommand(factoryAt()), {
        commandId: uuidv7(),
        businessDate: DAY,
        reasonCode: 'recount',
        lines: changes.map(({ stockKeyId, by }) => ({ stockKeyId, quantity: nar(by) })),
      });

    /** A reviewed count with two variances more than a batch holds: a loose key and a box. */
    async function reviewedCount() {
      const placeId = await seedLocation('storage');
      const oldest = await receiveStockAt(await seedItem({ unit: 'NAR' }), placeId, nar('2'));
      const firstBatchKeyId = oldest.data.lines[0]?.toStockKeyId ?? '';
      // Adjusted before, so only the last batch has an adjustment key still to make for the other command.
      await adjust([{ stockKeyId: firstBatchKeyId, by: '-1' }]);
      await receiveMany(placeId, stockCountLimits.adjustmentLinesMax);
      await receiveAt(0, [
        {
          itemId: await unitItem(),
          variantId: null,
          quantity: nar('1'),
          toLocationId: placeId,
          handlingUnit: { code: 'BOX-1', typeKey: 'type_box', parent: null },
        },
      ]);
      const { data: opened } = await runCommand(
        openStockCountCommand(factoryAt()),
        openBody([placeId]),
        COUNT_SAVE,
      );
      const { stockCountId } = opened;
      const lines = await readStoredLines(database, stockCountId);
      await recordAllLines({
        runRecord: (body) =>
          runCommand(recordCountedQuantitiesCommand(factoryAt()), body, COUNT_EDIT),
        stockCountId,
        lines,
        counted: nar('3'),
      });
      const counted = await readStoredCount(database, stockCountId);
      await runCommand(
        finishCountingCommand({ branchId: branchId() }),
        finishBody(stockCountId, counted?.version ?? 0),
        COUNT_EDIT,
      );
      const reviewed = await readStoredCount(database, stockCountId);
      // The batches go in stock key order.
      const keyIds = lines
        .map((line) => line.stockKeyId)
        .sort((left, right) => left.localeCompare(right));
      expect(keyIds[0]).toBe(firstBatchKeyId);
      const [lastBatchKeyId = '', boxedKeyId = ''] = keyIds.slice(-2);
      return {
        stockCountId,
        version: reviewed?.version ?? 0,
        firstBatchKeyId,
        lastBatchKeyId,
        boxedKeyId,
        otherPlaceId: await seedLocation('storage'),
      };
    }

    async function postCount(stockCountId: string, version: number, commandId: string) {
      const approver = tenantBranchUser(homeTenant(database), 0);
      return executeCommand(
        await callerOf(approver, new Set(['inventory.stock-count.approve'])),
        postStockCountCommand(factoryAt()),
        postBody(stockCountId, version, { commandId }),
      );
    }

    it.each([
      {
        // Needs no new key and no unit, so stock key order alone keeps this case from a deadlock.
        name: 'a transfer',
        other: ({ firstBatchKeyId, lastBatchKeyId, otherPlaceId }: CountedKeys) =>
          transfer([lastBatchKeyId, firstBatchKeyId], otherPlaceId, 'NAR'),
        left: { firstBatch: '2.000000', lastBatch: '2.000000', boxed: '3.000000' },
      },
      {
        name: 'an adjustment that needs a new key',
        other: ({ firstBatchKeyId, lastBatchKeyId }: CountedKeys) =>
          adjust([
            { stockKeyId: lastBatchKeyId, by: '-1' },
            { stockKeyId: firstBatchKeyId, by: '-1' },
          ]),
        left: { firstBatch: '2.000000', lastBatch: '2.000000', boxed: '3.000000' },
      },
      {
        name: 'an adjustment that adds to a box',
        other: ({ firstBatchKeyId, boxedKeyId }: CountedKeys) =>
          adjust([
            { stockKeyId: boxedKeyId, by: '1' },
            { stockKeyId: firstBatchKeyId, by: '-1' },
          ]),
        left: { firstBatch: '2.000000', lastBatch: '3.000000', boxed: '4.000000' },
      },
    ])(
      '#1233 TC2 and $name of keys of both batches both finish',
      async ({ other, left }) => {
        const count = await reviewedCount();
        const commandId = uuidv7();
        const firstBatch = {
          commandId: deriveCommandId(commandId, 'count-variance-1'),
          stockKeyId: count.firstBatchKeyId,
        };

        const outcome = await meetBetweenPostings(database, firstBatch, {
          command: () => postCount(count.stockCountId, count.version, commandId),
          other: () => other(count),
        });

        expect(outcome).toMatchObject({
          commandOutcome: { status: 'fulfilled' },
          otherOutcome: { status: 'fulfilled' },
        });
        expect({
          firstBatch: await balanceOf(count.firstBatchKeyId),
          lastBatch: await balanceOf(count.lastBatchKeyId),
          boxed: await balanceOf(count.boxedKeyId),
        }).toEqual(left);
      },
      TWO_BATCHES_TIMEOUT_MS,
    );
  });

  it('#1233 TC3 a shipment of a unit and loose stock finishes, and a scrap of the same stock is refused for what has left', async () => {
    const store = await seedLocation('storage');
    const loose = await receiveStockAt(await seedItem({ unit: UNIT }), store, kgm('50'));
    const looseKeyId = loose.data.lines[0]?.toStockKeyId ?? '';
    const roll = await receiveRoll(await rollItem(), store, 'ROLL-1');
    const commandId = uuidv7();
    const unitsCommandId = deriveCommandId(commandId, 'ship_units');
    const unitsMovement = { commandId: unitsCommandId, stockKeyId: roll.stockKeyId };
    const document = {
      businessDate: DAY,
      sourceDocument: { type: 'dispatch', id: uuidv7(), code: 'DSP-00001' },
    };

    const outcome = await meetBetweenPostings(database, unitsMovement, {
      command: () =>
        runTogether(commandId, async (session) => {
          await lockStockToShip(session, {
            branchId: branchId(),
            stockKeyIds: [roll.stockKeyId, looseKeyId],
            handlingUnitIds: [roll.unitId],
          });
          await session.executeNested(shipHandlingUnitsCommand(factoryAt()), {
            ...document,
            commandId: unitsCommandId,
            lines: [{ handlingUnitId: roll.unitId }],
          });
          await session.executeNested(shipCommand(factoryAt()), {
            ...document,
            commandId: deriveCommandId(commandId, 'ship'),
            lines: [{ stockKeyId: looseKeyId, quantity: kgm('5') }],
          });
        }),
      other: () => scrap([looseKeyId, roll.stockKeyId]),
    });

    expect(outcome).toMatchObject({
      commandOutcome: { status: 'fulfilled' },
      otherOutcome: {
        status: 'rejected',
        reason: { refusalCode: inventoryCommandErrors.insufficientStock.code },
      },
    });
    expect(await balanceOf(looseKeyId)).toBe('45.000000');
    expect(await balanceOf(roll.stockKeyId)).toBe('0.000000');
  });

  it('#1233 TC3 two status changes and a transfer of stock on the keys they add to both finish', async () => {
    const store = await seedLocation('storage');
    const elsewhere = await seedLocation('storage');
    const factory = { branchId: branchId(), ports };
    const blockedLine = (stockKeyId: string) => ({
      stockKeyId,
      quantity: kgm('5'),
      toStatus: 'blocked' as const,
      toStatusReason: 'rejected' as const,
    });
    const block = (stockKeyId: string, commandId: string) => ({
      commandId,
      businessDate: DAY,
      reasonCode: 'quality_reject',
      dispositionId: null,
      lines: [blockedLine(stockKeyId)],
    });
    const sourceKeyIds: string[] = [];
    const blockedKeyIds: string[] = [];
    for (let made = 0; made < 2; made += 1) {
      const received = await receiveStockAt(await seedItem({ unit: UNIT }), store, kgm('50'));
      const sourceKeyId = received.data.lines[0]?.toStockKeyId ?? '';
      const { data: changed } = await runCommand(
        changeStatusCommand(factory),
        block(sourceKeyId, uuidv7()),
      );
      sourceKeyIds.push(sourceKeyId);
      blockedKeyIds.push(await toKeyOfLine(changed.lineIds[0] ?? ''));
    }
    // The second status change adds to the key that sorts first.
    const [laterSource = '', earlierSource = ''] = sourceKeyIds;
    const commandId = uuidv7();
    const firstCommandId = deriveCommandId(commandId, 'first');
    const firstChange = { commandId: firstCommandId, stockKeyId: earlierSource };

    const outcome = await meetBetweenPostings(database, firstChange, {
      command: () =>
        runTogether(commandId, async (session) => {
          await lockStockToChangeStatus(
            session,
            branchId(),
            [earlierSource, laterSource].map(blockedLine),
          );
          const changes = [
            block(earlierSource, firstCommandId),
            block(laterSource, deriveCommandId(commandId, 'second')),
          ];
          for (const change of changes) {
            await session.executeNested(changeStatusCommand(factory), change);
          }
        }),
      other: () => transfer(blockedKeyIds, elsewhere),
    });

    expect(outcome).toMatchObject({
      commandOutcome: { status: 'fulfilled' },
      otherOutcome: { status: 'fulfilled' },
    });
    for (const keyId of blockedKeyIds) {
      expect(await balanceOf(keyId)).toBe('9.000000');
    }
  });
});
