import { eq } from 'drizzle-orm';
import { listRecordHistory } from '@loomtiq/audit';
import { PermissionCatalogue } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { unitDimensions } from '@loomtiq/contracts';
import { convertByFactor, quantity, UNITS } from '@loomtiq/quantity';
import {
  applyOrgSeed,
  defineTenantIsolation,
  useTestDatabase,
  type SeededTenant,
  type SeededUser,
  type TenantIsolationSubject,
} from '@loomtiq/testing';
import { withScopedTransaction, type VerifiedAuthContext } from '@loomtiq/tenancy';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import { orgScopeResolver } from '@loomtiq/org';
import {
  createConversion,
  createGlobalValue,
  createPlace,
  createUnitOfMeasure,
  listConversions,
  listGlobalLists,
  listGlobalValues,
  listPlaces,
  listUnits,
  loadPlacePack,
  loadStandardLists,
  loadStandardUnits,
  lookupConversions,
  lookupGlobalValues,
  lookupPlaceLevels,
  lookupPlacePath,
  lookupPlaces,
  lookupUnits,
  permissions,
  updateConversionRecord,
  updateGlobalValue,
  updatePlaceRecord,
  updateUnitOfMeasure,
  type ReferenceCaller,
  type ReferenceWriteDeps,
} from '../../index';
import {
  findList,
  findValueByCode,
  insertConversion,
  insertLevel,
  insertList,
  insertPlace,
  insertUnit,
  insertValue,
} from '../../infra/repository';
import {
  globalList,
  globalValue,
  place,
  placeLevel,
  unitConversion,
  unitOfMeasure,
} from '../../infra/schema';

const database = useTestDatabase();
const catalogue = new PermissionCatalogue();
catalogue.register(permissions);
const ALL = permissions.map(
  (definition) => `${definition.module}.${definition.menu}.${definition.action}`,
);

defineTenantIsolation(listSubject());
defineTenantIsolation(valueSubject());
defineTenantIsolation(levelSubject());
defineTenantIsolation(placeSubject());
defineTenantIsolation(unitSubject());
defineTenantIsolation(conversionSubject());

