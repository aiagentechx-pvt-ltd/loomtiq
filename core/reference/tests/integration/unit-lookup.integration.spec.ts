import { eq } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { applyOrgSeed, useTestDatabase, type SeededUser } from '@loomtiq/testing';
import { withScopedTransaction, type VerifiedAuthContext } from '@loomtiq/tenancy';
import { orgScopeResolver } from '@loomtiq/org';
import type { WriteStamp } from '@loomtiq/write';
import { isActiveUnit, readUnitCodes, readUnitsByCodes } from '../../index';
import { insertUnit } from '../../infra/repository';
import { unitOfMeasure } from '../../infra/schema';

const database = useTestDatabase();

function authOf(user: SeededUser): VerifiedAuthContext {
  return { tenantId: user.tenantId, userId: user.id, assignment: user.assignment };
}

function stampOf(user: SeededUser): WriteStamp {
  return { tenantId: user.tenantId, actorId: user.id, at: new Date(), version: 1 };
}

function userOf(tenantIndex: number): SeededUser {
  const user = database.fixture.tenants[tenantIndex]?.users.corporate;
  if (!user) {
    throw new Error(`the fixture needs tenant ${tenantIndex}`);
  }
  return user;
}

function inTenant<Result>(user: SeededUser, work: (tx: AppDatabase) => Promise<Result>) {
  return withScopedTransaction(database.app, authOf(user), orgScopeResolver(database.app), work);
}

/** The transaction, counting how many select statements are started through it. */
function countingSelects(tx: AppDatabase): { db: AppDatabase; selects: () => number } {
  let selects = 0;
  const db = new Proxy(tx, {
    get(target, property, receiver) {
      if (property === 'select') {
        selects += 1;
      }
      return Reflect.get(target, property, receiver);
    },
  });
  return { db, selects: () => selects };
}

/** A database stand-in that fails on any use, to show a call runs no query. */
function databaseThatMustNotBeQueried(): { db: AppDatabase; touched: () => boolean } {
  let touched = false;
  const db = new Proxy({} as AppDatabase, {
    get() {
      touched = true;
      throw new Error('no query expected');
    },
  });
  return { db, touched: () => touched };
}

async function addUnit(tx: AppDatabase, user: SeededUser, code: string): Promise<string> {
  return addUnitOnStandard(tx, user, { code, standardCode: 'KGM' });
}

async function addUnitOnStandard(
  tx: AppDatabase,
  user: SeededUser,
  unit: { code: string; standardCode: string },
): Promise<string> {
  const id = uuidv7();
  await insertUnit(tx, { id, ...unit, name: unit.code, stamp: stampOf(user) });
  return id;
}

