import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  symlink,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { outboundRecordKinds, outboundRecordSchema } from '@loomtiq/contracts';
import type { OutboundDocument } from '@loomtiq/integration';
import { adapterOnNewRoot, filesIn, noTimeLimit, TENANT } from './file-adapter-fixture';
import {
  documentOf,
  goodsReceipt,
  ORIGINAL_REFERENCE,
  recordHeader,
  REFERENCE,
  reversalOf,
} from './record-fixture';

const FILE = `goods_receipt-${REFERENCE}.json`;
const sent = {
  kind: 'sent',
  externalReference: { system: 'file', documentNumber: null, year: null, lines: [] },
};

type Setup = Awaited<ReturnType<typeof adapterOnNewRoot>>;

describe('file adapter', () => {
  let setup: Setup;
  let elsewhere: string;
  const readSent = async () =>
    JSON.parse(await readFile(join(setup.folderPath, FILE), 'utf8')) as Record<string, unknown>;
  const send = (document: OutboundDocument = documentOf(), signal = noTimeLimit()) =>
    setup.adapter.send(setup.target, document, signal);
  const lookUp = () => setup.adapter.findByReference(setup.target, documentOf(), noTimeLimit());

  beforeEach(async () => {
    setup = await adapterOnNewRoot();
    elsewhere = await mkdtemp(join(tmpdir(), 'elsewhere-'));
  });
  afterEach(async () => {
    await setup.remove();
    await rm(elsewhere, { recursive: true });
  });

  it('#500 TC1 sends a goods receipt as one JSON file that reads back to the record', async () => {
    expect(await send()).toEqual(sent);

    expect(await filesIn(setup.folderPath)).toEqual([FILE]);
    const file = await readSent();
    expect(file).toEqual({ reference: REFERENCE, original: null, record: goodsReceipt });
    expect(outboundRecordSchema.parse(file['record'])).toEqual(goodsReceipt);
    expect(await readdir(join(setup.folderPath, '.work'))).toEqual([REFERENCE]);
  });

  it('#500 TC1 a reversal names the document it reverses', async () => {
    await send(reversalOf(goodsReceipt));

    expect(await readSent()).toMatchObject({
      original: { reference: ORIGINAL_REFERENCE, documentNumber: '4711', year: '2026' },
    });
  });

  it('#500 TC2 a code that cannot go into a CSV file is a data failure', async () => {
    const target = { ...setup.target, settings: { folder: 'stock/out', format: 'csv' } };
    const record = { ...goodsReceipt, branch: { ...recordHeader.branch, code: '=A1' } };

    expect(await setup.adapter.send(target, documentOf(record), noTimeLimit())).toMatchObject({
      kind: 'failed',
      errorClass: 'data',
    });
    expect(await filesIn(setup.folderPath)).toEqual([]);
  });

  it('#500 TC3 the look-up cannot tell before any send, and finds the document after it', async () => {
    expect(await lookUp()).toEqual({ kind: 'cannot_tell' });
    await send();
    expect(await lookUp()).toEqual({ ...sent, kind: 'found' });
  });

  it('#500 TC3 a second send leaves the sent file as it is', async () => {
    await send();
    const before = await readSent();

    expect(await send(documentOf({ ...goodsReceipt, businessDate: '2026-12-25' }))).toEqual(sent);

    expect(await readSent()).toEqual(before);
  });

  it('#500 TC3 a file the external system took away is still found and is not sent again', async () => {
    await send();
    await unlink(join(setup.folderPath, FILE));

    expect(await lookUp()).toEqual({ ...sent, kind: 'found' });
    expect(await send()).toEqual(sent);
    expect(await filesIn(setup.folderPath)).toEqual([]);
  });

  it('#500 TC3 a send past its time limit releases nothing, and the retry sends one file', async () => {
    expect(await send(documentOf(), AbortSignal.abort())).toMatchObject({
      kind: 'failed',
      errorClass: 'system_down',
    });
    expect(await filesIn(setup.folderPath)).toEqual([]);
    expect(await lookUp()).toEqual({ kind: 'absent' });

    expect(await send()).toEqual(sent);
    expect(await filesIn(setup.folderPath)).toEqual([FILE]);
  });

  it('#500 TC3 sends that overlap release the document once, even while the external system takes it', async () => {
    let takes = 0;
    const takeFile = async () => {
      if (!(await filesIn(setup.folderPath)).includes(FILE)) return;
      takes += 1;
      await rename(join(setup.folderPath, FILE), join(elsewhere, `${takes}`));
    };
    const answers = await Promise.all(
      Array.from({ length: 8 }, async () => {
        const answer = await send();
        await takeFile().catch((error: unknown) => {
          expect(error).toMatchObject({ code: 'ENOENT' });
        });
        return answer;
      }),
    );

    expect(answers).toEqual(answers.map(() => sent));
    expect(await filesIn(setup.folderPath)).toEqual([]);
    expect(await filesIn(elsewhere)).toHaveLength(1);
    expect(await readdir(join(setup.folderPath, '.work'))).toEqual([REFERENCE]);
  });

  it.each(['.DS_Store', `._${FILE}`])(
    '#500 TC3 the file %s that a share left beside the document is never taken for it',
    async (sideFile) => {
      await send(documentOf(), AbortSignal.abort());
      await writeFile(join(setup.folderPath, '.work', REFERENCE, sideFile), '');

      expect(await send()).toEqual(sent);

      expect(await filesIn(setup.folderPath)).toEqual([FILE]);
      expect(await lookUp()).toEqual({ ...sent, kind: 'found' });
    },
  );

  it.each([
    { state: 'waits', firstSignal: AbortSignal.abort() },
    { state: 'was sent', firstSignal: noTimeLimit() },
  ])(
    '#500 TC3 a code that turned into a formula does not stop a document that $state',
    async ({ firstSignal }) => {
      const target = { ...setup.target, settings: { folder: 'stock/out', format: 'csv' } };
      await setup.adapter.send(target, documentOf(), firstSignal);
      const record = { ...goodsReceipt, branch: { ...recordHeader.branch, code: '=A1' } };

      expect(await setup.adapter.send(target, documentOf(record), noTimeLimit())).toEqual(sent);
    },
  );

  it('#500 TC3 a document that waits in the old format is not reported as sent', async () => {
    await send(documentOf(), AbortSignal.abort());
    const target = { ...setup.target, settings: { folder: 'stock/out', format: 'csv' } };

    expect(await setup.adapter.send(target, documentOf(), noTimeLimit())).toMatchObject({
      kind: 'failed',
      errorClass: 'data',
      message: expect.stringContaining(FILE) as string,
    });
    expect(await filesIn(setup.folderPath)).toEqual([]);
  });

  it('#500 TC3 a release the disk refuses is an unknown outcome, and the document stays ready', async () => {
    await mkdir(join(setup.folderPath, FILE));

    expect(await send()).toMatchObject({ kind: 'failed', errorClass: 'unknown_outcome' });
    expect(await lookUp()).toEqual({ kind: 'absent' });
  });

  it.each(['../x', '/abs', 'a\\b', 'a/b/c/d/e', '', 'a//b', 'x/sandbox', '/sandbox', '.work'])(
    '#500 TC4 refuses the folder "%s"',
    (folder) => {
      expect(setup.adapter.checkSettings({ folder, format: 'json' })).toEqual([
        { key: 'folder', message: expect.any(String) as string },
      ]);
    },
  );

  it('#500 TC4 names a missing setting', () => {
    expect(setup.adapter.checkSettings({ folder: 'a' }).map(({ key }) => key)).toEqual(['format']);
  });

  it('#500 TC4 names a setting it does not have', () => {
    const settings = { folder: 'a', format: 'csv', password: 'x' };
    expect(setup.adapter.checkSettings(settings).map(({ key }) => key)).toEqual(['password']);
  });

  it('#500 TC4 takes a folder of four names', () => {
    expect(setup.adapter.checkSettings({ folder: 'a/b-1/c_2/d', format: 'csv' })).toEqual([]);
  });

  it('#500 TC4 the test leaves no file behind', async () => {
    expect(await setup.adapter.test(setup.target, noTimeLimit())).toEqual([
      { key: 'folder', result: 'ok', message: null },
      { key: 'write', result: 'ok', message: null },
    ]);
    expect(await readdir(setup.folderPath)).toEqual(['.work', 'sandbox']);
    expect(await readdir(join(setup.folderPath, '.work'))).toEqual([]);
  });

  it('#500 TC4 the test says when it had to make the folder', async () => {
    await rm(setup.folderPath, { recursive: true });

    expect(await setup.adapter.test(setup.target, noTimeLimit())).toMatchObject([
      { key: 'folder', result: 'ok', message: expect.stringContaining('mounted') as string },
      { key: 'write', result: 'ok' },
    ]);
  });

  // The superuser may write anywhere, so the disk refuses nothing to it.
  it.skipIf(process.getuid?.() === 0).each([
    { name: 'no document can be moved into', mode: 0o555 },
    { name: 'the adapter cannot list', mode: 0o333 },
  ])(
    '#500 TC4 the test fails on a folder that $name, and leaves nothing there',
    async ({ mode }) => {
      await chmod(setup.folderPath, mode);
      const steps = await setup.adapter.test(setup.target, noTimeLimit());
      await chmod(setup.folderPath, 0o755);

      expect(steps).toMatchObject([
        { key: 'folder', result: 'ok' },
        { key: 'write', result: 'failed', message: expect.stringContaining('EACCES') as string },
      ]);
      expect(await readdir(setup.folderPath)).toEqual(['.work', 'sandbox']);
      expect(await readdir(join(setup.folderPath, '.work'))).toEqual([]);
    },
  );

  it('#500 TC4 a root that is not there fails the test and the send, and is not made', async () => {
    await rm(setup.rootPath, { recursive: true });

    expect(await setup.adapter.test(setup.target, noTimeLimit())).toEqual([
      { key: 'folder', result: 'failed', message: expect.stringContaining('stock/out') as string },
    ]);
    expect(await send()).toMatchObject({ kind: 'failed', errorClass: 'system_down' });
    expect(await lookUp()).toEqual({ kind: 'cannot_tell' });
    await expect(readdir(setup.rootPath)).rejects.toThrow('ENOENT');
  });

  it('#500 TC4 a connection folder that is not there is not made by a send', async () => {
    await rm(setup.folderPath, { recursive: true });

    expect(await send()).toMatchObject({ kind: 'failed', errorClass: 'system_down' });
    await expect(readdir(setup.folderPath)).rejects.toThrow('ENOENT');
  });

  it("#500 TC4 refuses a link out of the tenant's folder", async () => {
    await mkdir(join(elsewhere, '.work'));
    await rm(setup.folderPath, { recursive: true });
    await symlink(elsewhere, setup.folderPath);

    expect(await send()).toMatchObject({ kind: 'failed', errorClass: 'system_down' });
    expect(await setup.adapter.test(setup.target, noTimeLimit())).toMatchObject([
      { result: 'failed' },
    ]);
    expect(await readdir(elsewhere)).toEqual(['.work']);
  });

  it("#500 TC4 the test names the tenant's own folder when that is a link", async () => {
    await rm(join(setup.rootPath, TENANT), { recursive: true });
    await symlink(elsewhere, join(setup.rootPath, TENANT));

    expect(await setup.adapter.test(setup.target, noTimeLimit())).toEqual([
      {
        key: 'folder',
        result: 'failed',
        message: expect.stringContaining('of this tenant') as string,
      },
    ]);
    expect(await readdir(elsewhere)).toEqual([]);
  });

  it('#500 TC4 refuses a work folder that is a link', async () => {
    await rm(join(setup.folderPath, '.work'), { recursive: true });
    await symlink(elsewhere, join(setup.folderPath, '.work'));

    expect(await send()).toMatchObject({ kind: 'failed', errorClass: 'system_down' });
    expect(await readdir(elsewhere)).toEqual([]);
  });

  it('#500 TC4 refuses a sandbox folder that is a link to the live folder', async () => {
    await rm(join(setup.folderPath, 'sandbox'), { recursive: true });
    await symlink(setup.folderPath, join(setup.folderPath, 'sandbox'));
    const target = { ...setup.target, sandbox: true };

    expect(await setup.adapter.send(target, documentOf(), noTimeLimit())).toMatchObject({
      kind: 'failed',
      errorClass: 'system_down',
    });
    expect(await filesIn(setup.folderPath)).toEqual([]);
  });

  it("#500 TC4 refuses a document's work folder that is a link", async () => {
    await writeFile(join(elsewhere, FILE), 'of another tenant');
    await symlink(elsewhere, join(setup.folderPath, '.work', REFERENCE));

    expect(await send()).toMatchObject({ kind: 'failed', errorClass: 'system_down' });
    expect(await filesIn(setup.folderPath)).toEqual([]);
  });

  it('#500 TC4 a work folder that is no folder is the external system being down', async () => {
    await rm(join(setup.folderPath, '.work'), { recursive: true });
    await writeFile(join(setup.folderPath, '.work'), '');

    expect(await send()).toMatchObject({ kind: 'failed', errorClass: 'system_down' });
  });

  it('#500 TC5 a sandbox send goes under sandbox/ only', async () => {
    const target = { ...setup.target, sandbox: true };

    expect(await setup.adapter.send(target, documentOf(), noTimeLimit())).toEqual(sent);

    expect(await filesIn(join(setup.folderPath, 'sandbox'))).toEqual([FILE]);
    expect(await filesIn(setup.folderPath)).toEqual([]);
    expect(await lookUp()).toEqual({ kind: 'cannot_tell' });
  });

  it('#500 TC6 states what it can do', () => {
    expect(setup.adapter.key).toBe('file');
    expect(setup.adapter.capabilities).toEqual({
      documentScope: 'whole_document',
      lookupByReference: true,
      returnsDocumentNumber: false,
      reverses: true,
      transferAsPurchaseOrder: false,
      dryRun: false,
      flows: [...outboundRecordKinds],
    });
    expect(
      setup.adapter.settingFields.map(({ key, kind, choices }) => [key, kind, choices]),
    ).toEqual([
      ['folder', 'text', []],
      ['format', 'choice', ['json', 'csv']],
    ]);
  });

  it('#500 a tenant id or a reference that is not an id is a programming error', async () => {
    await expect(
      setup.adapter.send({ ...setup.target, tenantId: '..' }, documentOf(), noTimeLimit()),
    ).rejects.toThrow('tenant');
    await expect(send({ ...documentOf(), reference: '../x' })).rejects.toThrow('reference');
    expect(await readdir(setup.rootPath)).toEqual([TENANT]);
  });
});
