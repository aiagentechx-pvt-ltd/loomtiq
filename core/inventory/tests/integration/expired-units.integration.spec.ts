import { shelfLifeErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, countingDatabase, useTestDatabase, type CountingDatabase } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import {
  issueHandlingUnitsToProductionCommand,
  issueUnitsAgainstRequestCommand,
  putAwayHandlingUnitsCommand,
  raiseMaterialRequestCommand,
  returnHandlingUnitsFromProductionCommand,
  shipHandlingUnitsCommand,
  transferHandlingUnitsCommand,
} from '../../index';
import { findReservationsOfLine } from '../../infra/reservation-repository';
import { materialRequest } from '../../infra/material-request-schema';
import { TODAY, YESTERDAY } from './expired-stock-fixtures';
import { nar, pallet, receiveAt, unitItem, unitPorts, unitReads } from './handling-unit-fixtures';
import {
  balanceOf,
  branchId,
  callerOf,
  clerk,
  ports,
  runCommand,
  seedLocation,
  seedMaterialRequestSeries,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import { dispatchDocument, stockSnapshot } from './ship-units-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);
const { storedUnit } = unitReads(database);

const portsToday = { ...unitPorts, branchToday: async () => TODAY };
const factory = () => ({ branchId: branchId(), ports: portsToday });

type LotIn = { readonly code: string; readonly expiryDate: string };
const FRESH: LotIn = { code: 'L-FRESH', expiryDate: '2027-06-30' };
const LAST_DAY: LotIn = { code: 'L-LAST-DAY', expiryDate: TODAY };
const EXPIRED: LotIn = { code: 'L-EXPIRED', expiryDate: YESTERDAY };

/** Receives ten pieces of each lot into carton `C-1`, maybe on a pallet, and returns the item. */
async function receiveCarton(
  toLocationId: string,
  lots: readonly LotIn[],
  parent: ReturnType<typeof pallet> = null,
): Promise<string> {
  const itemId = await unitItem(true);
  await receiveAt(
    0,
    lots.map((lot) => ({
      itemId,
      variantId: null,
      quantity: nar('10'),
      toLocationId,
      lot,
      handlingUnit: { code: 'C-1', typeKey: 'type_carton', parent },
    })),
  );
  return itemId;
}

const bodyOf = (lines: unknown[]) => ({ commandId: uuidv7(), businessDate: TODAY, lines });

async function ship(unitCode: string) {
  const { id: handlingUnitId } = await storedUnit(unitCode);
  return runCommand(shipHandlingUnitsCommand(factory()), {
    ...bodyOf([{ handlingUnitId }]),
    sourceDocument: dispatchDocument(),
  });
}

function refusedNaming(unitCode: string) {
  return {
    refusalCode: shelfLifeErrors.stockExpired.code,
    fields: [
      {
        field: 'lines.0.handlingUnitId',
        message: expect.stringContaining(`(${unitCode}, L-EXPIRED, ${YESTERDAY})`),
      },
    ],
  };
}

let counting: CountingDatabase;

beforeAll(() => {
  counting = countingDatabase(database.appUrl, 2);
});

afterAll(async () => {
  await counting.end();
});

describe('expiry of stock in handling units', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('#1550 TC1 a unit with an expired lot is not shipped, and the refusal names the unit, the lot and its date', async () => {
    await receiveCarton(await seedLocation('storage'), [FRESH, EXPIRED]);
    const before = await stockSnapshot(database);

    await expect(ship('C-1')).rejects.toMatchObject(refusedNaming('C-1'));

    expect(await stockSnapshot(database)).toEqual(before);
  });

  it.each([
    {
      name: 'issued to production',
      post: (body: unknown) => runCommand(issueHandlingUnitsToProductionCommand(factory()), body),
    },
    {
      name: 'transferred into a production place',
      post: (body: unknown) => runCommand(transferHandlingUnitsCommand(factory()), body),
    },
  ])('#1550 TC2 a unit with an expired lot is not $name', async ({ post }) => {
    await receiveCarton(await seedLocation('storage'), [FRESH, EXPIRED]);
    const { id: handlingUnitId } = await storedUnit('C-1');
    const toLocationId = await seedLocation('production');
    const before = await stockSnapshot(database);

    await expect(post(bodyOf([{ handlingUnitId, toLocationId }]))).rejects.toMatchObject(
      refusedNaming('C-1'),
    );
    expect(await stockSnapshot(database)).toEqual(before);
  });

  it('#1550 TC3 a pallet is not shipped when a unit on it has an expired lot', async () => {
    await receiveCarton(await seedLocation('storage'), [EXPIRED], pallet('P-1'));

    await expect(ship('P-1')).rejects.toMatchObject(refusedNaming('P-1'));
  });

  it('#1550 TC4 a unit whose lots expire today or later is shipped', async () => {
    await receiveCarton(await seedLocation('storage'), [FRESH, LAST_DAY]);

    const { data: shipped } = await ship('C-1');

    expect(shipped.lines).toHaveLength(2);
  });

  it('#1550 TC5 a unit with an expired lot can still be put away', async () => {
    await receiveCarton(await seedLocation('receiving'), [EXPIRED]);
    const { id: handlingUnitId } = await storedUnit('C-1');
    const toLocationId = await seedLocation('storage');

    const { data: placed } = await runCommand(
      putAwayHandlingUnitsCommand(factory()),
      bodyOf([{ handlingUnitId, toLocationId }]),
    );

    expect(await balanceOf(placed.lines[0]?.toStockKeyId ?? '')).toBe('10.000000');
  });

  it('#1550 TC5 a unit with an expired lot can still be returned from production', async () => {
    await receiveCarton(await seedLocation('storage'), [EXPIRED]);
    const { id: handlingUnitId } = await storedUnit('C-1');
    await runCommand(
      issueHandlingUnitsToProductionCommand({ branchId: branchId(), ports: unitPorts }),
      bodyOf([{ handlingUnitId, toLocationId: await seedLocation('production') }]),
    );

    const { data: returned } = await runCommand(
      returnHandlingUnitsFromProductionCommand(factory()),
      bodyOf([{ handlingUnitId, toLocationId: await seedLocation('storage') }]),
    );

    expect(await balanceOf(returned.lines[0]?.toStockKeyId ?? '')).toBe('10.000000');
  });

  it('#1550 TC6 a unit with an expired lot is not issued against a request, which stays open with nothing held', async () => {
    await seedMaterialRequestSeries();
    const itemId = await receiveCarton(await seedLocation('storage'), [EXPIRED]);
    const { id: handlingUnitId } = await storedUnit('C-1');
    const { data: raised } = await runCommand(
      raiseMaterialRequestCommand({ branchId: branchId(), ports }),
      {
        ...bodyOf([{ itemId, variantId: null, quantity: nar('10') }]),
        neededBy: TODAY,
        toLocationId: await seedLocation('production'),
      },
    );
    const [requestLineId = ''] = raised.lineIds;

    await expect(
      runCommand(issueUnitsAgainstRequestCommand(factory()), {
        ...bodyOf([{ requestLineId, handlingUnitId }]),
        materialRequestId: raised.materialRequestId,
      }),
    ).rejects.toMatchObject(refusedNaming('C-1'));

    const [holds, [request]] = await asUser(database, clerk(), async (tx) => [
      await findReservationsOfLine(tx, requestLineId),
      await tx.select().from(materialRequest),
    ]);
    expect(holds).toEqual([]);
    expect(request?.state).toBe('open');
  });

  it('#1550 TC7 a shipment costs the same statements whatever the number of lots', async () => {
    async function statementsToShip(lotCount: number): Promise<number> {
      await database.reset();
      unitCodeOf.clear();
      const lots = Array.from({ length: lotCount }, (_, index) => ({
        code: `L-${index}`,
        expiryDate: TODAY,
      }));
      await receiveCarton(await seedLocation('storage'), lots);
      const { id: handlingUnitId } = await storedUnit('C-1');
      const caller = { ...(await callerOf(clerk())), db: counting.db };
      counting.reset();
      await executeCommand(caller, shipHandlingUnitsCommand(factory()), {
        ...bodyOf([{ handlingUnitId }]),
        sourceDocument: dispatchDocument(),
      });
      return counting.statements();
    }

    expect(await statementsToShip(20)).toBe(await statementsToShip(2));
  });
});
