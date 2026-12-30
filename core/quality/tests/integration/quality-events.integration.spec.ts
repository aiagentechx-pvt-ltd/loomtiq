import { asc, eq } from 'drizzle-orm';
import {
  dispositionPostedEventSchema,
  lotResultRecordedEventSchema,
  qualityEventNames,
} from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { decideDispositionCommand } from '../../application/decide-disposition';
import { finishInspectionCommand } from '../../application/finish-inspection';
import type { QualityPorts } from '../../application/ports';
import { rejectReceiptCommand } from '../../application/reject-receipt';
import { outboxEvent } from '../../infra/outbox-schema';
import { capture, clerk } from './capture-fixtures';
import { decisionBodyAt } from './decide-fixtures';
import {
  captureUnit,
  finishInspectionBody,
  finishPorts,
  finishUnit,
  finishUnitBody,
  startRunOf,
} from './finish-fixtures';
import {
  branchOf,
  callerOf,
  create,
  createUnitRequest,
  database,
  fakeStatusPort,
  home,
  itemId,
  requestBody,
} from './request-fixtures';
import { askForRound, fourPass, oneOfFourFails, runRounds } from './round-fixtures';
import { resetForSampling } from './start-sample-fixtures';

const BUSINESS_DATE = '2026-12-22';
const RECEIPT = { module: 'purchasing', type: 'goods_receipt', id: 'GR-1' };

