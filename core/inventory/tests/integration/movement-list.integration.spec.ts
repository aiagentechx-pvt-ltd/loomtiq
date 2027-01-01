import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { stampInsert } from '@loomtiq/write';
import { WriteError, WriteErrorCode } from '@loomtiq/write';
import { movementPageSchema, type MovementPage } from '@loomtiq/contracts';
import { readMovements, receiveStockCommand } from '../../index';
import { encodeMovementCursor } from '../../domain/page-cursor';
import { movement, movementLine } from '../../infra/schema';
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
import { readIndexDefinition } from './stock-count-index.sql-escape';
import { countingReaderOf, stockReaderOf } from './stock-read-fixture';
import { writeStamp } from './stock-seed';

const database = useTestDatabase();
useFixtureDatabase(database);

const MOVEMENT_COUNT = 120;
const PAGE_SIZE = 50;
const LINE_COUNT_MAX = 120;

function readerOf(user = clerk()) {
  return stockReaderOf(database, user);
}

async function receiveLines(
  lines: { itemId: string; toLocationId: string }[],
  onBranch: 0 | 1 = 0,
) {
  const received = await runCommand(receiveStockCommand({ branchId: branchId(onBranch), ports }), {
    commandId: uuidv7(),
    businessDate: '2026-12-02',
    sourceDocument: { type: 'goods_receipt', id: uuidv7(), code: 'GR-A1' },
    lines: lines.map((line) => ({
      itemId: line.itemId,
      variantId: null,
      quantity: qty('2', 'NAR'),
      toLocationId: line.toLocationId,
    })),
  });
  return received.data.movementId;
}

/** One receipt per call, each with one line, so each posts its own movement. */
async function receiveMovements(count: number) {
  const itemId = await seedItem({ unit: 'NAR' });
  const toLocationId = await seedLocation('storage');
  const movementIds: string[] = [];
  for (let index = 0; index < count; index += 1) {
    movementIds.push(await receiveLines([{ itemId, toLocationId }]));
  }
  return movementIds;
}