describe('unit lookup', () => {
  beforeEach(async () => {
    await database.reset();
    await applyOrgSeed(database.adminUrl, database.fixture);
  });

  it('REF-T01 TC1 says a unit is active only while its row is active, and a stranger id is not', async () => {
    const user = userOf(0);
    const answers = await inTenant(user, async (tx) => {
      const active = await addUnit(tx, user, 'AAA');
      const retired = await addUnit(tx, user, 'BBB');
      await tx.update(unitOfMeasure).set({ active: false }).where(eq(unitOfMeasure.id, retired));
      return [
        await isActiveUnit(tx, active),
        await isActiveUnit(tx, retired),
        await isActiveUnit(tx, uuidv7()),
      ];
    });
    expect(answers).toEqual([true, false, false]);
  });

  it('REF-T01 TC2 does not see a unit of another tenant', async () => {
    const theirs = userOf(1);
    const theirUnit = await inTenant(theirs, (tx) => addUnit(tx, theirs, 'AAA'));
    expect(await inTenant(userOf(0), (tx) => isActiveUnit(tx, theirUnit))).toBe(false);
  });

  it('REF-T01 TC3 maps known ids to codes, leaves out an unknown id and keeps a retired unit', async () => {
    const user = userOf(0);
    const codes = await inTenant(user, async (tx) => {
      const first = await addUnit(tx, user, 'AAA');
      const second = await addUnit(tx, user, 'BBB');
      const retired = await addUnit(tx, user, 'CCC');
      await tx.update(unitOfMeasure).set({ active: false }).where(eq(unitOfMeasure.id, retired));
      const unknown = uuidv7();
      const found = await readUnitCodes(tx, [first, second, retired, unknown]);
      return { found, first, second, retired, unknown };
    });
    expect(codes.found.size).toBe(3);
    expect(codes.found.get(codes.first)).toBe('AAA');
    expect(codes.found.get(codes.second)).toBe('BBB');
    expect(codes.found.get(codes.retired)).toBe('CCC');
    expect(codes.found.has(codes.unknown)).toBe(false);
  });

  it('REF-T01 TC4 reads ten ids with one statement', async () => {
    const user = userOf(0);
    const statements = await inTenant(user, async (tx) => {
      const ids = [];
      for (let index = 0; index < 10; index += 1) {
        ids.push(await addUnit(tx, user, `U${index}`));
      }
      const counting = countingSelects(tx);
      const found = await readUnitCodes(counting.db, ids);
      return { selects: counting.selects(), size: found.size };
    });
    expect(statements).toEqual({ selects: 1, size: 10 });
  });

  it('REF-T01 TC5 returns an empty map for no ids and runs no query', async () => {
    const guarded = databaseThatMustNotBeQueried();
    expect((await readUnitCodes(guarded.db, [])).size).toBe(0);
    expect(guarded.touched()).toBe(false);
  });

  it('REF-T02 TC1 #1465 TC8 gives each unit its id, standard code and decimals from one query', async () => {
    const user = userOf(0);
    const result = await inTenant(user, async (tx) => {
      const pieceId = await addUnitOnStandard(tx, user, { code: 'PCS', standardCode: 'H87' });
      const metreId = await addUnitOnStandard(tx, user, { code: 'MTR', standardCode: 'MTR' });
      const counting = countingSelects(tx);
      const found = await readUnitsByCodes(counting.db, ['PCS', 'MTR']);
      return { selects: counting.selects(), found, pieceId, metreId };
    });
    expect(result.selects).toBe(1);
    expect(result.found.get('PCS')).toEqual({
      id: result.pieceId,
      code: 'PCS',
      standardCode: 'H87',
      decimals: 0,
      active: true,
    });
    expect(result.found.get('MTR')).toEqual({
      id: result.metreId,
      code: 'MTR',
      standardCode: 'MTR',
      decimals: 6,
      active: true,
    });
  });

  it('REF-T02 TC2 leaves out an unknown code and returns an empty map for no codes without a query', async () => {
    const user = userOf(0);
    const found = await inTenant(user, async (tx) => {
      await addUnitOnStandard(tx, user, { code: 'PCS', standardCode: 'H87' });
      return readUnitsByCodes(tx, ['PCS', 'NOPE']);
    });
    expect([...found.keys()]).toEqual(['PCS']);

    const guarded = databaseThatMustNotBeQueried();
    expect((await readUnitsByCodes(guarded.db, [])).size).toBe(0);
    expect(guarded.touched()).toBe(false);
  });

  it('REF-T02 TC3 marks a retired unit inactive and finds a unit by a code in another case', async () => {
    const user = userOf(0);
    const { found, metreId } = await inTenant(user, async (tx) => {
      const metreId = await addUnitOnStandard(tx, user, { code: 'MTR', standardCode: 'MTR' });
      const retired = await addUnitOnStandard(tx, user, { code: 'OLD', standardCode: 'H87' });
      await tx.update(unitOfMeasure).set({ active: false }).where(eq(unitOfMeasure.id, retired));
      return { found: await readUnitsByCodes(tx, ['mtr', 'OLD']), metreId };
    });
    expect(found.get('mtr')).toEqual({
      id: metreId,
      code: 'MTR',
      standardCode: 'MTR',
      decimals: 6,
      active: true,
    });
    expect(found.has('MTR')).toBe(false);
    expect(found.get('OLD')?.active).toBe(false);
  });

  it('REF-T02 TC4 does not return a unit of another tenant', async () => {
    const theirs = userOf(1);
    await inTenant(theirs, (tx) =>
      addUnitOnStandard(tx, theirs, { code: 'PCS', standardCode: 'H87' }),
    );
    const found = await inTenant(userOf(0), (tx) => readUnitsByCodes(tx, ['PCS']));
    expect(found.size).toBe(0);
  });
});
