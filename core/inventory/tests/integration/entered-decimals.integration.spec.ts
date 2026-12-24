import { inventoryCommandErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { countingDatabase, useTestDatabase, type CountingDatabase } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import {
  finishCountingCommand,
  openStockCountCommand,
  postStockCountCommand,
  receiveStockCommand,
  recordCountedQuantitiesCommand,
  reverseMovementCommand,
  scrapCommand,
  transferCommand,
} from '../../index';
import { movement } from '../../infra/schema';
import { homeTenant, tenantBranchUser } from './branch-fixture';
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
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import { entryCommands } from './entry-commands-fixture';
import {
  BUSINESS_DATE,
  LEGACY_UNIT,
  OLD_FRACTION,
  WHOLE_UNIT,
  lineBody,
  oldFractionalStock,
  wholeStock,
} from './old-stock-fixtures';
import {
  finishBody,
  openBody,
  postBody,
  readStoredCount,
  readStoredLines,
  recordBody,
  seedStockCountSeries,
} from './stock-count-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);

const FEW_LINES = 1;
const MANY_LINES = 20;
const COUNT_SAVE = new Set(['inventory.stock-count.save']);
const COUNT_EDIT = new Set(['inventory.stock-count.edit']);
const COUNT_APPROVE = new Set(['inventory.stock-count.approve']);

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
});

function tooPrecise(field: string) {
  return {
    refusalCode: inventoryCommandErrors.quantityTooPrecise.code,
    fields: [{ field, message: expect.stringContaining(`10.5 ${WHOLE_UNIT}, at most 0 decimals`) }],
  };
}

