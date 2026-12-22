import { worklistPageSchema, type WorklistQuery } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, countingDatabase } from '@loomtiq/testing';
import { stampInsert } from '@loomtiq/write';
import { readWorklist, type QualityReader } from '../../application/read-worklist';
import { insertInspectionRequest } from '../../infra/request-repository';
import { inspection } from '../../infra/schema';
import {
  branchOf,
  createSeries,
  database,
  home,
  itemId,
  ports,
  stampFor,
} from './request-fixtures';
import { standardA, standardWithoutMethod, startPorts } from './start-inspection-fixtures';

const MANY_REQUESTS = 20;

describe('inspection worklist filtered by standard', () => {
  const clerk = () => home().users.corporate;
  const branchId = () => branchOf(home(), 0).id;

  function reader(): QualityReader {
    const { tenantId, id: userId, assignment } = clerk();
    return {
      ports: { ...ports, standards: startPorts.standards },
      branchId: branchId(),
      db: database.app,
      resolver: database.resolver,
      auth: { tenantId, userId, assignment },
    };
  }

  function readPage(query: Partial<WorklistQuery> = {}) {
    return readWorklist(reader(), query);
  }

  /** A request in progress whose inspection uses the standard, or a ready one with no inspection. */
  async function addRequest(number: string, standardCode: string | null) {
    const requestId = uuidv7();
    await asUser(database, clerk(), async (tx) => {
      const stamp = stampFor(home());
      await insertInspectionRequest(tx, stamp, {
        id: requestId,
        branchId: branchId(),
        number,
        kind: 'incoming',
        source: 'manual',
        itemId,
        lotCode: `LOT-${number}`,
        lotValue: '10',
        lotUnit: 'MTR',
        priority: 'normal',
        state: standardCode === null ? 'ready' : 'in_progress',
      });
      if (standardCode === null) {
        return;
      }
      await tx.insert(inspection).values({
        ...stampInsert(stamp),
        branchId: branchId(),
        requestId,
        standardCode,
        standardVersion: 2,
        packVersion: '2026.12',
        methodKey: 'method_a',
        methodVersion: 3,
        minimumUnits: 2,
        paramsSnapshot: '{}',
        state: 'open',
        startedByName: 'Inspector A',
      });
    });
    return requestId;
  }

  beforeEach(async () => {
    await database.reset();
    await createSeries(clerk(), branchOf(home(), 0).companyId);
  });

  it('#1001 TC9 reads only the requests whose inspection uses the standard, and their counts follow it', async () => {
    const first = await addRequest('IR-1', standardA.code);
    const second = await addRequest('IR-2', standardA.code);
    await addRequest('IR-3', standardWithoutMethod.code);
    await addRequest('IR-4', null);

    const filtered = worklistPageSchema.parse(await readPage({ standardCode: standardA.code }));
    expect(filtered.rows.map((row) => row.requestId).sort()).toEqual([first, second].sort());
    for (const row of filtered.rows) {
      expect(row.inspectionStandard).toEqual({ code: standardA.code, label: standardA.label });
    }
    const counts = Object.fromEntries(
      filtered.countsByState.map((entry) => [entry.state, entry.count]),
    );
    expect(counts).toMatchObject({ in_progress: 2, ready: 0 });

    const inProgress = worklistPageSchema.parse(
      await readPage({ standardCode: standardA.code, state: 'in_progress', pageSize: 1 }),
    );
    expect(inProgress.rows).toHaveLength(1);
    expect(inProgress.nextPageToken).not.toBeNull();
  });

  it('#1001 TC2 leaves a request with no inspection out of a filtered page and gives it no standard', async () => {
    await addRequest('IR-1', standardA.code);
    await addRequest('IR-2', null);

    const unfiltered = worklistPageSchema.parse(await readPage());
    expect(unfiltered.rows).toHaveLength(2);
    const withInspection = unfiltered.rows.find((row) => row.state === 'in_progress');
    const without = unfiltered.rows.find((row) => row.state === 'ready');
    expect(withInspection?.inspectionStandard?.code).toBe(standardA.code);
    expect(without).not.toHaveProperty('inspectionStandard');

    const none = worklistPageSchema.parse(await readPage({ standardCode: 'unknown_standard' }));
    expect(none.rows).toEqual([]);
  });

  it('#1001 TC3 reads a filtered page of twenty with the statements of a page of one and of an unfiltered page', async () => {
    for (let index = 1; index <= MANY_REQUESTS; index += 1) {
      await addRequest(`IR-${String(index)}`, standardA.code);
    }
    const counting = countingDatabase(database.appUrl, 2);
    const countingReader: QualityReader = { ...reader(), db: counting.db };
    async function statementsOf(query: Partial<WorklistQuery>, expectedRows: number) {
      counting.reset();
      const page = worklistPageSchema.parse(await readWorklist(countingReader, query));
      expect(page.rows).toHaveLength(expectedRows);
      return counting.statements();
    }
    try {
      const one = await statementsOf({ standardCode: standardA.code, pageSize: 1 }, 1);
      const many = await statementsOf(
        { standardCode: standardA.code, pageSize: MANY_REQUESTS },
        MANY_REQUESTS,
      );
      const unfiltered = await statementsOf({ pageSize: MANY_REQUESTS }, MANY_REQUESTS);
      expect(many).toBe(one);
      expect(many).toBe(unfiltered);
    } finally {
      await counting.end();
    }
  });
});
