import { eq } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  asUser,
  defineAppendOnlyTenantIsolation,
  expectHidden,
  expectPostgres,
  type SeededTenant,
} from '@loomtiq/testing';
import {
  stockCheck,
  stockCheckLine,
  stockSnapshot,
  stockSnapshotLine,
} from '../../infra/reconciliation-schema';
import {
  insertCheck,
  insertCheckLine,
  insertSnapshot,
  insertSnapshotLine,
  takenAt,
} from './reconciliation-fixture';
import { branchOf, database, home, insertConnection, savedAt, unlisted } from './setup-fixture';

const readSnapshot = async (tx: AppDatabase, id: string) =>
  (await tx.select().from(stockSnapshot).where(eq(stockSnapshot.id, id)))[0] ?? null;
const readSnapshotLine = async (tx: AppDatabase, id: string) =>
  (await tx.select().from(stockSnapshotLine).where(eq(stockSnapshotLine.id, id)))[0] ?? null;
const readCheck = async (tx: AppDatabase, id: string) =>
  (await tx.select().from(stockCheck).where(eq(stockCheck.id, id)))[0] ?? null;
const readCheckLine = async (tx: AppDatabase, id: string) =>
  (await tx.select().from(stockCheckLine).where(eq(stockCheckLine.id, id)))[0] ?? null;

type BranchRow = { readonly branchId?: string };

/** One row in each table, each under the one before it. */
async function insertAll(tx: AppDatabase, tenant: SeededTenant, row: BranchRow = {}) {
  const connectionId = await insertConnection(tx, tenant, row);
  const snapshotId = await insertSnapshot(tx, tenant, { ...row, connectionId });
  const checkId = await insertCheck(tx, tenant, { ...row, connectionId, snapshotId });
  return {
    connectionId,
    snapshotId,
    checkId,
    snapshotLineId: await insertSnapshotLine(tx, tenant, { ...row, snapshotId }),
    checkLineId: await insertCheckLine(tx, tenant, { ...row, checkId }),
  };
}

// #493 TC3: two-tenant isolation, and no update of an append-only table
defineAppendOnlyTenantIsolation({
  name: 'integration.stock_snapshot',
  schema: 'integration',
  table: 'stock_snapshot',
  ownership: 'branch',
  insertOwn: async (tx, tenant) => (await insertAll(tx, tenant)).snapshotId,
  readById: readSnapshot,
  attemptUpdateById: (tx, id) =>
    tx.update(stockSnapshot).set({ rowCount: 9 }).where(eq(stockSnapshot.id, id)),
  insertForeign: async (tx, _actor, victim) => {
    await insertSnapshot(tx, victim, { connectionId: uuidv7() });
  },
});

// #493 TC3
defineAppendOnlyTenantIsolation({
  name: 'integration.stock_snapshot_line',
  schema: 'integration',
  table: 'stock_snapshot_line',
  ownership: 'branch',
  insertOwn: async (tx, tenant) => (await insertAll(tx, tenant)).snapshotLineId,
  readById: readSnapshotLine,
  attemptUpdateById: (tx, id) =>
    tx.update(stockSnapshotLine).set({ quantityValue: '1' }).where(eq(stockSnapshotLine.id, id)),
  insertForeign: async (tx, _actor, victim) => {
    await insertSnapshotLine(tx, victim, { snapshotId: uuidv7() });
  },
});

// #493 TC3
defineAppendOnlyTenantIsolation({
  name: 'integration.stock_check',
  schema: 'integration',
  table: 'stock_check',
  ownership: 'branch',
  insertOwn: async (tx, tenant) => (await insertAll(tx, tenant)).checkId,
  readById: readCheck,
  attemptUpdateById: (tx, id) =>
    tx.update(stockCheck).set({ trigger: 'scheduled' }).where(eq(stockCheck.id, id)),
  insertForeign: async (tx, _actor, victim) => {
    await insertCheck(tx, victim, { connectionId: uuidv7(), snapshotId: uuidv7() });
  },
});