describe('#968 entered quantity decimals', () => {
  it.each(entryCommands)(
    '#968 TC1 refuses 10.5 of a unit with 0 decimals on $name, at the line quantity',
    async ({ field, run }) => {
      const stock = await wholeStock();
      const movementsBefore = await countRows(movement);

      await expect(run(stock, { quantity: qty('10.5', WHOLE_UNIT), ports })).rejects.toMatchObject(
        tooPrecise(field),
      );

      expect(await countRows(movement)).toBe(movementsBefore);
      expect(await balanceOf(stock.keyId)).toBe('10.000000');
    },
  );

  it('#968 TC2 posts a quantity within the limit and a converted base quantity as today', async () => {
    const stock = await wholeStock();

    await receiveStockAt(stock.itemId, stock.storage, qty('0.25', 'DZN'));
    expect(await balanceOf(stock.keyId)).toBe('13.000000');
    await runCommand(
      transferCommand({ branchId: branchId(), ports }),
      lineBody([
        {
          stockKeyId: stock.keyId,
          quantity: qty('4.000000', WHOLE_UNIT),
          toLocationId: stock.other,
        },
      ]),
    );

    expect(await balanceOf(stock.keyId)).toBe('9.000000');
  });

  it('#968 TC3 refuses part of an existing fractional balance but moves the whole rest', async () => {
    const stock = await wholeStock();
    const old = await oldFractionalStock(stock.storage);

    await expect(
      runCommand(
        transferCommand({ branchId: branchId(), ports }),
        lineBody([
          { stockKeyId: old.keyId, quantity: qty('5.25', WHOLE_UNIT), toLocationId: stock.other },
        ]),
      ),
    ).rejects.toMatchObject({
      refusalCode: inventoryCommandErrors.quantityTooPrecise.code,
      fields: [{ field: 'lines.0.quantity' }],
    });
    const { data: moved } = await runCommand(
      transferCommand({ branchId: branchId(), ports }),
      lineBody([
        {
          stockKeyId: old.keyId,
          quantity: qty(OLD_FRACTION, WHOLE_UNIT),
          toLocationId: stock.other,
        },
      ]),
    );

    expect(await balanceOf(old.keyId)).toBe('0.000000');
    expect(await balanceOf(moved.lines[0]?.toStockKeyId ?? '')).toBe('10.500000');
  });

  it('#968 TC3 takes the whole rest of an existing fractional balance out as a scrap', async () => {
    const stock = await wholeStock();
    const old = await oldFractionalStock(stock.storage);

    await runCommand(
      scrapCommand({ branchId: branchId(), ports }),
      lineBody([{ stockKeyId: old.keyId, quantity: qty(OLD_FRACTION, WHOLE_UNIT) }], {
        reasonCode: 'write_off',
      }),
    );

    expect(await balanceOf(old.keyId)).toBe('0.000000');
  });

  it('#968 TC3 reverses a posting of an existing fractional balance', async () => {
    const stock = await wholeStock();
    const old = await oldFractionalStock(stock.storage);

    await runCommand(reverseMovementCommand({ branchId: branchId(), ports }), {
      commandId: uuidv7(),
      businessDate: BUSINESS_DATE,
      reasonCode: 'correction',
      movementId: old.movementId,
    });

    expect(await balanceOf(old.keyId)).toBe('0.000000');
  });

  it('#968 TC3 posts the variance of a count of an existing fractional balance', async () => {
    const stock = await wholeStock();
    const old = await oldFractionalStock(stock.storage);
    await seedStockCountSeries(database);
    const opened = await executeCommand(
      await callerOf(clerk(), COUNT_SAVE),
      openStockCountCommand({ branchId: branchId(), ports }),
      openBody([stock.storage]),
    );
    const { stockCountId } = opened.data;
    const lines = await readStoredLines(database, stockCountId);
    await executeCommand(
      await callerOf(clerk(), COUNT_EDIT),
      recordCountedQuantitiesCommand({ branchId: branchId(), ports }),
      recordBody(
        stockCountId,
        lines.map((line) => ({ countLineId: line.id, counted: qty('10', WHOLE_UNIT) })),
      ),
    );
    await executeCommand(
      await callerOf(clerk(), COUNT_EDIT),
      finishCountingCommand({ branchId: branchId() }),
      finishBody(stockCountId, (await readStoredCount(database, stockCountId))?.version ?? 0),
    );

    await executeCommand(
      await callerOf(tenantBranchUser(homeTenant(database), 0), COUNT_APPROVE),
      postStockCountCommand({ branchId: branchId(), ports }),
      postBody(stockCountId, (await readStoredCount(database, stockCountId))?.version ?? 0),
    );

    expect(await balanceOf(old.keyId)).toBe('10.000000');
  });

  it('#968 TC4 reads the balances once however many whole rests a posting takes', async () => {
    const statementsOf = async (lineCount: number) => {
      const storage = await seedLocation('storage');
      const target = await seedLocation('storage');
      const itemIds: string[] = [];
      for (let made = 0; made < lineCount; made += 1) {
        itemIds.push(await seedItem({ unit: LEGACY_UNIT }));
      }
      const { data: received } = await runCommand(
        receiveStockCommand({ branchId: branchId(), ports }),
        lineBody(
          itemIds.map((itemId) => ({
            itemId,
            variantId: null,
            quantity: qty(OLD_FRACTION, LEGACY_UNIT),
            toLocationId: storage,
          })),
          { sourceDocument: null },
        ),
      );
      for (const unitId of unitCodeOf.keys()) {
        unitCodeOf.set(unitId, WHOLE_UNIT);
      }
      const caller = { ...(await callerOf(clerk())), db: counting.db };
      counting.reset();
      await executeCommand(
        caller,
        transferCommand({ branchId: branchId(), ports }),
        lineBody(
          received.lines.map((line) => ({
            stockKeyId: line.toStockKeyId,
            quantity: qty(OLD_FRACTION, WHOLE_UNIT),
            toLocationId: target,
          })),
        ),
      );
      return counting.statements();
    };

    const few = await statementsOf(FEW_LINES);
    const many = await statementsOf(MANY_LINES);

    expect(many - few).toBe(0);
  });
});
