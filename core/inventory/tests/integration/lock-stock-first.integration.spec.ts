import { eq } from 'drizzle-orm';
import { inventoryCommandErrors, stockCountLimits } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { deriveCommandId, executeCommand, type CommandDefinition } from '@loomtiq/write';
import { z } from 'zod';
import {
  adjustCommand,
  changeStatusCommand,
  finishCountingCommand,
  issueHandlingUnitsToProductionCommand,
  issueUnitsAgainstRequestCommand,
  lockStockToChangeStatus,
  lockStockToShip,
  openStockCountCommand,
  postStockCountCommand,
  raiseMaterialRequestCommand,
  recordCountedQuantitiesCommand,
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
import { DAY, factoryAt, nar, receiveAt, unitReads } from './handling-unit-fixtures';
import { holdMovementOf } from './held-movement';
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
import { stillPending } from './still-pending';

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

/**
 * Stops the command after its posting `heldCommandId` has changed its balances, starts the other
 * command, then lets both go on. Both must be waiting before that, or the test fails.
 */
async function meetBetweenPostings(
  heldCommandId: string,
  attempts: { command: () => Promise<unknown>; other: () => Promise<unknown> },
) {
  const held = await holdMovementOf(database, heldCommandId);
  const command = attempts.command();
  const commandWaited = await stillPending(command, WAIT_MS);
  const other = attempts.other();
  const otherWaited = await stillPending(other, WAIT_MS);
  await held.release();
  const [commandOutcome, otherOutcome] = await Promise.allSettled([command, other]);
  expect({ commandWaited, otherWaited }).toEqual({ commandWaited: true, otherWaited: true });
  return { commandOutcome, otherOutcome };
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

type PeerCommand = CommandDefinition<{ commandId: string }, { commandId: string }>;

/** Runs several postings in one transaction, as a command of another module does through the host. */
async function runTogether(
  commandId: string,
  post: (session: Parameters<PeerCommand['handle']>[0]) => Promise<void>,
) {
  const schema = z.object({ commandId: z.uuid() });
  const command: PeerCommand = {
    module: 'peer',
    name: 'post_twice',
    permission: { kind: 'authenticated' },
    schema,
    commandId: (input) => input.commandId,
    resultSchema: schema,
    handle: async (session) => {
      await post(session);
      const fields = [{ field: 'state', after: 'posted' }];
      return {
        result: { commandId },
        auditedRows: [
          { entity: 'peer', entityId: commandId, action: 'insert', branchId: branchId(), fields },
        ],
      };
    },
  };
  return executeCommand(await callerOf(clerk()), command, { commandId });
}

describe('commands that post more than once', () => {
  it('#1233 TC1 an issue of a roll with a hold left over and a scrap of the same stock both finish', async () => {
    const itemId = await rollItem();
    const store = await seedLocation('storage');
    const floor = await seedLocation('production');
    const looseKeyId = await unpackedStock(itemId, store);
    const { unitId } = await receiveRoll(itemId, store, 'ROLL-1');
    // The roll has been on the floor before, so its key there exists and sorts after the loose key.
    const moveUnit = { commandId: uuidv7(), businessDate: DAY, sourceDocument: null };
    const { data: onFloor } = await runCommand(issueHandlingUnitsToProductionCommand(factoryAt()), {
      ...moveUnit,
      lines: [{ handlingUnitId: unitId, toLocationId: floor }],
    });
    const floorKeyId = onFloor.lines[0]?.toStockKeyId ?? '';
    await runCommand(returnHandlingUnitsFromProductionCommand(factoryAt()), {
      ...moveUnit,
      commandId: uuidv7(),
      lines: [{ handlingUnitId: unitId, toLocationId: store }],
    });
    const { data: request } = await runCommand(raiseMaterialRequestCommand(factoryAt()), {
      commandId: uuidv7(),
      businessDate: DAY,
      neededBy: '2026-12-20',
      toLocationId: floor,
      lines: [{ itemId, variantId: null, quantity: kgm('40') }],
    });
    const requestLineId = request.lineIds[0] ?? '';
    await allocate([requestLineId]);
    expect(await reservedAt(database, looseKeyId)).toBe('40.000000');

    const commandId = uuidv7();
    const outcome = await meetBetweenPostings(deriveCommandId(commandId, 'issue_handling_units'), {
      command: () =>
        runCommand(issueUnitsAgainstRequestCommand(factoryAt()), {
          commandId,
          businessDate: DAY,
          materialRequestId: request.materialRequestId,
          lines: [{ requestLineId, handlingUnitId: unitId }],
        }),
      other: () => scrap([looseKeyId, floorKeyId]),
    });

    expect(outcome).toMatchObject({
      commandOutcome: { status: 'fulfilled' },
      otherOutcome: { status: 'fulfilled' },
    });
    expect(await reservedAt(database, looseKeyId)).toBe('0.000000');
    expect(await balanceOf(looseKeyId)).toBe('49.000000');
    expect(await balanceOf(floorKeyId)).toBe('49.000000');
  });

  describe('a count posted in two batches', () => {
    const factory = () => ({ branchId: branchId(), ports });

    const adjustDown = (stockKeyIds: readonly string[]) =>
      runCommand(adjustCommand(factory()), {
        commandId: uuidv7(),
        businessDate: DAY,
        reasonCode: 'recount',
        lines: stockKeyIds.map((stockKeyId) => ({ stockKeyId, quantity: nar('-1') })),
      });

    /** A reviewed count with one variance more than a batch holds, and a key of each batch. */
    async function reviewedCount() {
      const placeId = await seedLocation('storage');
      const oldest = await receiveStockAt(await seedItem({ unit: 'NAR' }), placeId, nar('2'));
      const firstBatchKeyId = oldest.data.lines[0]?.toStockKeyId ?? '';
      // Adjusted before, so only the last batch has an adjustment key still to make for the other command.
      await adjustDown([firstBatchKeyId]);
      await receiveMany(placeId, stockCountLimits.adjustmentLinesMax);
      const { data: opened } = await runCommand(
        openStockCountCommand(factory()),
        openBody([placeId]),
        COUNT_SAVE,
      );
      const { stockCountId } = opened;
      const lines = await readStoredLines(database, stockCountId);
      await recordAllLines({
        runRecord: (body) =>
          runCommand(recordCountedQuantitiesCommand(factory()), body, COUNT_EDIT),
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
      return {
        stockCountId,
        version: reviewed?.version ?? 0,
        firstBatchKeyId,
        lastBatchKeyId: keyIds.at(-1) ?? '',
      };
    }

    async function postCount(stockCountId: string, version: number, commandId: string) {
      const approver = tenantBranchUser(homeTenant(database), 0);
      return executeCommand(
        await callerOf(approver, new Set(['inventory.stock-count.approve'])),
        postStockCountCommand(factory()),
        postBody(stockCountId, version, { commandId }),
      );
    }

    it.each([
      {
        name: 'a transfer',
        other: async (stockKeyIds: readonly string[]) =>
          transfer(stockKeyIds, await seedLocation('storage'), 'NAR'),
      },
      { name: 'an adjustment that needs a new key', other: adjustDown },
    ])(
      '#1233 TC2 and $name of keys of both batches both finish',
      async ({ other }) => {
        const count = await reviewedCount();
        const commandId = uuidv7();

        const outcome = await meetBetweenPostings(deriveCommandId(commandId, 'count-variance-1'), {
          command: () => postCount(count.stockCountId, count.version, commandId),
          other: () => other([count.lastBatchKeyId, count.firstBatchKeyId]),
        });

        expect(outcome).toMatchObject({
          commandOutcome: { status: 'fulfilled' },
          otherOutcome: { status: 'fulfilled' },
        });
        expect(await balanceOf(count.firstBatchKeyId)).toBe('2.000000');
        expect(await balanceOf(count.lastBatchKeyId)).toBe('2.000000');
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
    const document = {
      businessDate: DAY,
      sourceDocument: { type: 'dispatch', id: uuidv7(), code: 'DSP-00001' },
    };

    const outcome = await meetBetweenPostings(unitsCommandId, {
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

    const outcome = await meetBetweenPostings(firstCommandId, {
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
