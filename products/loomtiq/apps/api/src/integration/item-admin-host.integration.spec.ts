import 'reflect-metadata';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { pgSchema, text, uuid } from 'drizzle-orm/pg-core';
import { permissionKey } from '@loomtiq/auth';
import type { ItemDetail, ItemImportPreview } from '@loomtiq/contracts';
import { uuidv7, withTenantTransaction } from '@loomtiq/db';
import { itemView } from '@loomtiq/master-data';
import { orgScopeResolver } from '@loomtiq/org';
import { createTestIssuer, useTestDatabase, type TestIssuer } from '@loomtiq/testing';
import { seedDemo } from '../demo/seed';
import { apparelEditionAt, editedApparelPack } from '../modules/edited-pack-support';
import { readEnglishMessages } from '../modules/pack-source';
import { registeredPermissions } from '../permissions';
import { hostUsers, startHostApiOn } from './host-support';

const database = useTestDatabase();
const ITEMS = '/v1/master-data/items';

const packAttributes = ['attr_a', 'attr_b'].map((code) => ({
  code,
  messageKey: `pack.sample.attribute.${code}`,
  appliesTo: ['item'],
  valueType: 'text',
}));
const packClasses = [
  {
    code: 'class_a',
    messageKey: 'pack.sample.class.class_a',
    requiredAttributes: ['attr_a', 'attr_b'],
  },
  { code: 'class_b', messageKey: 'pack.sample.class.class_b' },
];
const packWords = {
  'pack.sample.attribute.attr_a': 'Attribute A',
  'pack.sample.attribute.attr_b': 'Attribute B',
  'pack.sample.class.class_a': 'Class A',
  'pack.sample.class.class_b': 'Class B',
};
const attributeValues = [
  { code: 'attr_a', value: 'First value', unit: null },
  { code: 'attr_b', value: 'Second value', unit: null },
];

/** The apparel pack with two classes and an attribute with neutral codes. */
function packWithItemClasses(): string {
  const packRoot = editedApparelPack([]);
  const writeJson = (file: string, content: object) => {
    writeFileSync(join(packRoot, file), JSON.stringify(content));
  };
  mkdirSync(join(packRoot, 'master-data'));
  writeJson('master-data/attribute-definitions.json', { attributes: packAttributes });
  writeJson('master-data/item-classes.json', { classes: packClasses });
  writeJson('i18n/en.json', { ...readEnglishMessages(packRoot), ...packWords });
  return packRoot;
}

interface Reply {
  status: number;
  body: { ['data']?: unknown; code?: string; fields?: { field: string; message: string }[] };
}

/** Read-only probe of the class on inventory's own copy of an item. */
const itemCopyProbe = pgSchema('inventory').table('item_copy', {
  id: uuid('id').notNull(),
  itemClass: text('item_class'),
});

