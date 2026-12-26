import { eq } from 'drizzle-orm';
import { AuthError } from '@loomtiq/auth';
import { worklistPageSchema, type QualityMeasures } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import {
  asUser,
  countingDatabase,
  type CountingDatabase,
  type SeededTenant,
} from '@loomtiq/testing';
import { WriteErrorCode } from '@loomtiq/write';
import { MeasuresController } from '../../api/measures.controller';
import type { QualityDeps } from '../../api/deps';
import { readMeasures } from '../../application/read-measures';
import { inTenantScope, readWorklist, type QualityReader } from '../../application/read-worklist';
import { readReceiptReleases } from '../../index';
import { insertDisposition } from '../../infra/disposition-repository';
import { insertInspectionRequest } from '../../infra/request-repository';
import { lotResult } from '../../infra/result-schema';
import { inspection } from '../../infra/schema';
import { clerk } from './capture-fixtures';
import {
  captureUnit,
  finishInspection,
  finishInspectionBody,
  finishUnit,
  finishUnitBody,
  startRun,
} from './finish-fixtures';
import {
  branchOf,
  catalogue,
  createSeries,
  createUnitRequest,
  database,
  fakeStatusPort,
  GRANTED,
  home,
  itemId,
  ports,
  stampFor,
} from './request-fixtures';

/** A Thursday: the week so far is 21 to 24 December, and the one before is 14 to 17 December. */
const TODAY = '2026-12-24';
const IN_WINDOW = '2026-12-22';
const IN_WINDOW_BEFORE = '2026-12-15';
const THIS_WEEK = { period: 'this_week' };
const NOTHING_DECIDED: QualityMeasures = {
  firstPass: { current: { passed: 0, decided: 0 }, previous: { passed: 0, decided: 0 } },
};

interface Lot {
  readonly receiptId?: string;
  readonly action?: 'release' | 'partial_release' | 'reject' | 'inspect_more';
  readonly decidedOn?: string | null;
  readonly decidedAt?: Date;
  /** `recorded` when the lot had no stock key to move. */
  readonly decisionState?: 'posted' | 'recorded';
  readonly state?: 'ready' | 'awaiting_decision' | 'cancelled';
  readonly kind?: 'incoming' | 'retest';
  readonly previousRequestId?: string;
  readonly onBranch?: 0 | 1;
}

/** Stores a request, and its decision when it has an action, with dates no command would give. */
async function addLot(lot: Lot, tenant: SeededTenant = home()): Promise<string> {
  const requestId = uuidv7();
  const branchId = branchOf(tenant, lot.onBranch ?? 0).id;
  const stamp = stampFor(tenant);
  await asUser(database, tenant.users.corporate, async (tx) => {
    await insertInspectionRequest(tx, stamp, {
      id: requestId,
      branchId,
      number: `IR-${requestId}`,
      kind: lot.kind ?? 'incoming',
      source: 'goods_receipt',
      sourceModule: 'purchasing',
      sourceType: 'goods_receipt',
      sourceId: lot.receiptId ?? uuidv7(),
      sourceLineId: uuidv7(),
      itemId,
      lotCode: 'LOT',
      lotValue: '10',
      lotUnit: 'MTR',
      priority: 'normal',
      previousRequestId: lot.previousRequestId ?? null,
      state: lot.action === undefined ? (lot.state ?? 'ready') : 'decided',
    });
    if (lot.action === undefined) {
      return;
    }
    await insertDisposition(
      tx,
      { ...stamp, at: lot.decidedAt ?? stamp.at },
      {
        id: uuidv7(),
        branchId,
        requestId,
        action: lot.action,
        state: lot.decisionState ?? 'posted',
        decidedByName: 'Inspector A',
        decidedOn: lot.decidedOn === undefined ? IN_WINDOW : lot.decidedOn,
        furtherUnits: lot.action === 'inspect_more' ? 5 : null,
      },
    );
  });
  return requestId;
}

/** The branch is always the home tenant's, so a reader of another tenant asks for one that is not its own. */
function readerOn(onBranch: 0 | 1 = 0, tenant: SeededTenant = home()): QualityReader {
  const { tenantId, id: userId, assignment } = tenant.users.corporate;
  return {
    db: database.app,
    auth: { tenantId, userId, assignment },
    resolver: database.resolver,
    branchId: branchOf(home(), onBranch).id,
    ports,
  };
}

function otherTenant(): SeededTenant {
  const tenant = database.fixture.tenants[1];
  if (tenant === undefined) {
    throw new Error('the fixture needs a second tenant');
  }
  return tenant;
}

function releasesOf(goodsReceiptIds: readonly string[], onBranch: 0 | 1 = 0) {
  return asUser(database, clerk(), (tx) =>
    readReceiptReleases(tx, { branchId: branchOf(home(), onBranch).id, goodsReceiptIds }),
  );
}

