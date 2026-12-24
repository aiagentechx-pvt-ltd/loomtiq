import { qualityDecisionErrors } from '@loomtiq/contracts';
import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { asUser } from '@loomtiq/testing';
import { deriveCommandId, executeCommand } from '@loomtiq/write';
import { rejectReceiptCommand } from '../../application/reject-receipt';
import { disposition, inspectionRequest } from '../../infra/schema';
import { auditedEntityIds, auditedFields, clerk, refusalBody } from './capture-fixtures';
import {
  decideWith,
  decisionBodyAt,
  storedDispositions,
  storedInspectionRequest,
} from './decide-fixtures';
import {
  branchOf,
  callerOf,
  create,
  createSeries,
  database,
  fakeStatusPort,
  GRANTED,
  home,
  requestBody,
} from './request-fixtures';

/** The branch's business date the host gives; a fixed past day, so never the UTC date of the run. */
const BUSINESS_DATE = '2026-12-03';

const RECEIPT = { module: 'purchasing', type: 'goods_receipt', id: 'GR-RCV2' };

describe('reject a whole receipt', () => {
  const status = fakeStatusPort();
  const decisionBody = decisionBodyAt(1);

  beforeEach(async () => {
    await database.reset();
    await createSeries(clerk(), branchOf(home(), 0).companyId);
    status.calls.length = 0;
    status.lockedLines.length = 0;
    status.behaviour.refuse = false;
  });

  async function goodsReceiptRequest(lineId: string) {
    const { data: created } = await create(
      clerk(),
      requestBody({
        stockKeyId: uuidv7(),
        sourceDocument: { ...RECEIPT, lineId },
      }),
    );
    return created.requestId;
  }

  async function threeRequestsOfOneReceipt() {
    const first = await goodsReceiptRequest('L-1');
    const second = await goodsReceiptRequest('L-2');
    const third = await goodsReceiptRequest('L-3');
    return { first, second, third };
  }

  function rejectBody(overrides: Record<string, unknown> = {}) {
    return {
      commandId: uuidv7(),
      receipt: RECEIPT,
      reasonCode: 'quality_reject',
      ...overrides,
    };
  }

  async function reject(
    body: unknown,
    options: {
      granted?: ReadonlySet<string>;
      user?: ReturnType<typeof clerk>;
      businessDate?: string;
    } = {},
  ) {
    const branch = branchOf(home(), 0);
    const command = rejectReceiptCommand({
      branchId: branch.id,
      ...(options.businessDate ? { businessDate: options.businessDate } : {}),
      ports: status,
    });
    return executeCommand(await callerOf(options.user ?? clerk(), options.granted), command, body);
  }

  function storedReceiptDispositions() {
    return asUser(database, clerk(), (tx) => tx.select().from(disposition));
  }

  it('QUA-RCV2 TC1 rejects three undecided requests of one receipt as three rejects, three movements and one result', async () => {
    const { first, second, third } = await threeRequestsOfOneReceipt();
    const body = rejectBody();
    const { data: rejected } = await reject(body);
    expect(rejected.rejected).toHaveLength(3);
    expect(rejected.skipped).toEqual([]);
    expect(status.calls).toHaveLength(3);
    expect(status.calls.map((call) => call.commandId).sort()).toEqual(
      [first, second, third].map((requestId) => deriveCommandId(body.commandId, requestId)).sort(),
    );
    expect(status.calls[0]?.lines[0]).toMatchObject({
      quantity: { value: '120.500000', unit: 'MTR' },
      toStatus: 'blocked',
      toStatusReason: 'rejected',
    });
    expect(await storedReceiptDispositions()).toHaveLength(3);
    expect(await storedDispositions(first)).toMatchObject([{ action: 'reject', state: 'posted' }]);
    expect(await storedInspectionRequest(first)).toMatchObject({ state: 'decided' });
    expect(await storedInspectionRequest(second)).toMatchObject({ state: 'decided' });
    expect(await storedInspectionRequest(third)).toMatchObject({ state: 'decided' });
    expect(await auditedEntityIds('disposition')).toHaveLength(3);
  });

  it('#1273 TC2 stores the date on every decision of a rejected receipt, the same as its movements', async () => {
    await threeRequestsOfOneReceipt();
    await reject(rejectBody(), { businessDate: BUSINESS_DATE });
    const dates = [BUSINESS_DATE, BUSINESS_DATE, BUSINESS_DATE];
    const stored = await storedReceiptDispositions();
    expect(stored.map((row) => row.decidedOn)).toEqual(dates);
    for (const { id } of stored) {
      expect(await auditedFields('disposition', id)).toMatchObject({ decided_on: BUSINESS_DATE });
    }
    expect(status.calls.map((call) => call.businessDate)).toEqual(dates);
  });

  it('QUA-RCV2 TC2 refuses a receipt whose request was already released, naming its number, and stores nothing', async () => {
    const { first, second } = await threeRequestsOfOneReceipt();
    await decideWith(status, decisionBody(first));
    const released = await storedInspectionRequest(first);
    if (!released) {
      throw new Error('QUA-RCV2 TC2 needs the released request');
    }
    const refusal = await refusalBody(reject(rejectBody()));
    expect(refusal).toMatchObject({
      code: qualityDecisionErrors.receiptAlreadyReleased.code,
      fields: [{ field: 'receipt', message: expect.stringContaining(released.number) }],
    });
    expect(await storedDispositions(second)).toEqual([]);
    expect(await storedInspectionRequest(second)).toMatchObject({ state: 'ready' });
    expect(status.calls).toHaveLength(1);
  });

  it('QUA-RCV2 TC3 skips a request that was already rejected and lists it', async () => {
    const { first, second, third } = await threeRequestsOfOneReceipt();
    await decideWith(status, decisionBody(first, { action: 'reject', reason: 'Shade off' }));
    const alreadyRejected = await storedInspectionRequest(first);
    if (!alreadyRejected) {
      throw new Error('QUA-RCV2 TC3 needs the rejected request');
    }
    const { data: rejected } = await reject(rejectBody());
    expect(rejected.skipped).toEqual([{ requestId: first, number: alreadyRejected.number }]);
    expect(rejected.rejected.map((row) => row.requestId).sort()).toEqual([second, third].sort());
    expect(await storedDispositions(first)).toHaveLength(1);
    expect(await storedDispositions(second)).toHaveLength(1);
    expect(await storedDispositions(third)).toHaveLength(1);
    expect(status.calls).toHaveLength(3);
  });

  it('QUA-RCV2 refuses a receipt whose every request is already decided and stores nothing', async () => {
    await threeRequestsOfOneReceipt();
    await reject(rejectBody());
    const callsBefore = status.calls.length;
    const refusal = await refusalBody(reject(rejectBody()));
    expect(refusal).toMatchObject({
      code: qualityDecisionErrors.receiptNothingToReject.code,
      fields: [{ field: 'receipt', message: expect.stringContaining(RECEIPT.id) }],
    });
    expect(await storedReceiptDispositions()).toHaveLength(3);
    expect(status.calls).toHaveLength(callsBefore);
  });

  async function putInState(requestId: string, state: string) {
    await asUser(database, clerk(), (tx) =>
      tx.update(inspectionRequest).set({ state }).where(eq(inspectionRequest.id, requestId)),
    );
  }

  it('QUA-RCV2 refuses the whole receipt before any stock moves when a request is still in inspection', async () => {
    const { first, second, third } = await threeRequestsOfOneReceipt();
    await putInState(third, 'in_progress');
    const inProgress = await storedInspectionRequest(third);
    if (!inProgress) {
      throw new Error('QUA-RCV2 needs the request in inspection');
    }
    const refusal = await refusalBody(reject(rejectBody()));
    expect(refusal).toMatchObject({
      code: qualityDecisionErrors.requestNotReady.code,
      fields: [{ field: 'receipt', message: expect.stringContaining(inProgress.number) }],
    });
    expect(status.calls).toHaveLength(0);
    expect(await storedReceiptDispositions()).toEqual([]);
    expect(await storedInspectionRequest(first)).toMatchObject({ state: 'ready' });
    expect(await storedInspectionRequest(second)).toMatchObject({ state: 'ready' });
  });

  it('QUA-RCV2 lists a cancelled request with the skipped ones and rejects the rest', async () => {
    const { first, second, third } = await threeRequestsOfOneReceipt();
    await putInState(first, 'cancelled');
    const { data: rejected } = await reject(rejectBody());
    expect(rejected.skipped.map((row) => row.requestId)).toEqual([first]);
    expect(rejected.rejected.map((row) => row.requestId).sort()).toEqual([second, third].sort());
    expect(await storedDispositions(first)).toEqual([]);
  });

  it('QUA-RCV2 stores the reason code alone when the note is only spaces', async () => {
    const { first } = await threeRequestsOfOneReceipt();
    await reject(rejectBody({ note: '   ' }));
    expect(await storedDispositions(first)).toMatchObject([{ reason: 'quality_reject' }]);
  });

  it('QUA-RCV2 stores the reason code with the note after it', async () => {
    const { first } = await threeRequestsOfOneReceipt();
    await reject(rejectBody({ note: 'Shade off' }));
    expect(await storedDispositions(first)).toMatchObject([
      { reason: 'quality_reject: Shade off' },
    ]);
  });

  it('QUA-RCV2 TC4 stores nothing when inventory refuses one status change', async () => {
    const { first, second, third } = await threeRequestsOfOneReceipt();
    const refusing = fakeStatusPort();
    let calls = 0;
    const changeStockStatus: typeof refusing.changeStockStatus = async (call) => {
      calls += 1;
      if (calls === 2) {
        refusing.behaviour.refuse = true;
      }
      return refusing.changeStockStatus(call);
    };
    const branch = branchOf(home(), 0);
    await expect(
      executeCommand(
        await callerOf(clerk()),
        rejectReceiptCommand({
          branchId: branch.id,
          ports: { ...refusing, changeStockStatus },
        }),
        rejectBody(),
      ),
    ).rejects.toThrow('insufficient_stock');
    expect(await storedReceiptDispositions()).toEqual([]);
    expect(await storedInspectionRequest(first)).toMatchObject({ state: 'ready' });
    expect(await storedInspectionRequest(second)).toMatchObject({ state: 'ready' });
    expect(await storedInspectionRequest(third)).toMatchObject({ state: 'ready' });
  });

  it('#1233 TC3 locks the stock of every request once, with the lines the status changes post', async () => {
    await threeRequestsOfOneReceipt();
    await reject(rejectBody());
    expect(status.calls).toHaveLength(3);
    expect(status.lockedLines).toEqual([status.calls.flatMap((call) => call.lines)]);
  });

  it('#1233 TC3 posts no status change when the stock cannot be locked', async () => {
    await threeRequestsOfOneReceipt();
    const command = rejectReceiptCommand({
      branchId: branchOf(home(), 0).id,
      ports: {
        ...status,
        lockStockToReject: () => Promise.reject(new Error('stock key not found')),
      },
    });
    await expect(executeCommand(await callerOf(clerk()), command, rejectBody())).rejects.toThrow(
      'stock key not found',
    );
    expect(status.calls).toHaveLength(0);
    expect(await storedReceiptDispositions()).toEqual([]);
  });

  it('#1233 TC3 leaves the locks to the status change when one request holds stock', async () => {
    await goodsReceiptRequest('L-1');
    await reject(rejectBody());
    expect(status.calls).toHaveLength(1);
    expect(status.lockedLines).toEqual([]);
  });

  it('QUA-RCV2 TC5 replays the same command id and refuses a different payload', async () => {
    await threeRequestsOfOneReceipt();
    const body = rejectBody();
    const first = await reject(body);
    const replay = await reject(body);
    expect(replay.data).toEqual(first.data);
    expect(await storedReceiptDispositions()).toHaveLength(3);
    expect(status.calls).toHaveLength(3);
    await expect(reject({ ...body, reasonCode: 'quality_fail' })).rejects.toMatchObject({
      code: 'idempotency_conflict',
    });
  });

  it('QUA-RCV2 TC6 refuses a user without the save key and a branch outside the scope', async () => {
    const { first } = await threeRequestsOfOneReceipt();
    const withoutKey = new Set([...GRANTED].filter((key) => key !== 'quality.disposition.save'));
    await expect(reject(rejectBody(), { granted: withoutKey })).rejects.toMatchObject({
      code: 'AUTH-005',
    });
    const otherBranchUser = home().users.branch[1];
    if (!otherBranchUser) {
      throw new Error('the fixture needs a user on branch 1');
    }
    await expect(reject(rejectBody(), { user: otherBranchUser })).rejects.toMatchObject({
      code: 'AUTH-006',
    });
    expect(await storedDispositions(first)).toEqual([]);
    expect(status.calls).toHaveLength(0);
  });
});