describe('reference masters', () => {
  beforeEach(async () => {
    await database.reset();
    await applyOrgSeed(database.adminUrl, database.fixture);
  });

  const admin = () => home().users.corporate;
  const resolver = () => orgScopeResolver(database.app);

  function read(user: SeededUser = admin()): ReferenceCaller {
    return { db: database.app, auth: authOf(user), resolver: resolver() };
  }

  function write(user: SeededUser = admin(), granted: readonly string[] = ALL): ReferenceWriteDeps {
    return {
      ...read(user),
      catalogue,
      granted: new Set(granted),
      actor: { type: 'user', id: user.id, label: user.email },
    };
  }

  async function standardData(user: SeededUser = admin()) {
    await loadStandardLists(write(user));
    await loadPlacePack(write(user), { countryCode: 'IN' });
    await loadStandardUnits(write(user));
  }

  async function placeId(parentId: string, code: string): Promise<string> {
    const found = await lookupPlaces(read(), { parentId, pageSize: 100 });
    const row = found.rows.find((item) => item.code === code);
    if (!row) {
      throw new Error(`No place ${code}`);
    }
    return row.id;
  }

  async function india(): Promise<string> {
    const countries = await lookupPlaces(read(), {});
    const row = countries.rows.find((item) => item.code === 'IN');
    if (!row) {
      throw new Error('No country IN');
    }
    return row.id;
  }

  describe('global master', () => {
    it('warehouse types come from list GTM, with their group letters', async () => {
      await loadStandardLists(write());
      const lookup = await lookupGlobalValues(read(), 'GTM', {});
      expect(lookup.rows.map((row) => [row.code, row.groupCode])).toEqual([
        ['MG', 'M'],
        ['SG', 'S'],
        ['EG', 'C'],
        ['IG', 'I'],
        ['HG', 'H'],
        ['PG', 'B'],
        ['GG', 'G'],
        ['RG', 'L'],
        ['WG', 'W'],
        ['VG', 'V'],
      ]);
      expect(lookup.rows[2]).toMatchObject({ code: 'EG', name: 'Cool room' });
      expect(lookup.total).toBe(10);
    });

    it('loads the standard lists once and leaves what is there alone', async () => {
      const first = await loadStandardLists(write());
      expect(first.data).toEqual({ created: 12, existing: 0 });
      const renamed = await lookupGlobalValues(read(), 'GTM', { search: 'EG' });
      const target = renamed.rows[0];
      await updateGlobalValue(write(), 'GTM', 'EG', {
        name: 'Cold store',
        sequence: 4,
        remarks: null,
        active: true,
        version: 1,
      });
      const second = await loadStandardLists(write());
      expect(second.data).toEqual({ created: 0, existing: 12 });
      expect(target).toBeDefined();
      const after = await lookupGlobalValues(read(), 'GTM', { search: 'EG' });
      expect(after.rows[0]).toMatchObject({ name: 'Cold store' });
      const lists = await listGlobalLists(read());
      expect(lists.rows).toEqual([
        {
          code: 'GTM',
          name: 'Warehouse type',
          requiresGroup: true,
          valueCount: 10,
          activeValueCount: 10,
        },
        {
          code: 'PDN',
          name: 'Product nature',
          requiresGroup: false,
          valueCount: 0,
          activeValueCount: 0,
        },
      ]);
    });

    it('a lookup returns active values only, and the admin list shows both', async () => {
      await loadStandardLists(write());
      await updateGlobalValue(write(), 'GTM', 'VG', {
        name: 'Vehicle warehouse',
        sequence: 12,
        remarks: null,
        active: false,
        version: 1,
      });
      const lookup = await lookupGlobalValues(read(), 'GTM', { pageSize: 100 });
      expect(lookup.rows.map((row) => row.code)).not.toContain('VG');
      expect(lookup.total).toBe(9);
      const inactive = await listGlobalValues(read(), 'GTM', { status: 'inactive' });
      expect(inactive.rows.map((row) => row.code)).toEqual(['VG']);
      const all = await listGlobalValues(read(), 'GTM', {});
      expect(all.total).toBe(10);
    });

    it('a value is made inactive and active again, never deleted', async () => {
      await loadStandardLists(write());
      const off = await updateGlobalValue(write(), 'GTM', 'WG', {
        name: 'Rejects warehouse',
        sequence: 10,
        remarks: null,
        active: false,
        version: 1,
      });
      expect(off.data).toMatchObject({ active: false, version: 2 });
      const on = await updateGlobalValue(write(), 'GTM', 'WG', {
        name: 'Rejects warehouse',
        sequence: 10,
        remarks: null,
        active: true,
        version: 2,
      });
      expect(on.data).toMatchObject({ active: true, version: 3, code: 'WG' });
      const lookup = await lookupGlobalValues(read(), 'GTM', { search: 'WG' });
      expect(lookup.rows.map((row) => row.code)).toEqual(['WG']);
    });

    it('keeps who and when, and writes an audit row', async () => {
      await loadStandardLists(write());
      const created = await createGlobalValue(write(), 'PDN', {
        code: 'BRL',
        name: 'Widget',
        remarks: 'Sample item',
      });
      expect(created.data).toMatchObject({
        createdBy: admin().id,
        updatedBy: admin().id,
        version: 1,
        listCode: 'PDN',
      });
      const changed = await updateGlobalValue(write(), 'PDN', 'BRL', {
        name: 'Sample widget',
        sequence: created.data.sequence,
        remarks: null,
        active: true,
        version: 1,
      });
      expect(changed.data.version).toBe(2);
      expect(new Date(changed.data.updatedAt).getTime()).toBeGreaterThanOrEqual(
        new Date(created.data.createdAt).getTime(),
      );
      const history = await withScopedTransaction(database.app, authOf(admin()), resolver(), (tx) =>
        listRecordHistory(
          tx,
          { module: 'reference', entity: 'global_value', entityId: created.data.id, limit: 50 },
          [],
        ),
      );
      const names = history.items.map((item) => item.fieldName);
      expect(names).toEqual(expect.arrayContaining(['code', 'name', 'write_outcome']));
      expect(
        history.items.some((item) => item.fieldName === 'name' && item.after === 'Sample widget'),
      ).toBe(true);
    });

    it('adds a value and refuses the bad ones', async () => {
      await loadStandardLists(write());
      const added = await createGlobalValue(write(), 'GTM', {
        code: 'FG',
        name: 'Yarn warehouse',
        groupCode: 'F',
      });
      expect(added.data).toMatchObject({ code: 'FG', groupCode: 'F', sequence: 13 });

      await expect(
        createGlobalValue(write(), 'GTM', { code: 'xg', name: 'No group' }),
      ).rejects.toMatchObject({
        code: 'WRITE-001',
        fields: [{ field: 'groupCode', message: 'Enter the group letter for this list.' }],
      });
      await expect(
        createGlobalValue(write(), 'GTM', { code: 'mg', name: 'Again', groupCode: 'Z' }),
      ).rejects.toMatchObject({
        code: 'WRITE-001',
        fields: [{ field: 'code', message: 'Already exists' }],
      });
      await expect(
        createGlobalValue(write(), 'GTM', { code: 'TG', name: 'Taken letter', groupCode: 'M' }),
      ).rejects.toMatchObject({
        code: 'WRITE-001',
        fields: [{ field: 'groupCode', message: 'Already exists' }],
      });
      await expect(
        createGlobalValue(write(), 'PDN', { code: 'X1', name: 'Has letter', groupCode: 'X' }),
      ).rejects.toMatchObject({
        code: 'WRITE-001',
        fields: [{ field: 'groupCode', message: 'This list has no group letter.' }],
      });
      await expect(
        createGlobalValue(write(), 'PDN', { code: 'X2', name: '   ' }),
      ).rejects.toMatchObject({ code: 'WRITE-001', fields: [{ field: 'name' }] });
      await expect(
        createGlobalValue(write(), 'NOPE', { code: 'X3', name: 'Nowhere' }),
      ).rejects.toMatchObject({ code: 'WRITE-002' });
      await expect(lookupGlobalValues(read(), 'NOPE', {})).rejects.toMatchObject({
        code: 'WRITE-002',
      });
    });

    it('allows a repeated order number and pages the lookup', async () => {
      await loadStandardLists(write());
      const first = await lookupGlobalValues(read(), 'GTM', { pageSize: 25 });
      expect(first.rows.filter((row) => row.sequence === 8)).toHaveLength(2);
      const page = await lookupGlobalValues(read(), 'GTM', {
        pageSize: '25',
        page: '1',
        search: 'warehouse',
      });
      expect(page).toMatchObject({ page: 1, pageSize: 25 });
      expect(page.rows.every((row) => /warehouse/i.test(row.name))).toBe(true);
    });

    it('refuses a stale version with WRITE-003', async () => {
      await loadStandardLists(write());
      const input = { name: 'Main', sequence: 1, remarks: null, active: true };
      await updateGlobalValue(write(), 'GTM', 'MG', { ...input, version: 1 });
      await expect(
        updateGlobalValue(write(), 'GTM', 'MG', { ...input, version: 1 }),
      ).rejects.toMatchObject({ code: 'WRITE-003' });
    });

    it('administration needs the key and a corporate assignment; lookups need only a sign-in', async () => {
      await loadStandardLists(write());
      const branchUser = home().users.branch[0];
      if (!branchUser) {
        throw new Error('the fixture needs a branch user');
      }
      await expect(listGlobalLists(read(branchUser))).rejects.toMatchObject({ code: 'AUTH-005' });
      await expect(
        createGlobalValue(write(branchUser), 'PDN', { code: 'B1', name: 'Branch try' }),
      ).rejects.toMatchObject({ code: 'AUTH-005' });
      await expect(
        createGlobalValue(write(admin(), []), 'PDN', { code: 'B2', name: 'No key' }),
      ).rejects.toMatchObject({ code: 'AUTH-005' });
      await expect(loadStandardLists(write(branchUser))).rejects.toMatchObject({
        code: 'AUTH-005',
      });
      const lookup = await lookupGlobalValues(read(branchUser), 'GTM', {});
      expect(lookup.total).toBe(10);
    });

    it('keeps one tenant out of another', async () => {
      await loadStandardLists(write());
      const other = away().users.corporate;
      await expect(lookupGlobalValues(read(other), 'GTM', {})).rejects.toMatchObject({
        code: 'WRITE-002',
      });
      await loadStandardLists(write(other));
      await updateGlobalValue(write(other), 'GTM', 'MG', {
        name: 'Other main',
        sequence: 1,
        remarks: null,
        active: false,
        version: 1,
      });
      const mine = await lookupGlobalValues(read(), 'GTM', { search: 'MG' });
      expect(mine.rows[0]).toMatchObject({ name: 'Main warehouse' });
    });
  });

  describe('places', () => {
    it('loads the India pack once and leaves what is there alone', async () => {
      const first = await loadPlacePack(write(), { countryCode: 'in' });
      expect(first.data.created).toBeGreaterThan(20);
      expect(first.data.existing).toBe(0);
      const second = await loadPlacePack(write(), { countryCode: 'IN' });
      expect(second.data).toEqual({ created: 0, existing: first.data.created });
      await expect(loadPlacePack(write(), { countryCode: 'ZZ' })).rejects.toMatchObject({
        code: 'WRITE-001',
        fields: [{ field: 'countryCode' }],
      });
      const levels = await lookupPlaceLevels(read(), { countryCode: 'IN' });
      expect(levels.rows.map((row) => [row.depth, row.key, row.placeType])).toEqual([
        [0, 'country', null],
        [1, 'state', 'S'],
        [2, 'district', 'D'],
        [3, 'taluk', 'T'],
        [4, 'pincode', 'Z'],
      ]);
    });

    it('state, district, taluk and pincode cascade through server-side lookups', async () => {
      await loadPlacePack(write(), { countryCode: 'IN' });
      const countries = await lookupPlaces(read(), {});
      expect(countries.rows.map((row) => [row.level, row.code])).toEqual([['country', 'IN']]);
      const country = await india();

      const states = await lookupPlaces(read(), { parentId: country, level: 'state' });
      expect(states.rows.map((row) => row.name)).toEqual([
        'Maharashtra',
        'Tamil Nadu',
        'Telangana',
      ]);
      const maharashtra = await placeId(country, 'MH');

      const districts = await lookupPlaces(read(), { parentId: maharashtra, level: 'district' });
      expect(districts.rows.map((row) => row.name)).toEqual(['Nashik', 'Pune']);
      const pune = await placeId(maharashtra, 'PUN');

      const taluks = await lookupPlaces(read(), { parentId: pune, level: 'taluk' });
      expect(taluks.rows.map((row) => row.name)).toEqual(['Baramati', 'Haveli', 'Khed']);
      const khed = await placeId(pune, 'KHED');

      const pincodes = await lookupPlaces(read(), { parentId: khed, level: 'pincode' });
      expect(pincodes.rows.map((row) => row.code)).toEqual(['410501', '410505']);
      expect(pincodes.total).toBe(2);

      // Another state's districts are not in this state's list.
      const tamilNadu = await placeId(country, 'TN');
      const tamilDistricts = await lookupPlaces(read(), { parentId: tamilNadu });
      expect(tamilDistricts.rows.map((row) => row.name)).toEqual(['Namakkal']);
      expect(tamilDistricts.rows.map((row) => row.id)).not.toContain(pune);

      // Search runs on the server.
      const found = await lookupPlaces(read(), { parentId: pune, search: 'har' });
      expect(found.rows.map((row) => row.name)).toEqual([]);
      const haveli = await lookupPlaces(read(), { parentId: pune, search: 'hav' });
      expect(haveli.rows.map((row) => row.name)).toEqual(['Haveli']);

      // A screen asking for the wrong level is told so.
      await expect(
        lookupPlaces(read(), { parentId: maharashtra, level: 'taluk' }),
      ).rejects.toMatchObject({ code: 'WRITE-001', fields: [{ field: 'level' }] });
      await expect(lookupPlaces(read(), { parentId: uuidv7() })).rejects.toMatchObject({
        code: 'WRITE-002',
      });

      const path = await lookupPlacePath(read(), pincodes.rows[0]?.id ?? '');
      expect(path.rows.map((row) => [row.levelName, row.name])).toEqual([
        ['Country', 'India'],
        ['State', 'Maharashtra'],
        ['District', 'Pune'],
        ['Taluk', 'Khed'],
        ['Pincode', '410501'],
      ]);
      await expect(lookupPlacePath(read(), uuidv7())).rejects.toMatchObject({ code: 'WRITE-002' });
    });

    it('lookups hide inactive places, and an inactive parent has no children to pick', async () => {
      await loadPlacePack(write(), { countryCode: 'IN' });
      const country = await india();
      const maharashtra = await placeId(country, 'MH');
      const nashik = await placeId(maharashtra, 'NSK');
      const pune = await placeId(maharashtra, 'PUN');
      const nashikTaluk = await placeId(nashik, 'NSKT');
      const pin = await placeId(nashikTaluk, '422001');

      // Leaf first, then upwards: a place with active children cannot be made inactive.
      await setActive(pin, false);
      await setActive(nashikTaluk, false);
      await setActive(nashik, false);
      const districts = await lookupPlaces(read(), { parentId: maharashtra });
      expect(districts.rows.map((row) => row.name)).toEqual(['Pune']);
      expect(districts.rows.map((row) => row.id)).toEqual([pune]);
      expect((await lookupPlaces(read(), { parentId: nashik })).rows).toEqual([]);

      const listed = await listPlaces(read(), { parentId: maharashtra, status: 'inactive' });
      expect(listed.rows.map((row) => row.name)).toEqual(['Nashik']);
      const everything = await listPlaces(read(), { parentId: maharashtra });
      expect(everything.total).toBe(2);
    });

    async function setActive(id: string, active: boolean) {
      const current = await currentPlace(id);
      return updatePlaceRecord(write(), id, {
        name: current.name,
        active,
        version: current.version,
      });
    }

    async function currentPlace(id: string) {
      const rows = await withScopedTransaction(database.app, authOf(admin()), resolver(), (tx) =>
        tx.select().from(place).where(eq(place.id, id)),
      );
      const row = rows[0];
      if (!row) {
        throw new Error('No such place');
      }
      return row;
    }

    it('a place with active children is not made inactive (WRITE-004); it is never deleted', async () => {
      await loadPlacePack(write(), { countryCode: 'IN' });
      const country = await india();
      const maharashtra = await placeId(country, 'MH');
      const current = await currentPlace(maharashtra);
      await expect(
        updatePlaceRecord(write(), maharashtra, {
          name: current.name,
          active: false,
          version: current.version,
        }),
      ).rejects.toMatchObject({
        code: 'WRITE-004',
        whereUsed: [
          {
            key: `${maharashtra}:reference.place-children`,
            label: '2 active places sit below it.',
          },
        ],
      });

      // A rename is still fine while it has children.
      const renamed = await updatePlaceRecord(write(), maharashtra, {
        name: 'Maharashtra State',
        active: true,
        version: current.version,
      });
      expect(renamed.data).toMatchObject({ name: 'Maharashtra State', version: 2 });

      // Reactivating under an inactive parent is refused.
      const nashik = await placeId(maharashtra, 'NSK');
      const nashikTaluk = await placeId(nashik, 'NSKT');
      const pin = await placeId(nashikTaluk, '422001');
      await setActive(pin, false);
      await setActive(nashikTaluk, false);
      await setActive(nashik, false);
      const taluk = await currentPlace(nashikTaluk);
      await expect(
        updatePlaceRecord(write(), nashikTaluk, {
          name: taluk.name,
          active: true,
          version: taluk.version,
        }),
      ).rejects.toMatchObject({
        code: 'WRITE-001',
        fields: [{ field: 'active', message: 'The parent is inactive. Make it active first.' }],
      });
      const district = await currentPlace(nashik);
      const back = await updatePlaceRecord(write(), nashik, {
        name: district.name,
        active: true,
        version: district.version,
      });
      expect(back.data.active).toBe(true);
    });

    it('adds a place under an active parent, one level down, with a code that is free there', async () => {
      await loadPlacePack(write(), { countryCode: 'IN' });
      const country = await india();
      const maharashtra = await placeId(country, 'MH');
      const pune = await placeId(maharashtra, 'PUN');
      const khed = await placeId(pune, 'KHED');
      const haveli = await placeId(pune, 'HVL');

      const added = await createPlace(write(), {
        parentId: khed,
        level: 'pincode',
        code: '410506',
        name: '410506',
      });
      expect(added.data).toMatchObject({
        level: 'pincode',
        levelName: 'Pincode',
        parentName: 'Khed',
        countryCode: 'IN',
        createdBy: admin().id,
      });
      // The same pincode may sit under two taluks.
      const twin = await createPlace(write(), {
        parentId: haveli,
        level: 'pincode',
        code: '410506',
        name: '410506',
      });
      expect(twin.data.parentName).toBe('Haveli');

      await expect(
        createPlace(write(), { parentId: khed, level: 'pincode', code: '410506', name: 'again' }),
      ).rejects.toMatchObject({
        code: 'WRITE-001',
        fields: [{ field: 'code', message: 'Already exists' }],
      });
      await expect(
        createPlace(write(), { parentId: khed, level: 'taluk', code: 'X', name: 'Skips' }),
      ).rejects.toMatchObject({ code: 'WRITE-001', fields: [{ field: 'level' }] });
      await expect(
        createPlace(write(), { parentId: country, level: 'pincode', code: 'P9', name: 'Too deep' }),
      ).rejects.toMatchObject({ code: 'WRITE-001', fields: [{ field: 'level' }] });
      const leaf = await placeId(khed, '410501');
      await expect(
        createPlace(write(), {
          parentId: leaf,
          level: 'pincode',
          code: 'Z1',
          name: 'Below a leaf',
        }),
      ).rejects.toMatchObject({ code: 'WRITE-001', fields: [{ field: 'level' }] });
      await expect(
        createPlace(write(), { parentId: uuidv7(), level: 'pincode', code: 'Z2', name: 'Nowhere' }),
      ).rejects.toMatchObject({ code: 'WRITE-001', fields: [{ field: 'parentId' }] });

      await setActive(leaf, false);
      await expect(
        createPlace(write(), {
          parentId: leaf,
          level: 'pincode',
          code: 'Z3',
          name: 'Under inactive',
        }),
      ).rejects.toMatchObject({ code: 'WRITE-001' });
      await setActive(await placeId(khed, '410505'), false);
      await setActive(added.data.id, false);
      await setActive(khed, false);
      await expect(
        createPlace(write(), { parentId: khed, level: 'pincode', code: '410599', name: '410599' }),
      ).rejects.toMatchObject({
        code: 'WRITE-001',
        fields: [{ field: 'parentId', message: 'The parent is inactive. Choose an active one.' }],
      });
    });

    it('administration of places needs the key and a corporate assignment', async () => {
      await loadPlacePack(write(), { countryCode: 'IN' });
      const branchUser = home().users.branch[0];
      if (!branchUser) {
        throw new Error('the fixture needs a branch user');
      }
      await expect(listPlaces(read(branchUser), {})).rejects.toMatchObject({ code: 'AUTH-005' });
      await expect(loadPlacePack(write(branchUser), { countryCode: 'IN' })).rejects.toMatchObject({
        code: 'AUTH-005',
      });
      await expect(
        loadPlacePack(write(admin(), ['master-data.place.view']), { countryCode: 'IN' }),
      ).rejects.toMatchObject({ code: 'AUTH-005' });
      const country = await india();
      expect((await lookupPlaces(read(branchUser), { parentId: country })).total).toBe(3);
    });

    it('keeps places of one tenant out of another', async () => {
      await loadPlacePack(write(), { countryCode: 'IN' });
      const other = away().users.corporate;
      expect((await lookupPlaces(read(other), {})).rows).toEqual([]);
      expect((await lookupPlaceLevels(read(other), { countryCode: 'IN' })).rows).toEqual([]);
    });
  });

  describe('units of measure', () => {
    it('the unit pickers read the unit master, mapped to the standard codes', async () => {
      const loaded = await loadStandardUnits(write());
      expect(loaded.data.created).toBeGreaterThan(25);
      expect(await loadStandardUnits(write())).toEqual({
        data: { created: 0, existing: loaded.data.created },
      });
      const tableCodes = (dimension: string) =>
        Object.keys(UNITS)
          .filter((code) => UNITS[code]?.dimension === dimension)
          .sort();
      const mass = await lookupUnits(read(), { dimension: 'mass', pageSize: 100 });
      expect(mass.rows.map((row) => row.code).sort()).toEqual(tableCodes('mass'));
      expect(mass.rows.find((row) => row.code === 'KGM')).toMatchObject({
        standardCode: 'KGM',
        dimension: 'mass',
        decimals: 6,
      });
      const feet = await lookupUnits(read(), { search: 'FTK' });
      expect(feet.rows[0]).toMatchObject({ code: 'FTK', dimension: 'area' });
      const percent = await lookupUnits(read(), { dimension: 'ratio' });
      expect(percent.rows.map((row) => row.standardCode).sort()).toEqual(tableCodes('ratio'));
      for (const dimension of unitDimensions) {
        const found = await lookupUnits(read(), { dimension, pageSize: 100 });
        expect(found.rows.map((row) => row.code).sort()).toEqual(tableCodes(dimension));
      }
    });

    it('adds a tenant unit mapped to a standard code', async () => {
      const bag = await createUnitOfMeasure(write(), {
        code: 'BAG',
        name: 'Bag',
        standardCode: 'XBG',
      });
      expect(bag.data).toMatchObject({
        code: 'BAG',
        standardCode: 'XBG',
        standardName: 'bag',
        dimension: 'pack',
        active: true,
        version: 1,
        createdBy: admin().id,
      });
      const pct = await createUnitOfMeasure(write(), {
        code: '%',
        name: 'Percent',
        standardCode: 'P1',
      });
      expect(pct.data.dimension).toBe('ratio');
      await expect(
        createUnitOfMeasure(write(), { code: 'bag', name: 'Again', standardCode: 'XBG' }),
      ).rejects.toMatchObject({
        code: 'WRITE-001',
        fields: [{ field: 'code', message: 'Already exists' }],
      });
      await expect(
        createUnitOfMeasure(write(), { code: 'ZZ', name: 'Nope', standardCode: 'ZZZ' }),
      ).rejects.toMatchObject({
        code: 'WRITE-001',
        fields: [{ field: 'standardCode', message: 'Unknown standard unit' }],
      });
    });

    it('a unit code is at most 5 characters', async () => {
      await expect(
        createUnitOfMeasure(write(), { code: 'SIXCHR', name: 'Too long', standardCode: 'KGM' }),
      ).rejects.toMatchObject({ code: 'WRITE-001', fields: [{ field: 'code' }] });
      const ok = await createUnitOfMeasure(write(), {
        code: 'FIVE5',
        name: 'Five',
        standardCode: 'KGM',
      });
      expect(ok.data.code).toBe('FIVE5');
      await expect(
        createUnitOfMeasure(write(), { code: '', name: 'Empty', standardCode: 'KGM' }),
      ).rejects.toMatchObject({ code: 'WRITE-001' });
    });

    it('an inactive unit leaves the lookup, and comes back when made active', async () => {
      const unit = await createUnitOfMeasure(write(), {
        code: 'KG',
        name: 'Kilogram',
        standardCode: 'KGM',
      });
      const off = await updateUnitOfMeasure(write(), unit.data.id, {
        name: 'Kilogram',
        active: false,
        version: 1,
      });
      expect(off.data.active).toBe(false);
      expect((await lookupUnits(read(), {})).rows).toEqual([]);
      expect((await listUnits(read(), { status: 'inactive' })).rows.map((row) => row.code)).toEqual(
        ['KG'],
      );
      const on = await updateUnitOfMeasure(write(), unit.data.id, {
        name: 'Kilogram',
        active: true,
        version: 2,
      });
      expect(on.data).toMatchObject({ active: true, version: 3, standardCode: 'KGM' });
      expect((await lookupUnits(read(), {})).rows.map((row) => row.code)).toEqual(['KG']);
      await expect(
        updateUnitOfMeasure(write(), unit.data.id, { name: 'Kilogram', active: true, version: 1 }),
      ).rejects.toMatchObject({ code: 'WRITE-003' });
    });

    it('administration of units needs the key and a corporate assignment', async () => {
      const branchUser = home().users.branch[0];
      if (!branchUser) {
        throw new Error('the fixture needs a branch user');
      }
      await expect(listUnits(read(branchUser), {})).rejects.toMatchObject({ code: 'AUTH-005' });
      await expect(
        createUnitOfMeasure(write(branchUser), {
          code: 'KG',
          name: 'Kilogram',
          standardCode: 'KGM',
        }),
      ).rejects.toMatchObject({ code: 'AUTH-005' });
      await expect(
        createUnitOfMeasure(write(admin(), ['master-data.unit-of-measure.view']), {
          code: 'KG',
          name: 'Kilogram',
          standardCode: 'KGM',
        }),
      ).rejects.toMatchObject({ code: 'AUTH-005' });
    });

    it('keeps the units of one tenant out of another', async () => {
      await loadStandardUnits(write());
      const other = away().users.corporate;
      expect((await lookupUnits(read(other), {})).rows).toEqual([]);
      expect((await listUnits(read(other), {})).total).toBe(0);
    });
  });

  describe('per-item unit conversions', () => {
    const item = uuidv7();

    async function bagAndKilo() {
      const bag = await createUnitOfMeasure(write(), {
        code: 'BAG',
        name: 'Bag',
        standardCode: 'XBG',
      });
      const kilo = await createUnitOfMeasure(write(), {
        code: 'KG',
        name: 'Kilogram',
        standardCode: 'KGM',
      });
      return { bag: bag.data, kilo: kilo.data };
    }

    it('holds the unit relation of an item as an exact positive number', async () => {
      const { bag, kilo } = await bagAndKilo();
      const created = await createConversion(write(), {
        itemId: item,
        fromUnitId: bag.id,
        toUnitId: kilo.id,
        factor: '50',
      });
      expect(created.data).toMatchObject({
        itemId: item,
        fromCode: 'BAG',
        toCode: 'KG',
        factor: '50.000000',
        active: true,
        version: 1,
        createdBy: admin().id,
      });
      // The stored factor drives the platform's own conversion: 3 bags of yarn is 150 kg.
      const converted = convertByFactor(
        quantity('3', 'XBG'),
        'KGM',
        created.data.factor,
        'half-up',
      );
      expect(converted.value).toBe('150.000000');

      const bad = ['0', '0.0', '-1', '1e3', '12.1234567', 'abc', '', '1234567890123456'];
      for (const factor of bad) {
        await expect(
          createConversion(write(), {
            itemId: uuidv7(),
            fromUnitId: bag.id,
            toUnitId: kilo.id,
            factor,
          }),
        ).rejects.toMatchObject({ code: 'WRITE-001', fields: [{ field: 'factor' }] });
      }
      await expect(
        createConversion(write(), {
          itemId: uuidv7(),
          fromUnitId: bag.id,
          toUnitId: kilo.id,
          factor: 50 as unknown as string,
        }),
      ).rejects.toMatchObject({ code: 'WRITE-001', fields: [{ field: 'factor' }] });
    });

    it('refuses a factor for units that already have a fixed relation', async () => {
      const gram = await createUnitOfMeasure(write(), {
        code: 'GM',
        name: 'Gram',
        standardCode: 'GRM',
      });
      const kilo = await createUnitOfMeasure(write(), {
        code: 'KG',
        name: 'Kilogram',
        standardCode: 'KGM',
      });
      await expect(
        createConversion(write(), {
          itemId: item,
          fromUnitId: gram.data.id,
          toUnitId: kilo.data.id,
          factor: '1000',
        }),
      ).rejects.toMatchObject({
        code: 'WRITE-001',
        fields: [{ field: 'factor', message: 'These units already have a fixed relation' }],
      });
    });

    it('refuses the same unit, an unknown or inactive unit, and a second conversion of the pair in either direction', async () => {
      const { bag, kilo } = await bagAndKilo();
      await expect(
        createConversion(write(), {
          itemId: item,
          fromUnitId: bag.id,
          toUnitId: bag.id,
          factor: '2',
        }),
      ).rejects.toMatchObject({
        code: 'WRITE-001',
        fields: [{ field: 'toUnitId', message: 'Choose a different unit' }],
      });
      await expect(
        createConversion(write(), {
          itemId: item,
          fromUnitId: uuidv7(),
          toUnitId: kilo.id,
          factor: '2',
        }),
      ).rejects.toMatchObject({ code: 'WRITE-001', fields: [{ field: 'fromUnitId' }] });
      await createConversion(write(), {
        itemId: item,
        fromUnitId: bag.id,
        toUnitId: kilo.id,
        factor: '50',
      });
      await expect(
        createConversion(write(), {
          itemId: item,
          fromUnitId: bag.id,
          toUnitId: kilo.id,
          factor: '40',
        }),
      ).rejects.toMatchObject({
        code: 'WRITE-001',
        fields: [{ field: 'toUnitId', message: 'Already exists' }],
      });
      await expect(
        createConversion(write(), {
          itemId: item,
          fromUnitId: kilo.id,
          toUnitId: bag.id,
          factor: '0.02',
        }),
      ).rejects.toMatchObject({
        code: 'WRITE-001',
        fields: [{ field: 'toUnitId', message: 'Already exists' }],
      });
      // Another item may have its own factor for the same pair.
      const other = await createConversion(write(), {
        itemId: uuidv7(),
        fromUnitId: bag.id,
        toUnitId: kilo.id,
        factor: '25',
      });
      expect(other.data.factor).toBe('25.000000');

      const tray = await createUnitOfMeasure(write(), {
        code: 'TRAY',
        name: 'Tray',
        standardCode: 'XPU',
      });
      await updateUnitOfMeasure(write(), tray.data.id, { name: 'Tray', active: false, version: 1 });
      await expect(
        createConversion(write(), {
          itemId: item,
          fromUnitId: tray.data.id,
          toUnitId: kilo.id,
          factor: '2',
        }),
      ).rejects.toMatchObject({ code: 'WRITE-001', fields: [{ field: 'fromUnitId' }] });
    });

    it('the lookup is active only and per item; a conversion is made inactive, not deleted', async () => {
      const { bag, kilo } = await bagAndKilo();
      const crate = await createUnitOfMeasure(write(), {
        code: 'CRT',
        name: 'Crate',
        standardCode: 'XCR',
      });
      const one = await createConversion(write(), {
        itemId: item,
        fromUnitId: bag.id,
        toUnitId: kilo.id,
        factor: '50',
      });
      const two = await createConversion(write(), {
        itemId: item,
        fromUnitId: crate.data.id,
        toUnitId: kilo.id,
        factor: '12.5',
      });
      await createConversion(write(), {
        itemId: uuidv7(),
        fromUnitId: bag.id,
        toUnitId: kilo.id,
        factor: '5',
      });

      expect(
        (await lookupConversions(read(), { itemId: item })).rows.map((row) => row.fromCode),
      ).toEqual(['BAG', 'CRT']);
      const off = await updateConversionRecord(write(), one.data.id, {
        factor: '50',
        active: false,
        version: 1,
      });
      expect(off.data).toMatchObject({ active: false, version: 2 });
      expect((await lookupConversions(read(), { itemId: item })).rows.map((row) => row.id)).toEqual(
        [two.data.id],
      );
      const admin1 = await listConversions(read(), { itemId: item, status: 'inactive' });
      expect(admin1.rows.map((row) => row.id)).toEqual([one.data.id]);
      expect((await listConversions(read(), {})).total).toBe(3);

      const changed = await updateConversionRecord(write(), two.data.id, {
        factor: '13',
        active: true,
        version: 1,
      });
      expect(changed.data).toMatchObject({ factor: '13.000000', version: 2 });
      await expect(
        updateConversionRecord(write(), two.data.id, { factor: '14', active: true, version: 1 }),
      ).rejects.toMatchObject({ code: 'WRITE-003' });
      await expect(
        updateConversionRecord(write(), uuidv7(), { factor: '14', active: true, version: 1 }),
      ).rejects.toMatchObject({ code: 'WRITE-002' });
      await expect(lookupConversions(read(), {})).rejects.toMatchObject({
        code: 'WRITE-001',
        fields: [{ field: 'itemId' }],
      });
    });

    it('a unit is not made inactive while an active conversion uses it (WRITE-004), then it is', async () => {
      const { bag, kilo } = await bagAndKilo();
      const conversion = await createConversion(write(), {
        itemId: item,
        fromUnitId: bag.id,
        toUnitId: kilo.id,
        factor: '50',
      });
      await expect(
        updateUnitOfMeasure(write(), bag.id, { name: 'Bag', active: false, version: 1 }),
      ).rejects.toMatchObject({
        code: 'WRITE-004',
        whereUsed: [
          {
            key: `${bag.id}:reference.unit-conversions`,
            label: '1 active item unit conversions use it.',
          },
        ],
      });
      // Renaming is fine while it is in use.
      const renamed = await updateUnitOfMeasure(write(), bag.id, {
        name: 'Yarn bag',
        active: true,
        version: 1,
      });
      expect(renamed.data.name).toBe('Yarn bag');
      await updateConversionRecord(write(), conversion.data.id, {
        factor: '50',
        active: false,
        version: 1,
      });
      const off = await updateUnitOfMeasure(write(), bag.id, {
        name: 'Yarn bag',
        active: false,
        version: 2,
      });
      expect(off.data.active).toBe(false);
      // An inactive unit stops the conversion coming back.
      await expect(
        updateConversionRecord(write(), conversion.data.id, {
          factor: '50',
          active: true,
          version: 2,
        }),
      ).rejects.toMatchObject({ code: 'WRITE-001', fields: [{ field: 'active' }] });
    });

    it('administration of conversions needs the key and a corporate assignment', async () => {
      const { bag, kilo } = await bagAndKilo();
      const branchUser = home().users.branch[0];
      if (!branchUser) {
        throw new Error('the fixture needs a branch user');
      }
      await expect(listConversions(read(branchUser), {})).rejects.toMatchObject({
        code: 'AUTH-005',
      });
      await expect(
        createConversion(write(branchUser), {
          itemId: item,
          fromUnitId: bag.id,
          toUnitId: kilo.id,
          factor: '50',
        }),
      ).rejects.toMatchObject({ code: 'AUTH-005' });
      await createConversion(write(), {
        itemId: item,
        fromUnitId: bag.id,
        toUnitId: kilo.id,
        factor: '50',
      });
      expect((await lookupConversions(read(branchUser), { itemId: item })).total).toBe(1);
    });

    it('keeps the conversions of one tenant out of another', async () => {
      const { bag, kilo } = await bagAndKilo();
      await createConversion(write(), {
        itemId: item,
        fromUnitId: bag.id,
        toUnitId: kilo.id,
        factor: '50',
      });
      const other = away().users.corporate;
      expect((await lookupConversions(read(other), { itemId: item })).rows).toEqual([]);
      await expect(
        createConversion(write(other), {
          itemId: item,
          fromUnitId: bag.id,
          toUnitId: kilo.id,
          factor: '50',
        }),
      ).rejects.toMatchObject({ code: 'WRITE-001', fields: [{ field: 'fromUnitId' }] });
    });
  });

  it('loads the standard data in any order without touching the other tenant', async () => {
    await standardData();
    const other = away().users.corporate;
    await standardData(other);
    const mine = await listGlobalLists(read());
    const theirs = await listGlobalLists(read(other));
    expect(mine.rows).toEqual(theirs.rows);
    expect((await findListByCode(admin(), 'GTM'))?.id).not.toBe(
      (await findListByCode(other, 'GTM'))?.id,
    );
    expect(await valueExists(admin(), 'GTM', 'MG')).toBe(true);
  });

  async function findListByCode(user: SeededUser, code: string) {
    return scoped(user, (tx) => findList(tx, code));
  }

  async function valueExists(user: SeededUser, listCode: string, code: string): Promise<boolean> {
    return scoped(user, async (tx) => {
      const list = await findList(tx, listCode);
      return list ? (await findValueByCode(tx, list.id, code)) !== null : false;
    });
  }
});

