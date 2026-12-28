import { setTimeout } from 'node:timers/promises';
import { asc, eq } from 'drizzle-orm';
import { inspectMoreAction, qualityDecisionErrors, type ReceiptRejected } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { recordReceiptResultCommand } from '../../application/record-receipt-result';
import { rejectReceiptCommand } from '../../application/reject-receipt';
import { dispositionLine } from '../../infra/result-schema';
import { inspectionRequest } from '../../infra/schema';
import { auditedFields, clerk, refusalBody } from './capture-fixtures';
import {
  decideWith,
  decisionBodyAt,
  judgeLot,
  storedDispositions,
  storedInspectionRequest,
} from './decide-fixtures';
import {
  branchOf,
  callerOf,
  create,
  database,
  fakeStatusPort,
  home,
  ports,
  requestBody,
} from './request-fixtures';

import { fourPass, oneOfFourFails, runRounds } from './round-fixtures';
import { createLotsRequest, readRun, resetForSampling } from './start-sample-fixtures';

const REACHES_THE_LOCK_MS = 500;

/** A request whose inspection is finished has been stored, started and finished. */
const FINISHED_VERSION = 3;

describe('deciding to inspect more units of a lot', () => {
  const status = fakeStatusPort();

  beforeEach(async () => {
    await resetForSampling();
    status.calls.length = 0;
  });

  const bodyOf = (requestId: string, overrides: Record<string, unknown> = {}) =>
    decisionBodyAt(FINISHED_VERSION)(requestId, {
      action: inspectMoreAction,
      furtherUnits: 5,
      ...overrides,
    });

  const askMore = (requestId: string, overrides: Record<string, unknown> = {}) =>
    decideWith(status, bodyOf(requestId, overrides));

  /** The requests that follow this one. */
  const followUpsOf = (requestId: string) =>
    asUser(database, clerk(), (tx) =>
      tx
        .select({ id: inspectionRequest.id, state: inspectionRequest.state })
        .from(inspectionRequest)
        .where(eq(inspectionRequest.previousRequestId, requestId)),
    );

  async function expectRefused(attempt: Promise<unknown>, requestId: string, code: string) {
    expect(await refusalBody(attempt)).toMatchObject({ code });
    expect(await storedDispositions(requestId)).toEqual([]);
    expect(await followUpsOf(requestId)).toEqual([]);
  }

  it('#2062 TC1 TC5 decides the request, moves no stock and makes the follow-up', async () => {
    const [requestId = ''] = await runRounds([fourPass]);
    const { data: decided } = await askMore(requestId, { reason: 'Not sure yet' });
    expect(decided).toMatchObject({ state: 'recorded', movementId: null });
    expect(await storedDispositions(requestId)).toMatchObject([
      { action: inspectMoreAction, furtherUnits: 5, state: 'recorded', reason: 'Not sure yet' },
    ]);
    expect(await storedInspectionRequest(requestId)).toMatchObject({ state: 'decided' });
    expect(status.calls).toEqual([]);
    expect(await followUpsOf(requestId)).toEqual([
      { id: decided.followUpRequestId, state: 'ready' },
    ]);
    const lines = await asUser(database, clerk(), (tx) =>
      tx.select().from(dispositionLine).orderBy(asc(dispositionLine.stockKeyId)),
    );
    expect(lines).toHaveLength(40);
    expect(new Set(lines.map((line) => line.action))).toEqual(new Set([inspectMoreAction]));
    expect(await auditedFields('disposition', decided.dispositionId)).toMatchObject({
      action: inspectMoreAction,
      further_units: '5',
    });
  });

  it('#2062 TC1 starts the follow-up as a further round for the units asked for', async () => {
    const [, second = ''] = await runRounds([fourPass, fourPass]);
    expect(await readRun(second)).toMatchObject({ round: 2, furtherUnits: 4 });
  });

  it('#2062 TC2 needs a finished inspection', async () => {
    const requestId = await createLotsRequest([{ lotCode: 'LOT-A', unitCount: 40 }]);
    const attempt = askMore(requestId, { expectedRequestVersion: 1 });
    const { code } = qualityDecisionErrors.inspectMoreNeedsFinishedInspection;
    await expectRefused(attempt, requestId, code);
  });

  it('#2062 TC3 is refused when every unit has a result', async () => {
    const requestId = await createLotsRequest([{ lotCode: 'LOT-A', unitCount: 3 }]);
    await judgeLot(requestId, 'pass');
    const { code } = qualityDecisionErrors.inspectMoreAllUnitsInspected;
    await expectRefused(askMore(requestId), requestId, code);
  });

  it('#2062 TC3 is refused for a request with one unit', async () => {
    const { data: created } = await create(clerk(), requestBody({ stockKeyId: uuidv7() }));
    await judgeLot(created.requestId, 'pass');
    const { code } = qualityDecisionErrors.inspectMoreAllUnitsInspected;
    await expectRefused(askMore(created.requestId), created.requestId, code);
  });

  it('#2062 TC3 counts the units of every round as inspected', async () => {
    const [, second = ''] = await runRounds([fourPass, fourPass]);
    const { code } = qualityDecisionErrors.furtherUnitsTooMany;
    await expectRefused(askMore(second, { furtherUnits: 33 }), second, code);
    await askMore(second, { furtherUnits: 32 });
    expect(await followUpsOf(second)).toHaveLength(1);
  });

  it('#2062 TC4 needs a second person for a lot that failed', async () => {
    const [requestId = ''] = await runRounds([oneOfFourFails]);
    const { code } = qualityDecisionErrors.secondPersonNeeded;
    await expectRefused(askMore(requestId), requestId, code);
  });

  it('#2062 TC6 stores one decision and one follow-up for a retry', async () => {
    const [requestId = ''] = await runRounds([fourPass]);
    const body = bodyOf(requestId);
    const { data: decided } = await decideWith(status, body);
    expect((await decideWith(status, body)).data).toEqual(decided);
    expect(await storedDispositions(requestId)).toHaveLength(1);
    expect(await followUpsOf(requestId)).toHaveLength(1);
  });

  it('#2062 TC7 lets one of two decisions at once through', async () => {
    const [requestId = ''] = await runRounds([fourPass]);
    const outcomes = await Promise.allSettled([askMore(requestId), askMore(requestId)]);
    expect(outcomes.map((outcome) => outcome.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(await followUpsOf(requestId)).toHaveLength(1);
  });

  it('#2062 TC7 has its follow-up rejected with a receipt rejected at the same moment', async () => {
    const [requestId = ''] = await runRounds([fourPass]);
    const rejection = {
      commandId: uuidv7(),
      receipt: { module: 'purchasing', type: 'goods_receipt', id: 'GR-1' },
      reasonCode: 'quality_reject',
    };
    const command = rejectReceiptCommand({ branchId: branchOf(home(), 0).id, ports: status });
    const caller = await callerOf(clerk());
    let rejecting: ReturnType<typeof executeCommand<unknown, ReceiptRejected>> | undefined;
    // Asked for inside the decision, which holds the lock of the request by then.
    const lookupStockPlaces: typeof ports.lookupStockPlaces = async (tx, stockKeyIds) => {
      rejecting = executeCommand(caller, command, rejection);
      await setTimeout(REACHES_THE_LOCK_MS);
      return status.lookupStockPlaces?.(tx, stockKeyIds) ?? new Map();
    };
    const { data: decided } = await decideWith({ ...status, lookupStockPlaces }, bodyOf(requestId));
    const outcome = await rejecting;
    expect(outcome?.data.rejected.map((row) => row.requestId)).toEqual([decided.followUpRequestId]);
  });

  it('#2062 TC8 decides a request once', async () => {
    const [requestId = ''] = await runRounds([fourPass]);
    await askMore(requestId);
    const again = askMore(requestId, { expectedRequestVersion: FINISHED_VERSION + 1 });
    expect(await refusalBody(again)).toMatchObject({
      fields: [{ field: 'requestId', message: qualityDecisionErrors.requestNotReady.message }],
    });
  });

  it('#2062 TC10 is allowed while the receipt has a failed result', async () => {
    const [requestId = ''] = await runRounds([fourPass]);
    const command = recordReceiptResultCommand({ branchId: branchOf(home(), 0).id });
    await executeCommand(await callerOf(clerk()), command, {
      commandId: uuidv7(),
      receipt: { module: 'purchasing', type: 'goods_receipt', id: 'GR-1' },
      verdict: 'fail',
      reasonCode: 'papers_missing',
    });
    await askMore(requestId);
    expect(await followUpsOf(requestId)).toHaveLength(1);
  });
});
