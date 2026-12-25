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
const UNITS = '/v1/master-data/reference/units';
const FILE_HEADERS = 'code,name,base_unit,base_decimals';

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

/** The apparel pack with two item classes and two attributes, with neutral codes. */
function packWithItemClasses(): string {
  const packRoot = editedApparelPack([]);
  const writeJson = (file: string, content: object) => {
    writeFileSync(join(packRoot, file), JSON.stringify(content));
  };
  mkdirSync(join(packRoot, 'master-data'), { recursive: true });
  writeJson('master-data/attribute-definitions.json', { attributes: packAttributes });
  writeJson('master-data/item-classes.json', { classes: packClasses });
  writeJson('i18n/en.json', { ...readEnglishMessages(packRoot), ...packWords });
  return packRoot;
}

interface Reply {
  status: number;
  body: { ['data']?: unknown; code?: string; fields?: { field: string; message: string }[] };
}

interface Sent {
  method?: 'GET' | 'POST' | 'PATCH';
  path: string;
  body?: object;
}

interface Upload {
  path: string;
  payload: object;
  row: string;
}

const jsonContent = { 'content-type': 'application/json' };

/** Read-only probe of the class on inventory's own copy of an item. */
const itemCopyProbe = pgSchema('inventory').table('item_copy', {
  id: uuid('id').notNull(),
  itemClass: text('item_class'),
});

/** The database context of a user of the whole tenant. */
function contextOf(owner: { id: string; tenantId: string }) {
  return {
    tenantId: owner.tenantId,
    userId: owner.id,
    branchIds: [],
    companyIds: [],
  };
}

