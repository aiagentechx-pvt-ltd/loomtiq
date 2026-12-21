import { handlingUnitErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import type { CommandDefinition } from '@loomtiq/write';
import {
  adjustCommand,
  receiveStockCommand,
  reverseMovementCommand,
  scrapCommand,
  setTrackingDimensionsCommand,
} from '../../index';
import { handlingUnitTypesPackSchema } from '../../domain';
import { movement } from '../../infra/schema';
import {
  balanceOf,
  branchId,
  countRows,
  ports,
  runCommand,
  seedItem,
  seedLocation,
  useFixtureDatabase,
} from './inventory-fixtures';

// Count postings post their variances through the same sink path as an adjustment
// (post-stock-count.ts calls postSinkMovement), so the adjustment cases below cover them too.

const DAY = '2026-12-17';

const GRANTED = new Set([
  'inventory.receipt.save',
  'inventory.tracking-policy.save',
  'inventory.scrap.save',
  'inventory.adjustment.save',
  'inventory.reversal.save',
]);

const nar = (value: string) => ({ value, unit: 'NAR' });

function run<Input, Result>(command: CommandDefinition<Input, Result>, body: unknown) {
  return runCommand(command, body, GRANTED);
}

const database = useTestDatabase();
useFixtureDatabase(database);

const unitPorts = {
  ...ports,
  trackingDefinitions: () => ({
    attributes: ports.trackingDefinitions().attributes,
    handlingUnitTypes: handlingUnitTypesPackSchema.parse({
      types: [
        { key: 'type_crate', messageKey: 'pack.crate', maxContentKeys: 5 },
        { key: 'type_roll', messageKey: 'pack.roll', maxContentKeys: 1 },
      ],
    }).types,
  }),
};

async function unitItem() {
  const itemId = await seedItem({ unit: 'NAR' });
  await run(setTrackingDimensionsCommand, {
    commandId: uuidv7(),
    itemId,
    lotTracked: false,
    expiryRequired: false,
    handlingUnitTracked: true,
  });
  return itemId;
}

/** Receives 10 into a unit at a place and returns the stock key. */
async function receiveInto(
  itemId: string,
  placeId: string,
  unit: { code: string; typeKey: string },
) {
  const { data: received } = await run(
    receiveStockCommand({ branchId: branchId(), ports: unitPorts }),
    {
      commandId: uuidv7(),
      businessDate: DAY,
      sourceDocument: null,
      lines: [
        {
          itemId,
          variantId: null,
          quantity: nar('10'),
          toLocationId: placeId,
          handlingUnit: unit,
        },
      ],
    },
  );
  const [line] = received.lines;
  if (line === undefined) {
    throw new Error('The receipt returned no line.');
  }
  return line.toStockKeyId;
}

function scrapAll(stockKeyId: string) {
  return run(scrapCommand({ branchId: branchId(), ports: unitPorts }), {
    commandId: uuidv7(),
    businessDate: DAY,
    reasonCode: 'write_off',
    lines: [{ stockKeyId, quantity: nar('10') }],
  });
}

function adjust(stockKeyId: string, quantity: string, commandId = uuidv7()) {
  return run(adjustCommand({ branchId: branchId(), ports: unitPorts }), {
    commandId,
    businessDate: DAY,
    reasonCode: 'count_variance',
    lines: [{ stockKeyId, quantity: nar(quantity) }],
  });
}

function reverse(movementId: string) {
  return run(reverseMovementCommand({ branchId: branchId(), ports: unitPorts }), {
    commandId: uuidv7(),
    businessDate: DAY,
    reasonCode: 'correction',
    movementId,
  });
}

/** A unit emptied at A by a scrap, then received again at B: its old key at A holds nothing. */
async function unitMovedByScrapAndReceipt(code: string) {
  const itemId = await unitItem();
  const placeA = await seedLocation('storage');
  const placeB = await seedLocation('storage');
  const keyAtA = await receiveInto(itemId, placeA, { code, typeKey: 'type_crate' });
  const { data: scrapped } = await scrapAll(keyAtA);
  await receiveInto(itemId, placeB, { code, typeKey: 'type_crate' });
  return { keyAtA, scrapMovementId: scrapped.movementId };
}

describe('a handling unit stays in one place and within its room on sinks and reversals (INV-M2-T11c)', () => {
  it('INV-M2-T11c TC1 refuses reversing a scrap that would put a unit back at a place it left', async () => {
    const { keyAtA, scrapMovementId } = await unitMovedByScrapAndReceipt('U1');
    const movements = await countRows(movement);

    await expect(reverse(scrapMovementId)).rejects.toMatchObject({
      refusalCode: handlingUnitErrors.notHere.code,
      fields: [{ field: 'lines.0.stockKeyId' }],
    });
    expect(await balanceOf(keyAtA)).toBe('0.000000');
    expect(await countRows(movement)).toBe(movements);
  });

  it('INV-M2-T11c TC2 refuses a positive adjustment on a unit key at a place the unit left', async () => {
    const { keyAtA } = await unitMovedByScrapAndReceipt('U2');
    const movements = await countRows(movement);

    await expect(adjust(keyAtA, '5')).rejects.toMatchObject({
      refusalCode: handlingUnitErrors.notHere.code,
      fields: [{ field: 'lines.0.stockKeyId' }],
    });
    expect(await balanceOf(keyAtA)).toBe('0.000000');
    expect(await countRows(movement)).toBe(movements);
  });

  it('INV-M2-T11c TC3 refuses a positive adjustment that adds a second key to a full roll', async () => {
    const place = await seedLocation('storage');
    const firstKey = await receiveInto(await unitItem(), place, {
      code: 'R1',
      typeKey: 'type_roll',
    });
    await scrapAll(firstKey);
    await receiveInto(await unitItem(), place, { code: 'R1', typeKey: 'type_roll' });
    const movements = await countRows(movement);

    await expect(adjust(firstKey, '10')).rejects.toMatchObject({
      refusalCode: handlingUnitErrors.full.code,
      fields: [{ field: 'lines.0.stockKeyId', message: expect.stringContaining('R1: 2 > 1') }],
    });
    expect(await balanceOf(firstKey)).toBe('0.000000');
    expect(await countRows(movement)).toBe(movements);
  });

  it('INV-M2-T11c TC5 posts a positive adjustment on a unit key at its own place within its room', async () => {
    const place = await seedLocation('storage');
    const key = await receiveInto(await unitItem(), place, { code: 'U5', typeKey: 'type_crate' });

    await adjust(key, '5');

    expect(await balanceOf(key)).toBe('15.000000');
  });

  it('INV-M2-T11c TC6 a replayed adjustment returns the same result and posts once', async () => {
    const place = await seedLocation('storage');
    const key = await receiveInto(await unitItem(), place, { code: 'U6', typeKey: 'type_crate' });
    const commandId = uuidv7();

    const first = await adjust(key, '5', commandId);
    const replay = await adjust(key, '5', commandId);

    expect(replay.data).toEqual(first.data);
    expect(await balanceOf(key)).toBe('15.000000');
  });

  it('INV-M2-T11c TC6 refuses an adjustment on a unit key of another branch', async () => {
    const itemId = await unitItem();
    const otherPlace = await seedLocation('storage', 1);
    const { data: received } = await run(
      receiveStockCommand({ branchId: branchId(1), ports: unitPorts }),
      {
        commandId: uuidv7(),
        businessDate: DAY,
        sourceDocument: null,
        lines: [
          {
            itemId,
            variantId: null,
            quantity: nar('10'),
            toLocationId: otherPlace,
            handlingUnit: { code: 'X1', typeKey: 'type_crate' },
          },
        ],
      },
    );
    const otherKey = received.lines[0]?.toStockKeyId ?? '';

    await expect(adjust(otherKey, '5')).rejects.toMatchObject({
      fields: [{ field: 'lines.0.stockKeyId' }],
    });
    expect(await balanceOf(otherKey)).toBe('10.000000');
  });
});