describe('quality measures', () => {
  beforeEach(() => database.reset());

  it('#1274 TC1 passes only the lots released whole at their first decision', async () => {
    for (let released = 0; released < 3; released += 1) {
      await addLot({ action: 'release' });
    }
    await addLot({ action: 'release', decisionState: 'recorded' });
    await addLot({ action: 'partial_release', decisionState: 'recorded' });
    await addLot({ action: 'reject' });
    await addLot({});

    const { firstPass } = await readMeasures(readerOn(), THIS_WEEK, TODAY);
    expect(firstPass.current).toEqual({ passed: 4, decided: 6 });
  });

  it('#1274 TC2 leaves out a later request of a lot, other kinds and a decision without a date', async () => {
    const first = await addLot({ action: 'reject' });
    await addLot({ action: 'release', previousRequestId: first });
    await addLot({ action: 'release', kind: 'retest' });
    await addLot({ action: 'release', decidedOn: null });

    const { firstPass } = await readMeasures(readerOn(), THIS_WEEK, TODAY);
    expect(firstPass.current).toEqual({ passed: 0, decided: 1 });
  });

  it('#2062 TC9 counts a lot that needs more units as decided, and its follow-up not at all', async () => {
    const first = await addLot({ action: 'inspect_more', decisionState: 'recorded' });
    await addLot({ action: 'release', previousRequestId: first });

    const { firstPass } = await readMeasures(readerOn(), THIS_WEEK, TODAY);
    expect(firstPass.current).toEqual({ passed: 0, decided: 1 });
  });

  it('#1274 TC3 counts the window before beside the current one, and no day between them', async () => {
    await addLot({ action: 'release' });
    await addLot({ action: 'release', decidedOn: IN_WINDOW_BEFORE });
    await addLot({ action: 'reject', decidedOn: IN_WINDOW_BEFORE });
    await addLot({ action: 'release', decidedOn: '2026-12-18' });

    expect(await readMeasures(readerOn(), THIS_WEEK, TODAY)).toEqual({
      firstPass: { current: { passed: 1, decided: 1 }, previous: { passed: 1, decided: 2 } },
    });
  });

  it('#1274 TC6 counts nothing of another branch or tenant', async () => {
    await addLot({ action: 'release', onBranch: 1 });
    expect(await readMeasures(readerOn(0), THIS_WEEK, TODAY)).toEqual(NOTHING_DECIDED);

    const stranger = readerOn(1, otherTenant());
    expect(await readMeasures(stranger, THIS_WEEK, TODAY)).toEqual(NOTHING_DECIDED);
  });

  describe('through the route', () => {
    function controller(businessDateOf?: QualityDeps['businessDateOf']) {
      return new MeasuresController({
        db: database.app,
        catalogue,
        resolver: database.resolver,
        ports: { ...ports, ...fakeStatusPort(), companyOfBranch: async () => uuidv7() },
        ...(businessDateOf === undefined ? {} : { businessDateOf }),
      });
    }

    function requestAt(activeBranchId: string | null) {
      const { auth } = readerOn();
      return {
        accessPrincipal: { loginId: 'clerk', permissions: GRANTED, activeBranchId, auth },
      };
    }

    const branchId = () => branchOf(home(), 0).id;
    const today = async () => TODAY;

    it('#1274 TC1 answers the active branch at its business date', async () => {
      await addLot({ action: 'release' });
      const { data: measures } = await controller(today).measures(requestAt(branchId()), THIS_WEEK);
      expect(measures.firstPass.current).toEqual({ passed: 1, decided: 1 });
    });

    it('#1274 TC6 refuses a caller without an active branch and an unknown period', async () => {
      await expect(controller(today).measures(requestAt(null), THIS_WEEK)).rejects.toThrow(
        AuthError,
      );
      await expect(
        controller(today).measures(requestAt(branchId()), { period: 'for_ever' }),
      ).rejects.toMatchObject({ code: WriteErrorCode.invalid, fields: [{ field: 'period' }] });
    });

    it('#1274 TC6 names the missing business date rather than guess one', async () => {
      await expect(controller().measures(requestAt(branchId()), THIS_WEEK)).rejects.toThrow(
        'businessDateOf',
      );
    });
  });
});

