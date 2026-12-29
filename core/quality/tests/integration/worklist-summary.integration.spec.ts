import { uuidv7 } from '@loomtiq/db';
import { asUser, countingDatabase } from '@loomtiq/testing';
import { readWorklistSummary } from '../../application/read-worklist-summary';
import type { QualityReader } from '../../application/read-worklist';
import { insertDisposition } from '../../infra/disposition-repository';
import { insertInspectionRequest } from '../../infra/request-repository';
import {
  branchOf,
  create,
  createSeries,
  database,
  home,
  itemId,
  ports,
  requestBody,
  stampFor,
} from './request-fixtures';

const TODAY = '2026-12-22';
const WINDOW_DAYS = 30;
const MINUTE = 60_000;

describe('the figures above the worklist', () => {
  const clerk = () => home().users.corporate;
  let lineNumber = 0;

  beforeEach(async () => {
    await database.reset();
    await createSeries(clerk(), branchOf(home(), 0).companyId);
    lineNumber = 0;
  });

  function reader(db: QualityReader['db'] = database.app): QualityReader {
    const { tenantId, id: userId, assignment } = clerk();
    return {
      ports,
      branchId: branchOf(home(), 0).id,
      db,
      resolver: database.resolver,
      auth: { tenantId, userId, assignment },
    };
  }

  async function openRequest(dueDate: string) {
    lineNumber += 1;
    const { data: created } = await create(
      clerk(),
      requestBody({
        dueDate,
        source: 'manual',
        sourceDocument: null,
        stockKeyId: null,
        lot: { lotCode: `LOT-${lineNumber}`, quantity: { value: '10', unit: 'MTR' }, units: [] },
      }),
    );
    return created;
  }

  async function decidedRequest(input: { requestedAt: Date; decidedAt: Date; decidedOn: string }) {
    const requestId = uuidv7();
    const branchId = branchOf(home(), 0).id;
    const stamp = stampFor(home());
    await asUser(database, clerk(), async (tx) => {
      await insertInspectionRequest(
        tx,
        { ...stamp, at: input.requestedAt },
        {
          id: requestId,
          branchId,
          number: `IR-${requestId}`,
          kind: 'incoming',
          source: 'manual',
          itemId,
          lotCode: 'LOT',
          lotValue: '10',
          lotUnit: 'MTR',
          priority: 'normal',
          previousRequestId: null,
          state: 'decided',
        },
      );
      await insertDisposition(
        tx,
        { ...stamp, at: input.decidedAt },
        {
          id: uuidv7(),
          branchId,
          requestId,
          action: 'release',
          state: 'posted',
          decidedByName: 'Inspector A',
          decidedOn: input.decidedOn,
          furtherUnits: null,
        },
      );
    });
  }

  it("#1820 TC1 counts by the branch's date", async () => {
    const overdue = await openRequest('2026-12-21');
    await openRequest(TODAY);
    await openRequest('2026-12-23');
    const summary = await readWorklistSummary(reader(), TODAY, WINDOW_DAYS);
    expect(summary.overdue).toBe(1);
    expect(summary.dueToday).toBe(1);
    expect(summary.oldestOverdue).toMatchObject({
      requestId: overdue.requestId,
      dueDate: '2026-12-21',
    });
  });

  it('#1820 TC2 gives the median turnaround of the window', async () => {
    const requestedAt = new Date('2026-12-20T08:00:00.000Z');
    await decidedRequest({
      requestedAt,
      decidedAt: new Date(requestedAt.getTime() + 10 * MINUTE),
      decidedOn: '2026-12-20',
    });
    await decidedRequest({
      requestedAt,
      decidedAt: new Date(requestedAt.getTime() + 20 * MINUTE),
      decidedOn: '2026-12-21',
    });
    await decidedRequest({
      requestedAt,
      decidedAt: new Date(requestedAt.getTime() + 40 * MINUTE),
      decidedOn: TODAY,
    });
    await decidedRequest({
      requestedAt: new Date('2026-10-01T08:00:00.000Z'),
      decidedAt: new Date('2026-10-01T18:00:00.000Z'),
      decidedOn: '2026-10-01',
    });
    const summary = await readWorklistSummary(reader(), TODAY, WINDOW_DAYS);
    expect(summary.turnaround).toEqual({ medianMinutes: 20, windowDays: WINDOW_DAYS });
  });

  it('#1820 TC3 has no median without decisions', async () => {
    const summary = await readWorklistSummary(reader(), TODAY, WINDOW_DAYS);
    expect(summary).toMatchObject({
      dueToday: 0,
      overdue: 0,
      oldestOverdue: null,
      awaitingDecision: 0,
      turnaround: { medianMinutes: null, windowDays: WINDOW_DAYS },
    });
  });

  it('#1820 TC4 reads a fixed number of statements', async () => {
    const counting = countingDatabase(database.appUrl, 2);
    const statementsNow = async () => {
      counting.reset();
      await readWorklistSummary(reader(counting.db), TODAY, WINDOW_DAYS);
      return counting.statements();
    };
    try {
      await openRequest(TODAY);
      const oneRequest = await statementsNow();
      const stamp = stampFor(home());
      const branchId = branchOf(home(), 0).id;
      await asUser(database, clerk(), async (tx) => {
        for (let index = 0; index < 5000; index += 1) {
          const requestId = uuidv7();
          await insertInspectionRequest(tx, stamp, {
            id: requestId,
            branchId,
            number: `IR-${requestId}`,
            kind: 'incoming',
            source: 'manual',
            itemId,
            lotCode: 'LOT',
            lotValue: '10',
            lotUnit: 'MTR',
            priority: 'normal',
            dueDate: TODAY,
            previousRequestId: null,
            state: 'ready',
          });
        }
      });
      expect(await statementsNow()).toBe(oneRequest);
    } finally {
      await counting.end();
    }
  });
});
