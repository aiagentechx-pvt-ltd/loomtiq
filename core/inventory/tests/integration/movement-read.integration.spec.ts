import { uuidv7 } from '@loomtiq/db';
import { eq } from 'drizzle-orm';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { WriteError, WriteErrorCode } from '@loomtiq/write';
import { movementViewSchema } from '@loomtiq/contracts';
import {
  readMovement,
  receiveStockCommand,
  reverseMovementCommand,
  transferCommand,
} from '../../index';
import { itemVariantCopy } from '../../infra/schema';
import { homeTenant, tenantBranchUser } from './branch-fixture';
import {
  branchId,
  clerk,
  ports,
  qty,
  runCommand,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import { countingReaderOf, stockReadPorts, stockReaderOf } from './stock-read-fixture';

const readPorts = stockReadPorts();
const database = useTestDatabase();
useFixtureDatabase(database);

const ITEM_COUNT = 12;
const PLACE_COUNT = 10;

function readerOf(user = clerk()) {
  return stockReaderOf(database, user);
}

async function receive(
  lines: {
    itemId: string;
    toLocationId: string;
    value: string;
    unit?: string;
    variantId?: string;
  }[],
  options: { onBranch?: 0 | 1; note?: string } = {},
) {
  const sourceDocument = { type: 'goods_receipt', id: uuidv7(), code: 'GR-A1' };
  const received = await runCommand(
    receiveStockCommand({ branchId: branchId(options.onBranch ?? 0), ports }),
    {
      commandId: uuidv7(),
      businessDate: '2026-12-02',
      sourceDocument,
      ...(options.note === undefined ? {} : { note: options.note }),
      lines: lines.map((line) => ({
        itemId: line.itemId,
        variantId: line.variantId ?? null,
        quantity: qty(line.value, line.unit ?? 'NAR'),
        toLocationId: line.toLocationId,
      })),
    },
  );
  return {
    movementId: received.data.movementId,
    sourceDocument,
    stockKeyId: received.data.lines[0]?.toStockKeyId ?? '',
  };
}

/** A receipt of ITEM_COUNT items into PLACE_COUNT places: 120 lines, each on its own stock key. */
async function receiveOneHundredTwenty() {
  const itemIds: string[] = [];
  for (let index = 0; index < ITEM_COUNT; index += 1) {
    itemIds.push(await seedItem({ unit: 'NAR' }));
  }
  const placeIds: string[] = [];
  for (let index = 0; index < PLACE_COUNT; index += 1) {
    placeIds.push(await seedLocation('storage'));
  }
  const lines = itemIds.flatMap((itemId) =>
    placeIds.map((toLocationId) => ({ itemId, toLocationId, value: '2' })),
  );
  return receive(lines);
}

async function refusedPageToken(run: () => Promise<unknown>) {
  try {
    await run();
  } catch (error) {
    if (!(error instanceof WriteError)) {
      throw error;
    }
    return error;
  }
  throw new Error('expected WRITE-001');
}

describe('movement read', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('INV-MV02 TC1 a movement is read with its lines', async () => {
    const itemIds = [
      await seedItem({ unit: 'KGM' }),
      await seedItem({ unit: 'MTR' }),
      await seedItem({ unit: 'KGM' }),
    ];
    const place = await seedLocation('storage');
    const [variantRow] = await asUser(database, clerk(), (tx) =>
      tx
        .select()
        .from(itemVariantCopy)
        .where(eq(itemVariantCopy.itemId, itemIds[0] ?? '')),
    );
    if (variantRow === undefined) {
      throw new Error('expected a variant of the first item');
    }
    const { movementId, sourceDocument } = await receive(
      itemIds.map((itemId, index) => ({
        itemId,
        toLocationId: place,
        value: `${index + 1}.5`,
        unit: index === 1 ? 'MTR' : 'KGM',
        ...(index === 0 ? { variantId: variantRow.id } : {}),
      })),
      { note: 'dock 2' },
    );
    const view = await readMovement(readerOf(), readPorts, { movementId, query: { pageSize: 50 } });
    if (view === null) {
      throw new Error('expected the movement');
    }
    expect(movementViewSchema.parse(view)).toEqual(view);
    expect(view).toMatchObject({
      movementId,
      movementType: 'receipt',
      businessDate: '2026-12-02',
      reasonCode: null,
      note: 'dock 2',
      sourceDocument,
      reversalOf: null,
      lineCount: 3,
      postedBy: { id: clerk().id },
      nextPageToken: null,
    });
    expect(view.postedBy.name).not.toBe('');
    expect(Number.isNaN(Date.parse(view.postedAt))).toBe(false);
    expect(view.lines.map((line) => line.lineNumber)).toEqual([1, 2, 3]);
    expect(view.lines.map((line) => line.item.id)).toEqual(itemIds);
    expect(view.lines.map((line) => line.baseQuantity)).toEqual([
      { value: '1.5', unit: 'KGM' },
      { value: '2.5', unit: 'MTR' },
      { value: '3.5', unit: 'KGM' },
    ]);
    expect(view.lines[0]).toMatchObject({
      variant: { id: variantRow.id, code: variantRow.code, label: variantRow.label },
      quantity: { value: '1.5', unit: 'KGM' },
      from: { status: 'available' },
      to: { locationId: place, status: 'available' },
    });
    expect(view.lines[1]?.variant).toBeNull();
    expect(view.lines[0]?.from.code).not.toBe(view.lines[0]?.to.code);
  });

  it('#1830 TC11 the movement read shows the directory name of who posted it', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const place = await seedLocation('storage');
    const { movementId } = await receive([{ itemId, toLocationId: place, value: '1' }]);
    const asked: string[] = [];
    const personNames = (_tx: unknown, userIds: readonly string[]) => {
      asked.push(...userIds);
      return Promise.resolve(new Map([[clerk().id, 'Sample Clerk']]));
    };

    const view = await readMovement({ ...readerOf(), personNames }, readPorts, {
      movementId,
      query: { pageSize: 50 },
    });

    expect(asked).toEqual([clerk().id]);
    expect(view?.postedBy.name).toBe('Sample Clerk');
  });

  it('INV-MV02 TC2 pages of 50, 50 and 20 come by token with no overlap', async () => {
    const { movementId } = await receiveOneHundredTwenty();
    const first = await readMovement(readerOf(), readPorts, {
      movementId,
      query: { pageSize: 50 },
    });
    const second = await readMovement(readerOf(), readPorts, {
      movementId,
      query: {
        pageSize: 50,
        pageToken: first?.nextPageToken ?? undefined,
      },
    });
    const third = await readMovement(readerOf(), readPorts, {
      movementId,
      query: {
        pageSize: 50,
        pageToken: second?.nextPageToken ?? undefined,
      },
    });
    if (first === null || second === null || third === null) {
      throw new Error('expected three pages');
    }
    expect([first.lines.length, second.lines.length, third.lines.length]).toEqual([50, 50, 20]);
    expect(first.nextPageToken).not.toBeNull();
    expect(second.nextPageToken).not.toBeNull();
    expect(third.nextPageToken).toBeNull();
    const numbers = [first, second, third].flatMap((page) =>
      page.lines.map((line) => line.lineNumber),
    );
    expect(numbers).toEqual(Array.from({ length: 120 }, (_, index) => index + 1));
    const { lines: _firstLines, nextPageToken: _firstToken, ...firstHeader } = first;
    for (const page of [second, third]) {
      const { lines: _lines, nextPageToken: _token, ...header } = page;
      expect(header).toEqual(firstHeader);
    }
    expect(firstHeader.lineCount).toBe(120);
  });

  it('INV-MV02 TC3 a reversal names the original movement', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const rackA = await seedLocation('storage');
    const rackB = await seedLocation('storage');
    const received = await receive([{ itemId, toLocationId: rackA, value: '5' }]);
    const { data: transferred } = await runCommand(
      transferCommand({ branchId: branchId(), ports }),
      {
        commandId: uuidv7(),
        businessDate: '2026-12-02',
        lines: [
          { stockKeyId: received.stockKeyId, quantity: qty('3', 'NAR'), toLocationId: rackB },
        ],
      },
    );
    const { data: reversed } = await runCommand(
      reverseMovementCommand({ branchId: branchId(), ports }),
      {
        commandId: uuidv7(),
        businessDate: '2026-12-04',
        reasonCode: 'correction',
        movementId: transferred.movementId,
      },
    );
    const reversal = await readMovement(readerOf(), readPorts, {
      movementId: reversed.movementId,
      query: {
        pageSize: 50,
      },
    });
    const original = await readMovement(readerOf(), readPorts, {
      movementId: transferred.movementId,
      query: {
        pageSize: 50,
      },
    });
    expect(reversal).toMatchObject({
      reversalOf: transferred.movementId,
      reasonCode: 'correction',
    });
    expect(original?.reversalOf).toBeNull();
  });

  it('INV-MV02 TC4 an unknown id, another tenant and a non-UUID id read as null', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const place = await seedLocation('storage');
    const { movementId } = await receive([{ itemId, toLocationId: place, value: '1' }]);
    const otherTenant = database.fixture.tenants[1];
    if (!otherTenant) {
      throw new Error('the fixture needs a second tenant');
    }
    expect(
      await readMovement(readerOf(), readPorts, { movementId: uuidv7(), query: { pageSize: 50 } }),
    ).toBeNull();
    expect(
      await readMovement(readerOf(otherTenant.users.corporate), readPorts, {
        movementId,
        query: {
          pageSize: 50,
        },
      }),
    ).toBeNull();
    expect(
      await readMovement(readerOf(), readPorts, {
        movementId: 'not-a-uuid',
        query: { pageSize: 0, pageToken: '@@@' },
      }),
    ).toBeNull();
    expect(
      await readMovement(readerOf(), readPorts, {
        movementId: 'not-a-uuid',
        query: { pageSize: 50 },
      }),
    ).toBeNull();
  });

  it('INV-MV02 TC5 a movement of a branch outside the caller scope reads as null', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const place = await seedLocation('storage', 1);
    const { movementId } = await receive([{ itemId, toLocationId: place, value: '1' }], {
      onBranch: 1,
    });
    const branchUser = tenantBranchUser(homeTenant(database), 0);
    expect(
      await readMovement(readerOf(branchUser), readPorts, { movementId, query: { pageSize: 50 } }),
    ).toBeNull();
    expect(
      await readMovement(readerOf(), readPorts, { movementId, query: { pageSize: 50 } }),
    ).not.toBeNull();
  });

  it('INV-MV02 TC6 a 5-line page and a 50-line page cost the same statements', async () => {
    const { movementId } = await receiveOneHundredTwenty();
    const counting = countingReaderOf(database, clerk());
    try {
      const statementsOf = async (id: string, pageSize: number) => {
        const before = counting.statements();
        await readMovement(counting.reader, readPorts, { movementId: id, query: { pageSize } });
        return counting.statements() - before;
      };
      await statementsOf(uuidv7(), 50);
      const missing = await statementsOf(uuidv7(), 50);
      const small = await statementsOf(movementId, 5);
      const large = await statementsOf(movementId, 50);
      expect(large).toBe(small);
      // A missing movement costs the scope overhead and the header. A found one adds the
      // line count, the line page, and one id-list statement each for keys, places and
      // items (no variant statement: the lines name no variant). Production adds one
      // unit-code statement, so 6 there; this test's in-memory unit-code port sends none.
      expect(small - missing).toBe(5);
    } finally {
      await counting.end();
    }
  });

  it('INV-MV02 TC8 a bad page token is WRITE-001 naming pageToken', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const place = await seedLocation('storage');
    const { movementId } = await receive([{ itemId, toLocationId: place, value: '1' }]);
    for (const pageToken of ['@@@', Buffer.from('0').toString('base64url')]) {
      const error = await refusedPageToken(() =>
        readMovement(readerOf(), readPorts, { movementId, query: { pageSize: 50, pageToken } }),
      );
      expect(error.code).toBe(WriteErrorCode.invalid);
      expect(error.fields?.map((field) => field.field)).toEqual(['pageToken']);
    }
  });
});