function scoped<T>(user: SeededUser, run: (tx: AppDatabase) => Promise<T>): Promise<T> {
  return withScopedTransaction(database.app, authOf(user), orgScopeResolver(database.app), run);
}

function home(): SeededTenant {
  const tenant = database.fixture.tenants[0];
  if (!tenant) {
    throw new Error('the fixture needs a tenant');
  }
  return tenant;
}

function away(): SeededTenant {
  const tenant = database.fixture.tenants[1];
  if (!tenant) {
    throw new Error('the fixture needs a second tenant');
  }
  return tenant;
}

function authOf(user: SeededUser): VerifiedAuthContext {
  return { tenantId: user.tenantId, userId: user.id, assignment: user.assignment };
}

function stampOf(user: SeededUser): WriteStamp {
  return { tenantId: user.tenantId, actorId: user.id, at: new Date(), version: 1 };
}

function listSubject(): TenantIsolationSubject {
  return {
    name: 'reference.global_list',
    schema: 'reference',
    table: 'global_list',
    ownership: 'tenant',
    insertOwn: async (tx, tenant) => {
      const id = uuidv7();
      await insertList(tx, {
        id,
        code: 'ISO',
        name: 'Isolation',
        requiresGroup: false,
        stamp: stampOf(tenant.users.corporate),
      });
      return id;
    },
    readById: async (tx, id) =>
      (await tx.select().from(globalList).where(eq(globalList.id, id)))[0],
    updateById: async (tx, id) =>
      (
        await tx
          .update(globalList)
          .set({ name: 'Touched' })
          .where(eq(globalList.id, id))
          .returning({ id: globalList.id })
      ).length,
    insertForeign: async (tx, actor, victim) => {
      await tx.insert(globalList).values({
        id: uuidv7(),
        ...stampInsert({ ...stampOf(actor.users.corporate), tenantId: victim.id }),
        code: 'FOREIGN',
        name: 'Foreign',
      });
    },
  };
}

