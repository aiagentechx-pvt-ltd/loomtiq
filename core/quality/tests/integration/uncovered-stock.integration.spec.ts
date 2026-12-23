import { qualityDecisionErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { executeCommand } from '@loomtiq/write';
import { rejectReceiptCommand } from '../../application/reject-receipt';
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
    status.behaviour.uncovered = [];
  });

  async function requestOn(stockKeyId: string, lineId: string) {
    const { data: created } = await create(
      clerk(),
      requestBody({ stockKeyId, sourceDocument: { ...RECEIPT, lineId } }),
    );
    return created.requestId;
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
            message: expect.stringContaining('LOT-1: 125.5 MTR on hold, 120.5 MTR requested'),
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
    raiseHeldStock(raised?.stockKeyId ?? '');
    const refusal = await refusalBody(decideWith(status, decisionBody(requestId)));
    expect(refusal).toMatchObject({
      fields: [{ message: expect.stringContaining('ROLL-2: 125.5 MTR on hold') }],
    });
  });

  it('#900 TC1 refuses to reject a whole receipt when stock of one of its lots rose, and stores nothing', async () => {
    const raisedKeyId = uuidv7();
    const untouched = await requestOn(uuidv7(), 'L-1');
    const raised = await requestOn(raisedKeyId, 'L-2');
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
});