describe('item administration through the running API', () => {
  const packRoot = packWithItemClasses();
  let issuer: TestIssuer;
  let app: INestApplication | undefined;
  let baseUrl: string;
  const { makeOwner, makeUser } = hostUsers(database, () => issuer);

  beforeAll(async () => {
    issuer = await createTestIssuer();
  });

  beforeEach(async () => {
    await database.reset();
    ({ app, baseUrl } = await startHostApiOn({
      database,
      issuer,
      resolver: orgScopeResolver(database.app),
      edition: apparelEditionAt(packRoot),
    }));
  });

  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  afterAll(() => {
    rmSync(packRoot, { recursive: true, force: true });
  });

  /** An owner of the tenant, and the units and items of the demo in it. */
  async function ownerOf(tenant = database.fixture.tenants[0]) {
    const owner = await makeOwner(tenant);
    const seeded = await seedDemo({
      db: database.app,
      resolver: orgScopeResolver(database.app),
      tenantId: owner.tenantId,
      userId: owner.id,
      granted: new Set(registeredPermissions.map(permissionKey)),
    });
    const bearer = await issuer.issueAccessToken({ ...owner, loginId: 'DEMO-OWN' });
    return { owner, branchId: seeded.branchId, bearer };
  }

  async function send(
    bearer: string,
    { method = 'GET', path, body }: { method?: string; path: string; body?: object },
  ): Promise<Reply> {
    const isUpload = body instanceof FormData;
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${bearer}`,
        ...(body && !isUpload ? { 'content-type': 'application/json' } : {}),
      },
      ...(body ? { body: isUpload ? body : JSON.stringify(body) } : {}),
    });
    return { status: response.status, body: (await response.json()) as Reply['body'] };
  }

  /** A new item of `class_a`, in the base unit of an item of the demo. */
  async function newItem(bearer: string, changed: object = {}) {
    const { body } = await send(bearer, { path: ITEMS });
    const [demoItem] = (body['data'] as { rows: { baseUnitId: string }[] }).rows;
    return {
      code: 'NEW-1',
      name: 'New item',
      baseUnitId: demoItem?.baseUnitId,
      baseDecimals: 0,
      itemClass: 'class_a',
      attributes: attributeValues,
      ...changed,
    };
  }

  async function createdItem(bearer: string): Promise<ItemDetail> {
    const created = await send(bearer, {
      method: 'POST',
      path: ITEMS,
      body: await newItem(bearer),
    });
    expect(created.status).toBe(200);
    return created.body['data'] as ItemDetail;
  }

  it('#1465 TC1 reads back a created item with its class and its value', async () => {
    const { bearer } = await ownerOf();

    const { id } = await createdItem(bearer);

    const { body } = await send(bearer, { path: `${ITEMS}/${id}` });
    expect(body['data']).toMatchObject({
      code: 'NEW-1',
      itemClass: 'class_a',
      attributes: [
        { code: 'attr_a', from: 'item', valueType: 'text', value: 'First value' },
        { code: 'attr_b', from: 'item', valueType: 'text', value: 'Second value' },
      ],
    });
  });

  it('#1465 TC2 refuses an item without the attributes its class requires, naming each', async () => {
    const { bearer } = await ownerOf();

    const reply = await send(bearer, {
      method: 'POST',
      path: ITEMS,
      body: await newItem(bearer, { attributes: [] }),
    });

    expect(reply).toMatchObject({
      status: 400,
      body: {
        code: 'WRITE-001',
        fields: [{ field: 'attributes.attr_a' }, { field: 'attributes.attr_b' }],
      },
    });
  });

  async function copiedClassOf(owner: { id: string; tenantId: string }, itemId: string) {
    const context = {
      tenantId: owner.tenantId,
      userId: owner.id,
      branchIds: [],
      companyIds: [],
    };
    const [copy] = await withTenantTransaction(database.app, context, (tx) =>
      tx.select().from(itemCopyProbe).where(eq(itemCopyProbe.id, itemId)),
    );
    return copy?.itemClass;
  }

  it('#1465 TC3 gives a changed class to the copy that the stock queries read', async () => {
    const { owner, bearer } = await ownerOf();
    const { id, name, version } = await createdItem(bearer);
    expect(await copiedClassOf(owner, id)).toBe('class_a');

    const changed = await send(bearer, {
      method: 'PATCH',
      path: `${ITEMS}/${id}`,
      body: { name, active: true, itemClass: 'class_b', version },
    });

    expect(changed.status).toBe(200);
    expect(await copiedClassOf(owner, id)).toBe('class_b');
  });

  it('#1465 TC4 refuses a save by someone who may only look', async () => {
    const { bearer, branchId } = await ownerOf();
    const viewer = await makeUser('VIEW-1', [permissionKey(itemView)], branchId);

    const reply = await send(await viewer.token(), {
      method: 'POST',
      path: ITEMS,
      body: await newItem(bearer),
    });

    expect(reply).toMatchObject({ status: 403, body: { code: 'AUTH-005' } });
  });

  it('#1465 TC5 answers the classes and attributes of the pack with English labels', async () => {
    const { bearer } = await ownerOf();

    const { body } = await send(bearer, { path: '/v1/master-data/item-definitions' });

    const plainText = { appliesTo: ['item'], valueType: 'text', unit: null, allowedValues: [] };
    expect(body['data']).toEqual({
      classes: [
        { code: 'class_a', label: 'Class A', required: ['attr_a', 'attr_b'] },
        { code: 'class_b', label: 'Class B', required: [] },
      ],
      attributes: [
        { code: 'attr_a', label: 'Attribute A', ...plainText },
        { code: 'attr_b', label: 'Attribute B', ...plainText },
      ],
    });
  });

  it('#1465 TC6 hides an item and its values from another tenant', async () => {
    const { bearer } = await ownerOf();
    const { id } = await createdItem(bearer);
    const other = await ownerOf(database.fixture.tenants[1]);

    const detail = await send(other.bearer, { path: `${ITEMS}/${id}` });
    const list = await send(other.bearer, { path: `${ITEMS}?search=NEW-1` });

    expect(detail).toMatchObject({ status: 404, body: { code: 'WRITE-002' } });
    expect(list.body['data']).toMatchObject({ rows: [] });
  });

  it('#1465 TC7 still answers the status route', async () => {
    const { bearer } = await ownerOf();

    expect(await send(bearer, { path: '/v1/master-data' })).toMatchObject({ status: 200 });
  });

  it('#1465 TC8 finds an active unit of a file row by its code, and saves its id', async () => {
    const { bearer } = await ownerOf();
    const lines = ['code,name,base_unit,base_decimals', 'FILE-1,From a file,MTR,0'];
    const upload = (path: string, payload: object, rows = lines) => {
      const form = new FormData();
      form.append('payload', JSON.stringify({ fileFormat: 'csv', ...payload }));
      form.append('file', new Blob([rows.join('\n')]), 'items.csv');
      return send(bearer, { method: 'POST', path, body: form });
    };

    await retireNewUnit(bearer, 'OLD');
    const retiredUnit = [lines[0] ?? '', 'FILE-2,Other,OLD,0'];
    const refused = await upload(`${ITEMS}/import/preview`, {}, retiredUnit);
    const committed = await upload(`${ITEMS}/import`, { commandId: uuidv7() });

    expect((refused.body['data'] as ItemImportPreview).rows[0]?.refusals).toMatchObject([
      { column: 'base_unit' },
    ]);
    const [saved] = (committed.body['data'] as { items: { id: string }[] }).items;
    const { body } = await send(bearer, { path: `${ITEMS}/${saved?.id ?? ''}` });
    expect(body['data']).toMatchObject({ code: 'FILE-1', baseUnitId: await metreIdOf(bearer) });
  });

  async function retireNewUnit(bearer: string, code: string): Promise<void> {
    const path = '/v1/master-data/reference/units';
    const name = 'Retired unit';
    const created = await send(bearer, {
      method: 'POST',
      path,
      body: { code, name, standardCode: 'H87' },
    });
    const { id, version } = created.body['data'] as { id: string; version: number };
    const retired = await send(bearer, {
      method: 'PATCH',
      path: `${path}/${id}`,
      body: { name, active: false, version },
    });
    expect(retired.status).toBe(200);
  }

  /** The unit `MTR` as the unit picker of the screens gives it. */
  async function metreIdOf(bearer: string): Promise<string | undefined> {
    const { body } = await send(bearer, {
      path: '/v1/master-data/reference/lookups/units?search=MTR',
    });
    const { rows } = body['data'] as { rows: { id: string; code: string }[] };
    return rows.find(({ code }) => code === 'MTR')?.id;
  }
});
