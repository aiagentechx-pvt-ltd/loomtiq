import { eq } from 'drizzle-orm';
import { qualityDecisionErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { decideDispositionCommand } from '../../application/decide-disposition';
import { disposition } from '../../infra/schema';
import { clerk, refusalBody } from './capture-fixtures';
import {
  captureUnit,
  finishInspection,
  finishInspectionBody,
  finishPorts,
  finishUnit,
  finishUnitBody,
  startRun,
  storedRequestOf,
} from './finish-fixtures';
import {
  branchOf,
  callerOf,
  createSeries,
  createUnitRequest,
  database,
  fakeStatusPort,
  home,
} from './request-fixtures';

describe('decide a request that has results', () => {
  const status = fakeStatusPort();

  beforeEach(async () => {
    await database.reset();
    await createSeries(clerk(), branchOf(home(), 0).companyId);
    status.calls.length = 0;
  });

  /** Finishes two of the three units, the first with a defect when asked, then the inspection. */
  async function finishedRun(options: { failFirstUnit: boolean; lotVerdict: 'pass' | 'fail' }) {
    const { requestId, units } = await startRun();
    const [first, second] = units;
    if (!first || !second) {
      throw new Error('the run needs two units');
    }
    await captureUnit(first.id, options.failFirstUnit ? 1 : 0);
    await captureUnit(second.id);
    await finishUnit(finishUnitBody(first.id));
    await finishUnit(finishUnitBody(second.id));
    await finishInspection(
      finishInspectionBody(requestId),
      finishPorts({ lotVerdict: options.lotVerdict }),
    );
    return requestId;
  }

  function decisionBody(requestId: string, overrides: Record<string, unknown> = {}) {
    return {
      commandId: uuidv7(),
      requestId,
      expectedRequestVersion: 3,
      action: 'release',
      ...overrides,
    };
  }

  async function decide(body: unknown) {
    const branch = branchOf(home(), 0);
    const command = decideDispositionCommand({
      branchId: branch.id,
      companyId: branch.companyId,
      ports: { changeStockStatus: status.changeStockStatus },
    });
    return executeCommand(await callerOf(clerk()), command, body);
  }

  const storedDispositions = (requestId: string) =>
    asUser(database, clerk(), (tx) =>
      tx.select().from(disposition).where(eq(disposition.requestId, requestId)),
    );

  it('#951 TC1 refuses to release a lot whose result failed and changes no stock', async () => {
    const requestId = await finishedRun({ failFirstUnit: false, lotVerdict: 'fail' });
    const refusal = await refusalBody(decide(decisionBody(requestId)));
    expect(refusal).toMatchObject({
      code: qualityDecisionErrors.lotResultFailed.code,
      fields: [{ field: 'action' }],
    });
    expect(status.calls).toHaveLength(0);
    expect(await storedDispositions(requestId)).toEqual([]);
    expect(await storedRequestOf(requestId)).toMatchObject({
      state: 'awaiting_decision',
      version: 3,
    });
  });

  it('#951 TC2 refuses to release a whole lot that has a failed unit', async () => {
    const requestId = await finishedRun({ failFirstUnit: true, lotVerdict: 'pass' });
    const refusal = await refusalBody(decide(decisionBody(requestId)));
    expect(refusal).toMatchObject({
      code: qualityDecisionErrors.unitResultFailed.code,
      fields: [{ field: 'action' }],
    });
    expect(status.calls).toHaveLength(0);
    expect(await storedDispositions(requestId)).toEqual([]);
    expect(await storedRequestOf(requestId)).toMatchObject({
      state: 'awaiting_decision',
      version: 3,
    });
  });

  it('#951 TC3 rejects the lot that has a failed unit and a failed result', async () => {
    const requestId = await finishedRun({ failFirstUnit: true, lotVerdict: 'fail' });
    const { data: decided } = await decide(
      decisionBody(requestId, { action: 'reject', reason: 'Failed the inspection' }),
    );
    expect(decided.state).toBe('posted');
    expect(status.calls).toHaveLength(1);
    expect(status.calls[0]?.lines[0]).toMatchObject({
      toStatus: 'blocked',
      toStatusReason: 'rejected',
    });
    expect(await storedDispositions(requestId)).toHaveLength(1);
    expect(await storedRequestOf(requestId)).toMatchObject({ state: 'decided', version: 4 });
  });

  it('#951 TC4 decides a request with no inspection as it did before', async () => {
    const { requestId } = await createUnitRequest(clerk());
    const { data: released } = await decide(decisionBody(requestId, { expectedRequestVersion: 1 }));
    expect(released.state).toBe('posted');
    expect(status.calls[0]?.lines[0]).toMatchObject({ toStatus: 'available' });
    // A second request needs its own source document line: one line gets one request.
    const { requestId: rejectedId } = await createUnitRequest(clerk(), {
      sourceDocument: { module: 'purchasing', type: 'goods_receipt', id: 'GR-2', lineId: 'L-2' },
    });
    await decide(
      decisionBody(rejectedId, {
        expectedRequestVersion: 1,
        action: 'reject',
        reason: 'Failed the visual check',
      }),
    );
    expect(status.calls[1]?.lines[0]).toMatchObject({ toStatus: 'blocked' });
  });

  it('#951 TC5 refuses a decision while the inspection is in progress', async () => {
    const { requestId } = await startRun();
    const refusal = await refusalBody(
      decide(decisionBody(requestId, { expectedRequestVersion: 2 })),
    );
    expect(refusal).toMatchObject({
      fields: [{ field: 'requestId', message: qualityDecisionErrors.requestNotReady.message }],
    });
    expect(status.calls).toHaveLength(0);
  });

  it('#951 TC6 releases a lot whose result and units passed', async () => {
    const requestId = await finishedRun({ failFirstUnit: false, lotVerdict: 'pass' });
    const { data: decided } = await decide(decisionBody(requestId));
    expect(decided.state).toBe('posted');
    expect(status.calls[0]?.lines[0]).toMatchObject({ toStatus: 'available' });
    expect(await storedRequestOf(requestId)).toMatchObject({ state: 'decided', version: 4 });
  });
});