async function readAllPages(reader = readerOf()) {
  const pages: MovementPage[] = [];
  let pageToken: string | undefined;
  do {
    const page = await readMovements(reader, {
      pageSize: PAGE_SIZE,
      ...(pageToken === undefined ? {} : { pageToken }),
    });
    pages.push(page);
    pageToken = page.nextPageToken ?? undefined;
  } while (pageToken !== undefined);
  return pages;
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

describe('movement list', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('INV-MV03 TC1 movements come newest first in pages', async () => {
    const posted = await receiveMovements(MOVEMENT_COUNT);
    const pages = await readAllPages();
    expect(pages.map((page) => page.rows.length)).toEqual([50, 50, 20]);
    expect(pages.map((page) => page.nextPageToken === null)).toEqual([false, false, true]);
    const rows = pages.flatMap((page) => page.rows);
    expect(new Set(rows.map((row) => row.movementId))).toEqual(new Set(posted));
    expect(rows).toHaveLength(MOVEMENT_COUNT);
    for (let index = 1; index < rows.length; index += 1) {
      const newer = rows[index - 1];
      const older = rows[index];
      if (newer === undefined || older === undefined) {
        throw new Error('expected two rows');
      }
      const newerAt = Date.parse(newer.postedAt);
      const olderAt = Date.parse(older.postedAt);
      expect(
        newerAt > olderAt || (newerAt === olderAt && newer.movementId > older.movementId),
      ).toBe(true);
    }
    expect(rows[0]).toMatchObject({
      movementType: 'receipt',
      businessDate: '2026-12-02',
      reasonCode: null,
      reversalOf: null,
      sourceDocument: { type: 'goods_receipt', code: 'GR-A1' },
      postedBy: { id: clerk().id },
    });
    expect(movementPageSchema.parse(pages[0])).toEqual(pages[0]);
  });

  it('INV-MV03 TC1 movements posted at one instant keep id order across a page boundary', async () => {
    const [newest] = await receiveMovements(1);
    const [keys] = await asUser(database, clerk(), (tx) =>
      tx
        .select({ from: movementLine.fromStockKeyId, to: movementLine.toStockKeyId })
        .from(movementLine),
    );
    if (newest === undefined || keys === undefined) {
      throw new Error('expected one posted movement with a line');
    }
    const sharedInstant = new Date('2020-01-01T00:00:00.000Z');
    const tied = [uuidv7(), uuidv7(), uuidv7()];
    await asUser(database, clerk(), async (tx) => {
      for (const id of tied) {
        const stamp = writeStamp(clerk());
        await tx.insert(movement).values({
          id,
          ...stampInsert(stamp),
          branchId: branchId(0),
          movementType: 'receipt',
          commandId: uuidv7(),
          businessDate: '2020-01-01',
          postedAt: sharedInstant,
          sourceDocumentType: null,
          sourceDocumentId: null,
          sourceDocumentCode: null,
          reasonCode: null,
          note: null,
          dispositionId: null,
          postedByName: 'Clerk',
          reversalOf: null,
        });
        await tx.insert(movementLine).values({
          id: uuidv7(),
          ...stampInsert(stamp),
          branchId: branchId(0),
          movementId: id,
          lineNumber: 1,
          fromStockKeyId: keys.from,
          toStockKeyId: keys.to,
          quantityValue: '1',
          quantityUnit: 'NAR',
          baseQuantity: '1',
          conversionTier: 'same',
          conversionFactor: '1',
        });
      }
    });
    const reader = readerOf();
    const first = await readMovements(reader, { pageSize: 2 });
    const second = await readMovements(reader, {
      pageSize: 2,
      pageToken: first.nextPageToken ?? undefined,
    });
    const byIdDescending = [...tied].sort().reverse();
    expect(first.rows.map((row) => row.movementId)).toEqual([newest, byIdDescending[0]]);
    expect(second.rows.map((row) => row.movementId)).toEqual(byIdDescending.slice(1));
    expect(second.nextPageToken).toBeNull();
  });

  it('INV-MV03 TC2 each movement shows its own line count', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const places = [];
    for (let index = 0; index < LINE_COUNT_MAX; index += 1) {
      places.push(await seedLocation('storage'));
    }
    const single = await receiveLines([{ itemId, toLocationId: places[0] ?? '' }]);
    const wide = await receiveLines(places.map((toLocationId) => ({ itemId, toLocationId })));
    const [page] = await readAllPages();
    const lineCounts = new Map(page?.rows.map((row) => [row.movementId, row.lineCount]));
    expect(lineCounts).toEqual(
      new Map([
        [single, 1],
        [wide, LINE_COUNT_MAX],
      ]),
    );
  });

  it('INV-MV03 TC3 only movements in the caller scope are listed', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const placeOnFirst = await seedLocation('storage', 0);
    const placeOnSecond = await seedLocation('storage', 1);
    const onFirst = await receiveLines([{ itemId, toLocationId: placeOnFirst }], 0);
    const onSecond = await receiveLines([{ itemId, toLocationId: placeOnSecond }], 1);
    const idsFor = async (reader = readerOf()) =>
      (await readAllPages(reader)).flatMap((page) => page.rows.map((row) => row.movementId));
    expect(new Set(await idsFor())).toEqual(new Set([onFirst, onSecond]));
    expect(await idsFor(readerOf(tenantBranchUser(homeTenant(database), 0)))).toEqual([onFirst]);
    expect(await idsFor(readerOf(tenantBranchUser(homeTenant(database), 1)))).toEqual([onSecond]);
    const otherTenant = database.fixture.tenants[1];
    if (!otherTenant) {
      throw new Error('the fixture needs a second tenant');
    }
    expect(await idsFor(readerOf(otherTenant.users.corporate))).toEqual([]);
  });

  it('INV-MV03 TC4 a bad page token is WRITE-001 naming pageToken', async () => {
    await receiveMovements(1);
    const encode = (text: string) => Buffer.from(text).toString('base64url');
    const goodId = uuidv7();
    const badTokens = [
      '@@@',
      encode('not json'),
      encode('[]'),
      encode('{}'),
      encode(JSON.stringify({ postedAt: 'nope', movementId: goodId })),
      encode(JSON.stringify({ postedAt: '2026-12-02T10:00:00.000Z', movementId: 'nope' })),
      encode(JSON.stringify({ postedAt: '2026-12-02T10:00:00.000Z', movementId: 'a'.repeat(36) })),
      encode(JSON.stringify({ postedAt: '2026-13-45T10:00:00.000Z', movementId: goodId })),
      encode(JSON.stringify({ postedAt: '+275760-09-13T00:00:00.000Z', movementId: goodId })),
      encode(JSON.stringify({ postedAt: '2026-12-02T10:00:00Z', movementId: goodId })),
      encode(JSON.stringify({ postedAt: '0000-01-01T00:00:00.000Z', movementId: goodId })),
    ];
    for (const pageToken of badTokens) {
      const error = await refusedPageToken(() =>
        readMovements(readerOf(), { pageSize: PAGE_SIZE, pageToken }),
      );
      expect(error.code).toBe(WriteErrorCode.invalid);
      expect(error.fields?.map((field) => field.field)).toEqual(['pageToken']);
    }
  });

  it('INV-MV03 TC5 a 10-row page and a 50-row page cost the same statements', async () => {
    await receiveMovements(PAGE_SIZE + 5);
    const counting = countingReaderOf(database, clerk());
    try {
      const statementsOf = async (query: { pageSize: number; pageToken?: string }) => {
        const before = counting.statements();
        await readMovements(counting.reader, query);
        return counting.statements() - before;
      };
      await statementsOf({ pageSize: PAGE_SIZE });
      const beyondTheOldest = encodeMovementCursor({
        postedAt: '2000-01-01T00:00:00.000Z',
        movementId: uuidv7(),
      });
      const empty = await statementsOf({ pageSize: PAGE_SIZE, pageToken: beyondTheOldest });
      const small = await statementsOf({ pageSize: 10 });
      const large = await statementsOf({ pageSize: PAGE_SIZE });
      expect(large).toBe(small);
      // An empty page costs the scope overhead and the page. A full page adds one grouped line count.
      expect(small - empty).toBe(1);
    } finally {
      await counting.end();
    }
  });

  it('#700 TC1 an index holds the movements of a tenant in the order the list pages them', async () => {
    const definition = await readIndexDefinition(
      database.adminUrl,
      'movement_tenant_posted_at_idx',
    );

    expect(definition).toBe(
      'CREATE INDEX movement_tenant_posted_at_idx ON inventory.movement USING btree ' +
        '(tenant_id, posted_at, id, branch_id)',
    );
  });

  it('#1830 TC10 names who posted from the directory, asked once with the ids', async () => {
    await receiveMovements(2);
    const asked: (readonly string[])[] = [];
    const personNames = (_tx: unknown, userIds: readonly string[]) => {
      asked.push(userIds);
      return Promise.resolve(new Map([[clerk().id, 'Sample Clerk']]));
    };

    const page = await readMovements({ ...readerOf(), personNames }, {});

    expect(page.rows.map((row) => row.postedBy.name)).toEqual(['Sample Clerk', 'Sample Clerk']);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain(clerk().id);
  });
});
