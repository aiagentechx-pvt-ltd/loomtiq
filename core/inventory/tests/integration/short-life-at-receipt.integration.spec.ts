import { and, eq } from 'drizzle-orm';
import { receiveCommandSchema, shelfLifeErrors, type LifeSpan } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { withScopedTransaction } from '@loomtiq/tenancy';
import {
  asUser,
  auditEntryProbe,
  countingDatabase,
  useTestDatabase,
  type CountingDatabase,
} from '@loomtiq/testing';
import { receiveStockCommand, setTrackingDimensionsCommand } from '../../index';
import type { InventoryPorts } from '../../application/ports';
import { checkLifeAtReceipt } from '../../application/short-life-at-receipt';
import { movement } from '../../infra/schema';
import { TODAY, YESTERDAY, portsToday } from './expired-stock-fixtures';
import {
  branchId,
  callerOf,
  clerk,
  countRows,
  qty,
  runCommand,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import { writeStamp } from './stock-seed';

const database = useTestDatabase();
useFixtureDatabase(database);

const SIX_MONTHS: LifeSpan = { amount: 6, unit: 'month' };
const IN_TWO_MONTHS = '2027-02-25';

const refusingPorts: InventoryPorts = {
  ...portsToday,
  shelfLifeRules: async () => ({ receiptShortLife: 'refuse', dispatchMinimumLife: null }),
};

async function itemWithMinimum(receiptMinimumLife: LifeSpan | null): Promise<string> {
  const itemId = await seedItem({ unit: 'KGM' });
  await runCommand(setTrackingDimensionsCommand, {
    commandId: uuidv7(),
    itemId,
    lotTracked: true,
    expiryRequired: false,
    handlingUnitTracked: false,
    receiptMinimumLife,
  });
  return itemId;
}

async function receiptOf(
  itemId: string,
  line: { expiryDate?: string; shortLifeConfirmed?: boolean },
) {
  const { expiryDate, ...confirmed } = line;
  return {
    commandId: uuidv7(),
    businessDate: TODAY,
    sourceDocument: null,
    lines: [
      {
        itemId,
        variantId: null,
        quantity: qty('10', 'KGM'),
        toLocationId: await seedLocation('storage'),
        ...(expiryDate === undefined ? {} : { lot: { code: 'L1', expiryDate } }),
        ...confirmed,
      },
    ],
  };
}

function receive(body: unknown, ports: InventoryPorts = portsToday) {
  return runCommand(receiveStockCommand({ branchId: branchId(), ports }), body);
}

function refusedAt(field: string, detail: string) {
  return {
    refusalCode: shelfLifeErrors.receiptLifeTooShort.code,
    fields: [{ field, message: expect.stringContaining(`(${detail})`) }],
  };
}

const TWO_MONTHS_LEFT = `L1, ${IN_TWO_MONTHS}, 62 days left`;

let counting: CountingDatabase;

beforeAll(() => {
  counting = countingDatabase(database.appUrl, 2);
});

afterAll(async () => {
  await counting.end();
});

describe('a receipt of a lot with little life left', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('#1551 TC2 asks for a confirmation and posts nothing without it', async () => {
    const itemId = await itemWithMinimum(SIX_MONTHS);

    await expect(
      receive(await receiptOf(itemId, { expiryDate: IN_TWO_MONTHS })),
    ).rejects.toMatchObject(refusedAt('lines.0.shortLifeConfirmed', TWO_MONTHS_LEFT));

    expect(await countRows(movement)).toBe(0);
  });

  it('#1551 TC3 posts once confirmed, and the result and the audit name the line', async () => {
    const itemId = await itemWithMinimum(SIX_MONTHS);

    const { data: received } = await receive(
      await receiptOf(itemId, { expiryDate: IN_TWO_MONTHS, shortLifeConfirmed: true }),
    );

    expect(received.shortLifeWarnings).toEqual([
      { lineNumber: 1, lotCode: 'L1', expiryDate: IN_TWO_MONTHS, daysLeft: 62 },
    ]);
    const audited = await asUser(database, clerk(), (tx) =>
      tx
        .select({ after: auditEntryProbe.afterValue })
        .from(auditEntryProbe)
        .where(
          and(
            eq(auditEntryProbe.entityId, received.movementId),
            eq(auditEntryProbe.fieldName, 'short_life_confirmed'),
          ),
        ),
    );
    expect(audited).toEqual([{ after: '1' }]);
  });

  it('#1551 TC3 a lot with enough life posts without a warning', async () => {
    const itemId = await itemWithMinimum(SIX_MONTHS);

    const { data: received } = await receive(await receiptOf(itemId, { expiryDate: '2027-06-25' }));

    expect(received.shortLifeWarnings).toEqual([]);
  });

  it('#1551 TC3 judges the stored date of a lot that a later line joins without naming one', async () => {
    const itemId = await itemWithMinimum(SIX_MONTHS);
    const first = await receiptOf(itemId, { expiryDate: IN_TWO_MONTHS, shortLifeConfirmed: true });
    await receive(first);
    const enoughLife = await receiptOf(itemId, { expiryDate: '2028-12-25' });
    const joining = first.lines.map((line) => ({ ...line, lot: { code: 'L1' } }));
    const second = {
      ...enoughLife,
      lines: [
        ...enoughLife.lines.map((line) => ({ ...line, lot: { ...line.lot, code: 'L2' } })),
        ...joining,
      ],
    };
    const unconfirmed = {
      ...second,
      commandId: uuidv7(),
      lines: second.lines.map((line) => ({ ...line, shortLifeConfirmed: false })),
    };

    await expect(receive(unconfirmed)).rejects.toMatchObject(
      refusedAt('lines.1.shortLifeConfirmed', TWO_MONTHS_LEFT),
    );
    const { data: received } = await receive(second);

    expect(received.shortLifeWarnings).toEqual([
      { lineNumber: 2, lotCode: 'L1', expiryDate: IN_TWO_MONTHS, daysLeft: 62 },
    ]);
  });

  it('#1551 TC4 is refused even when confirmed where the tenant refuses short life', async () => {
    const itemId = await itemWithMinimum(SIX_MONTHS);

    await expect(
      receive(
        await receiptOf(itemId, { expiryDate: IN_TWO_MONTHS, shortLifeConfirmed: true }),
        refusingPorts,
      ),
    ).rejects.toMatchObject(refusedAt('lines.0.lot.expiryDate', TWO_MONTHS_LEFT));
  });

  it.each([
    { setting: 'warns', ports: portsToday, field: 'lines.0.shortLifeConfirmed' },
    { setting: 'refuses', ports: refusingPorts, field: 'lines.0.lot.expiryDate' },
  ])(
    '#1551 TC5 an expired lot is short life without any minimum where the tenant $setting',
    async ({ ports, field }) => {
      const itemId = await itemWithMinimum(null);

      await expect(
        receive(await receiptOf(itemId, { expiryDate: YESTERDAY }), ports),
      ).rejects.toMatchObject(refusedAt(field, `L1, ${YESTERDAY}, -1 days left`));
    },
  );

  it('#1551 TC6 is judged on the date at the branch, whatever business date the command states', async () => {
    const itemId = await itemWithMinimum(null);

    await expect(
      receive({
        ...(await receiptOf(itemId, { expiryDate: YESTERDAY })),
        businessDate: '2020-01-01',
      }),
    ).rejects.toMatchObject({ refusalCode: shelfLifeErrors.receiptLifeTooShort.code });
  });

  it('#1551 TC7 the refused command posts when sent again with the confirmation, and then replays', async () => {
    const itemId = await itemWithMinimum(SIX_MONTHS);
    const refused = await receiptOf(itemId, { expiryDate: IN_TWO_MONTHS });
    await expect(receive(refused)).rejects.toMatchObject(
      refusedAt('lines.0.shortLifeConfirmed', TWO_MONTHS_LEFT),
    );
    const confirmed = {
      ...refused,
      lines: refused.lines.map((line) => ({ ...line, shortLifeConfirmed: true })),
    };

    const { data: posted } = await receive(confirmed);
    const { data: replayed } = await receive(confirmed);

    expect(replayed).toEqual(posted);
    expect(await countRows(movement)).toBe(1);
  });

  it('#1551 TC8 lines without a lot cost no statement, no date and no rules', async () => {
    const itemId = await seedItem({ unit: 'KGM' });
    const body = receiveCommandSchema.parse(await receiptOf(itemId, {}));
    const branchToday = vi.fn(async () => TODAY);
    const shelfLifeRules = vi.fn(refusingPorts.shelfLifeRules);
    const ports = { ...portsToday, branchToday, shelfLifeRules };
    await receive(body, ports);

    expect(branchToday).not.toHaveBeenCalled();
    expect(shelfLifeRules).not.toHaveBeenCalled();

    // Counted on the check alone: a whole receipt sends statements of its own.
    const user = clerk();
    const auth = (await callerOf(user)).auth;

    const sent = await withScopedTransaction(counting.db, auth, database.resolver, async (tx) => {
      counting.reset();
      const session = { tx, stamp: writeStamp(user), input: body };
      await checkLifeAtReceipt(session, { branchId: branchId(), ports }, [null]);
      return counting.statements();
    });

    expect(sent).toBe(0);
  });
});