function valueSubject(): TenantIsolationSubject {
  return {
    name: 'reference.global_value',
    schema: 'reference',
    table: 'global_value',
    ownership: 'tenant',
    insertOwn: async (tx, tenant) => {
      const stamp = stampOf(tenant.users.corporate);
      const listId = uuidv7();
      await insertList(tx, {
        id: listId,
        code: 'ISO',
        name: 'Isolation',
        requiresGroup: false,
        stamp,
      });
      const id = uuidv7();
      await insertValue(tx, {
        id,
        listId,
        code: 'V',
        name: 'Value',
        sequence: 1,
        remarks: null,
        groupCode: null,
        stamp,
      });
      return id;
    },
    readById: async (tx, id) =>
      (await tx.select().from(globalValue).where(eq(globalValue.id, id)))[0],
    updateById: async (tx, id) =>
      (
        await tx
          .update(globalValue)
          .set({ name: 'Touched' })
          .where(eq(globalValue.id, id))
          .returning({ id: globalValue.id })
      ).length,
    insertForeign: async (tx, actor, victim) => {
      await tx.insert(globalValue).values({
        id: uuidv7(),
        ...stampInsert({ ...stampOf(actor.users.corporate), tenantId: victim.id }),
        listId: uuidv7(),
        code: 'FOREIGN',
        name: 'Foreign',
      });
    },
  };
}