// #493 TC3
defineAppendOnlyTenantIsolation({
  name: 'integration.stock_check_line',
  schema: 'integration',
  table: 'stock_check_line',
  ownership: 'branch',
  insertOwn: async (tx, tenant) => (await insertAll(tx, tenant)).checkLineId,
  readById: readCheckLine,
  attemptUpdateById: (tx, id) =>
    tx.update(stockCheckLine).set({ hereValue: '1' }).where(eq(stockCheckLine.id, id)),
  insertForeign: async (tx, _actor, victim) => {
    await insertCheckLine(tx, victim, { checkId: uuidv7() });
  },
});

describe('integration reconciliation tables', () => {
  beforeEach(async () => {
    await database.reset();
  });

  const user = () => home().users.corporate;

  it('#493 TC1 reads a row of each table back as it was saved', async () => {
    const read = await asUser(database, user(), async (tx) => {
      const ids = await insertAll(tx, home());
      return {
        snapshot: await readSnapshot(tx, ids.snapshotId),
        snapshotLine: await readSnapshotLine(tx, ids.snapshotLineId),
        check: await readCheck(tx, ids.checkId),
        checkLine: await readCheckLine(tx, ids.checkLineId),
      };
    });

    expect(read.snapshot).toMatchObject({
      takenAt,
      fileName: 'stock.csv',
      rowCount: 1,
      importedAt: savedAt,
      importedById: user().id,
      importedByName: 'Clerk A',
    });
    expect(read.snapshotLine).toMatchObject({
      rowNumber: 2,
      itemCode: 'item_a',
      locationCode: 'LOC-A',
      quantityValue: '9.500000',
      quantityUnit: 'KGM',
    });
    expect(read.check).toMatchObject({
      checkedAt: savedAt,
      trigger: 'person',
      compared: 2,
      matched: 1,
      mismatched: 1,
      inFlight: 0,
      unitDiffers: 0,
      onlyHere: 0,
      onlyThere: 0,
    });
    expect(read.checkLine).toMatchObject({
      hereValue: '10.000000',
      hereUnit: 'KGM',
      thereValue: '9.500000',
      thereUnit: 'KGM',
      differenceValue: '0.500000',
      result: 'mismatched',
    });
  });

  it('#493 TC1 keeps a quantity below zero here', async () => {
    const line = await asUser(database, user(), async (tx) => {
      const { checkId } = await insertAll(tx, home());
      const lineId = await insertCheckLine(tx, home(), {
        checkId,
        itemCode: 'item_b',
        hereValue: '-2.5',
        differenceValue: '-12',
      });
      return readCheckLine(tx, lineId);
    });

    expect(line).toMatchObject({ hereValue: '-2.500000', differenceValue: '-12.000000' });
  });

  it.each(['only_here', 'in_flight'] as const)(
    '#493 TC1 keeps a line of the result `%s` with stock here only',
    async (result) => {
      const line = await asUser(database, user(), async (tx) => {
        const { checkId } = await insertAll(tx, home());
        const row = { checkId, itemCode: 'item_b', result };
        const noOtherSide = { thereValue: null, thereUnit: null, differenceValue: null };
        return readCheckLine(tx, await insertCheckLine(tx, home(), { ...row, ...noOtherSide }));
      });

      expect(line).toMatchObject({ hereValue: '10.000000', thereValue: null, result });
    },
  );

  it('#493 TC1 keeps a line with stock there only', async () => {
    const line = await asUser(database, user(), async (tx) => {
      const { checkId } = await insertAll(tx, home());
      const lineId = await insertCheckLine(tx, home(), {
        checkId,
        itemCode: 'item_b',
        hereValue: null,
        hereUnit: null,
        differenceValue: null,
        result: 'only_there',
      });
      return readCheckLine(tx, lineId);
    });

    expect(line).toMatchObject({ hereValue: null, thereValue: '9.500000' });
  });

  it('#493 TC1 keeps a line with two units and no difference', async () => {
    const line = await asUser(database, user(), async (tx) => {
      const { checkId } = await insertAll(tx, home());
      const row = { checkId, itemCode: 'item_b', result: 'unit_differs' as const };
      const twoUnits = { thereUnit: 'MTR', differenceValue: null };
      return readCheckLine(tx, await insertCheckLine(tx, home(), { ...row, ...twoUnits }));
    });

    expect(line).toMatchObject({ hereUnit: 'KGM', thereUnit: 'MTR', differenceValue: null });
  });

  type Ids = Awaited<ReturnType<typeof insertAll>>;
  const checkedFile = ({ connectionId, snapshotId }: Ids) => ({ connectionId, snapshotId });
  const refusals: {
    name: string;
    constraint: string;
    run: (tx: AppDatabase, ids: Ids) => Promise<unknown>;
  }[] = [
    {
      name: 'an item and location twice in one file, whatever the case',
      constraint: 'stock_snapshot_line_item_location_uidx',
      run: (tx, { snapshotId }) =>
        insertSnapshotLine(tx, home(), {
          snapshotId,
          rowNumber: 3,
          itemCode: 'ITEM_A',
          locationCode: 'loc-a',
        }),
    },
    {
      name: 'a negative quantity in a file',
      constraint: 'stock_snapshot_line_quantity_chk',
      run: (tx, { snapshotId }) =>
        insertSnapshotLine(tx, home(), { snapshotId, itemCode: 'item_b', quantityValue: '-1' }),
    },
    {
      name: 'row 0 of a file',
      constraint: 'stock_snapshot_line_row_number_chk',
      run: (tx, { snapshotId }) =>
        insertSnapshotLine(tx, home(), { snapshotId, itemCode: 'item_b', rowNumber: 0 }),
    },
    {
      name: 'a blank item code',
      constraint: 'stock_snapshot_line_item_code_chk',
      run: (tx, { snapshotId }) => insertSnapshotLine(tx, home(), { snapshotId, itemCode: ' ' }),
    },
    {
      name: 'a location code of 41 characters',
      constraint: 'stock_snapshot_line_location_code_chk',
      run: (tx, { snapshotId }) =>
        insertSnapshotLine(tx, home(), { snapshotId, locationCode: 'L'.repeat(41) }),
    },
    {
      name: 'a unit code with a space in a file',
      constraint: 'stock_snapshot_line_unit_chk',
      run: (tx, { snapshotId }) =>
        insertSnapshotLine(tx, home(), { snapshotId, itemCode: 'item_b', quantityUnit: 'K G' }),
    },
    {
      name: 'a file line under a file of another branch',
      constraint: 'stock_snapshot_line_snapshot_fk',
      run: (tx, { snapshotId }) =>
        insertSnapshotLine(tx, home(), {
          snapshotId,
          itemCode: 'item_b',
          branchId: branchOf(home(), 1),
        }),
    },
    {
      name: 'a file without a name',
      constraint: 'stock_snapshot_file_name_chk',
      run: (tx, { connectionId }) => insertSnapshot(tx, home(), { connectionId, fileName: '' }),
    },
    {
      name: 'a file with fewer than 0 rows',
      constraint: 'stock_snapshot_row_count_chk',
      run: (tx, { connectionId }) => insertSnapshot(tx, home(), { connectionId, rowCount: -1 }),
    },
    {
      name: 'a file for a connection of another branch',
      constraint: 'stock_snapshot_connection_fk',
      run: (tx, { connectionId }) =>
        insertSnapshot(tx, home(), { connectionId, branchId: branchOf(home(), 1) }),
    },
    {
      name: 'a check with the trigger `other`',
      constraint: 'stock_check_trigger_chk',
      run: (tx, ids) =>
        insertCheck(tx, home(), { ...checkedFile(ids), trigger: unlisted('other') }),
    },
    {
      name: 'a count below 0',
      constraint: 'stock_check_counts_chk',
      run: (tx, ids) => insertCheck(tx, home(), { ...checkedFile(ids), matched: 2, inFlight: -1 }),
    },
    {
      name: 'counts that do not add up to what was compared',
      constraint: 'stock_check_compared_chk',
      run: (tx, ids) => insertCheck(tx, home(), { ...checkedFile(ids), compared: 3 }),
    },
    {
      name: 'a check for a connection that does not exist',
      constraint: 'stock_check_connection_fk',
      run: (tx, ids) => insertCheck(tx, home(), { ...checkedFile(ids), connectionId: uuidv7() }),
    },
    {
      name: 'a check of a file that does not exist',
      constraint: 'stock_check_snapshot_fk',
      run: (tx, ids) => insertCheck(tx, home(), { ...checkedFile(ids), snapshotId: uuidv7() }),
    },
    {
      name: 'a check line under a check that does not exist',
      constraint: 'stock_check_line_check_fk',
      run: (tx) => insertCheckLine(tx, home(), { checkId: uuidv7() }),
    },
    {
      name: 'an item and location twice in one check',
      constraint: 'stock_check_line_item_location_uidx',
      run: (tx, { checkId }) => insertCheckLine(tx, home(), { checkId, itemCode: 'Item_A' }),
    },
    {
      name: 'a check line with neither side',
      constraint: 'stock_check_line_sides_chk',
      run: (tx, { checkId }) =>
        insertCheckLine(tx, home(), {
          checkId,
          itemCode: 'item_b',
          hereValue: null,
          hereUnit: null,
          thereValue: null,
          thereUnit: null,
        }),
    },
    {
      name: '"only here" with a quantity on the other side',
      constraint: 'stock_check_line_sides_chk',
      run: (tx, { checkId }) =>
        insertCheckLine(tx, home(), { checkId, itemCode: 'item_b', result: 'only_here' }),
    },
    {
      name: '"only there" with a quantity here',
      constraint: 'stock_check_line_sides_chk',
      run: (tx, { checkId }) =>
        insertCheckLine(tx, home(), { checkId, itemCode: 'item_b', result: 'only_there' }),
    },
    {
      name: 'a quantity here without its unit',
      constraint: 'stock_check_line_here_pair_chk',
      run: (tx, { checkId }) =>
        insertCheckLine(tx, home(), {
          checkId,
          itemCode: 'item_b',
          hereUnit: null,
          differenceValue: null,
          result: 'in_flight',
        }),
    },
    {
      name: 'a quantity there without its unit',
      constraint: 'stock_check_line_there_pair_chk',
      run: (tx, { checkId }) =>
        insertCheckLine(tx, home(), {
          checkId,
          itemCode: 'item_b',
          thereUnit: null,
          differenceValue: null,
          result: 'in_flight',
        }),
    },
    {
      name: 'a negative quantity there',
      constraint: 'stock_check_line_there_chk',
      run: (tx, { checkId }) =>
        insertCheckLine(tx, home(), {
          checkId,
          itemCode: 'item_b',
          thereValue: '-1',
          differenceValue: '11',
        }),
    },
    {
      name: 'a mismatch with stock here only',
      constraint: 'stock_check_line_sides_chk',
      run: (tx, { checkId }) =>
        insertCheckLine(tx, home(), {
          checkId,
          itemCode: 'item_b',
          thereValue: null,
          thereUnit: null,
          differenceValue: null,
        }),
    },
    {
      name: 'a mismatch between two units',
      constraint: 'stock_check_line_sides_chk',
      run: (tx, { checkId }) =>
        insertCheckLine(tx, home(), {
          checkId,
          itemCode: 'item_b',
          thereUnit: 'MTR',
          differenceValue: null,
        }),
    },
    {
      name: '"unit differs" with one unit',
      constraint: 'stock_check_line_sides_chk',
      run: (tx, { checkId }) =>
        insertCheckLine(tx, home(), { checkId, itemCode: 'item_b', result: 'unit_differs' }),
    },
    {
      name: 'a difference that is not here less there',
      constraint: 'stock_check_line_difference_value_chk',
      run: (tx, { checkId }) =>
        insertCheckLine(tx, home(), { checkId, itemCode: 'item_b', differenceValue: '-0.5' }),
    },
    {
      name: 'a line whose two sides are equal, which is counted and not listed',
      constraint: 'stock_check_line_difference_value_chk',
      run: (tx, { checkId }) =>
        insertCheckLine(tx, home(), {
          checkId,
          itemCode: 'item_b',
          thereValue: '10',
          differenceValue: '0',
        }),
    },
    {
      name: 'a missing difference in one unit',
      constraint: 'stock_check_line_difference_chk',
      run: (tx, { checkId }) =>
        insertCheckLine(tx, home(), {
          checkId,
          itemCode: 'item_b',
          differenceValue: null,
          result: 'in_flight',
        }),
    },
    {
      name: 'a unit code with a space here',
      constraint: 'stock_check_line_here_unit_chk',
      run: (tx, { checkId }) =>
        insertCheckLine(tx, home(), {
          checkId,
          itemCode: 'item_b',
          hereUnit: 'K G',
          differenceValue: null,
          result: 'unit_differs',
        }),
    },
    {
      name: 'a unit code with a space there',
      constraint: 'stock_check_line_there_unit_chk',
      run: (tx, { checkId }) =>
        insertCheckLine(tx, home(), {
          checkId,
          itemCode: 'item_b',
          thereUnit: 'K G',
          differenceValue: null,
          result: 'unit_differs',
        }),
    },
    {
      name: 'a difference between two units',
      constraint: 'stock_check_line_difference_chk',
      run: (tx, { checkId }) =>
        insertCheckLine(tx, home(), {
          checkId,
          itemCode: 'item_b',
          thereUnit: 'MTR',
          result: 'in_flight',
        }),
    },
    {
      name: 'the result `matched`, which is counted and not listed',
      constraint: 'stock_check_line_result_chk',
      run: (tx, { checkId }) =>
        insertCheckLine(tx, home(), { checkId, itemCode: 'item_b', result: unlisted('matched') }),
    },
  ];

  it.each(refusals)('#493 TC2 refuses $name', async ({ constraint, run }) => {
    const ids = await asUser(database, user(), (tx) => insertAll(tx, home()));

    await expect(asUser(database, user(), (tx) => run(tx, ids))).rejects.toMatchObject({
      cause: expect.objectContaining({ constraint }),
    });
  });

  it('#493 TC3 hides the rows of another branch from a branch user and refuses theirs', async () => {
    const branchUser = home().users.branch[0];
    if (!branchUser) {
      throw new Error('the fixture needs a branch user');
    }
    const row = { branchId: branchOf(home(), 1) };
    const ids = await asUser(database, user(), (tx) => insertAll(tx, home(), row));

    await expectHidden(database, branchUser, (tx) => readSnapshot(tx, ids.snapshotId));
    await expectHidden(database, branchUser, (tx) => readSnapshotLine(tx, ids.snapshotLineId));
    await expectHidden(database, branchUser, (tx) => readCheck(tx, ids.checkId));
    await expectHidden(database, branchUser, (tx) => readCheckLine(tx, ids.checkLineId));

    const { connectionId, snapshotId, checkId } = ids;
    const inserts: ((tx: AppDatabase) => Promise<string>)[] = [
      (tx) => insertSnapshot(tx, home(), { ...row, connectionId }),
      (tx) => insertSnapshotLine(tx, home(), { ...row, snapshotId }),
      (tx) => insertCheck(tx, home(), { ...row, connectionId, snapshotId }),
      (tx) => insertCheckLine(tx, home(), { ...row, checkId }),
    ];
    for (const insertRow of inserts) {
      await expectPostgres('42501', () => asUser(database, branchUser, insertRow));
    }
  });

  it('#493 TC3 refuses a delete from each table', async () => {
    const ids = await asUser(database, user(), (tx) => insertAll(tx, home()));
    const deletes: ((tx: AppDatabase) => Promise<unknown>)[] = [
      (tx) => tx.delete(stockCheckLine).where(eq(stockCheckLine.id, ids.checkLineId)),
      (tx) => tx.delete(stockCheck).where(eq(stockCheck.id, ids.checkId)),
      (tx) => tx.delete(stockSnapshotLine).where(eq(stockSnapshotLine.id, ids.snapshotLineId)),
      (tx) => tx.delete(stockSnapshot).where(eq(stockSnapshot.id, ids.snapshotId)),
    ];
    for (const deleteRow of deletes) {
      await expectPostgres('42501', () => asUser(database, user(), deleteRow));
    }
  });
});
