import { NestFactory } from '@nestjs/core';
import type { INestApplication } from '@nestjs/common';
import { itemImportLimits } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { MasterDataModule } from '../../index';
import type { ItemRequest } from '../../api/request';
import { admin, countItems, database, itemAdminDeps, requestOf } from './helpers';
import { csvBytes, importDefinitions, unitsByCodesOf } from './item-import-fixtures';

const ROUTE = '/master-data/items/import';

let app: INestApplication;

/** The host's sign-in guard fills the principal. Here every request is the corporate user's. */
async function startApp(): Promise<INestApplication> {
  const deps = { ...itemAdminDeps(importDefinitions), unitsByCodes: unitsByCodesOf() };
  const started = await NestFactory.create(MasterDataModule.register(deps), { logger: false });
  started.use((request: ItemRequest, _response: unknown, next: () => void) => {
    Object.assign(request, requestOf(admin()));
    next();
  });
  await started.listen(0, '127.0.0.1');
  return started;
}

async function upload(path: string, payload: object, fileBytes: Uint8Array) {
  const form = new FormData();
  form.set('payload', JSON.stringify(payload));
  form.set('file', new Blob([Buffer.from(fileBytes)]), 'items.csv');
  return fetch(`${await app.getUrl()}${path}`, { method: 'POST', body: form });
}

describe('item import routes', () => {
  beforeAll(async () => {
    app = await startApp();
  }, 60_000);

  beforeEach(async () => {
    await database.reset();
  });

  afterAll(async () => {
    await app.close();
  });

  it('#1468 TC1 previews and then saves an uploaded file', async () => {
    const file = csvBytes('A-1,One,KG,0,class_a,x');

    const preview = await upload(`${ROUTE}/preview`, { fileFormat: 'csv' }, file);
    const saved = await upload(ROUTE, { fileFormat: 'csv', commandId: uuidv7() }, file);

    expect(preview.status).toBe(200);
    expect(await preview.json()).toHaveProperty('data.readyCount', 1);
    expect(saved.status).toBe(200);
    expect(await saved.json()).toHaveProperty('data.items.0.code', 'A-1');
    expect(await countItems(admin())).toBe(1);
  });

  it('#1468 TC5 refuses a file over the limit, naming the limit', async () => {
    const tooLarge = new Uint8Array(itemImportLimits.fileBytesMax + 1);

    const response = await upload(`${ROUTE}/preview`, { fileFormat: 'csv' }, tooLarge);

    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({
      code: 'item_file_too_large',
      fields: [{ field: 'file', message: 'The file is larger than 2 MB.' }],
    });
  });

  it('#1468 TC5 refuses a request that is no form upload', async () => {
    const response = await fetch(`${await app.getUrl()}${ROUTE}/preview`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ fileFormat: 'csv' }),
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'file', message: expect.stringContaining('multipart form data') }],
    });
  });

  it('#1468 TC6 downloads the template as a workbook', async () => {
    const response = await fetch(`${await app.getUrl()}${ROUTE}/template`);

    expect(response.status).toBe(200);
    expect(response.headers.get('content-disposition')).toBe(
      'attachment; filename="item-import.xlsx"',
    );
    // A workbook is a zip file, which starts with PK.
    expect(Buffer.from(await response.arrayBuffer()).toString('latin1', 0, 2)).toBe('PK');
  }, 30_000);
});
