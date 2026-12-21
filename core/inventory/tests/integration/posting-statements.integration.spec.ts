import { eq } from 'drizzle-orm';
import { inventoryCommandErrors, itemMasterMessages } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, countingDatabase, useTestDatabase, type CountingDatabase } from '@loomtiq/testing';
import { executeCommand, type CommandDefinition } from '@loomtiq/write';
import {
  adjustCommand,
  changeStatusCommand,
  issueToProductionCommand,
  productionReportCommand,
  receiveStockCommand,
  reverseMovementCommand,
  scrapCommand,
  transferCommand,
} from '../../index';
import { KEY_NOT_FOUND, LOCATION_INACTIVE } from '../../application/posting-lookups';
import { location, movementLine } from '../../infra/schema';
import { unitItem, unitPorts } from './handling-unit-fixtures';
import {
  branchId,
  callerOf,
  clerk,
  ports,
  qty,
  receiveStockAt,
  runCommand,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';

const database = useTestDatabase();
useFixtureDatabase(database);

const FEW_LINES = 1;
const MANY_RECEIPT_LINES = 50;
const MANY_MOVE_LINES = 20;
const MANY_PRODUCED_LINES = 40;
const UNIT = 'NAR';

/**
 * Statements each extra line costs that are not lookups. New stock keys are one insert and one
 * select for any count (PERF-T07), and so are the balances of a posting that only adds stock. A
 * posting that takes stock changes one balance per key and line; the ledger lines are one insert
 * for any count.
 */
const writesPerLine = {
  receipt: 0,
  transfer: 2,
  statusChange: 2,
  scrap: 1,
  production: 1 + 1,
  /** A produced line adds one balance statement; its unit adds none. */
  producedIntoUnits: 1,
  reversal: 2,
} as const;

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

async function statementsOf<Input, Result>(
  command: CommandDefinition<Input, Result>,
  body: unknown,
): Promise<number> {
  const caller = { ...(await callerOf(clerk())), db: counting.db };
  counting.reset();
  await executeCommand(caller, command, body);
  return counting.statements();
}

async function seedItems(count: number, unit = UNIT): Promise<string[]> {
  const itemIds: string[] = [];
  for (let made = 0; made < count; made += 1) {
    itemIds.push(await seedItem({ unit }));
  }
  return itemIds;
}

function receiptBody(lines: unknown[]) {
  return {
    commandId: uuidv7(),
    businessDate: '2026-12-02',
    sourceDocument: null,
    lines,
  };
}

function receiptLine(itemId: string, toLocationId: string) {
  return { itemId, variantId: null, quantity: qty('10', UNIT), toLocationId };
}

/** One item per line, received in one receipt onto a rack; returns the stock keys in line order. */
async function stockOnRack(count: number): Promise<{ rackId: string; keyIds: string[] }> {
  const rackId = await seedLocation('storage');
  const itemIds = await seedItems(count);
  const { data: received } = await runCommand(
    receiveStockCommand({ branchId: branchId(), ports }),
    receiptBody(itemIds.map((itemId) => receiptLine(itemId, rackId))),
  );
  return { rackId, keyIds: received.lines.map((line) => line.toStockKeyId) };
}

function transferBody(keyIds: readonly string[], toLocationId: string) {
  return {
    commandId: uuidv7(),
    businessDate: '2026-12-03',
    lines: keyIds.map((stockKeyId) => ({ stockKeyId, quantity: qty('1', UNIT), toLocationId })),
  };
}

function damageBody(keyIds: readonly string[]) {
  return {
    commandId: uuidv7(),
    businessDate: '2026-12-03',
    reasonCode: 'write_off',
    dispositionId: null,
    lines: keyIds.map((stockKeyId) => ({
      stockKeyId,
      quantity: qty('1', UNIT),
      toStatus: 'damaged',
      toStatusReason: null,
    })),
  };
}

/** Moves every key to a damaged key in one status change and returns those keys in line order. */
async function damagedKeysOf(keyIds: readonly string[]): Promise<string[]> {
  const { data: changed } = await runCommand(
    changeStatusCommand({ branchId: branchId(), ports }),
    damageBody(keyIds),
  );
  const rows = await asUser(database, clerk(), (tx) =>
    tx.select().from(movementLine).where(eq(movementLine.movementId, changed.movementId)),
  );
  return rows
    .sort((left, right) => left.lineNumber - right.lineNumber)
    .map((row) => row.toStockKeyId);
}

const scenarios = [
  {
    name: 'transfer',
    writes: writesPerLine.transfer,
    statements: async (lineCount: number) => {
      const { keyIds } = await stockOnRack(lineCount);
      const target = await seedLocation('storage');
      return statementsOf(
        transferCommand({ branchId: branchId(), ports }),
        transferBody(keyIds, target),
      );
    },
  },
  {
    name: 'status change',
    writes: writesPerLine.statusChange,
    statements: async (lineCount: number) => {
      const { keyIds } = await stockOnRack(lineCount);
      return statementsOf(changeStatusCommand({ branchId: branchId(), ports }), damageBody(keyIds));
    },
  },
  {
    name: 'scrap',
    writes: writesPerLine.scrap,
    statements: async (lineCount: number) => {
      const { keyIds } = await stockOnRack(lineCount);
      const damagedKeyIds = await damagedKeysOf(keyIds);
      return statementsOf(scrapCommand({ branchId: branchId(), ports }), {
        commandId: uuidv7(),
        businessDate: '2026-12-04',
        reasonCode: 'write_off',
        lines: damagedKeyIds.map((stockKeyId) => ({ stockKeyId, quantity: qty('1', UNIT) })),
      });
    },
  },
  {
    name: 'production report',
    writes: writesPerLine.production,
    statements: async (lineCount: number) => {
      const { keyIds } = await stockOnRack(lineCount);
      const floorId = await seedLocation('production');
      const issued = await runCommand(
        issueToProductionCommand({ branchId: branchId(), ports }),
        transferBody(keyIds, floorId),
      );
      const producedItemIds = await seedItems(lineCount);
      const outputId = await seedLocation('production');
      return statementsOf(productionReportCommand({ branchId: branchId(), ports }), {
        commandId: uuidv7(),
        businessDate: '2026-12-04',
        sourceDocument: { type: 'cut_order', id: null, code: 'CO-1' },
        consumed: issued.data.lines.map((line) => ({
          stockKeyId: line.toStockKeyId,
          quantity: qty('1', UNIT),
        })),
        produced: producedItemIds.map((itemId) => ({
          itemId,
          variantId: null,
          toLocationId: outputId,
          quantity: qty('1', UNIT),
          status: 'available',
        })),
      });
    },
  },
  {
    name: 'reversal',
    writes: writesPerLine.reversal,
    statements: async (lineCount: number) => {
      const { keyIds } = await stockOnRack(lineCount);
      const target = await seedLocation('storage');
      const moved = await runCommand(
        transferCommand({ branchId: branchId(), ports }),
        transferBody(keyIds, target),
      );
      return statementsOf(reverseMovementCommand({ branchId: branchId(), ports }), {
        commandId: uuidv7(),
        businessDate: '2026-12-04',
        reasonCode: 'correction',
        movementId: moved.data.movementId,
      });
    },
  },
];

describe('posting statements', () => {
  it('PERF-T06 TC1 a receipt reads its lookups once whatever its line count', async () => {
    const rackId = await seedLocation('storage');
    const [warmUpItemId = '', ...itemIds] = await seedItems(1 + FEW_LINES + MANY_RECEIPT_LINES);
    await receiveStockAt(warmUpItemId, rackId, qty('1', UNIT));
    const receive = (items: readonly string[]) =>
      statementsOf(
        receiveStockCommand({ branchId: branchId(), ports }),
        receiptBody(items.map((itemId) => receiptLine(itemId, rackId))),
      );

    const one = await receive(itemIds.slice(0, FEW_LINES));
    const many = await receive(itemIds.slice(FEW_LINES));

    const extraLines = MANY_RECEIPT_LINES - FEW_LINES;
    expect(many - one, `totals ${one} and ${many}`).toBe(extraLines * writesPerLine.receipt);
  });

  for (const scenario of scenarios) {
    it(`PERF-T06 TC2 a ${scenario.name} reads its lookups once whatever its line count`, async () => {
      const one = await scenario.statements(FEW_LINES);
      const many = await scenario.statements(MANY_MOVE_LINES);

      const extraLines = MANY_MOVE_LINES - FEW_LINES;
      expect(many - one, `totals ${one} and ${many}`).toBe(extraLines * scenario.writes);
    });
  }
});

describe('production output into handling units statements', () => {
  /** Each produced line names its own box, all nested in one pallet. */
  async function producedStatements(lineCount: number): Promise<number> {
    const outputId = await seedLocation('storage');
    const palletCode = `P-${uuidv7().slice(-8)}`;
    const produced = [];
    for (let made = 0; made < lineCount; made += 1) {
      produced.push({
        itemId: await unitItem(),
        variantId: null,
        quantity: qty('1', UNIT),
        toLocationId: outputId,
        status: 'available',
        handlingUnit: {
          code: `B-${uuidv7().slice(-8)}`,
          typeKey: 'type_box',
          parent: { code: palletCode, typeKey: 'type_pallet' },
          attributes: [],
        },
      });
    }
    return statementsOf(productionReportCommand({ branchId: branchId(), ports: unitPorts }), {
      commandId: uuidv7(),
      businessDate: '2026-12-04',
      sourceDocument: { type: 'job', id: null, code: 'JOB-0001' },
      consumed: [],
      produced,
    });
  }

  it('FGD-T18 TC6 a production report into handling units costs the same statements before balances for any line count', async () => {
    await producedStatements(FEW_LINES); // makes the production output place once
    const one = await producedStatements(FEW_LINES);
    const many = await producedStatements(MANY_PRODUCED_LINES);

    const extraLines = MANY_PRODUCED_LINES - FEW_LINES;
    expect(many - one, `totals ${one} and ${many}`).toBe(
      extraLines * writesPerLine.producedIntoUnits,
    );
  });
});

function adjustmentBody(keyIds: readonly string[], signs: (index: number) => '1' | '-1') {
  return {
    commandId: uuidv7(),
    businessDate: '2026-12-04',
    reasonCode: 'count_variance',
    lines: keyIds.map((stockKeyId, index) => ({
      stockKeyId,
      quantity: qty(signs(index), UNIT),
    })),
  };
}

describe('inbound posting statements', () => {
  async function adjustmentStatements(lineCount: number, signs: (index: number) => '1' | '-1') {
    const { keyIds } = await stockOnRack(lineCount);
    return statementsOf(
      adjustCommand({ branchId: branchId(), ports }),
      adjustmentBody(keyIds, signs),
    );
  }

  it('PERF-T07 TC5 an adjustment that only adds stock costs the same statements for any line count', async () => {
    const one = await adjustmentStatements(FEW_LINES, () => '1');
    const many = await adjustmentStatements(MANY_MOVE_LINES, () => '1');

    expect(many - one, `totals ${one} and ${many}`).toBe(0);
  });

  it('PERF-T07 TC5 an adjustment that takes and adds stock keeps one balance statement per line', async () => {
    const alternating = (index: number) => (index % 2 === 0 ? '1' : '-1');
    const two = await adjustmentStatements(2, alternating);
    const many = await adjustmentStatements(MANY_MOVE_LINES, alternating);

    expect(many - two, `totals ${two} and ${many}`).toBe((MANY_MOVE_LINES - 2) * 1);
  });
});

describe('posting refusals', () => {
  async function inactiveRack(): Promise<string> {
    const rackId = await seedLocation('storage');
    await asUser(database, clerk(), (tx) =>
      tx.update(location).set({ active: false }).where(eq(location.id, rackId)),
    );
    return rackId;
  }

  const cases = [
    {
      name: 'the first unknown item before a later inactive place',
      arrange: async () => {
        const rackId = await seedLocation('storage');
        const closedId = await inactiveRack();
        const known = await seedItems(4);
        const unknownId = uuidv7();
        const itemIds = [...known.slice(0, 2), unknownId, ...known.slice(2)];
        const lines = itemIds.map((itemId, index) =>
          receiptLine(itemId, index === 4 ? closedId : rackId),
        );
        return {
          attempt: () =>
            runCommand(receiveStockCommand({ branchId: branchId(), ports }), receiptBody(lines)),
          field: 'lines.2.itemId',
          message: `${itemMasterMessages.itemNotFound} (${unknownId})`,
        };
      },
    },
    {
      name: 'an inactive place',
      arrange: async () => {
        const closedId = await inactiveRack();
        const [itemId = ''] = await seedItems(1);
        return {
          attempt: () =>
            runCommand(
              receiveStockCommand({ branchId: branchId(), ports }),
              receiptBody([receiptLine(itemId, closedId)]),
            ),
          field: 'toLocationId',
          message: `${LOCATION_INACTIVE} (${closedId})`,
        };
      },
    },
    {
      name: 'an unknown stock key',
      arrange: async () => {
        const target = await seedLocation('storage');
        const unknownKeyId = uuidv7();
        return {
          attempt: () =>
            runCommand(
              transferCommand({ branchId: branchId(), ports }),
              transferBody([unknownKeyId], target),
            ),
          field: 'lines.0.stockKeyId',
          message: `${KEY_NOT_FOUND} (${unknownKeyId})`,
        };
      },
    },
    {
      name: 'a stock key of another branch',
      arrange: async () => {
        const [itemId = ''] = await seedItems(1);
        const elsewhere = await seedLocation('storage', 1);
        const received = await receiveStockAt(itemId, elsewhere, {
          ...qty('5', UNIT),
          onBranch: 1,
        });
        const foreignKeyId = received.data.lines[0]?.toStockKeyId ?? '';
        const target = await seedLocation('storage');
        return {
          attempt: () =>
            runCommand(
              transferCommand({ branchId: branchId(), ports }),
              transferBody([foreignKeyId], target),
            ),
          field: 'lines.0.stockKeyId',
          message: `${KEY_NOT_FOUND} (${foreignKeyId})`,
        };
      },
    },
    {
      name: 'a unit with no conversion',
      arrange: async () => {
        const rackId = await seedLocation('storage');
        const [itemId = ''] = await seedItems(1, 'KGM');
        return {
          attempt: () =>
            runCommand(
              receiveStockCommand({ branchId: branchId(), ports }),
              receiptBody([receiptLine(itemId, rackId)]),
            ),
          field: 'lines.0.quantity',
          message: `${inventoryCommandErrors.unitNotConvertible.message} (${UNIT})`,
        };
      },
    },
  ];

  for (const refusal of cases) {
    it(`PERF-T06 TC3 refuses ${refusal.name} with the same field, message and value`, async () => {
      const { attempt, field, message } = await refusal.arrange();

      await expect(attempt()).rejects.toMatchObject({ fields: [{ field, message }] });
    });
  }
});