describe('the events of a lot result and a decision', () => {
  const status = fakeStatusPort();
  const itemLookups: (readonly string[])[] = [];
  /** The host's lookup: every item is a fabric. */
  const lookupItems: QualityPorts['lookupItems'] = async (_tx, ids) => {
    itemLookups.push(ids);
    return new Map(
      ids.map((id) => [id, { id, code: 'F-1', name: 'F', active: true, itemClass: 'fabric' }]),
    );
  };

  beforeEach(async () => {
    await resetForSampling();
    itemLookups.length = 0;
    status.behaviour.refuse = false;
  });

  async function eventsNamed(name: string) {
    const events = await asUser(database, clerk(), (tx) =>
      tx
        .select({ payload: outboxEvent.payload })
        .from(outboxEvent)
        .where(eq(outboxEvent.eventName, name))
        .orderBy(asc(outboxEvent.createdAt), asc(outboxEvent.id)),
    );
    return events.map(({ payload }) => payload);
  }
  const lotResults = async () =>
    (await eventsNamed(qualityEventNames.lotResultRecorded)).map((payload) =>
      lotResultRecordedEventSchema.parse(payload),
    );
  const decisions = async () =>
    (await eventsNamed(qualityEventNames.dispositionPosted)).map((payload) =>
      dispositionPostedEventSchema.parse(payload),
    );

  async function decide(body: unknown) {
    const branch = branchOf(home(), 0);
    const command = decideDispositionCommand({
      branchId: branch.id,
      companyId: branch.companyId,
      businessDate: BUSINESS_DATE,
      mayApprove: true,
      ports: { ...status, lookupItems },
    });
    return executeCommand(await callerOf(clerk()), command, body);
  }

  async function finishThreeUnits(headlineMeasureCode?: string) {
    const { requestId } = await createUnitRequest(clerk());
    const { units } = await startRunOf(requestId);
    for (const { id } of units) {
      await captureUnit(id);
      await finishUnit(finishUnitBody(id));
    }
    const scoringPorts = finishPorts(headlineMeasureCode ? { headlineMeasureCode } : {});
    const ports = { ...scoringPorts, lookupItems };
    const body = finishInspectionBody(requestId);
    const finish = () =>
      capture(
        (branchId) => finishInspectionCommand({ branchId, businessDate: BUSINESS_DATE, ports }),
        body,
      );
    await finish();
    return { requestId, finish };
  }

  it('#1795 TC1 a finished inspection tells of its lot result once, also when it is sent again', async () => {
    const { requestId, finish } = await finishThreeUnits('score');
    await finish();
    expect(await lotResults()).toMatchObject([
      {
        branchId: branchOf(home(), 0).id,
        requestId,
        firstRequestId: requestId,
        isReinspection: false,
        requestKind: 'incoming',
        supplierId: requestBody().supplierId,
        itemId,
        itemClass: 'fabric',
        businessDate: BUSINESS_DATE,
        verdict: 'pass',
        headline: { code: 'score', value: '3.5' },
      },
    ]);
  });

  it('#1795 TC1 a standard without a headline measure gives a result without one', async () => {
    await finishThreeUnits();
    expect(await lotResults()).toMatchObject([{ headline: null }]);
  });

  it('#1795 TC2 a decision tells of each stock key once, with what was done to it', async () => {
    const { requestId, stockKeys } = await createUnitRequest(clerk());
    const [rejected] = stockKeys;
    const body = decisionBodyAt(1)(requestId, {
      reason: 'One roll is torn',
      unitActions: [{ stockKeyId: rejected?.stockKeyId, action: 'reject' }],
    });
    const { data: decided } = await decide(body);
    await decide(body);
    const [event, ...others] = await decisions();
    expect(others).toEqual([]);
    expect(event).toMatchObject({
      requestId,
      dispositionId: decided.dispositionId,
      hasLotResult: false,
      action: 'partial_release',
      itemClass: 'fabric',
      businessDate: BUSINESS_DATE,
    });
    expect(event?.parts).toHaveLength(3);
    expect(event?.parts).toEqual(
      expect.arrayContaining([
        { action: 'reject', quantity: { value: '30.25', unit: 'MTR' } },
        { action: 'release', quantity: { value: '50', unit: 'MTR' } },
        { action: 'release', quantity: { value: '40.25', unit: 'MTR' } },
      ]),
    );
  });

  it('#1795 TC2 a refused decision leaves no event', async () => {
    const { requestId } = await createUnitRequest(clerk());
    status.behaviour.refuse = true;
    await expect(decide(decisionBodyAt(1)(requestId))).rejects.toThrow('insufficient_stock');
    expect(await decisions()).toEqual([]);
  });

  it('#1795 TC2 a rejected receipt tells of each request, and asks for the item classes once', async () => {
    for (const lineId of ['L-1', 'L-2']) {
      const sourceDocument = { ...RECEIPT, lineId };
      await create(clerk(), requestBody({ stockKeyId: uuidv7(), sourceDocument }));
    }
    const command = rejectReceiptCommand({
      branchId: branchOf(home(), 0).id,
      businessDate: BUSINESS_DATE,
      ports: { ...status, lookupItems },
    });
    await executeCommand(await callerOf(clerk()), command, {
      commandId: uuidv7(),
      receipt: RECEIPT,
      reasonCode: 'quality_reject',
    });
    const wholeLot = [{ action: 'reject', quantity: { value: '120.5', unit: 'MTR' } }];
    const rejection = { action: 'reject', itemClass: 'fabric', parts: wholeLot };
    expect(await decisions()).toMatchObject([rejection, rejection]);
    expect(itemLookups).toEqual([[itemId]]);
  });

  it('#1795 TC5 the events of a further round name the first request of the lot', async () => {
    const [first = '', second = ''] = await runRounds([oneOfFourFails, fourPass]);
    expect(
      (await lotResults()).map(({ requestId, firstRequestId }) => [requestId, firstRequestId]),
    ).toEqual([
      [first, first],
      [second, first],
    ]);
  });

  it('#1795 TC5 a decision to inspect more tells of itself, and moves nothing', async () => {
    const [requestId = ''] = await runRounds([fourPass]);
    await decide(
      decisionBodyAt(3)(requestId, { action: 'inspect_more', reason: 'Unsure', furtherUnits: 4 }),
    );
    const [event] = await decisions();
    expect(event).toMatchObject({
      requestId,
      hasLotResult: true,
      action: 'inspect_more',
      businessDate: BUSINESS_DATE,
    });
    expect(event?.parts.every(({ action }) => action === 'inspect_more')).toBe(true);
  });

  it('#1795 TC5 a rejected receipt names the first request of a lot in its further round', async () => {
    const [first = ''] = await runRounds([oneOfFourFails], {
      request: { sourceDocument: { ...RECEIPT, lineId: 'L-1' } },
    });
    const second = await askForRound(first, 4);
    const command = rejectReceiptCommand({
      branchId: branchOf(home(), 0).id,
      businessDate: BUSINESS_DATE,
      ports: { ...status, lookupItems },
    });
    await executeCommand(await callerOf(clerk()), command, {
      commandId: uuidv7(),
      receipt: RECEIPT,
      reasonCode: 'quality_reject',
    });
    expect(await decisions()).toMatchObject([
      { requestId: second, firstRequestId: first, isReinspection: false, hasLotResult: true },
    ]);
  });

  it('#1795 TC5 a lot inspected again after its decision says so, and names no earlier request as its first', async () => {
    const { requestId: rejected } = await createUnitRequest(clerk());
    await decide(decisionBodyAt(1)(rejected, { action: 'reject', reason: 'Torn' }));
    const { data: again } = await create(
      clerk(),
      requestBody({
        stockKeyId: uuidv7(),
        sourceDocument: null,
        source: 'manual',
        previousRequestId: rejected,
      }),
    );
    await decide(decisionBodyAt(1)(again.requestId));
    expect(await decisions()).toMatchObject([
      { requestId: rejected, isReinspection: false },
      { requestId: again.requestId, firstRequestId: again.requestId, isReinspection: true },
    ]);
  });
});
