import { worklistPageSchema, type WorklistQuery } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { decideDispositionCommand } from '../../application/decide-disposition';
import { readRequest } from '../../application/read-request';
import { readWorklist, type QualityReader } from '../../application/read-worklist';
import { insertInspectionRequest } from '../../infra/request-repository';
import {
  branchOf,
  callerOf,
  create,
  createSeries,
  database,
  fakeStatusPort,
  home,
  itemId,
  ports,
  requestBody,
  stampFor,
} from './request-fixtures';

describe('inspection worklist', () => {
  const clerk = () => home().users.corporate;
  const branchId = () => branchOf(home(), 0).id;

  function reader(): QualityReader {
    const user = clerk();
    return {
      db: database.app,
      auth: { tenantId: user.tenantId, userId: user.id, assignment: user.assignment },
      resolver: database.resolver,
      branchId: branchId(),
      ports,
    };
  }

  function readPage(query: Partial<WorklistQuery> = {}) {
    return readWorklist(reader(), query);
  }

  async function addRequest(line: string, lotCode: string) {
    const body = requestBody({
      sourceDocument: { module: 'purchasing', type: 'goods_receipt', id: 'GR-1', lineId: line },
      lot: { lotCode, quantity: { value: '10', unit: 'MTR' }, units: [] },
      stockKeyId: uuidv7(),
    });
    const { data: created } = await create(clerk(), body);
    return created.requestId;
  }

  beforeEach(async () => {
    await database.reset();
    const tenant = home();
    await createSeries(tenant.users.corporate, branchOf(tenant, 0).companyId);
  });

  it('QA-T03 TC7 follows the filters, counts every state and pages through the rows once', async () => {
    const firstId = await addRequest('L-1', 'LOT-A');
    await addRequest('L-2', 'LOT-B');
    await addRequest('L-3', 'LOT-C');
    const status = fakeStatusPort();
    const command = decideDispositionCommand({
      branchId: branchId(),
      companyId: branchOf(home(), 0).companyId,
      ports: { changeStockStatus: status.changeStockStatus },
    });
    await executeCommand(await callerOf(clerk()), command, {
      commandId: uuidv7(),
      requestId: firstId,
      expectedRequestVersion: 1,
      action: 'release',
    });
    await asUser(database, clerk(), (tx) =>
      insertInspectionRequest(tx, stampFor(home()), {
        id: uuidv7(),
        branchId: branchOf(home(), 1).id,
        number: 'OTHER-1',
        kind: 'incoming',
        source: 'manual',
        itemId,
        lotCode: 'LOT-OTHER',
        lotValue: '1',
        lotUnit: 'MTR',
        priority: 'normal',
        state: 'ready',
      }),
    );

    const all = worklistPageSchema.parse(await readPage());
    expect(all.rows).toHaveLength(3);
    const ready = worklistPageSchema.parse(await readPage({ state: 'ready' }));
    expect(ready.rows).toHaveLength(2);
    expect(
      Object.fromEntries(ready.countsByState.map((entry) => [entry.state, entry.count])),
    ).toMatchObject({
      ready: 2,
      decided: 1,
      cancelled: 0,
    });
    expect((await readPage({ search: 'INSP-00002' })).rows.map((row) => row.lot.code)).toEqual([
      'LOT-B',
    ]);
    expect((await readPage({ search: 'lot-c' })).rows).toHaveLength(1);

    const seen: string[] = [];
    let pageToken: string | undefined;
    do {
      const page = await readPage({ pageSize: 1, ...(pageToken ? { pageToken } : {}) });
      seen.push(...page.rows.map((row) => row.requestId));
      pageToken = page.nextPageToken ?? undefined;
    } while (pageToken);
    expect(seen).toHaveLength(3);
    expect(new Set(seen).size).toBe(3);
  });

  it('QA-T03 TC8 reads one request, and an unknown id is not found', async () => {
    const requestId = await addRequest('L-1', 'LOT-A');
    const row = await readRequest(reader(), requestId);
    expect(row).toMatchObject({ requestId, number: 'INSP-00001', state: 'ready', version: 1 });
    await expect(readRequest(reader(), uuidv7())).rejects.toMatchObject({ code: 'WRITE-002' });
  });
});
