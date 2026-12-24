import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { asc } from 'drizzle-orm';
import { AuthErrorCode, PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import { integrationOperationLimits, stockSnapshotPreviewSchema } from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { asUser, countingDatabase, type SeededUser } from '@loomtiq/testing';
import type { IntegrationRequest } from '../../api/request';
import { importStockSnapshotCommand } from '../../application/stock-snapshot-import';
import { parseStockFile } from '../../application/stock-snapshot-parse';
import { previewStockSnapshot } from '../../application/stock-snapshot-preview';
import { IntegrationModule, permissions, type IntegrationPorts } from '../../index';
import {
  FILE_NAME_LENGTH_MAX,
  stockSnapshot,
  stockSnapshotLine,
} from '../../infra/reconciliation-schema';
import {
  administrator,
  auditedChanges,
  connectBranch,
  installed,
  refusalOf,
  run,
} from './connection-fixture';
import { branchOf, database, home } from './setup-fixture';
import { testAdapter } from './test-adapter';

const HEADINGS = ['Item code', 'Location code', 'Quantity', 'Unit'];
const TAKEN_AT = '2026-12-01T06:00:00.000Z';
const csv = (...lines: string[]) =>
  new TextEncoder().encode([HEADINGS.join(','), ...lines].join('\n'));
const cleanFile = csv('ITEM-1,LOC-1,9.5,KGM', 'ITEM-2,LOC-1,0,NAR');

async function workbook(): Promise<Uint8Array> {
  const { default: ExcelJS } = await import('exceljs');
  const book = new ExcelJS.Workbook();
  book.addWorksheet('Stock').addRows([HEADINGS, ['ITEM-1', 'LOC-1', 9.5, 'KGM']]);
  return new Uint8Array(await book.xlsx.writeBuffer());
}

const notWired = () => Promise.reject(new Error('This test does not wire the port.'));
const unwiredPorts: IntegrationPorts = {
  ...installed(testAdapter()),
  outboxEvents: notWired,
  outboxEventsById: notWired,
  masters: notWired,
  goodsReceipts: notWired,
  stockTotals: notWired,
  loomtiqUnits: notWired,
  branchCodes: notWired,
};

const readAll = () =>
  asUser(database, administrator(), async (tx) => ({
    files: await tx.select().from(stockSnapshot).orderBy(asc(stockSnapshot.id)),
    lines: await tx.select().from(stockSnapshotLine).orderBy(asc(stockSnapshotLine.rowNumber)),
  }));

const requestFor = (connectionId: string) => ({
  commandId: uuidv7(),
  connectionId,
  takenAt: TAKEN_AT,
  fileName: 'stock.csv',
  fileSha256: 'a'.repeat(64),
});

async function importFile(
  request: ReturnType<typeof requestFor>,
  bytes: Uint8Array = cleanFile,
  as: { user?: SeededUser; granted?: string[]; db?: AppDatabase } = {},
) {
  return run(importStockSnapshotCommand(await parseStockFile(bytes)), request, as);
}

describe('a stock file', () => {
  let connectionId: string;

  beforeEach(async () => {
    await database.reset();
    ({ connectionId } = await connectBranch());
  });

  const preview = (
    bytes: Uint8Array,
    request: object = {},
    { tenantId, id: userId, assignment }: SeededUser = administrator(),
  ) =>
    previewStockSnapshot(
      { db: database.app, resolver: database.resolver, auth: { tenantId, userId, assignment } },
      {
        request: { connectionId, takenAt: TAKEN_AT, fileName: 'stock.csv', ...request },
        bytes,
        now: new Date(),
      },
    );

  it('#499 TC1 a preview names row, field and value of each problem, and stores nothing', async () => {
    const bytes = csv('ITEM-1,LOC-1,ten,KGM', 'ITEM-2,LOC-1,1,KGM', 'item-2,LOC-1,2,KGM');

    const shown = stockSnapshotPreviewSchema.parse(await preview(bytes));

    expect(shown).toMatchObject({
      rowCount: 3,
      issueCount: 2,
      issues: [
        { rowNumber: 2, field: 'quantity', value: 'ten' },
        { rowNumber: 4, code: 'stock_snapshot_row_repeated', value: 'item-2' },
      ],
    });
    expect(await readAll()).toEqual({ files: [], lines: [] });
  });

  it('#499 TC1 a preview counts every problem and shows the first of them', async () => {
    const { snapshotIssuesShownMax } = integrationOperationLimits;
    const lines = Array.from({ length: snapshotIssuesShownMax + 5 }, () => ',LOC-1,1,KGM');

    const shown = await preview(csv(...lines));

    expect(shown.issueCount).toBe(snapshotIssuesShownMax + 5);
    expect(shown.issues).toHaveLength(snapshotIssuesShownMax);
  });

  it('#499 TC1 a preview names a time in the future', async () => {
    const takenAt = new Date(Date.now() + 60_000).toISOString();

    expect((await preview(cleanFile, { takenAt })).issues).toEqual([
      expect.objectContaining({ code: 'stock_snapshot_taken_in_future', value: takenAt }),
    ]);
  });

  it('#499 TC1 a preview refuses a connection of another branch', async () => {
    const { connectionId: otherId } = await connectBranch(
      { name: 'Connection B' },
      branchOf(home(), 1),
    );
    const [branchUser] = home().users.branch;

    expect(
      await refusalOf(preview(cleanFile, { connectionId: otherId }, branchUser)),
    ).toMatchObject({ code: 'connection_not_found' });
  });

  it.each([
    { field: 'connectionId', value: 'x' },
    { field: 'fileName', value: 'n'.repeat(FILE_NAME_LENGTH_MAX + 1) },
    { field: 'takenAt', value: '0000-01-01T00:00:00Z' },
    { field: 'takenAt', value: 'yesterday' },
  ])('#499 TC1 a preview refuses what an import would: $field $value', async ({ field, value }) => {
    expect(await refusalOf(preview(cleanFile, { [field]: value }))).toMatchObject({
      code: 'WRITE-001',
      fields: [{ field }],
    });
  });

  it('#499 TC2 stores an XLSX file with its lines and an audit row', async () => {
    const { snapshotId, rowCount } = await importFile(requestFor(connectionId), await workbook());

    expect(rowCount).toBe(1);
    expect(await readAll()).toMatchObject({
      files: [
        {
          id: snapshotId,
          connectionId,
          branchId: branchOf(home()),
          takenAt: new Date(TAKEN_AT),
          fileName: 'stock.csv',
          rowCount: 1,
          importedById: administrator().id,
        },
      ],
      lines: [
        {
          snapshotId,
          rowNumber: 2,
          itemCode: 'ITEM-1',
          locationCode: 'LOC-1',
          quantityValue: '9.500000',
          quantityUnit: 'KGM',
        },
      ],
    });
    expect(await auditedChanges(snapshotId)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'connection_id', after: connectionId }),
        expect.objectContaining({ field: 'file_name', after: 'stock.csv' }),
      ]),
    );
  });

  it('#499 TC2 the same file with another command id is a second file', async () => {
    await importFile(requestFor(connectionId));
    await importFile(requestFor(connectionId));

    expect((await readAll()).files).toHaveLength(2);
  });

  it('#499 TC2 a repeated command stores one file', async () => {
    const request = requestFor(connectionId);
    const first = await importFile(request);

    expect(await importFile(request)).toEqual(first);
    expect((await readAll()).files).toHaveLength(1);
  });

  it('#499 TC2 a command id that comes back with another file is refused', async () => {
    const request = requestFor(connectionId);
    await importFile(request);

    expect(await refusalOf(importFile({ ...request, fileSha256: 'b'.repeat(64) }))).toMatchObject({
      code: 'idempotency_conflict',
    });
  });

  it.each([
    { name: 'a file with problems', code: 'stock_snapshot_invalid', changes: {}, line: ',L,1,KGM' },
    {
      name: 'a time in the future',
      code: 'stock_snapshot_taken_in_future',
      changes: { takenAt: new Date(Date.now() + 3_600_000).toISOString() },
      line: 'ITEM-1,L,1,KGM',
    },
    {
      name: 'an unknown connection',
      code: 'connection_not_found',
      changes: { connectionId: uuidv7() },
      line: 'ITEM-1,L,1,KGM',
    },
  ])('#499 TC2 an import refuses $name and stores nothing', async ({ code, changes, line }) => {
    const request = { ...requestFor(connectionId), ...changes };

    expect(await refusalOf(importFile(request, csv(line)))).toMatchObject({ code });
    expect(await readAll()).toEqual({ files: [], lines: [] });
  });

  // Built by hand: which letters the database folds alike depends on its locale.
  it('#499 TC2 an import refuses an item and location that the database finds repeated', async () => {
    const parsed = await parseStockFile(csv('ITEM-1,LOC-1,1,KGM', 'ITEM-2,LOC-1,1,KGM'));
    const rows = parsed.rows.map((row) => ({ ...row, itemCode: 'ITEM-1' }));

    expect(
      await refusalOf(
        run(importStockSnapshotCommand({ ...parsed, rows }), requestFor(connectionId)),
      ),
    ).toMatchObject({ code: 'stock_snapshot_row_repeated' });
  });

  it('#499 TC5 an import needs the key to save', async () => {
    const granted = ['integration.reconciliation.view'];

    await expect(
      importFile(requestFor(connectionId), cleanFile, { granted }),
    ).rejects.toMatchObject({ code: AuthErrorCode.missingPermission });
  });

  it('#499 TC2 an import refuses a connection of another branch', async () => {
    const { connectionId: otherId } = await connectBranch(
      { name: 'Connection B' },
      branchOf(home(), 1),
    );
    const [user] = home().users.branch;

    expect(await refusalOf(importFile(requestFor(otherId), cleanFile, { user }))).toMatchObject({
      code: 'connection_not_found',
    });
  });

  it('#499 TC6 an import takes the same number of statements for 3 and for 300 rows', async () => {
    const lines = (count: number) =>
      csv(...Array.from({ length: count }, (_, index) => `ITEM-${index},LOC-1,1,KGM`));

    const counting = countingDatabase(database.appUrl, 1);
    const statementsFor = async (count: number) => {
      counting.reset();
      await importFile(requestFor(connectionId), lines(count), { db: counting.db });
      return counting.statements();
    };

    const few = await statementsFor(3);
    expect(await statementsFor(300)).toBe(few);
    await counting.end();
  });

  describe('over HTTP', () => {
    let app: INestApplication;
    let address: string;

    beforeAll(async () => {
      const catalogue = new PermissionCatalogue();
      catalogue.register(permissions);
      app = await NestFactory.create(
        IntegrationModule.register({
          databaseUrl: database.appUrl,
          catalogue,
          resolver: database.resolver,
          ports: { ...unwiredPorts, stockTotals: () => Promise.resolve([]) },
        }),
        { logger: false },
      );
      app.use((request: IntegrationRequest, _response: unknown, next: () => void) => {
        const { tenantId, id, assignment, email } = administrator();
        request.accessPrincipal = {
          loginId: email,
          permissions: new Set(permissions.map(permissionKey)),
          auth: { tenantId, userId: id, assignment },
          activeBranchId: branchOf(home()),
        };
        next();
      });
      await app.listen(0, '127.0.0.1');
      address = await app.getUrl();
    });
    afterAll(() => app.close());

    async function upload(path: string, file: Uint8Array<ArrayBuffer> | null) {
      const form = new FormData();
      form.set('commandId', uuidv7());
      form.set('takenAt', TAKEN_AT);
      if (file) form.set('file', new Blob([file]), 'Stück.csv');
      const url = `${address}/integration/connections/${connectionId}/${path}`;
      const response = await fetch(url, { method: 'POST', body: form });
      return { status: response.status, body: await response.json() };
    }

    it('#499 TC1 a file is previewed, and then imported under its own name', async () => {
      expect(await upload('stock-snapshots/preview', cleanFile)).toEqual({
        status: 200,
        body: { ['data']: { rowCount: 2, issueCount: 0, issues: [] } },
      });
      expect(await upload('stock-snapshots', cleanFile)).toMatchObject({
        status: 200,
        body: { ['data']: { rowCount: 2 } },
      });
      expect((await readAll()).files).toMatchObject([{ fileName: 'Stück.csv' }]);
    });

    it('#499 TC3 a check of an imported file is answered, and is then the latest', async () => {
      const url = `${address}/integration/connections/${connectionId}/stock-checks`;
      const latest = async () => (await fetch(`${url}/latest`)).json();
      expect(await latest()).toEqual({ ['data']: null });
      await upload('stock-snapshots', cleanFile);

      const response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ commandId: uuidv7() }),
      });

      expect(response.status).toBe(200);
      const answer = await response.json();
      expect(answer).toMatchObject({
        ['data']: { connectionId, totals: { compared: 2, matched: 1, onlyThere: 1 } },
      });
      expect(await latest()).toEqual(answer);
    });

    it.each([
      { name: 'no file', file: null },
      {
        name: 'a file over the size limit',
        file: new Uint8Array(integrationOperationLimits.snapshotFileBytesMax + 1),
      },
    ])('#499 TC1 $name is refused by its field', async ({ file }) => {
      expect(await upload('stock-snapshots/preview', file)).toMatchObject({
        status: 400,
        body: { code: 'WRITE-001', fields: [{ field: 'file' }] },
      });
    });
  });
});
