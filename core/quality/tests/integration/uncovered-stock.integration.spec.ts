import { eq } from 'drizzle-orm';
import { qualityDecisionErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { rejectReceiptCommand } from '../../application/reject-receipt';
import { inspectionRequest } from '../../infra/schema';
import { clerk, refusalBody } from './capture-fixtures';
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
  createUnitRequest,
  database,
  fakeStatusPort,
  home,
  requestBody,
} from './request-fixtures';

const RECEIPT = { module: 'purchasing', type: 'goods_receipt', id: 'GR-900' };
const LOT_QUANTITY = { value: '120.500000', unit: 'MTR' };

describe('stock on hold that no request covers', () => {
  const status = fakeStatusPort();
  const decisionBody = decisionBodyAt(1);

  beforeEach(async () => {
    await database.reset();
    await createSeries(clerk(), branchOf(home(), 0).companyId);
    status.calls.length = 0;
    status.checkedKeys.length = 0;
    status.shortCheckedKeys.length = 0;
    status.behaviour.uncovered = [];
    status.behaviour.short = [];
  });

  async function requestOn(stockKeyId: string, lineId: string) {
    const { data: created } = await create(
      clerk(),
      requestBody({ stockKeyId, sourceDocument: { ...RECEIPT, lineId } }),
    );
    return created.requestId;
  }

  function setState(requestId: string, state: string) {
    return asUser(database, clerk(), (tx) =>
      tx.update(inspectionRequest).set({ state }).where(eq(inspectionRequest.id, requestId)),
    );
  }

  /** Inventory finds 5 MTR on the key that no request asked about. */
  function raiseHeldStock(stockKeyId: string) {
    status.behaviour.uncovered = [
      {
        stockKeyId,
        held: { value: '125.5', unit: 'MTR' },
        covered: { value: '120.5', unit: 'MTR' },
      },
    ];
  }

  it.each([
    { action: 'release', reason: null },
    { action: 'reject', reason: 'Failed the visual check' },
  ])(
    '#900 TC1 refuses to $action a lot whose stock on hold rose after the request, naming it and both quantities',
    async (choice) => {
      const stockKeyId = uuidv7();
      const requestId = await requestOn(stockKeyId, 'L-1');
      raiseHeldStock(stockKeyId);
      const refusal = await refusalBody(decideWith(status, decisionBody(requestId, choice)));
      expect(refusal).toMatchObject({
        code: qualityDecisionErrors.heldStockNotCovered.code,
        fields: [
          {
            field: 'requestId',
            message: expect.stringContaining('LOT-1: 125.5 MTR / 120.5 MTR'),
          },
        ],
      });
      expect(await storedDispositions(requestId)).toEqual([]);
      expect(await storedInspectionRequest(requestId)).toMatchObject({
        state: 'ready',
        version: 1,
      });
    },
  );

  it('#900 TC1 names the handling unit whose stock rose', async () => {
    const { requestId, stockKeys } = await createUnitRequest(clerk());
    const raised = stockKeys.find((key) => key.handlingUnitCode === 'ROLL-2');
    if (!raised) {
      throw new Error('The unit request has no ROLL-2.');
    }
    raiseHeldStock(raised.stockKeyId);
    const refusal = await refusalBody(decideWith(status, decisionBody(requestId)));
    expect(refusal).toMatchObject({
      fields: [{ message: expect.stringContaining('ROLL-2: 125.5 MTR / 120.5 MTR') }],
    });
  });

  it('#900 TC1 refuses to reject a whole receipt when stock of one of its lots rose, and stores nothing', async () => {
    const raisedKeyId = uuidv7();
    const untouchedKeyId = uuidv7();
    const untouched = await requestOn(untouchedKeyId, 'L-1');
    const raised = await requestOn(raisedKeyId, 'L-2');
    await setState(await requestOn(uuidv7(), 'L-3'), 'cancelled');
    raiseHeldStock(raisedKeyId);
    const command = rejectReceiptCommand({ branchId: branchOf(home(), 0).id, ports: status });
    const refusal = await refusalBody(
      executeCommand(await callerOf(clerk()), command, {
        commandId: uuidv7(),
        receipt: RECEIPT,
        reasonCode: 'quality_reject',
      }),
    );
    expect(refusal).toMatchObject({
      code: qualityDecisionErrors.heldStockNotCovered.code,
      fields: [{ field: 'receipt' }],
    });
    expect(status.checkedKeys).toHaveLength(2);
    expect(status.checkedKeys).toEqual(
      expect.arrayContaining([
        { stockKeyId: untouchedKeyId, moved: [LOT_QUANTITY], waiting: [] },
        { stockKeyId: raisedKeyId, moved: [LOT_QUANTITY], waiting: [] },
      ]),
    );
    for (const requestId of [untouched, raised]) {
      expect(await storedDispositions(requestId)).toEqual([]);
      expect(await storedInspectionRequest(requestId)).toMatchObject({ state: 'ready' });
    }
  });

  it('#900 TC2 decides two requests on one stock key in turn, counting only the one still open as waiting', async () => {
    const sharedKeyId = uuidv7();
    const first = await requestOn(sharedKeyId, 'L-1');
    const second = await requestOn(sharedKeyId, 'L-2');
    await requestOn(uuidv7(), 'L-3');
    await decideWith(status, decisionBody(first));
    await decideWith(status, decisionBody(second));
    expect(status.checkedKeys).toEqual([
      { stockKeyId: sharedKeyId, moved: [LOT_QUANTITY], waiting: [LOT_QUANTITY] },
      { stockKeyId: sharedKeyId, moved: [LOT_QUANTITY], waiting: [] },
    ]);
    expect(await storedInspectionRequest(second)).toMatchObject({ state: 'decided' });
  });

  /** Inventory finds 20.5 MTR less on the key than the other open requests wait for. */
  function takeHeldStockAway(stockKeyId: string) {
    status.behaviour.short = [
      {
        stockKeyId,
        held: { value: '220.5', unit: 'MTR' },
        covered: { value: '241', unit: 'MTR' },
      },
    ];
  }

  it('#1151 TC1 refuses a release that would leave another open request short, naming the lot and both quantities, and stores nothing', async () => {
    const sharedKeyId = uuidv7();
    await requestOn(sharedKeyId, 'L-1');
    const second = await requestOn(sharedKeyId, 'L-2');
    takeHeldStockAway(sharedKeyId);

    const refusal = await refusalBody(decideWith(status, decisionBody(second)));

    expect(refusal).toMatchObject({
      code: qualityDecisionErrors.heldStockShort.code,
      fields: [
        { field: 'requestId', message: expect.stringContaining('LOT-1: 220.5 MTR / 241 MTR') },
      ],
    });
    expect(await storedDispositions(second)).toEqual([]);
    expect(await storedInspectionRequest(second)).toMatchObject({ state: 'ready', version: 1 });
  });

  it("#1151 TC4 does not count another branch's request on the stock key as waiting", async () => {
    const sharedKeyId = uuidv7();
    const released = await requestOn(sharedKeyId, 'L-1');
    const elsewhere = await requestOn(sharedKeyId, 'L-2');
    await asUser(database, clerk(), (tx) =>
      tx
        .update(inspectionRequest)
        .set({ branchId: branchOf(home(), 1).id })
        .where(eq(inspectionRequest.id, elsewhere)),
    );

    await decideWith(status, decisionBody(released));

    expect(status.shortCheckedKeys).toEqual([
      { stockKeyId: sharedKeyId, moved: [LOT_QUANTITY], waiting: [] },
    ]);
  });

  it('#1151 TC3 rejects a lot on a stock key that is short', async () => {
    const stockKeyId = uuidv7();
    const requestId = await requestOn(stockKeyId, 'L-1');
    takeHeldStockAway(stockKeyId);

    await decideWith(status, decisionBody(requestId, { action: 'reject', reason: 'Torn' }));

    expect(await storedInspectionRequest(requestId)).toMatchObject({ state: 'decided' });
  });

  it('#1151 TC3 rejects the unit on a short stock key and releases the rest', async () => {
    const { requestId, stockKeys } = await createUnitRequest(clerk());
    const [rejected] = stockKeys;
    if (!rejected) {
      throw new Error('The unit request has no units.');
    }
    takeHeldStockAway(rejected.stockKeyId);

    await decideWith(
      status,
      decisionBody(requestId, {
        reason: 'Torn',
        unitActions: [{ stockKeyId: rejected.stockKeyId, action: 'reject' }],
      }),
    );

    expect(await storedDispositions(requestId)).toMatchObject([{ action: 'partial_release' }]);
  });

  it.each([
    { state: 'needs_standard', waiting: [LOT_QUANTITY] },
    { state: 'requested', waiting: [LOT_QUANTITY] },
    { state: 'ready', waiting: [LOT_QUANTITY] },
    { state: 'in_progress', waiting: [LOT_QUANTITY] },
    { state: 'awaiting_decision', waiting: [LOT_QUANTITY] },
    { state: 'cancelled', waiting: [] },
  ])(
    '#900 TC2 counts $waiting.length lots as waiting when the other request on the stock key is $state',
    async ({ state, waiting }) => {
      const sharedKeyId = uuidv7();
      const decided = await requestOn(sharedKeyId, 'L-1');
      const other = await requestOn(sharedKeyId, 'L-2');
      await setState(other, state);
      await decideWith(status, decisionBody(decided));
      expect(status.checkedKeys).toEqual([
        { stockKeyId: sharedKeyId, moved: [LOT_QUANTITY], waiting },
      ]);
    },
  );
});