/** Read-only probe of the branches of the demo. */
const branchProbe = pgSchema('org').table('branch', { id: uuid('id').notNull() });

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

  /** Seeds the demo in the tenant and signs in its owner. Without a `tenant`, it is the demo's. */
  async function seededOwner(tenant?: { id: string }) {
    const owner = await makeOwner(tenant);
    await seedDemo({
      db: database.app,
      resolver: orgScopeResolver(database.app),
      tenantId: owner.tenantId,
      userId: owner.id,
      granted: new Set(registeredPermissions.map(permissionKey)),
    });
    const bearer = await issuer.issueAccessToken({ ...owner, loginId: 'DEMO-OWN' });
    return { owner, bearer };
  }

  async function send(bearer: string, { method = 'GET', path, body }: Sent): Promise<Reply> {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: { authorization: `Bearer ${bearer}`, ...(body ? jsonContent : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: response.status, body: (await response.json()) as Reply['body'] };
  }

  /** What a setup step answers; a refusal names the request and the server's answer. */
  async function step<T>(bearer: string, request: Sent): Promise<T> {
    const { status, body } = await send(bearer, request);
    if (status !== 200) {
      throw new Error(`${request.path} answered ${status}: ${JSON.stringify(body)}`);
    }
    return body['data'] as T;
  }

  /** Sends a file of items with one row. */
  async function upload(bearer: string, { path, payload, row }: Upload): Promise<Reply> {
    const form = new FormData();
    const formats = { fileFormat: 'csv', decimalSeparator: '.', dateFormat: 'YYYY-MM-DD' };
    form.append('payload', JSON.stringify({ ...formats, ...payload }));
    form.append(
      'file',
      new Blob([
        `${FILE_HEADERS}
${row}`,
      ]),
      'items.csv',
    );
    const headers = { authorization: `Bearer ${bearer}` };
    const response = await fetch(`${baseUrl}${path}`, { method: 'POST', headers, body: form });
    return { status: response.status, body: (await response.json()) as Reply['body'] };
  }

  /** A new item of `class_a`, in the base unit of an item of the demo. */
  async function newItem(bearer: string, changed: object = {}) {
    const { rows } = await step<{ rows: { baseUnitId: string }[] }>(bearer, { path: ITEMS });
    const [demoItem] = rows;
    if (!demoItem) {
      throw new Error('#1465 needs an item of the demo');
    }
    return {
      code: 'NEW-1',
      name: 'New item',
      baseUnitId: demoItem.baseUnitId,
      baseDecimals: 0,
      itemClass: 'class_a',
      attributes: attributeValues,
      ...changed,
    };
  }

  async function createdItem(bearer: string): Promise<ItemDetail> {
    return step<ItemDetail>(bearer, {
      method: 'POST',
      path: ITEMS,
      body: await newItem(bearer),
    });
  }

  it('#1465 TC1 reads back a created item with its class and its values', async () => {
    const { bearer } = await seededOwner();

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
    const { bearer } = await seededOwner();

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
    const [copy] = await withTenantTransaction(database.app, contextOf(owner), (tx) =>
      tx.select().from(itemCopyProbe).where(eq(itemCopyProbe.id, itemId)),
    );
    return copy?.itemClass;
  }

  it('#1465 TC3 gives a changed class to the copy that the stock queries read', async () => {
    const { owner, bearer } = await seededOwner();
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
    const { bearer } = await seededOwner();
    const viewer = await makeUser('VIEW-1', [permissionKey(itemView)]);
    const viewerBearer = await viewer.token();
    expect(await send(viewerBearer, { path: ITEMS })).toMatchObject({ status: 200 });

    const reply = await send(viewerBearer, {
      method: 'POST',
      path: ITEMS,
      body: await newItem(bearer),
    });

    expect(reply).toMatchObject({ status: 403, body: { code: 'AUTH-005' } });
  });

  it('#1465 TC4 refuses the items and their definitions to a user of one branch', async () => {
    const { owner } = await seededOwner();
    const [branch] = await withTenantTransaction(database.app, contextOf(owner), (tx) =>
      tx.select().from(branchProbe).limit(1),
    );
    const user = await makeUser('BRANCH-1', [permissionKey(itemView)], branch?.id);
    const bearer = await user.token();

    for (const path of [ITEMS, '/v1/master-data/item-definitions']) {
      const reply = await send(bearer, { path });
      expect(reply, path).toMatchObject({ status: 403, body: { code: 'AUTH-005' } });
    }
  });

  it('#1465 TC5 answers the classes and attributes of the pack with English labels', async () => {
    const { bearer } = await seededOwner();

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
    const { bearer } = await seededOwner();
    const { id } = await createdItem(bearer);
    const otherTenant = database.fixture.tenants[1];
    if (!otherTenant) {
      throw new Error('#1465 TC6 needs a second tenant');
    }
    const other = await seededOwner(otherTenant);

    const detail = await send(other.bearer, { path: `${ITEMS}/${id}` });
    const list = await send(other.bearer, { path: `${ITEMS}?search=NEW-1` });

    expect(detail).toMatchObject({ status: 404, body: { code: 'WRITE-002' } });
    expect(list.body['data']).toMatchObject({ rows: [] });
  });

  it('#1465 TC7 still answers the status route', async () => {
    const { bearer } = await seededOwner();

    expect(await send(bearer, { path: '/v1/master-data' })).toMatchObject({ status: 200 });
  });

  it('#1465 TC8 saves the id of the unit that a file row names by its code', async () => {
    const { bearer } = await seededOwner();

    const committed = await upload(bearer, {
      path: `${ITEMS}/import`,
      payload: { commandId: uuidv7() },
      row: 'FILE-1,From a file,MTR,0',
    });

    expect(committed.status).toBe(200);
    const [saved] = (committed.body['data'] as { items: { id: string }[] }).items;
    const item = await step<ItemDetail>(bearer, { path: `${ITEMS}/${saved?.id}` });
    expect(item).toMatchObject({ code: 'FILE-1', baseUnitId: await metreIdOf(bearer) });
  });

  it('#1465 TC8 refuses a file row whose unit is retired', async () => {
    const { bearer } = await seededOwner();
    await addRetiredUnit(bearer, 'OLD');

    const { body } = await upload(bearer, {
      path: `${ITEMS}/import/preview`,
      payload: {},
      row: 'FILE-1,From a file,OLD,0',
    });

    const [row] = (body['data'] as ItemImportPreview).rows;
    expect(row?.refusals).toMatchObject([{ code: 'reference', field: 'base_unit', value: 'OLD' }]);
  });

  async function addRetiredUnit(bearer: string, code: string): Promise<void> {
    const name = 'Retired unit';
    const { id, version } = await step<{ id: string; version: number }>(bearer, {
      method: 'POST',
      path: UNITS,
      body: { code, name, standardCode: 'H87' },
    });
    await step(bearer, {
      method: 'PATCH',
      path: `${UNITS}/${id}`,
      body: { name, active: false, version },
    });
  }

  /** The unit `MTR` as the unit picker of the screens gives it. */
  async function metreIdOf(bearer: string): Promise<string | undefined> {
    const { rows } = await step<{ rows: { id: string; code: string }[] }>(bearer, {
      path: '/v1/master-data/reference/lookups/units?search=MTR',
    });
    return rows.find(({ code }) => code === 'MTR')?.id;
  }
});
