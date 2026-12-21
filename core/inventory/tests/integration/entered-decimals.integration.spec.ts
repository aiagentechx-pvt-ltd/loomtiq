import { inventoryCommandErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { countingDatabase, useTestDatabase, type CountingDatabase } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import {
  adjustCommand,
  changeStatusCommand,
  finishCountingCommand,
  generalIssueCommand,
  issueToProductionCommand,
  openingBalanceCommand,
  openStockCountCommand,
  postStockCountCommand,
  productionReportCommand,
  putAwayCommand,
  receiveStockCommand,
  recordCountedQuantitiesCommand,
  returnFromProductionCommand,
  reverseMovementCommand,
  scrapCommand,
  shipCommand,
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
import {
  BUSINESS_DATE,
  LEGACY_UNIT,
  OLD_FRACTION,
  WHOLE_UNIT,
  lineBody,
  oldFractionalStock,
  wholeStock,
  type WholeStock,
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
const TRANSFER_WRITES_PER_LINE = 2;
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

function dispatch() {
  return { type: 'dispatch', id: uuidv7(), code: 'DN-968' };
}

function tooPrecise(field: string) {
  return {
    refusalCode: inventoryCommandErrors.quantityTooPrecise.code,
    fields: [{ field, message: expect.stringContaining(`10.5 ${WHOLE_UNIT}, at most 0 decimals`) }],
  };
}

const entryCommands: {
  name: string;
  field: string;
  run: (stock: WholeStock) => Promise<unknown>;
}[] = [
  {
    name: 'receipt',
    field: 'lines.0.quantity',
    run: (stock) =>
      runCommand(
        receiveStockCommand({ branchId: branchId(), ports }),
        lineBody(
          [
            {
              itemId: stock.itemId,
              variantId: null,
              quantity: qty('10.5', WHOLE_UNIT),
              toLocationId: stock.storage,
            },
          ],
          { sourceDocument: null },
        ),
      ),
  },
  {
    name: 'opening balance',
    field: 'lines.0.quantity',
    run: (stock) =>
      runCommand(
        openingBalanceCommand({ branchId: branchId(), ports }),
        lineBody([
          {
            itemId: stock.itemId,
            variantId: null,
            quantity: qty('10.5', WHOLE_UNIT),
            toLocationId: stock.storage,
            status: 'available',
          },
        ]),
      ),
  },
  {
    name: 'put-away',
    field: 'lines.0.quantity',
    run: (stock) =>
      runCommand(
        putAwayCommand({ branchId: branchId(), ports }),
        lineBody([
          { stockKeyId: stock.keyId, quantity: qty('10.5', WHOLE_UNIT), toLocationId: stock.other },
        ]),
      ),
  },
  {
    name: 'transfer',
    field: 'lines.0.quantity',
    run: (stock) =>
      runCommand(
        transferCommand({ branchId: branchId(), ports }),
        lineBody([
          { stockKeyId: stock.keyId, quantity: qty('10.5', WHOLE_UNIT), toLocationId: stock.other },
        ]),
      ),
  },
  {
    name: 'issue to production',
    field: 'lines.0.quantity',
    run: (stock) =>
      runCommand(
        issueToProductionCommand({ branchId: branchId(), ports }),
        lineBody(
          [
            {
              stockKeyId: stock.keyId,
              quantity: qty('10.5', WHOLE_UNIT),
              toLocationId: stock.floor,
            },
          ],
          { sourceDocument: null },
        ),
      ),
  },
  {
    name: 'return from production',
    field: 'lines.0.quantity',
    run: (stock) =>
      runCommand(
        returnFromProductionCommand({ branchId: branchId(), ports }),
        lineBody(
          [
            {
              stockKeyId: stock.keyId,
              quantity: qty('10.5', WHOLE_UNIT),
              toLocationId: stock.storage,
            },
          ],
          { sourceDocument: null },
        ),
      ),
  },
  {
    name: 'general issue',
    field: 'lines.0.quantity',
    run: (stock) =>
      runCommand(
        generalIssueCommand({ branchId: branchId(), ports }),
        lineBody([{ stockKeyId: stock.keyId, quantity: qty('10.5', WHOLE_UNIT) }], {
          reasonCode: 'sample',
        }),
      ),
  },
  {
    name: 'scrap',
    field: 'lines.0.quantity',
    run: (stock) =>
      runCommand(
        scrapCommand({ branchId: branchId(), ports }),
        lineBody([{ stockKeyId: stock.keyId, quantity: qty('10.5', WHOLE_UNIT) }], {
          reasonCode: 'write_off',
        }),
      ),
  },
  {
    name: 'ship',
    field: 'lines.0.quantity',
    run: (stock) =>
      runCommand(
        shipCommand({ branchId: branchId(), ports }),
        lineBody([{ stockKeyId: stock.keyId, quantity: qty('10.5', WHOLE_UNIT) }], {
          sourceDocument: dispatch(),
        }),
      ),
  },
  {
    name: 'positive adjustment',
    field: 'lines.0.quantity',
    run: (stock) =>
      runCommand(
        adjustCommand({ branchId: branchId(), ports }),
        lineBody([{ stockKeyId: stock.keyId, quantity: qty('10.5', WHOLE_UNIT) }], {
          reasonCode: 'count_variance',
        }),
      ),
  },
  {
    name: 'negative adjustment',
    field: 'lines.0.quantity',
    run: (stock) =>
      runCommand(
        adjustCommand({ branchId: branchId(), ports }),
        lineBody([{ stockKeyId: stock.keyId, quantity: qty('-10.5', WHOLE_UNIT) }], {
          reasonCode: 'count_variance',
        }),
      ),
  },
  {
    name: 'status change',
    field: 'lines.0.quantity',
    run: (stock) =>
      runCommand(
        changeStatusCommand({ branchId: branchId(), ports }),
        lineBody(
          [
            {
              stockKeyId: stock.keyId,
              quantity: qty('10.5', WHOLE_UNIT),
              toStatus: 'damaged',
              toStatusReason: null,
            },
          ],
          { reasonCode: 'write_off', dispositionId: null },
        ),
      ),
  },
  {
    name: 'production report consumed line',
    field: 'consumed.0.quantity',
    run: (stock) =>
      runCommand(productionReportCommand({ branchId: branchId(), ports }), {
        commandId: uuidv7(),
        businessDate: BUSINESS_DATE,
        sourceDocument: { type: 'cut_order', id: null, code: 'CO-968' },
        consumed: [{ stockKeyId: stock.keyId, quantity: qty('10.5', WHOLE_UNIT) }],
        produced: [],
      }),
  },
  {
    name: 'production report produced line',
    field: 'produced.0.quantity',
    run: (stock) =>
      runCommand(productionReportCommand({ branchId: branchId(), ports }), {
        commandId: uuidv7(),
        businessDate: BUSINESS_DATE,
        sourceDocument: { type: 'cut_order', id: null, code: 'CO-968' },
        consumed: [],
        produced: [
          {
            itemId: stock.itemId,
            variantId: null,
            quantity: qty('10.5', WHOLE_UNIT),
            toLocationId: stock.storage,
            status: 'available',
          },
        ],
      }),
  },
];

describe('#968 entered quantity decimals', () => {
  it.each(entryCommands)(
    '#968 TC1 refuses 10.5 of a unit with 0 decimals on $name, at the line quantity',
    async ({ field, run }) => {
      const stock = await wholeStock();
      const movementsBefore = await countRows(movement);

      await expect(run(stock)).rejects.toMatchObject(tooPrecise(field));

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

    expect(many - few).toBe((MANY_LINES - FEW_LINES) * TRANSFER_WRITES_PER_LINE);
  });
});