function levelSubject(): TenantIsolationSubject {
  return {
    name: 'reference.place_level',
    schema: 'reference',
    table: 'place_level',
    ownership: 'tenant',
    insertOwn: async (tx, tenant) => {
      const id = uuidv7();
      await insertLevel(tx, {
        id,
        level: { countryCode: 'XX', key: 'country', depth: 0, name: 'Country', placeType: null },
        stamp: stampOf(tenant.users.corporate),
      });
      return id;
    },
    readById: async (tx, id) =>
      (await tx.select().from(placeLevel).where(eq(placeLevel.id, id)))[0],
    updateById: async (tx, id) =>
      (
        await tx
          .update(placeLevel)
          .set({ name: 'Touched' })
          .where(eq(placeLevel.id, id))
          .returning({ id: placeLevel.id })
      ).length,
    insertForeign: async (tx, actor, victim) => {
      await tx.insert(placeLevel).values({
        id: uuidv7(),
        ...stampInsert({ ...stampOf(actor.users.corporate), tenantId: victim.id }),
        countryCode: 'XX',
        key: 'country',
        depth: 0,
        name: 'Foreign',
      });
    },
  };
}

function placeSubject(): TenantIsolationSubject {
  return {
    name: 'reference.place',
    schema: 'reference',
    table: 'place',
    ownership: 'tenant',
    insertOwn: async (tx, tenant) => {
      const stamp = stampOf(tenant.users.corporate);
      await insertLevel(tx, {
        id: uuidv7(),
        level: { countryCode: 'XX', key: 'country', depth: 0, name: 'Country', placeType: null },
        stamp,
      });
      const id = uuidv7();
      await insertPlace(tx, {
        id,
        countryCode: 'XX',
        level: 'country',
        parentId: null,
        code: 'XX',
        name: 'Isolation',
        stamp,
      });
      return id;
    },
    readById: async (tx, id) => (await tx.select().from(place).where(eq(place.id, id)))[0],
    updateById: async (tx, id) =>
      (
        await tx
          .update(place)
          .set({ name: 'Touched' })
          .where(eq(place.id, id))
          .returning({ id: place.id })
      ).length,
    insertForeign: async (tx, actor, victim) => {
      await tx.insert(place).values({
        id: uuidv7(),
        ...stampInsert({ ...stampOf(actor.users.corporate), tenantId: victim.id }),
        countryCode: 'XX',
        level: 'country',
        code: 'FOREIGN',
        name: 'Foreign',
      });
    },
  };
}

