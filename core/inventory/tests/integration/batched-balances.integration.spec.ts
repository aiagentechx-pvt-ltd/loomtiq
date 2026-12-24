import { eq } from 'drizzle-orm';
import { inventoryCommandErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { asUser, countingDatabase, useTestDatabase, type CountingDatabase } from '@loomtiq/testing';
import { executeCommand, type CommandDefinition } from '@loomtiq/write';
import {
  adjustCommand,
  allocateCommand,
  issueAgainstRequestCommand,
  releaseReservationsCommand,
  transferCommand,
} from '../../index';
import {
  changeBalancesTogether,
  lockBalancesFirst,
  type BalanceSession,
} from '../../application/balance-changes';
import { changeBalances } from '../../infra/posting.sql-escape';
import { balance, movement } from '../../infra/schema';
import { allocate, allocationPorts, raise, receive } from './allocation-fixtures';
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
import { lockBalanceNowait } from './count-freeze-lock.sql-escape';
import { openKey, writeStamp } from './stock-seed';

const database = useTestDatabase();
useFixtureDatabase(database);

const UNIT = 'NAR';
const MANY_LINES = 20;
const BUSINESS_DATE = '2026-12-11';
const holdPermissions = new Set([
  'inventory.allocation.save',
  'inventory.allocation.cancel',
  'inventory.issue-production.save',
]);

let counting: CountingDatabase;

beforeAll(() => {
  counting = countingDatabase(database.appUrl, 2);
});

afterAll(async () => {
  await counting.end();
});

beforeEach(async () => {
  await database.reset();
  unitCodeOf.clear();
  await seedMaterialRequestSeries();
});

async function balanceRowOf(stockKeyId: string) {
  const [row] = await asUser(database, clerk(), (tx) =>
    tx.select().from(balance).where(eq(balance.stockKeyId, stockKeyId)),
  );
  return row;
}

async function stockAt(locationId: string, quantity: string, itemId?: string): Promise<string> {
  const received = await receiveStockAt(
    itemId ?? (await seedItem({ unit: UNIT })),
    locationId,
    qty(quantity, UNIT),
  );
  return received.data.lines[0]?.toStockKeyId ?? '';
}

interface Move {
  readonly stockKeyId: string;
  readonly quantity: string;
  readonly toLocationId: string;
}

function transfer(moves: readonly Move[]) {
  return runCommand(transferCommand({ branchId: branchId(), ports }), {
    commandId: uuidv7(),
    businessDate: BUSINESS_DATE,
    lines: moves.map((move) => ({ ...move, quantity: qty(move.quantity, UNIT) })),
  });
}

function adjust(lines: readonly { stockKeyId: string; quantity: string }[]) {
  return runCommand(adjustCommand({ branchId: branchId(), ports }), {
    commandId: uuidv7(),
    businessDate: BUSINESS_DATE,
    reasonCode: 'count_variance',
    lines: lines.map((line) => ({ ...line, quantity: qty(line.quantity, UNIT) })),
  });
}

function shortOf(stockKeyId: string, field: string, left: string) {
  const { code, message } = inventoryCommandErrors.insufficientStock;
  return {
    refusalCode: code,
    fields: [{ field, message: `${message} (stock key ${stockKeyId} has ${left} unreserved)` }],
  };
}

describe('statements of the commands that hold stock', () => {
  async function statementsOf<Input, Result>(
    command: CommandDefinition<Input, Result>,
    body: unknown,
  ): Promise<number> {
    const caller = { ...(await callerOf(clerk(), holdPermissions)), db: counting.db };
    counting.reset();
    await executeCommand(caller, command, body);
    return counting.statements();
  }

  async function requestOf(lineCount: number) {
    const lines: { itemId: string; value: string }[] = [];
    for (let made = 0; made < lineCount; made += 1) {
      const itemId = await seedItem({ unit: 'KGM' });
      await receive(itemId, '10');
      lines.push({ itemId, value: '4' });
    }
    return raise(lines);
  }

  const scenarios = [
    {
      name: 'release',
      statements: async (lineCount: number) => {
        const { lineIds } = await requestOf(lineCount);
        return statementsOf(releaseReservationsCommand({ branchId: branchId(), ports }), {
          commandId: uuidv7(),
          reasonCode: 'no_longer_needed',
          reservationIds: await allocate(lineIds),
        });
      },
    },
    {
      name: 'issue against a request',
      statements: async (lineCount: number) => {
        const { requestId, lineIds } = await requestOf(lineCount);
        const reservationIds = await allocate(lineIds);
        return statementsOf(issueAgainstRequestCommand({ branchId: branchId(), ports }), {
          commandId: uuidv7(),
          businessDate: BUSINESS_DATE,
          materialRequestId: requestId,
          lines: reservationIds.map((reservationId) => ({
            reservationId,
            quantity: qty('1', 'KGM'),
          })),
        });
      },
    },
    {
      name: 'allocation',
      statements: async (lineCount: number) => {
        const { lineIds } = await requestOf(lineCount);
        return statementsOf(allocateCommand({ branchId: branchId(), ports: allocationPorts }), {
          commandId: uuidv7(),
          businessDate: BUSINESS_DATE,
          requestLineIds: lineIds,
        });
      },
    },
  ];

  for (const scenario of scenarios) {
    it(`#529 TC2 the ${scenario.name} costs the same statements for any line count`, async () => {
      const one = await scenario.statements(1);
      const many = await scenario.statements(MANY_LINES);

      expect(many - one, `totals ${one} and ${many}`).toBe(0);
    });
  }
});

describe('lines that share a stock key', () => {
  /** Stock on a rack, and the empty key of the same item at a second place. */
  async function twoPlaces(quantity: string) {
    const rackId = await seedLocation('storage');
    const benchId = await seedLocation('storage');
    const itemId = await seedItem({ unit: UNIT });
    const rackKeyId = await stockAt(rackId, quantity, itemId);
    const benchKeyId = await stockAt(benchId, '1', itemId);
    await adjust([{ stockKeyId: benchKeyId, quantity: '-1' }]);
    return { rackKeyId, benchId, benchKeyId };
  }

  it('#529 TC3 a line can take on what an earlier line brought to the key', async () => {
    const { rackKeyId, benchId, benchKeyId } = await twoPlaces('10');
    const floorId = await seedLocation('storage');

    await transfer([
      { stockKeyId: rackKeyId, quantity: '4', toLocationId: benchId },
      { stockKeyId: benchKeyId, quantity: '3', toLocationId: floorId },
    ]);

    expect(await balanceOf(rackKeyId)).toBe('6.000000');
    expect(await balanceOf(benchKeyId)).toBe('1.000000');
  });

  it('#529 TC3 a line cannot take what only a later line brings', async () => {
    const { rackKeyId, benchId, benchKeyId } = await twoPlaces('10');
    const floorId = await seedLocation('storage');

    const attempt = transfer([
      { stockKeyId: benchKeyId, quantity: '3', toLocationId: floorId },
      { stockKeyId: rackKeyId, quantity: '4', toLocationId: benchId },
    ]);

    await expect(attempt).rejects.toMatchObject(shortOf(benchKeyId, 'lines.0.quantity', '0'));
  });

  it('#529 TC4 the refusal names the first short line in key order and what the lines before it left', async () => {
    const rackId = await seedLocation('storage');
    const floorId = await seedLocation('storage');
    const firstKeyId = await stockAt(rackId, '10');
    const secondKeyId = await stockAt(rackId, '1');
    const movements = await countRows(movement);

    const attempt = transfer([
      { stockKeyId: secondKeyId, quantity: '2', toLocationId: floorId },
      { stockKeyId: firstKeyId, quantity: '6', toLocationId: floorId },
      { stockKeyId: firstKeyId, quantity: '5', toLocationId: floorId },
    ]);

    await expect(attempt).rejects.toMatchObject(shortOf(firstKeyId, 'lines.2.quantity', '4'));
    expect(await countRows(movement)).toBe(movements);
    expect(await balanceOf(firstKeyId)).toBe('10.000000');
    expect(await balanceOf(secondKeyId)).toBe('1.000000');
  });

  it('#529 TC8 the version rises by the number of lines on the key, and a new balance starts at it', async () => {
    const rackId = await seedLocation('storage');
    const floorId = await seedLocation('storage');
    const itemId = await seedItem({ unit: UNIT });
    const fromKeyId = await stockAt(rackId, '10', itemId);

    await transfer([
      { stockKeyId: fromKeyId, quantity: '1', toLocationId: floorId },
      { stockKeyId: fromKeyId, quantity: '2', toLocationId: floorId },
    ]);

    expect(await balanceRowOf(fromKeyId)).toMatchObject({ qtyBase: '7.000000', version: 3 });
    const toKeyId = await stockAt(floorId, '1', itemId);
    expect(await balanceRowOf(toKeyId)).toMatchObject({ qtyBase: '4.000000', version: 3 });
  });

  it('#529 TC13 lines that cancel out still count as changes of the balance', async () => {
    const rackId = await seedLocation('storage');
    const keyId = await stockAt(rackId, '10');
    const before = await balanceRowOf(keyId);

    await adjust([
      { stockKeyId: keyId, quantity: '3' },
      { stockKeyId: keyId, quantity: '-3' },
    ]);

    const after = await balanceRowOf(keyId);
    expect(after).toMatchObject({ qtyBase: '10.000000', version: 3 });
    expect(after?.updatedAt.getTime()).toBeGreaterThan(before?.updatedAt.getTime() ?? 0);
  });
});

describe('the balances a posting locks', () => {
  function inPosting<Result>(work: (session: BalanceSession) => Promise<Result>) {
    return asUser(database, clerk(), (tx) => work({ tx, stamp: writeStamp(clerk()) }));
  }

  it('#529 TC9 a posting that locks a balance leaves the row as it was, and others wait for it', async () => {
    const rackId = await seedLocation('storage');
    const keyId = await stockAt(rackId, '10');
    const before = await balanceRowOf(keyId);

    const free = await inPosting(async (session) => {
      await lockBalancesFirst(session, branchId(), [keyId]);
      return lockBalanceNowait(database, clerk(), keyId);
    });

    expect(free).toBe(false);
    expect(await balanceRowOf(keyId)).toEqual(before);
  });

  it('#529 TC12 stock can be added to a key that is below zero', async () => {
    const rackId = await seedLocation('storage');
    const shortKeyId = await stockAt(rackId, '1');
    const otherKeyId = await stockAt(rackId, '5');
    await asUser(database, clerk(), (tx) =>
      tx.update(balance).set({ qtyBase: '-8' }).where(eq(balance.stockKeyId, shortKeyId)),
    );

    await adjust([
      { stockKeyId: shortKeyId, quantity: '2' },
      { stockKeyId: otherKeyId, quantity: '-1' },
    ]);

    expect(await balanceOf(shortKeyId)).toBe('-6.000000');
    expect(await balanceOf(otherKeyId)).toBe('4.000000');
  });

  function balanceStep(stockKeyId: string, onHandChange: string, reservedChange: string) {
    return {
      stockKeyId,
      onHandChange,
      reservedChange,
      refuse: (): never => {
        throw new Error(`The step on stock key ${stockKeyId} was refused.`);
      },
    };
  }

  it('#1253 TC1 a step that adds stock and holds some of it changes both, with or without an earlier balance', async () => {
    const rackId = await seedLocation('storage');
    const stockedKeyId = await stockAt(rackId, '4');
    const newKeyId = await openKey(database, clerk(), {
      branchId: branchId(),
      itemId: await seedItem({ unit: UNIT }),
      locationId: rackId,
    });

    await inPosting((session) =>
      changeBalancesTogether(session, branchId(), [
        balanceStep(stockedKeyId, '5', '3'),
        balanceStep(newKeyId, '2', '1'),
      ]),
    );

    expect(await balanceRowOf(stockedKeyId)).toMatchObject({
      qtyBase: '9.000000',
      reservedBase: '3.000000',
    });
    expect(await balanceRowOf(newKeyId)).toMatchObject({
      qtyBase: '2.000000',
      reservedBase: '1.000000',
    });
  });

  it('#1253 TC2 steps that only add stock are one statement', async () => {
    const rackId = await seedLocation('storage');
    const keyIds = [await stockAt(rackId, '4'), await stockAt(rackId, '6')];
    const user = clerk();
    const auth = { tenantId: user.tenantId, userId: user.id, assignment: user.assignment };

    const sent = await withScopedTransaction(counting.db, auth, database.resolver, async (tx) => {
      counting.reset();
      await changeBalancesTogether(
        { tx, stamp: writeStamp(user) },
        branchId(),
        keyIds.map((keyId) => balanceStep(keyId, '1', '0')),
      );
      return counting.statements();
    });

    expect(sent).toBe(1);
  });

  it('#529 TC14 the database refuses a change that the balance does not cover, whatever was checked before', async () => {
    const rackId = await seedLocation('storage');
    const keyId = await stockAt(rackId, '3');
    const user = clerk();

    const attempt = asUser(database, user, (tx) =>
      changeBalances(tx, {
        tenantId: user.tenantId,
        branchId: branchId(),
        actorId: user.id,
        at: new Date(),
        rows: [{ stockKeyId: keyId, onHandChange: '-4', reservedChange: '0', lineCount: 1 }],
      }),
    );

    await expect(attempt).rejects.toThrow(`stock key ${keyId} did not take the change of -4`);
    expect(await balanceOf(keyId)).toBe('3.000000');
  });
});
