import { dispatchLimits } from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { asUser, countingDatabase, type CountingDatabase, type SeededUser } from '@loomtiq/testing';
import {
  lookupDispatch,
  readDispatch,
  readDispatches,
  readReadyDispatchesOfStock,
  type ShippingReader,
} from '../../index';
import { branchOf, database, home, insertDispatch, insertLine } from './dispatch-fixture';

let counting: CountingDatabase;

beforeAll(() => {
  counting = countingDatabase(database.appUrl, 2);
});

afterAll(async () => {
  await counting.end();
});

beforeEach(async () => {
  await database.reset();
});

async function readerFor(
  user: SeededUser = home().users.corporate,
  db: AppDatabase = database.app,
): Promise<ShippingReader> {
  const auth = { tenantId: user.tenantId, userId: user.id, assignment: user.assignment };
  return {
    db,
    auth,
    resolver: database.resolver,
    personNames: (_tx, ids) => Promise.resolve(new Map(ids.map((id) => [id, 'Clerk A']))),
    branchNames: (_tx, ids) => Promise.resolve(new Map(ids.map((id) => [id, 'Riverside plant']))),
  };
}

/** A dispatch of the home tenant with `lineCount` loose lines; numbers are the fixture's own. */
function storeDispatch(
  lineCount: number,
  overrides: Parameters<typeof insertDispatch>[2] = {},
): Promise<string> {
  const at = home();
  return asUser(database, at.users.corporate, async (tx) => {
    const branchId = overrides.branchId ?? branchOf(at);
    const dispatchId = await insertDispatch(tx, at, overrides);
    for (let lineNumber = 1; lineNumber <= lineCount; lineNumber += 1) {
      await insertLine(tx, at, { dispatchId, lineNumber, branchId });
    }
    return dispatchId;
  });
}

/** A dispatch of the home tenant with one line for this stock key. */
async function storeDispatchOf(
  stockKeyId: string,
  overrides: Parameters<typeof insertDispatch>[2] = {},
  line: Partial<Parameters<typeof insertLine>[2]> = {},
): Promise<string> {
  const at = home();
  const branchId = overrides.branchId ?? branchOf(at);
  return asUser(database, at.users.corporate, async (tx) => {
    const dispatchId = await insertDispatch(tx, at, overrides);
    await insertLine(tx, at, { ...line, dispatchId, branchId, stockKeyId });
    return dispatchId;
  });
}

const shippedFields = () => ({
  status: 'shipped',
  shippedAt: new Date('2026-12-22T10:00:00.000Z'),
  shippedById: home().users.corporate.id,
  shippedByName: 'Guard A',
  shipMovementId: uuidv7(),
});

