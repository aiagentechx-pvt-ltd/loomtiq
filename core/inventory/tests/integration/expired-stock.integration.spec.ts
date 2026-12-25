import { shelfLifeErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, countingDatabase, useTestDatabase, type CountingDatabase } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import {
  adjustCommand,
  changeStatusCommand,
  describeStockLife,
  generalIssueCommand,
  issueAgainstRequestCommand,
  issueToProductionCommand,
  putAwayCommand,
  returnFromProductionCommand,
  scrapCommand,
  setTrackingDimensionsCommand,
  shipCommand,
  transferCommand,
} from '../../index';
import { movement } from '../../infra/schema';
import { allocate, raise, reservedAt } from './allocation-fixtures';
import { TODAY, YESTERDAY, portsToday, receiveLot } from './expired-stock-fixtures';
import {
  balanceOf,
  branchId,
  callerOf,
  clerk,
  countRows,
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

const database = useTestDatabase();
useFixtureDatabase(database);

const ONE = qty('1', 'KGM');
const factory = () => ({ branchId: branchId(), ports: portsToday });

function bodyOf(lines: unknown[], fields: Record<string, unknown> = {}) {
  return { commandId: uuidv7(), businessDate: TODAY, lines, ...fields };
}

const forOrder = { sourceDocument: { type: 'order', id: null, code: 'SO-1' } };

function ship(stockKeyId: string, fields: Record<string, unknown> = {}) {
  return runCommand(
    shipCommand(factory()),
    bodyOf([{ stockKeyId, quantity: ONE }], { ...forOrder, ...fields }),
  );
}

const refusedAsExpired = {
  refusalCode: shelfLifeErrors.stockExpired.code,
  fields: [{ field: 'lines.0.stockKeyId', message: expect.stringContaining(`(L1, ${YESTERDAY})`) }],
};

let counting: CountingDatabase;

beforeAll(() => {
  counting = countingDatabase(database.appUrl, 2);
});

afterAll(async () => {
  await counting.end();
});

describe('expired stock', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('#1549 TC1 is not shipped, and the refusal names the lot and its date', async () => {
    const { stockKeyId } = await receiveLot(await seedLocation('storage'), YESTERDAY);

    await expect(ship(stockKeyId)).rejects.toMatchObject(refusedAsExpired);

    expect(await countRows(movement)).toBe(1);
    expect(await balanceOf(stockKeyId)).toBe('10.000000');
  });

  it('#1549 TC2 is not issued to consumption', async () => {
    const { stockKeyId } = await receiveLot(await seedLocation('storage'), YESTERDAY);

    await expect(
      runCommand(
        generalIssueCommand(factory()),
        bodyOf([{ stockKeyId, quantity: ONE }], { reasonCode: 'sample' }),
      ),
    ).rejects.toMatchObject(refusedAsExpired);
  });

  it.each([
    {
      name: 'issued to production',
      post: (body: unknown) => runCommand(issueToProductionCommand(factory()), body),
    },
    {
      name: 'transferred into a production place',
      post: (body: unknown) => runCommand(transferCommand(factory()), body),
    },
  ])('#1549 TC2 is not $name', async ({ post }) => {
    const { stockKeyId } = await receiveLot(await seedLocation('storage'), YESTERDAY);
    const toLocationId = await seedLocation('production');

    await expect(post(bodyOf([{ stockKeyId, quantity: ONE, toLocationId }]))).rejects.toMatchObject(
      refusedAsExpired,
    );
    expect(await balanceOf(stockKeyId)).toBe('10.000000');
  });

  it('#1549 TC3 a lot is still shipped on its expiry date', async () => {
    const { stockKeyId } = await receiveLot(await seedLocation('storage'), TODAY);

    await ship(stockKeyId);

    expect(await balanceOf(stockKeyId)).toBe('9.000000');
  });

  it('#1549 TC4 is refused on the date at the branch, whatever business date the command states', async () => {
    const { stockKeyId } = await receiveLot(await seedLocation('storage'), YESTERDAY);

    await expect(ship(stockKeyId, { businessDate: '2026-01-01' })).rejects.toMatchObject(
      refusedAsExpired,
    );
  });

  it.each([
    {
      name: 'put away',
      from: 'receiving',
      post: async (stockKeyId: string) => {
        const toLocationId = await seedLocation('storage');
        return runCommand(
          putAwayCommand(factory()),
          bodyOf([{ stockKeyId, quantity: ONE, toLocationId }]),
        );
      },
    },
    {
      name: 'transferred between storage places',
      from: 'storage',
      post: async (stockKeyId: string) => {
        const toLocationId = await seedLocation('storage');
        return runCommand(
          transferCommand(factory()),
          bodyOf([{ stockKeyId, quantity: ONE, toLocationId }]),
        );
      },
    },
    {
      name: 'marked as damaged',
      from: 'storage',
      post: (stockKeyId: string) =>
        runCommand(
          changeStatusCommand(factory()),
          bodyOf([{ stockKeyId, quantity: ONE, toStatus: 'damaged', toStatusReason: null }], {
            reasonCode: 'write_off',
            dispositionId: null,
          }),
        ),
    },
    {
      name: 'scrapped',
      from: 'storage',
      post: (stockKeyId: string) =>
        runCommand(
          scrapCommand(factory()),
          bodyOf([{ stockKeyId, quantity: ONE }], { reasonCode: 'write_off' }),
        ),
    },
    {
      name: 'adjusted',
      from: 'storage',
      post: (stockKeyId: string) =>
        runCommand(
          adjustCommand(factory()),
          bodyOf([{ stockKeyId, quantity: qty('-1', 'KGM') }], { reasonCode: 'write_off' }),
        ),
    },
  ])('#1549 TC5 can still be $name', async ({ from, post }) => {
    const { stockKeyId } = await receiveLot(await seedLocation(from), YESTERDAY);

    await post(stockKeyId);

    expect(await balanceOf(stockKeyId)).toBe('9.000000');
  });

  it('#1549 TC5 can still be returned from production', async () => {
    const { stockKeyId } = await receiveLot(await seedLocation('storage'), YESTERDAY);
    const { data: issued } = await runCommand(
      issueToProductionCommand({ branchId: branchId(), ports }),
      bodyOf([{ stockKeyId, quantity: ONE, toLocationId: await seedLocation('production') }]),
    );
    const floorKeyId = issued.lines[0]?.toStockKeyId ?? '';

    await runCommand(
      returnFromProductionCommand(factory()),
      bodyOf([
        { stockKeyId: floorKeyId, quantity: ONE, toLocationId: await seedLocation('storage') },
      ]),
    );

    expect(await balanceOf(floorKeyId)).toBe('0.000000');
  });

  it('#1549 TC6 stock without a lot asks for no date and reads no lot', async () => {
    const storage = await seedLocation('storage');
    const received = await receiveStockAt(await seedItem({ unit: 'KGM' }), storage, ONE);
    const withoutLot = received.data.lines[0]?.toStockKeyId ?? '';
    const { stockKeyId: undatedLot } = await receiveLot(storage, null);
    const branchToday = vi.fn(async () => TODAY);
    const caller = { ...(await callerOf(clerk())), db: counting.db };
    async function statementsToShip(stockKeyId: string): Promise<number> {
      counting.reset();
      await executeCommand(
        caller,
        shipCommand({ branchId: branchId(), ports: { ...ports, branchToday } }),
        bodyOf([{ stockKeyId, quantity: ONE }], forOrder),
      );
      return counting.statements();
    }

    // The first shipment of a branch also makes its customer place.
    await ship(undatedLot);
    const plain = await statementsToShip(withoutLot);
    const withLot = await statementsToShip(undatedLot);

    expect(withLot).toBe(plain + 1);
    expect(branchToday).not.toHaveBeenCalled();
  });

  it('#1549 TC7 is not issued against a request, and the request keeps its hold', async () => {
    await seedMaterialRequestSeries();
    const { itemId, stockKeyId } = await receiveLot(await seedLocation('storage'), YESTERDAY);
    const raised = await raise([{ itemId, value: '4' }]);
    const [reservationId = ''] = await allocate(raised.lineIds);

    await expect(
      runCommand(issueAgainstRequestCommand(factory()), {
        ...bodyOf([{ reservationId, quantity: qty('4', 'KGM') }]),
        materialRequestId: raised.requestId,
      }),
    ).rejects.toMatchObject(refusedAsExpired);

    expect(await reservedAt(database, stockKeyId)).toBe('4.000000');
  });

  it("#1549 another module reads a key's lot, its expiry date and the item's dispatch minimum", async () => {
    const storage = await seedLocation('storage');
    const { itemId, stockKeyId } = await receiveLot(storage, TODAY);
    const dispatchMinimumLife = { amount: 3, unit: 'month' };
    await runCommand(setTrackingDimensionsCommand, {
      commandId: uuidv7(),
      itemId,
      lotTracked: true,
      expiryRequired: false,
      handlingUnitTracked: false,
      dispatchMinimumLife,
    });
    const received = await receiveStockAt(await seedItem({ unit: 'KGM' }), storage, ONE);
    const withoutLot = received.data.lines[0]?.toStockKeyId ?? '';

    const life = await asUser(database, clerk(), (tx) =>
      describeStockLife(tx, [stockKeyId, withoutLot, uuidv7()]),
    );

    expect(Object.fromEntries(life)).toEqual({
      [stockKeyId]: { lotCode: 'L1', expiryDate: TODAY, dispatchMinimumLife },
      [withoutLot]: { lotCode: null, expiryDate: null, dispatchMinimumLife: null },
    });
  });
});
