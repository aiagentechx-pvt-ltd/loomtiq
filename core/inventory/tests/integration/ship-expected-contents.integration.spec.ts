import { inventoryCommandErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { adjustCommand, scrapCommand } from '../../index';
import { lockHandlingUnits } from '../../infra/handling-unit-repository';
import { holdChangedBalance } from './count-freeze-lock.sql-escape';
import {
  DAY,
  factoryAt,
  nar,
  pallet,
  refusalMatcher,
  unitItem,
  unitReads,
} from './handling-unit-fixtures';
import {
  balanceOf,
  clerk,
  runCommand,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import { receiveInto, shipUnits, stockSnapshot } from './ship-units-fixture';

const WAIT_MS = 250;
const UNEXPECTED_CONTENTS = 'does not hold exactly what this shipment expects.';

const database = useTestDatabase();
useFixtureDatabase(database);
const { storedUnit } = unitReads(database);

const expecting = (stockKeyId: string, value: string) => ({ stockKeyId, baseQuantity: nar(value) });

/** Two boxes on a pallet, each with 10 of its own item, and a third box beside it. */
async function palletAndBox() {
  const bay = await seedLocation('storage');
  const receiveBox = async (code: string, parent = pallet('P1')) =>
    receiveInto({ itemId: await unitItem(), placeId: bay }, { code, parent });
  const firstKey = await receiveBox('B1');
  const secondKey = await receiveBox('B2');
  const besideKey = await receiveBox('B3', null);
  return {
    bay,
    firstKey,
    secondKey,
    besideKey,
    palletId: (await storedUnit('P1')).id,
    besideId: (await storedUnit('B3')).id,
  };
}

const correction = (stockKeyId: string, value: string) => ({
  commandId: uuidv7(),
  businessDate: DAY,
  reasonCode: 'write_off',
  lines: [{ stockKeyId, quantity: nar(value) }],
});

const scrap = (stockKeyId: string, value: string) =>
  runCommand(scrapCommand(factoryAt()), correction(stockKeyId, value));

const adjust = (stockKeyId: string, value: string) =>
  runCommand(adjustCommand(factoryAt()), correction(stockKeyId, value));

/** Another session that holds the unit's lock, as any posting that adds to the unit does. */
async function holdUnit(unitId: string) {
  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  let markLocked = () => {};
  const locked = new Promise<void>((resolve) => {
    markLocked = resolve;
  });
  const session = asUser(database, clerk(), async (tx) => {
    await lockHandlingUnits(tx, [unitId]);
    markLocked();
    await released;
  });
  await Promise.race([locked, session]);
  return {
    release: async () => {
      release();
      await session;
    },
  };
}

/** Starts the shipment, and gives its outcome once it is known; it must still wait after a while. */
async function startWaitingShipment(lines: Parameters<typeof shipUnits>[0]) {
  let isDone = false;
  const outcome = shipUnits(lines)
    .then(
      () => null,
      (error: unknown) => error,
    )
    .finally(() => {
      isDone = true;
    });
  await new Promise((resolve) => setTimeout(resolve, WAIT_MS));
  return { outcome, isWaiting: () => !isDone };
}

describe('ship whole handling units that must hold what the caller expects', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('#981 TC1 ships units that hold exactly the expected keys and quantities, nested units included', async () => {
    const { firstKey, secondKey, besideKey, palletId, besideId } = await palletAndBox();

    const { data: shipped } = await shipUnits([
      {
        handlingUnitId: palletId,
        expectedContents: [
          expecting(secondKey.toUpperCase(), '10'),
          expecting(firstKey, '10.000000'),
        ],
      },
      { handlingUnitId: besideId, expectedContents: [expecting(besideKey, '10')] },
    ]);

    expect(shipped.lines.map((line) => line.fromStockKeyId).sort()).toEqual(
      [firstKey, secondKey, besideKey].sort(),
    );
    for (const key of [firstKey, secondKey, besideKey]) {
      expect(await balanceOf(key)).toBe('0.000000');
    }
  });

  type Stored = Awaited<ReturnType<typeof palletAndBox>>;

  it.each([
    {
      change: 'holds less than expected',
      happens: ({ firstKey }: Stored) => scrap(firstKey, '1'),
    },
    {
      change: 'holds more than expected',
      happens: ({ firstKey }: Stored) => adjust(firstKey, '1'),
    },
    {
      change: 'has lost an expected key',
      happens: ({ secondKey }: Stored) => scrap(secondKey, '10'),
    },
    {
      change: 'has gained a key',
      happens: async ({ bay }: Stored) =>
        receiveInto(
          { itemId: await unitItem(), placeId: bay },
          { code: 'B1', parent: pallet('P1') },
        ),
    },
  ])('#981 TC2 refuses the whole command when a unit $change', async ({ happens }) => {
    const stored = await palletAndBox();
    await happens(stored);
    const before = await stockSnapshot(database);

    const { firstKey, secondKey, besideKey, palletId, besideId } = stored;
    await expect(
      shipUnits([
        { handlingUnitId: besideId, expectedContents: [expecting(besideKey, '10')] },
        {
          handlingUnitId: palletId,
          expectedContents: [expecting(firstKey, '10'), expecting(secondKey, '10')],
        },
      ]),
    ).rejects.toMatchObject(
      refusalMatcher({
        field: 'lines.1.handlingUnitId',
        refusal: undefined,
        message: `${UNEXPECTED_CONTENTS} (P1)`,
      }),
    );
    expect(await stockSnapshot(database)).toEqual(before);
  });

  it('#981 TC3 refuses a shipment when a scrap commits while it waits for the lock on its unit', async () => {
    const { besideKey, besideId } = await palletAndBox();
    const otherSession = await holdUnit(besideId);
    let shipment: Awaited<ReturnType<typeof startWaitingShipment>>;
    let afterScrap: Awaited<ReturnType<typeof stockSnapshot>>;
    try {
      shipment = await startWaitingShipment([
        { handlingUnitId: besideId, expectedContents: [expecting(besideKey, '10')] },
      ]);
      await scrap(besideKey, '4');
      afterScrap = await stockSnapshot(database);
      expect(shipment.isWaiting()).toBe(true);
    } finally {
      await otherSession.release();
    }

    expect(await shipment.outcome).toMatchObject(
      refusalMatcher({
        field: 'lines.0.handlingUnitId',
        refusal: undefined,
        message: `${UNEXPECTED_CONTENTS} (B3)`,
      }),
    );
    expect(await balanceOf(besideKey)).toBe('6.000000');
    expect(await stockSnapshot(database)).toEqual(afterScrap);
  });

  // A scrap takes no lock on the unit, so it can also commit after the contents were compared.
  it('#981 TC3 refuses a shipment when stock is taken while it waits for the balance itself', async () => {
    const { besideKey, besideId } = await palletAndBox();
    const before = await stockSnapshot(database);
    const taken = await holdChangedBalance(database, clerk(), {
      stockKeyId: besideKey,
      qtyBase: '6.000000',
    });
    let shipment: Awaited<ReturnType<typeof startWaitingShipment>>;
    try {
      shipment = await startWaitingShipment([
        { handlingUnitId: besideId, expectedContents: [expecting(besideKey, '10')] },
      ]);
      expect(shipment.isWaiting()).toBe(true);
    } finally {
      await taken.release();
    }

    expect(await shipment.outcome).toMatchObject(
      refusalMatcher({
        field: 'lines.0.quantity',
        refusal: inventoryCommandErrors.insufficientStock.code,
      }),
    );
    expect(await balanceOf(besideKey)).toBe('6.000000');
    const after = await stockSnapshot(database);
    expect({ ...after, balances: before.balances }).toEqual(before);
  });

  it('#981 TC4 ships whatever a unit holds when the caller expects nothing in particular', async () => {
    const { besideKey, besideId } = await palletAndBox();
    await scrap(besideKey, '4');

    const { data: shipped } = await shipUnits([{ handlingUnitId: besideId }]);

    expect(shipped.lines.map((line) => line.fromStockKeyId)).toEqual([besideKey]);
    expect(await balanceOf(besideKey)).toBe('0.000000');
  });
});