describe('dispatch reads', () => {
  it('FGD-T08 TC1 lists dispatches newest first with line and unit totals, and only the ready ones when asked', async () => {
    const first = await storeDispatch(1);
    const second = await storeDispatch(2);
    const third = await storeDispatch(3, shippedFields());
    const at = home();
    await asUser(database, at.users.corporate, (tx) =>
      insertLine(tx, at, {
        dispatchId: second,
        lineNumber: 3,
        unitId: uuidv7(),
        unitCode: 'U1',
        unitTypeKey: 'unit_type_a',
        namedUnitId: uuidv7(),
        namedUnitCode: 'U1',
      }),
    );
    const reader = await readerFor();

    const all = await readDispatches(reader, {});
    const ready = await readDispatches(reader, { status: 'ready' });

    expect(all.rows.map((row) => row.dispatchId)).toEqual([third, second, first]);
    expect(all.rows.map((row) => [row.lineCount, row.unitCount])).toEqual([
      [3, 0],
      [3, 1],
      [1, 0],
    ]);
    expect(all.rows[0]?.shippedAt).toBe('2026-12-22T10:00:00.000Z');
    expect(ready.rows.map((row) => row.dispatchId)).toEqual([second, first]);
  });

  it('FGD-T08 TC2 shows the sheet with snapshot lines, units, the pass and when it shipped', async () => {
    const at = home();
    const readyId = await storeDispatch(0);
    const shippedId = await storeDispatch(0, shippedFields());
    const unitId = uuidv7();
    await asUser(database, at.users.corporate, async (tx) => {
      await insertLine(tx, at, { dispatchId: readyId, quantityValue: '12' });
      await insertLine(tx, at, {
        dispatchId: readyId,
        lineNumber: 2,
        quantityValue: '30',
        unitId,
        unitCode: 'U1',
        unitTypeKey: 'unit_type_a',
        namedUnitId: unitId,
        namedUnitCode: 'U1',
      });
    });
    const reader = await readerFor();

    const ready = await readDispatch(reader, readyId);
    const shipped = await readDispatch(reader, shippedId);

    expect(ready).toMatchObject({
      dispatchId: readyId,
      status: 'ready',
      shipped: null,
      unitCount: 1,
      createdBy: { id: at.users.corporate.id, name: 'Clerk A' },
    });
    expect(ready?.passNumber).toMatch(/^GP-/);
    expect(ready?.passCode).toMatch(/^dp-/);
    expect(ready?.lines).toHaveLength(2);
    expect(ready?.lines[0]).toMatchObject({
      lineNumber: 1,
      item: { code: 'item_a', name: 'Item A' },
      place: { code: 'FG-01' },
      quantity: { value: '12.000000', unit: 'H87' },
      handlingUnit: null,
      namedUnit: null,
    });
    expect(ready?.lines[1]).toMatchObject({
      quantity: { value: '30.000000', unit: 'H87' },
      handlingUnit: { id: unitId, code: 'U1', typeKey: 'unit_type_a' },
      namedUnit: { id: unitId, code: 'U1' },
    });
    expect(shipped?.shipped).toMatchObject({
      at: '2026-12-22T10:00:00.000Z',
      by: { name: 'Guard A' },
    });
    expect(shipped?.shipped?.movementIds).toHaveLength(1);
  });

  it('#462 TC2 the sheet carries the delivery note', async () => {
    const dispatchId = await storeDispatch(1, { deliveryNoteRef: 'DN-1140' });

    const sheet = await readDispatch(await readerFor(), dispatchId);

    expect(sheet?.deliveryNoteRef).toBe('DN-1140');
  });

  it('#463 TC4 the sheet names the branch the goods leave from and the lot of each line', async () => {
    const at = home();
    const dispatchId = await storeDispatch(1);
    await asUser(database, at.users.corporate, (tx) =>
      insertLine(tx, at, { dispatchId, lineNumber: 2, lotCode: 'L-2190' }),
    );

    const sheet = await readDispatch(await readerFor(), dispatchId);

    expect(sheet?.branchName).toBe('Riverside plant');
    expect(sheet?.lines.map((line) => line.lotCode)).toEqual([null, 'L-2190']);
  });

  it('#463 TC4 a branch without a name fails the read and says which dispatch and branch', async () => {
    const dispatchId = await storeDispatch(1, { number: 'DSP-70001' });
    const reader = { ...(await readerFor()), branchNames: () => Promise.resolve(new Map()) };

    await expect(readDispatch(reader, dispatchId)).rejects.toThrow(
      `Dispatch DSP-70001 leaves from branch ${branchOf(home())}, which has no name to show.`,
    );
  });

  it('FGD-T08 TC3 finds a dispatch from its pass code, pass number or number, and not a stranger or another branch', async () => {
    const passCode = 'dp-0f8fad5b-d9cb-469f-a165-70867728950e';
    const found = await storeDispatch(1, {
      number: 'DSP-80001',
      passNumber: 'GP-80001',
      passCode,
    });
    const otherBranch = home().branches[1];
    if (!otherBranch) {
      throw new Error('the fixture needs a second branch');
    }
    await storeDispatch(1, {
      branchId: otherBranch.id,
      number: 'DSP-80002',
      passNumber: 'GP-80002',
    });
    const reader = await readerFor();
    const branchUser = await readerFor(home().users.branch[0]);

    const byCode = await lookupDispatch(reader, { code: passCode });
    const byScanWithCapitals = await lookupDispatch(reader, {
      code: ` ${passCode.toUpperCase()} `,
    });
    const byPass = await lookupDispatch(reader, { code: 'GP-80001' });
    const byNumber = await lookupDispatch(reader, { code: 'DSP-80001' });
    const unknownCode = await lookupDispatch(reader, { code: `dp-${uuidv7()}` });
    const unknownPass = await lookupDispatch(reader, { code: 'GP-99999' });
    const outOfScope = await lookupDispatch(branchUser, { code: 'DSP-80002' });
    const readOutOfScope = await readDispatch(branchUser, uuidv7());

    for (const hit of [byCode, byScanWithCapitals, byPass, byNumber]) {
      expect(hit.dispatch?.dispatchId).toBe(found);
    }
    expect(unknownCode.dispatch).toBeNull();
    expect(unknownPass.dispatch).toBeNull();
    expect(outOfScope.dispatch).toBeNull();
    expect(readOutOfScope).toBeNull();
  });

  it('#2276 TC1 names every ready dispatch of a stock key, newest first, and none of other stock', async () => {
    const stockKeyId = uuidv7();
    const first = await storeDispatchOf(stockKeyId, { number: 'DSP-81001' });
    const second = await storeDispatchOf(stockKeyId, { number: 'DSP-81002' });
    await storeDispatchOf(uuidv7());

    const found = await readReadyDispatchesOfStock(await readerFor(), { stockKeyId });

    expect(found.dispatches).toEqual([
      { dispatchId: second, number: 'DSP-81002' },
      { dispatchId: first, number: 'DSP-81001' },
    ]);
  });

  it('#2276 TC1 names only the newest dispatches when a stock key is on more than the list holds', async () => {
    const stockKeyId = uuidv7();
    const oldest = await storeDispatchOf(stockKeyId);
    for (let more = 0; more < dispatchLimits.listMax; more += 1) {
      await storeDispatchOf(stockKeyId);
    }

    const { dispatches } = await readReadyDispatchesOfStock(await readerFor(), { stockKeyId });

    expect(dispatches).toHaveLength(dispatchLimits.listMax);
    expect(dispatches.map((row) => row.dispatchId)).not.toContain(oldest);
  });

  it('#2276 TC2 names no dispatch that was shipped or cancelled, and none for stock never on one', async () => {
    const stockKeyId = uuidv7();
    await storeDispatchOf(stockKeyId, shippedFields());
    await storeDispatchOf(stockKeyId, { status: 'cancelled' });
    const reader = await readerFor();

    const ended = await readReadyDispatchesOfStock(reader, { stockKeyId });
    const neverOnOne = await readReadyDispatchesOfStock(reader, { stockKeyId: uuidv7() });

    expect(ended.dispatches).toEqual([]);
    expect(neverOnOne.dispatches).toEqual([]);
  });

  it('#2276 TC3 names the dispatch of stock inside a unit named on it', async () => {
    const stockKeyId = uuidv7();
    const dispatchId = await storeDispatchOf(
      stockKeyId,
      {},
      {
        unitId: uuidv7(),
        unitCode: 'C1',
        unitTypeKey: 'unit_type_a',
        namedUnitId: uuidv7(),
        namedUnitCode: 'P1',
      },
    );

    const found = await readReadyDispatchesOfStock(await readerFor(), { stockKeyId });

    expect(found.dispatches.map((row) => row.dispatchId)).toEqual([dispatchId]);
  });

  it('#2276 TC4 names no dispatch of a branch outside the scope, or of another tenant', async () => {
    const stockKeyId = uuidv7();
    const otherBranch = home().branches[1];
    const otherTenant = database.fixture.tenants[1];
    if (!otherBranch || !otherTenant) {
      throw new Error('the fixture needs a second branch and a second tenant');
    }
    const elsewhere = await storeDispatchOf(stockKeyId, { branchId: otherBranch.id });

    const seenByCorporate = await readReadyDispatchesOfStock(await readerFor(), { stockKeyId });
    const seenByBranchUser = await readReadyDispatchesOfStock(
      await readerFor(home().users.branch[0]),
      { stockKeyId },
    );
    const seenByStranger = await readReadyDispatchesOfStock(
      await readerFor(otherTenant.users.corporate),
      { stockKeyId },
    );

    expect(seenByCorporate.dispatches.map((row) => row.dispatchId)).toEqual([elsewhere]);
    expect(seenByBranchUser.dispatches).toEqual([]);
    expect(seenByStranger.dispatches).toEqual([]);
  });

  it('FGD-T08 TC4 takes the same statements to list 1 dispatch and 5', async () => {
    const statementsFor = async () => {
      counting.reset();
      await readDispatches(await readerFor(undefined, counting.db), {});
      return counting.statements();
    };
    await storeDispatch(2);
    const forOne = await statementsFor();
    for (let more = 0; more < 4; more += 1) {
      await storeDispatch(2);
    }

    const forFive = await statementsFor();

    expect(forFive).toBe(forOne);
  });
});
