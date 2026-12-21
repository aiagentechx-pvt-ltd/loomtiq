import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase, type SeededUser } from '@loomtiq/testing';
import { WriteError, WriteErrorCode } from '@loomtiq/write';
import { readLocations } from '../../application/read-locations';
import { insertLocation } from '../../infra/location-repository';
import { location } from '../../infra/schema';
import { homeTenant, tenantBranchId } from './branch-fixture';
import { clerk, unitCodeOf, useFixtureDatabase } from './inventory-fixtures';
import { countingReaderOf, stockReaderOf } from './stock-read-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);

function readerOf(user = clerk()) {
  return stockReaderOf(database, user);
}

async function seedPlace(
  place: {
    code: string;
    name?: string;
    type?: string;
    branchIndex?: 0 | 1;
    active?: boolean;
  },
  user = clerk(),
) {
  const id = uuidv7();
  await asUser(database, user, async (tx) => {
    await insertLocation(tx, {
      id,
      branchId: tenantBranchId(homeTenant(database), place.branchIndex ?? 0),
      parentId: null,
      locationType: place.type ?? 'storage',
      code: place.code,
      name: place.name ?? place.code,
      path: place.code,
      tenantId: user.tenantId,
      actorId: user.id,
      at: new Date(),
    });
    if (place.active === false) {
      await tx.update(location).set({ active: false }).where(eq(location.id, id));
    }
  });
  return id;
}

async function readAllPages(pageSize: number, query: { type?: string; search?: string } = {}) {
  const pages = [];
  let token: string | undefined;
  do {
    const page = await readLocations(readerOf(), { ...query, pageSize, pageToken: token });
    pages.push(page);
    token = page.nextPageToken ?? undefined;
  } while (token !== undefined);
  return pages;
}

describe('PICK-03 places read', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('PICK-03 TC1 places come in pages with a cursor', async () => {
    for (let index = 0; index < 120; index += 1) {
      await seedPlace({ code: `STO-${String(index).padStart(3, '0')}` });
    }

    const pages = await readAllPages(50);

    expect(pages.map((page) => page.rows.length)).toEqual([50, 50, 20]);
    const paths = pages.flatMap((page) => page.rows.map((row) => row.path));
    expect(paths).toEqual([...new Set(paths)].sort());
    expect(paths).toHaveLength(120);
    expect(pages.map((page) => page.nextPageToken === null)).toEqual([false, false, true]);
  });

  it('PICK-03 TC2 lists the asked types, physical types when none, and nothing for an unknown type', async () => {
    await seedPlace({ code: 'STO-A1', type: 'storage' });
    await seedPlace({ code: 'STG-A1', type: 'staging' });
    await seedPlace({ code: 'QUA-A1', type: 'quality' });
    await seedPlace({ code: 'SUP-A1', type: 'supplier' });

    const asked = await readLocations(readerOf(), { type: 'storage,staging', pageSize: 50 });
    const physical = await readLocations(readerOf(), { pageSize: 50 });
    const unknown = await readLocations(readerOf(), { type: 'no_such_type', pageSize: 50 });

    expect(asked.rows.map((row) => row.code)).toEqual(['STG-A1', 'STO-A1']);
    expect(physical.rows.map((row) => row.code)).toEqual(['QUA-A1', 'STG-A1', 'STO-A1']);
    expect(unknown.rows).toEqual([]);
  });

  it.each([
    ['part of the code', 'a1', ['STO-A1']],
    ['part of the name in capitals', 'SHELF', ['STO-A1', 'STO-B2']],
    ['a percent sign only where a name has one', '%', ['STO-B2']],
    ['an underscore only where a name has one', '_', []],
  ])('PICK-03 TC3 finds by %s', async (_label, search, codes) => {
    await seedPlace({ code: 'STO-A1', name: 'Shelf a' });
    await seedPlace({ code: 'STO-B2', name: 'Shelf 50% b' });

    const page = await readLocations(readerOf(), { search, pageSize: 50 });

    expect(page.rows.map((row) => row.code)).toEqual(codes);
  });

  const goodId = '018f0000-0000-7000-8000-000000000001';
  const tokenOf = (cursor: unknown) => Buffer.from(JSON.stringify(cursor)).toString('base64url');
  it.each([
    ['text that is not a token', 'not-a-token'],
    ['an id of 36 dashes', tokenOf({ path: 'STO-A1', locationId: '-'.repeat(36) })],
    [
      'an id of 36 hex digits without dashes',
      tokenOf({ path: 'STO-A1', locationId: 'a'.repeat(36) }),
    ],
    ['a path with a NUL character', tokenOf({ path: 'STO\u0000A1', locationId: goodId })],
    ['a path of 401 characters', tokenOf({ path: 'a'.repeat(401), locationId: goodId })],
  ])('PICK-03 TC4 refuses %s at pageToken', async (_label, pageToken) => {
    const refusal = await readLocations(readerOf(), { pageToken }).catch((error: unknown) => error);

    expect(refusal).toBeInstanceOf(WriteError);
    if (!(refusal instanceof WriteError)) {
      throw refusal;
    }
    expect(refusal.code).toBe(WriteErrorCode.invalid);
    expect(refusal.fields?.some((field) => field.field === 'pageToken')).toBe(true);
  });

  it('PICK-03 TC5 shows a company user only its places and keeps equal paths in id order across pages', async () => {
    const homeCompanyUser: SeededUser | undefined = homeTenant(database).users.company[0];
    if (homeCompanyUser === undefined) {
      throw new Error('the fixture needs a company user');
    }
    const otherBranch = await seedPlace({ code: 'STO-SAME', branchIndex: 1 });
    const ownBranch = await seedPlace({ code: 'STO-SAME', branchIndex: 0 });

    const company = await readLocations(readerOf(homeCompanyUser), { pageSize: 50 });
    const firstPage = await readLocations(readerOf(), { pageSize: 1 });
    const secondPage = await readLocations(readerOf(), {
      pageSize: 1,
      pageToken: firstPage.nextPageToken ?? undefined,
    });

    expect(company.rows.map((row) => row.id)).toEqual([ownBranch]);
    expect([firstPage.rows[0]?.id, secondPage.rows[0]?.id]).toEqual(
      [otherBranch, ownBranch].sort(),
    );
    expect(secondPage.nextPageToken).toBeNull();
  });

  it('PICK-03 TC6 leaves out an inactive place', async () => {
    await seedPlace({ code: 'STO-A1' });
    await seedPlace({ code: 'STO-OFF', active: false });

    const page = await readLocations(readerOf(), { pageSize: 50 });

    expect(page.rows.map((row) => row.code)).toEqual(['STO-A1']);
  });

  it('PICK-03 TC7 sends the same number of statements for a page of 50 as for a page of 10', async () => {
    for (let index = 0; index < 50; index += 1) {
      await seedPlace({ code: `STO-${String(index).padStart(3, '0')}` });
    }
    const counting = countingReaderOf(database, clerk());
    try {
      await readLocations(counting.reader, { pageSize: 10 });
      const small = counting.statements();
      await readLocations(counting.reader, { pageSize: 50 });
      expect(counting.statements() - small).toBe(small);
    } finally {
      await counting.end();
    }
  });
});
