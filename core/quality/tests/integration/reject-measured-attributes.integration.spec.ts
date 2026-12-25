import { uuidv7 } from '@loomtiq/db';
import { deriveCommandId, executeCommand } from '@loomtiq/write';
import {
  rejectReceiptCommand,
  type AttributeLink,
  type MeasuredAttributesCall,
  type RejectReceiptFactoryInput,
} from '../../index';
import { clerk, record, resultBody } from './capture-fixtures';
import { storedDispositions } from './decide-fixtures';
import {
  finishInspection,
  finishInspectionBody,
  finishPorts,
  finishUnit,
  finishUnitBody,
  startRunOf,
  storedRequestOf,
} from './finish-fixtures';
import {
  branchOf,
  callerOf,
  create,
  createSeries,
  database,
  fakeStatusPort,
  home,
  requestBody,
} from './request-fixtures';

const RECEIPT = { module: 'purchasing', type: 'goods_receipt', id: 'GR-1' };
const LINK = { characteristicCode: 'length', attributeCode: 'attr_a' };
const ONE_UNIT = { minimumUnits: 1 };

describe('reject a receipt whose standard links a characteristic to an attribute', () => {
  const status = fakeStatusPort();
  const recordMeasuredAttributes =
    vi.fn<(tx: unknown, call: MeasuredAttributesCall) => Promise<void>>();

  beforeEach(async () => {
    await database.reset();
    await createSeries(clerk(), branchOf(home(), 0).companyId);
    status.calls.length = 0;
    recordMeasuredAttributes.mockReset();
  });

  const standardsWith = (attributeLinks: AttributeLink[]) => () =>
    finishPorts(ONE_UNIT)
      .standards()
      .map((entry) => ({ ...entry, attributeLinks }));

  const rejectBody = () => ({
    commandId: uuidv7(),
    receipt: RECEIPT,
    reasonCode: 'quality_reject',
  });

  async function reject(
    body: unknown,
    ports: Partial<RejectReceiptFactoryInput['ports']> = {
      standards: standardsWith([LINK]),
      recordMeasuredAttributes,
    },
  ) {
    const command = rejectReceiptCommand({
      branchId: branchOf(home(), 0).id,
      ports: { ...status, ...ports },
    });
    return executeCommand(await callerOf(clerk()), command, body);
  }

  async function requestOfReceipt(lineId: string, stockKeyId: string): Promise<string> {
    const { data: created } = await create(
      clerk(),
      requestBody({ stockKeyId, sourceDocument: { ...RECEIPT, lineId } }),
    );
    return created.requestId;
  }

  /** A request of the receipt whose one unit measured this length, waiting for its decision. */
  async function measuredRequest(
    lineId: string,
    length: string,
    stockKeyId: string = uuidv7(),
  ): Promise<{ requestId: string; stockKeyId: string }> {
    const requestId = await requestOfReceipt(lineId, stockKeyId);
    const { units } = await startRunOf(requestId, ONE_UNIT);
    for (const unit of units) {
      await record(resultBody(unit.id, { value: { value: length, unit: 'MTR' } }));
      await finishUnit(finishUnitBody(unit.id));
    }
    await finishInspection(finishInspectionBody(requestId));
    return { requestId, stockKeyId };
  }

  const sentSubjects = () =>
    recordMeasuredAttributes.mock.calls.flatMap(([, call]) => call.subjects);

  it('#1436 TC1 sends what the finished unit of an inspected request measured', async () => {
    const { requestId, stockKeyId } = await measuredRequest('L-1', '12.5');
    const body = rejectBody();

    await reject(body);

    expect(sentSubjects()).toEqual([
      {
        commandId: deriveCommandId(
          deriveCommandId(body.commandId, requestId),
          `measured-attributes:${stockKeyId}`,
        ),
        stockKeyId,
        values: [{ attributeCode: 'attr_a', value: '12.5', unit: 'MTR' }],
      },
    ]);
  });

  it('#1436 TC1 sends each value under its own command id when two requests share a stock key', async () => {
    const { stockKeyId } = await measuredRequest('L-1', '12.5');
    await measuredRequest('L-2', '11.75', stockKeyId);

    await reject(rejectBody());

    const subjects = sentSubjects();
    expect(subjects.map(({ values }) => values[0]?.value).sort()).toEqual(['11.75', '12.5']);
    expect(new Set(subjects.map(({ commandId }) => commandId)).size).toBe(2);
  });

  it('#1436 TC2 rejects a request that was never inspected and sends nothing for it', async () => {
    const inspected = await measuredRequest('L-1', '12.5');
    const notInspected = await requestOfReceipt('L-2', uuidv7());

    const { data: outcome } = await reject(rejectBody());

    expect(outcome.rejected.map(({ requestId }) => requestId).sort()).toEqual(
      [inspected.requestId, notInspected].sort(),
    );
    expect(sentSubjects().map(({ stockKeyId }) => stockKeyId)).toEqual([inspected.stockKeyId]);
  });

  it('#1436 TC3 rejects an inspected request without calling the port when no standard has a link', async () => {
    const { requestId } = await measuredRequest('L-1', '12.5');

    await reject(rejectBody(), { standards: standardsWith([]), recordMeasuredAttributes });

    expect(await storedRequestOf(requestId)).toMatchObject({ state: 'decided' });
    expect(recordMeasuredAttributes).not.toHaveBeenCalled();
  });

  it('#1436 TC3 rejects an inspected request when the host has no port', async () => {
    const { requestId } = await measuredRequest('L-1', '12.5');

    await reject(rejectBody(), { standards: standardsWith([LINK]) });

    expect(await storedRequestOf(requestId)).toMatchObject({ state: 'decided' });
  });

  it('#1436 TC4 rejects no request of the receipt when the port refuses the second one', async () => {
    const first = await measuredRequest('L-1', '12.5');
    const second = await measuredRequest('L-2', '11.75');
    recordMeasuredAttributes
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('attribute_not_defined'));

    await expect(reject(rejectBody())).rejects.toThrow('attribute_not_defined');

    expect(recordMeasuredAttributes).toHaveBeenCalledTimes(2);
    for (const { requestId } of [first, second]) {
      expect(await storedDispositions(requestId)).toEqual([]);
      expect(await storedRequestOf(requestId)).toMatchObject({ state: 'awaiting_decision' });
    }
  });

  it('#1436 TC5 sends the values once for a rejection sent twice', async () => {
    await measuredRequest('L-1', '12.5');
    const body = rejectBody();

    await reject(body);
    await reject(body);

    expect(recordMeasuredAttributes).toHaveBeenCalledTimes(1);
  });
});