function unitSubject(): TenantIsolationSubject {
  return {
    name: 'reference.unit_of_measure',
    schema: 'reference',
    table: 'unit_of_measure',
    ownership: 'tenant',
    insertOwn: async (tx, tenant) => {
      const id = uuidv7();
      await insertUnit(tx, {
        id,
        code: 'ISO',
        name: 'Isolation',
        standardCode: 'KGM',
        stamp: stampOf(tenant.users.corporate),
      });
      return id;
    },
    readById: async (tx, id) =>
      (await tx.select().from(unitOfMeasure).where(eq(unitOfMeasure.id, id)))[0],
    updateById: async (tx, id) =>
      (
        await tx
          .update(unitOfMeasure)
          .set({ name: 'Touched' })
          .where(eq(unitOfMeasure.id, id))
          .returning({ id: unitOfMeasure.id })
      ).length,
    insertForeign: async (tx, actor, victim) => {
      await tx.insert(unitOfMeasure).values({
        id: uuidv7(),
        ...stampInsert({ ...stampOf(actor.users.corporate), tenantId: victim.id }),
        code: 'FOR',
        name: 'Foreign',
        standardCode: 'KGM',
      });
    },
  };
}

function conversionSubject(): TenantIsolationSubject {
  return {
    name: 'reference.unit_conversion',
    schema: 'reference',
    table: 'unit_conversion',
    ownership: 'tenant',
    insertOwn: async (tx, tenant) => {
      const stamp = stampOf(tenant.users.corporate);
      const from = uuidv7();
      const to = uuidv7();
      await insertUnit(tx, { id: from, code: 'BAG', name: 'Bag', standardCode: 'XBG', stamp });
      await insertUnit(tx, { id: to, code: 'KG', name: 'Kilogram', standardCode: 'KGM', stamp });
      const id = uuidv7();
      await insertConversion(tx, {
        id,
        itemId: uuidv7(),
        fromUnitId: from,
        toUnitId: to,
        factor: '50',
        stamp,
      });
      return id;
    },
    readById: async (tx, id) =>
      (await tx.select().from(unitConversion).where(eq(unitConversion.id, id)))[0],
    updateById: async (tx, id) =>
      (
        await tx
          .update(unitConversion)
          .set({ factor: '2' })
          .where(eq(unitConversion.id, id))
          .returning({ id: unitConversion.id })
      ).length,
    insertForeign: async (tx, actor, victim) => {
      await tx.insert(unitConversion).values({
        id: uuidv7(),
        ...stampInsert({ ...stampOf(actor.users.corporate), tenantId: victim.id }),
        itemId: uuidv7(),
        fromUnitId: uuidv7(),
        toUnitId: uuidv7(),
        factor: '2',
      });
    },
  };
}
