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
import { stockSnapshot, stockSnapshotLine } from '../../infra/reconciliation-schema';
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
      { request: { connectionId, takenAt: TAKEN_AT, ...request }, bytes, now: new Date() },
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

  it('#499 TC1 a preview refuses a connection of another branch, and an id that is none', async () => {
    const other = await connectBranch({ name: 'Connection B' }, branchOf(home(), 1));
    const [branchUser] = home().users.branch;

    expect(
      await refusalOf(preview(cleanFile, { connectionId: other.connectionId }, branchUser)),
    ).toMatchObject({ code: 'connection_not_found' });
    expect(await refusalOf(preview(cleanFile, { connectionId: 'x' }))).toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'connectionId' }],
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

  it('#499 TC2 a repeated command stores one file, and refuses another file', async () => {
    const request = requestFor(connectionId);
    const first = await importFile(request);

    expect(await importFile(request)).toEqual(first);
    expect(await refusalOf(importFile({ ...request, fileSha256: 'b'.repeat(64) }))).toMatchObject({
      code: 'idempotency_conflict',
    });
    expect((await readAll()).files).toHaveLength(1);
  });

  it('#499 TC2 refuses a file with problems, a time in the future and an unknown connection', async () => {
    const request = requestFor(connectionId);
    const takenAt = new Date(Date.now() + 60_000).toISOString();

    expect(await refusalOf(importFile(request, csv('ITEM-1,LOC-1,-1,KGM')))).toMatchObject({
      code: 'stock_snapshot_invalid',
    });
    expect(await refusalOf(importFile({ ...request, takenAt }))).toMatchObject({
      code: 'stock_snapshot_taken_in_future',
    });
    expect(await refusalOf(importFile({ ...request, connectionId: uuidv7() }))).toMatchObject({
      code: 'connection_not_found',
    });
    expect(await readAll()).toEqual({ files: [], lines: [] });
  });

  it('#499 TC2 an import needs the key to save and a connection of its branch', async () => {
    const other = await connectBranch({ name: 'Connection B' }, branchOf(home(), 1));
    const [branchUser] = home().users.branch;

    await expect(
      importFile(requestFor(connectionId), cleanFile, {
        granted: ['integration.reconciliation.view'],
      }),
    ).rejects.toMatchObject({ code: AuthErrorCode.missingPermission });
    expect(
      await refusalOf(importFile(requestFor(other.connectionId), cleanFile, { user: branchUser })),
    ).toMatchObject({ code: 'connection_not_found' });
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
          ports: installed(testAdapter()) as unknown as IntegrationPorts,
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
