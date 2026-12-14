import { count, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { jsonb, pgSchema, text, uuid } from 'drizzle-orm/pg-core';
import { stockCountErrors } from '@loomtiq/contracts';
import { createPool, uuidv7 } from '@loomtiq/db';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { asUser, countingDatabase, useTestDatabase, type CountingDatabase } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import {
  adjustCommand,
  changeStatusCommand,
  generalIssueCommand,
  issueAgainstRequestCommand,
  issueToProductionCommand,
  openingBalanceCommand,
  productionReportCommand,
  putAwayCommand,
  returnFromProductionCommand,
  reverseMovementCommand,
  scrapCommand,
  shipCommand,
  transferCommand,
} from '../../index';
import { InventoryRefusal } from '../../application/line-support';
import { assertStockNotFrozen } from '../../application/count-freeze';
import {
  stockCount,
  stockCountItem,
  stockCountLine,
  stockCountLocation,
} from '../../infra/stock-count-schema';
import { balance, location, movement, movementLine, stockKey } from '../../infra/schema';
import { allocate, raise } from './allocation-fixtures';
import {
  applyShortLockTimeout,
  holdPlaceForUpdate,
  postingPoolWithShortLockTimeout,
} from './count-freeze-lock.sql-escape';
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
import { insertStockCount, placeCodeOf } from './stock-count-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);

const UNIT = 'NAR';
const COUNT_NUMBER = 'CNT-00001';
const BUSINESS_DATE = '2026-12-14';
const FEW_LINES = 1;
const MANY_LINES = 50;
const TRANSFER_WRITES_PER_LINE = 2;

const auditProbe = pgSchema('audit').table('audit_entry', {
  entityId: uuid('entity_id').notNull(),
  entity: text('entity').notNull(),
  action: text('action').notNull(),
  fieldName: text('field_name').notNull(),
  afterValue: jsonb('after_value'),
});

let counting: CountingDatabase;

beforeAll(async () => {
  counting = countingDatabase(database.appUrl, 2);
  await seedMaterialRequestSeries();
});

afterAll(async () => {
  await counting.end();
});

beforeEach(async () => {
  await database.reset();
  unitCodeOf.clear();
  await seedMaterialRequestSeries();
});

async function expectStockFrozen(input: {
  attempt: Promise<unknown>;
  countNumber: string;
  placeCode: string;
  caseName?: string;
}): Promise<InventoryRefusal> {
  const { attempt, countNumber, placeCode, caseName } = input;
  const label = caseName ?? 'movement';
  try {
    await attempt;
    expect.fail(`expected stock_frozen_by_count for ${label}`);
  } catch (error) {
    if (!(error instanceof InventoryRefusal)) {
      throw error;
    }
    expect(error.refusalCode, label).toBe(stockCountErrors.stockFrozen.code);
    const detail = error.fields?.[0]?.message ?? '';
    expect(detail, label).toContain(countNumber);
    expect(detail, label).toContain(placeCode);
    return error;
  }
  throw new Error(`expected stock_frozen_by_count for ${label}`);
}

async function receiveAt(itemId: string, locationId: string, value: string) {
  const received = await receiveStockAt(itemId, locationId, qty(value, UNIT));
  return received.data.lines[0]?.toStockKeyId ?? '';
}

async function toKeyOf(movementId: string): Promise<string> {
  const [line] = await asUser(database, clerk(), (tx) =>
    tx.select().from(movementLine).where(eq(movementLine.movementId, movementId)),
  );
  return line?.toStockKeyId ?? '';
}

async function freezePlace(
  locationId: string,
  extras: {
    state?: 'counting' | 'review' | 'posted' | 'cancelled';
    itemIds?: readonly string[];
  } = {},
) {
  return insertStockCount(database, {
    locationIds: [locationId],
    number: COUNT_NUMBER,
    state: extras.state,
    itemIds: extras.itemIds,
  });
}

async function issueOntoFloor(): Promise<{ wipKeyId: string; placeId: string }> {
  const itemId = await seedItem({ unit: UNIT });
  const storage = await seedLocation('storage');
  const floorId = await seedLocation('production');
  const placeId = await seedLocation('storage');
  const storageKeyId = await receiveAt(itemId, storage, '4');
  const issued = await runCommand(issueToProductionCommand({ branchId: branchId(), ports }), {
    commandId: uuidv7(),
    businessDate: BUSINESS_DATE,
    sourceDocument: null,
    lines: [{ stockKeyId: storageKeyId, quantity: qty('4', UNIT), toLocationId: floorId }],
  });
  return { wipKeyId: issued.data.lines[0]?.toStockKeyId ?? '', placeId };
}

function transferOut(fromKeyId: string, toLocationId: string) {
  return runCommand(transferCommand({ branchId: branchId(), ports }), {
    commandId: uuidv7(),
    businessDate: BUSINESS_DATE,
    lines: [{ stockKeyId: fromKeyId, quantity: qty('1', UNIT), toLocationId }],
  });
}

async function refuseTransferOut(fromKeyId: string, toLocationId: string, placeId: string) {
  const placeCode = await placeCodeOf(database, placeId);
  await expectStockFrozen({
    attempt: transferOut(fromKeyId, toLocationId),
    countNumber: COUNT_NUMBER,
    placeCode,
  });
}

async function stockOnPlaceWithCount(state: 'posted' | 'cancelled') {
  const itemId = await seedItem({ unit: UNIT });
  const placeId = await seedLocation('storage');
  const otherId = await seedLocation('storage');
  const fromKeyId = await receiveAt(itemId, placeId, '4');
  await freezePlace(placeId, { state });
  return { fromKeyId, toLocationId: otherId };
}

async function snapshotStock() {
  const balances = await asUser(database, clerk(), (tx) => tx.select().from(balance));
  const keys = await asUser(database, clerk(), (tx) =>
    tx.select({ id: stockKey.id }).from(stockKey),
  );
  const movements = await countRows(movement);
  const lines = await countRows(movementLine);
  const audits = await asUser(database, clerk(), (tx) =>
    tx.select({ total: count() }).from(auditProbe),
  );
  return {
    balances: balances.map((row) => `${row.stockKeyId}:${row.qtyBase}:${row.reservedBase}`).sort(),
    keys: keys.map((row) => row.id).sort(),
    movements,
    lines,
    audits: audits[0]?.total ?? 0,
  };
}

async function snapshotCountTables() {
  return asUser(database, clerk(), async (tx) => ({
    counts: await tx.select().from(stockCount),
    places: await tx.select().from(stockCountLocation),
    items: await tx.select().from(stockCountItem),
    lines: await tx.select().from(stockCountLine),
  }));
}

describe('count freeze', () => {
  it('CNT-T02 TC1 refuses every movement into or out of a counting place', async () => {
    const cases: ReadonlyArray<{
      name: string;
      run: () => Promise<{ placeId: string; attempt: () => Promise<unknown> }>;
    }> = [
      {
        name: 'put-away into P',
        run: async () => {
          const itemId = await seedItem({ unit: UNIT });
          const receiving = await seedLocation('receiving');
          const placeId = await seedLocation('storage');
          const fromKeyId = await receiveAt(itemId, receiving, '4');
          await freezePlace(placeId);
          return {
            placeId,
            attempt: () =>
              runCommand(putAwayCommand({ branchId: branchId(), ports }), {
                commandId: uuidv7(),
                businessDate: BUSINESS_DATE,
                lines: [{ stockKeyId: fromKeyId, quantity: qty('2', UNIT), toLocationId: placeId }],
              }),
          };
        },
      },
      {
        name: 'transfer out of P',
        run: async () => {
          const itemId = await seedItem({ unit: UNIT });
          const placeId = await seedLocation('storage');
          const otherId = await seedLocation('storage');
          const fromKeyId = await receiveAt(itemId, placeId, '4');
          await freezePlace(placeId);
          return {
            placeId,
            attempt: () =>
              runCommand(transferCommand({ branchId: branchId(), ports }), {
                commandId: uuidv7(),
                businessDate: BUSINESS_DATE,
                lines: [{ stockKeyId: fromKeyId, quantity: qty('1', UNIT), toLocationId: otherId }],
              }),
          };
        },
      },
      {
        name: 'status change in a quality place P',
        run: async () => {
          const itemId = await seedItem({ unit: UNIT });
          const placeId = await seedLocation('quality');
          const fromKeyId = await receiveAt(itemId, placeId, '4');
          await freezePlace(placeId);
          return {
            placeId,
            attempt: () =>
              runCommand(changeStatusCommand({ branchId: branchId(), ports }), {
                commandId: uuidv7(),
                businessDate: BUSINESS_DATE,
                reasonCode: 'write_off',
                dispositionId: null,
                lines: [
                  {
                    stockKeyId: fromKeyId,
                    quantity: qty('1', UNIT),
                    toStatus: 'damaged',
                    toStatusReason: null,
                  },
                ],
              }),
          };
        },
      },
      {
        name: 'adjustment from P',
        run: async () => {
          const itemId = await seedItem({ unit: UNIT });
          const placeId = await seedLocation('storage');
          const fromKeyId = await receiveAt(itemId, placeId, '4');
          await freezePlace(placeId);
          return {
            placeId,
            attempt: () =>
              runCommand(adjustCommand({ branchId: branchId(), ports }), {
                commandId: uuidv7(),
                businessDate: BUSINESS_DATE,
                reasonCode: 'count_variance',
                lines: [{ stockKeyId: fromKeyId, quantity: qty('-1', UNIT) }],
              }),
          };
        },
      },
      {
        name: 'scrap from P',
        run: async () => {
          const itemId = await seedItem({ unit: UNIT });
          const placeId = await seedLocation('storage');
          const fromKeyId = await receiveAt(itemId, placeId, '4');
          await freezePlace(placeId);
          return {
            placeId,
            attempt: () =>
              runCommand(scrapCommand({ branchId: branchId(), ports }), {
                commandId: uuidv7(),
                businessDate: BUSINESS_DATE,
                reasonCode: 'write_off',
                lines: [{ stockKeyId: fromKeyId, quantity: qty('1', UNIT) }],
              }),
          };
        },
      },
      {
        name: 'general issue from P',
        run: async () => {
          const itemId = await seedItem({ unit: UNIT });
          const placeId = await seedLocation('storage');
          const fromKeyId = await receiveAt(itemId, placeId, '4');
          await freezePlace(placeId);
          return {
            placeId,
            attempt: () =>
              runCommand(generalIssueCommand({ branchId: branchId(), ports }), {
                commandId: uuidv7(),
                businessDate: BUSINESS_DATE,
                reasonCode: 'sample',
                lines: [{ stockKeyId: fromKeyId, quantity: qty('1', UNIT) }],
              }),
          };
        },
      },
      {
        name: 'ship from P',
        run: async () => {
          const itemId = await seedItem({ unit: UNIT });
          const placeId = await seedLocation('storage');
          const fromKeyId = await receiveAt(itemId, placeId, '4');
          await freezePlace(placeId);
          return {
            placeId,
            attempt: () =>
              runCommand(shipCommand({ branchId: branchId(), ports }), {
                commandId: uuidv7(),
                businessDate: BUSINESS_DATE,
                sourceDocument: { type: 'dispatch', id: uuidv7(), code: 'DN-1' },
                lines: [{ stockKeyId: fromKeyId, quantity: qty('1', UNIT) }],
              }),
          };
        },
      },
      {
        name: 'issue to production from P',
        run: async () => {
          const itemId = await seedItem({ unit: UNIT });
          const placeId = await seedLocation('storage');
          const floorId = await seedLocation('production');
          const fromKeyId = await receiveAt(itemId, placeId, '4');
          await freezePlace(placeId);
          return {
            placeId,
            attempt: () =>
              runCommand(issueToProductionCommand({ branchId: branchId(), ports }), {
                commandId: uuidv7(),
                businessDate: BUSINESS_DATE,
                sourceDocument: null,
                lines: [{ stockKeyId: fromKeyId, quantity: qty('1', UNIT), toLocationId: floorId }],
              }),
          };
        },
      },
      {
        name: 'return from production into P',
        run: async () => {
          const { wipKeyId, placeId } = await issueOntoFloor();
          await freezePlace(placeId);
          return {
            placeId,
            attempt: () =>
              runCommand(returnFromProductionCommand({ branchId: branchId(), ports }), {
                commandId: uuidv7(),
                businessDate: BUSINESS_DATE,
                sourceDocument: null,
                lines: [{ stockKeyId: wipKeyId, quantity: qty('1', UNIT), toLocationId: placeId }],
              }),
          };
        },
      },
      {
        name: 'opening balance into P',
        run: async () => {
          const itemId = await seedItem({ unit: UNIT });
          const placeId = await seedLocation('storage');
          await freezePlace(placeId);
          return {
            placeId,
            attempt: () =>
              runCommand(openingBalanceCommand({ branchId: branchId(), ports }), {
                commandId: uuidv7(),
                businessDate: BUSINESS_DATE,
                lines: [
                  {
                    itemId,
                    variantId: null,
                    quantity: qty('2', UNIT),
                    toLocationId: placeId,
                    status: 'available',
                  },
                ],
              }),
          };
        },
      },
      {
        name: 'production report output into P',
        run: async () => {
          const producedItemId = await seedItem({ unit: UNIT });
          const { wipKeyId, placeId } = await issueOntoFloor();
          await freezePlace(placeId);
          return {
            placeId,
            attempt: () =>
              runCommand(productionReportCommand({ branchId: branchId(), ports }), {
                commandId: uuidv7(),
                businessDate: BUSINESS_DATE,
                sourceDocument: { type: 'cut_order', id: null, code: 'CO-1' },
                consumed: [{ stockKeyId: wipKeyId, quantity: qty('1', UNIT) }],
                produced: [
                  {
                    itemId: producedItemId,
                    variantId: null,
                    toLocationId: placeId,
                    quantity: qty('1', UNIT),
                    status: 'available',
                  },
                ],
              }),
          };
        },
      },
      {
        name: 'reversal of an earlier movement that touched P',
        run: async () => {
          const itemId = await seedItem({ unit: UNIT });
          const placeId = await seedLocation('storage');
          const otherId = await seedLocation('storage');
          const fromKeyId = await receiveAt(itemId, placeId, '4');
          const transferred = await runCommand(transferCommand({ branchId: branchId(), ports }), {
            commandId: uuidv7(),
            businessDate: BUSINESS_DATE,
            lines: [{ stockKeyId: fromKeyId, quantity: qty('1', UNIT), toLocationId: otherId }],
          });
          await freezePlace(placeId);
          return {
            placeId,
            attempt: () =>
              runCommand(reverseMovementCommand({ branchId: branchId(), ports }), {
                commandId: uuidv7(),
                businessDate: BUSINESS_DATE,
                reasonCode: 'correction',
                movementId: transferred.data.movementId,
              }),
          };
        },
      },
      {
        name: 'issue against a material request from P',
        run: async () => {
          const itemId = await seedItem({ unit: 'KGM' });
          const placeId = await seedLocation('storage');
          await receiveStockAt(itemId, placeId, qty('10', 'KGM'));
          const raised = await raise([{ itemId, value: '4' }]);
          const [reservationId = ''] = await allocate(raised.lineIds);
          await freezePlace(placeId);
          return {
            placeId,
            attempt: async () =>
              executeCommand(
                await callerOf(clerk(), new Set(['inventory.issue-production.save'])),
                issueAgainstRequestCommand({ branchId: branchId(), ports }),
                {
                  commandId: uuidv7(),
                  businessDate: BUSINESS_DATE,
                  materialRequestId: raised.requestId,
                  lines: [{ reservationId, quantity: { value: '4', unit: 'KGM' } }],
                },
              ),
          };
        },
      },
    ];

    for (const frozenCase of cases) {
      await database.reset();
      unitCodeOf.clear();
      await seedMaterialRequestSeries();
      const arranged = await frozenCase.run();
      const placeCode = await placeCodeOf(database, arranged.placeId);
      await expectStockFrozen({
        attempt: arranged.attempt(),
        countNumber: COUNT_NUMBER,
        placeCode,
        caseName: frozenCase.name,
      });
    }
  });

  it('CNT-T02 TC2 refuses a transfer out of a place whose count is in review', async () => {
    const itemId = await seedItem({ unit: UNIT });
    const placeId = await seedLocation('storage');
    const otherId = await seedLocation('storage');
    const fromKeyId = await receiveAt(itemId, placeId, '4');
    await freezePlace(placeId, { state: 'review' });
    await refuseTransferOut(fromKeyId, otherId, placeId);
  });

  it('CNT-T02 TC3 posts a transfer that a freeze does not cover', async () => {
    const cases: ReadonlyArray<{
      name: string;
      run: () => Promise<{ fromKeyId: string; toLocationId: string; onBranch?: 0 | 1 }>;
    }> = [
      {
        name: 'another place of the branch',
        run: async () => {
          const itemId = await seedItem({ unit: UNIT });
          const frozenId = await seedLocation('storage');
          const placeId = await seedLocation('storage');
          const otherId = await seedLocation('storage');
          await receiveAt(itemId, frozenId, '2');
          const fromKeyId = await receiveAt(itemId, placeId, '4');
          await freezePlace(frozenId);
          return { fromKeyId, toLocationId: otherId };
        },
      },
      {
        name: 'an item outside the count item list at P',
        run: async () => {
          const listedItemId = await seedItem({ unit: UNIT });
          const otherItemId = await seedItem({ unit: UNIT });
          const placeId = await seedLocation('storage');
          const otherId = await seedLocation('storage');
          await receiveAt(listedItemId, placeId, '2');
          const fromKeyId = await receiveAt(otherItemId, placeId, '4');
          await freezePlace(placeId, { itemIds: [listedItemId] });
          return { fromKeyId, toLocationId: otherId };
        },
      },
      {
        name: 'a posted count on P',
        run: async () => stockOnPlaceWithCount('posted'),
      },
      {
        name: 'a cancelled count on P',
        run: async () => stockOnPlaceWithCount('cancelled'),
      },
      {
        name: 'a count of another branch',
        run: async () => {
          const itemId = await seedItem({ unit: UNIT });
          const otherBranchPlace = await seedLocation('storage', 1);
          await receiveStockAt(itemId, otherBranchPlace, { ...qty('2', UNIT), onBranch: 1 });
          await insertStockCount(database, {
            locationIds: [otherBranchPlace],
            number: 'CNT-00002',
            onBranch: 1,
          });
          const placeId = await seedLocation('storage');
          const otherId = await seedLocation('storage');
          const fromKeyId = await receiveAt(itemId, placeId, '4');
          return { fromKeyId, toLocationId: otherId };
        },
      },
    ];

    for (const allowed of cases) {
      await database.reset();
      unitCodeOf.clear();
      const arranged = await allowed.run();
      const posted = await runCommand(
        transferCommand({ branchId: branchId(arranged.onBranch ?? 0), ports }),
        {
          commandId: uuidv7(),
          businessDate: BUSINESS_DATE,
          lines: [
            {
              stockKeyId: arranged.fromKeyId,
              quantity: qty('1', UNIT),
              toLocationId: arranged.toLocationId,
            },
          ],
        },
      );
      expect(posted.data.movementId).toBeTruthy();
      expect(await toKeyOf(posted.data.movementId)).toBeTruthy();
    }
  });

  it('CNT-T02 TC4 leaves balances, stock keys, movements and audit rows as before a refused movement', async () => {
    const itemId = await seedItem({ unit: UNIT });
    const placeId = await seedLocation('storage');
    const otherId = await seedLocation('storage');
    const fromKeyId = await receiveAt(itemId, placeId, '4');
    await freezePlace(placeId);
    const before = await snapshotStock();
    await refuseTransferOut(fromKeyId, otherId, placeId);
    expect(await snapshotStock()).toEqual(before);
    expect(await balanceOf(fromKeyId)).toBe('4.000000');
  });

  it('CNT-T02 TC6 issues one freeze statement for 1 line and for 50 lines, and none when there is no stock key', async () => {
    const queries: string[] = [];
    const pool = createPool(database.appUrl, 2);
    const logged = drizzle(pool, {
      logger: {
        logQuery: (queryText: string) => {
          queries.push(queryText);
        },
      },
    });

    async function freezeStatementsOf(lineCount: number): Promise<number> {
      const rackId = await seedLocation('storage');
      const targetId = await seedLocation('storage');
      const keyIds: string[] = [];
      for (let made = 0; made < lineCount; made += 1) {
        const itemId = await seedItem({ unit: UNIT });
        keyIds.push(await receiveAt(itemId, rackId, '4'));
      }
      queries.length = 0;
      const caller = { ...(await callerOf(clerk())), db: logged };
      await executeCommand(caller, transferCommand({ branchId: branchId(), ports }), {
        commandId: uuidv7(),
        businessDate: BUSINESS_DATE,
        lines: keyIds.map((stockKeyId) => ({
          stockKeyId,
          quantity: qty('1', UNIT),
          toLocationId: targetId,
        })),
      });
      return queries.filter((queryText) => queryText.includes('stock_count_location')).length;
    }

    expect(await freezeStatementsOf(FEW_LINES)).toBe(1);
    await database.reset();
    unitCodeOf.clear();
    expect(await freezeStatementsOf(MANY_LINES)).toBe(1);

    const user = clerk();
    queries.length = 0;
    counting.reset();
    await withScopedTransaction(
      counting.db,
      { tenantId: user.tenantId, userId: user.id, assignment: user.assignment },
      database.resolver,
      async (tx) => {
        counting.reset();
        await assertStockNotFrozen(tx, [{ index: 0, stockKeyIds: [] }]);
        expect(counting.statements()).toBe(0);
      },
    );
    expect(queries.filter((queryText) => queryText.includes('stock_count_location'))).toHaveLength(
      0,
    );

    const one = await statementsOfTransfer(FEW_LINES);
    const many = await statementsOfTransfer(MANY_LINES);
    expect(many - one, `totals ${one} and ${many}`).toBe(
      (MANY_LINES - FEW_LINES) * TRANSFER_WRITES_PER_LINE,
    );
    await pool.end();
  });

  async function statementsOfTransfer(lineCount: number): Promise<number> {
    const rackId = await seedLocation('storage');
    const targetId = await seedLocation('storage');
    const keyIds: string[] = [];
    for (let made = 0; made < lineCount; made += 1) {
      const itemId = await seedItem({ unit: UNIT });
      keyIds.push(await receiveAt(itemId, rackId, '4'));
    }
    const caller = { ...(await callerOf(clerk())), db: counting.db };
    counting.reset();
    await executeCommand(caller, transferCommand({ branchId: branchId(), ports }), {
      commandId: uuidv7(),
      businessDate: BUSINESS_DATE,
      lines: keyIds.map((stockKeyId) => ({
        stockKeyId,
        quantity: qty('1', UNIT),
        toLocationId: targetId,
      })),
    });
    return counting.statements();
  }

  it('CNT-T02 TC7 posts a transfer while another connection holds the place row, and writes no count row', async () => {
    const itemId = await seedItem({ unit: UNIT });
    const placeId = await seedLocation('storage');
    const otherId = await seedLocation('storage');
    const fromKeyId = await receiveAt(itemId, placeId, '6');
    await runCommand(transferCommand({ branchId: branchId(), ports }), {
      commandId: uuidv7(),
      businessDate: BUSINESS_DATE,
      lines: [{ stockKeyId: fromKeyId, quantity: qty('1', UNIT), toLocationId: otherId }],
    });
    await freezePlace(placeId, { state: 'posted' });
    const beforeCounts = await snapshotCountTables();
    const held = await holdPlaceForUpdate(database, clerk(), placeId);
    const posting = postingPoolWithShortLockTimeout(database.appUrl);
    await applyShortLockTimeout(posting.pool);
    try {
      const caller = { ...(await callerOf(clerk())), db: posting.db };
      const posted = await executeCommand(
        caller,
        transferCommand({ branchId: branchId(), ports }),
        {
          commandId: uuidv7(),
          businessDate: BUSINESS_DATE,
          lines: [{ stockKeyId: fromKeyId, quantity: qty('1', UNIT), toLocationId: otherId }],
        },
      );
      expect(posted.data.movementId).toBeTruthy();
    } finally {
      await held.release();
      await posting.pool.end();
    }
    expect(await snapshotCountTables()).toEqual(beforeCounts);
    expect(await locationRows()).toBeGreaterThan(0);
  });
});

async function locationRows(): Promise<number> {
  const rows = await asUser(database, clerk(), (tx) =>
    tx.select({ id: location.id }).from(location),
  );
  return rows.length;
}