describe('when the lots of a receipt were released', () => {
  const EARLIER = new Date('2026-12-21T08:00:00.000Z');
  const LATER = new Date('2026-12-22T09:30:00.000Z');

  beforeEach(() => database.reset());

  it('#1274 TC4 counts the open lot and gives the instant of the released one', async () => {
    const receiptId = uuidv7();
    await addLot({ receiptId, action: 'release', decidedAt: EARLIER });
    await addLot({ receiptId });

    expect(await releasesOf([receiptId])).toEqual(
      new Map([[receiptId, { openRequests: 1, lastReleasedAt: EARLIER }]]),
    );
  });

  it('#1274 TC4 takes the newest release, whole or in part, and never a rejection', async () => {
    const [twice, released, rejected, cancelled] = [uuidv7(), uuidv7(), uuidv7(), uuidv7()];
    await addLot({ receiptId: twice, action: 'partial_release', decidedAt: LATER });
    await addLot({ receiptId: twice, action: 'release', decidedAt: EARLIER });
    await addLot({
      receiptId: released,
      action: 'partial_release',
      decidedAt: EARLIER,
      decisionState: 'recorded',
    });
    await addLot({ receiptId: released, action: 'reject', decidedAt: LATER });
    await addLot({ receiptId: rejected, action: 'reject', decidedAt: LATER });
    await addLot({ receiptId: cancelled, state: 'cancelled' });

    expect(await releasesOf([twice, released, rejected, cancelled, uuidv7()])).toEqual(
      new Map([
        [twice, { openRequests: 0, lastReleasedAt: LATER }],
        [released, { openRequests: 0, lastReleasedAt: EARLIER }],
        [rejected, { openRequests: 0, lastReleasedAt: null }],
        [cancelled, { openRequests: 0, lastReleasedAt: null }],
      ]),
    );
    expect(await releasesOf([])).toEqual(new Map());
  });

  it('#1274 TC6 gives nothing of another branch or tenant', async () => {
    const [ofOtherBranch, ofOtherTenant] = [uuidv7(), uuidv7()];
    await addLot({ receiptId: ofOtherBranch, action: 'release', onBranch: 1 });
    await addLot({ receiptId: ofOtherTenant, action: 'release' }, otherTenant());

    expect(await releasesOf([ofOtherBranch, ofOtherTenant])).toEqual(new Map());
  });
});

describe('how long a decision has waited', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(clerk(), branchOf(home(), 0).companyId);
  });

  it('#1274 TC5 a finished inspection waits since its lot result, and a ready request does not', async () => {
    const { requestId, units } = await startRun({ minimumUnits: 1 });
    const unitId = units[0]?.id ?? '';
    await captureUnit(unitId);
    await finishUnit(finishUnitBody(unitId));
    await finishInspection(finishInspectionBody(requestId));
    const { requestId: readyId } = await createUnitRequest(clerk(), {
      sourceDocument: { module: 'purchasing', type: 'goods_receipt', id: 'GR-2', lineId: 'L-2' },
    });
    const [stored] = await asUser(database, clerk(), (tx) =>
      tx
        .select({ storedAt: lotResult.createdAt })
        .from(lotResult)
        .innerJoin(inspection, eq(inspection.id, lotResult.inspectionId))
        .where(eq(inspection.requestId, requestId)),
    );

    const page = worklistPageSchema.parse(await readWorklist(readerOn(), {}));
    const waitingSince = new Map(page.rows.map((row) => [row.requestId, row.decisionWaitingSince]));
    expect(waitingSince).toEqual(
      new Map([
        [requestId, stored?.storedAt.toISOString()],
        [readyId, null],
      ]),
    );
  });
});

describe('the statements the reads take', () => {
  const MANY = 20;
  let counting: CountingDatabase;
  let receiptIds: string[];

  beforeAll(() => {
    counting = countingDatabase(database.appUrl, 2);
  });

  afterAll(() => counting.end());

  beforeEach(async () => {
    await database.reset();
    receiptIds = Array.from({ length: MANY }, () => uuidv7());
    for (const receiptId of receiptIds) {
      await addLot({ receiptId, state: 'awaiting_decision' });
    }
  });

  async function statementsOf(read: (reader: QualityReader) => Promise<unknown>) {
    counting.reset();
    await read({ ...readerOn(), db: counting.db });
    return counting.statements();
  }

  it('#1274 TC4 reads the releases of twenty receipts in as many statements as of one', async () => {
    const releases = (goodsReceiptIds: readonly string[]) => (reader: QualityReader) =>
      inTenantScope(reader, (tx) =>
        readReceiptReleases(tx, { branchId: reader.branchId, goodsReceiptIds }),
      );
    expect(await statementsOf(releases(receiptIds))).toBe(
      await statementsOf(releases(receiptIds.slice(0, 1))),
    );
  });

  it('#1274 TC5 reads a page of twenty waiting lots in as many statements as a page of one', async () => {
    const page = (pageSize: number) => (reader: QualityReader) =>
      readWorklist(reader, { pageSize });
    expect(await statementsOf(page(MANY))).toBe(await statementsOf(page(1)));
  });
});
