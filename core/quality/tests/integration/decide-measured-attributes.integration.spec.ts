import { inspectMoreAction } from '@loomtiq/contracts';
import { asUser } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { uuidv7 } from '@loomtiq/db';
import { decideDispositionCommand, type MeasuredAttributesCall } from '../../index';
import { insertMeasurement } from '../../infra/result-line-repository';
import { clerk, record, resultBody, voidBody, voidLine } from './capture-fixtures';
import { decisionBodyAt, storedDispositions } from './decide-fixtures';
import {
  captureUnit,
  finishInspection,
  finishInspectionBody,
  finishPorts,
  finishUnit,
  finishUnitBody,
  startRun,
  startRunOf,
  storedRequestOf,
} from './finish-fixtures';
import {
  branchOf,
  callerOf,
  create,
  createSeries,
  createUnitRequest,
  database,
  fakeStatusPort,
  home,
  outputBody,
  stampFor,
} from './request-fixtures';

const LINK = { characteristicCode: 'length', attributeCode: 'attr_a' };
const measured = (value: string) => [{ attributeCode: 'attr_a', value, unit: 'MTR' }];

describe('decide a request whose standard links a characteristic to an attribute', () => {
  const status = fakeStatusPort();
  const recordMeasuredAttributes =
    vi.fn<(tx: unknown, call: MeasuredAttributesCall) => Promise<void>>();
  const decisionBody = decisionBodyAt(3);

  beforeEach(async () => {
    await database.reset();
    await createSeries(clerk(), branchOf(home(), 0).companyId);
    status.calls.length = 0;
    recordMeasuredAttributes.mockReset();
  });

  async function decide(body: unknown) {
    const { id: branchId, companyId } = branchOf(home(), 0);
    const standards = () =>
      finishPorts()
        .standards()
        .map((entry) => ({ ...entry, attributeLinks: [LINK] }));
    const command = decideDispositionCommand({
      branchId,
      companyId,
      ports: { ...status, standards, recordMeasuredAttributes },
    });
    return executeCommand(await callerOf(clerk()), command, body);
  }

  async function startedRun() {
    const { requestId, units } = await startRun();
    const [first, second, unfinished] = units;
    if (!first || !second || !unfinished) {
      throw new Error('the run needs three units');
    }
    return { requestId, first, second, unfinished };
  }

  /** Finishes these units and then the inspection, so that the request waits for its decision. */
  async function finishRun(requestId: string, units: readonly { id: string }[]) {
    for (const unit of units) {
      await finishUnit(finishUnitBody(unit.id));
    }
    await finishInspection(finishInspectionBody(requestId));
  }

  /** Two of the three units measured 12.5 metres and finished; the third is never inspected. */
  async function finishedRun() {
    const run = await startedRun();
    await captureUnit(run.first.id);
    await captureUnit(run.second.id);
    await finishRun(run.requestId, [run.first, run.second]);
    return run;
  }

  /** The values the port got for each stock key, from its only call. */
  function sentValues() {
    expect(recordMeasuredAttributes).toHaveBeenCalledTimes(1);
    const subjects = recordMeasuredAttributes.mock.calls[0]?.[1].subjects ?? [];
    return Object.fromEntries(subjects.map((subject) => [subject.stockKeyId, subject.values]));
  }

  it('#1420 TC2 sends what each finished unit measured when the lot is released', async () => {
    const { requestId, first, second } = await finishedRun();

    await decide(decisionBody(requestId));

    expect(sentValues()).toEqual({
      [first.stockKeyId]: measured('12.5'),
      [second.stockKeyId]: measured('12.5'),
    });
  });

  it('#1420 TC3 sends the same when the lot is rejected', async () => {
    const { requestId, first, second } = await finishedRun();

    await decide(decisionBody(requestId, { action: 'reject', reason: 'Not needed' }));

    expect(sentValues()).toEqual({
      [first.stockKeyId]: measured('12.5'),
      [second.stockKeyId]: measured('12.5'),
    });
  });

  it('#2062 TC1 sends what every round measured when the lot is released', async () => {
    const { requestId, first, second, unfinished } = await finishedRun();
    const body = decisionBody(requestId, { action: inspectMoreAction, furtherUnits: 1 });
    const { data: asked } = await decide(body);
    expect(recordMeasuredAttributes).not.toHaveBeenCalled();

    const followUpId = asked.followUpRequestId ?? '';
    const { units } = await startRunOf(followUpId);
    const remaining = units.find((unit) => unit.stockKeyId === unfinished.stockKeyId);
    await record(resultBody(remaining?.id ?? '', { value: { value: '11', unit: 'MTR' } }));
    await finishRun(followUpId, remaining ? [remaining] : []);
    await decide(decisionBody(followUpId));

    expect(sentValues()).toEqual({
      [first.stockKeyId]: measured('12.5'),
      [second.stockKeyId]: measured('12.5'),
      [unfinished.stockKeyId]: measured('11'),
    });
  });

  it('#1483 TC2 sends nothing when a produced lot is adjusted, because it is not settled', async () => {
    const { data: request } = await create(clerk(), outputBody());
    const { units } = await startRunOf(request.requestId, { minimumUnits: 1 });
    for (const unit of units) {
      await captureUnit(unit.id);
    }
    await finishRun(request.requestId, units);

    const { data: decided } = await decide(decisionBody(request.requestId, { action: 'adjust' }));

    expect(decided.state).toBe('recorded');
    expect(recordMeasuredAttributes).not.toHaveBeenCalled();
  });

  it('#1420 TC4 sends nothing for a unit that is not finished, even with a measurement', async () => {
    const { requestId, first, second, unfinished } = await finishedRun();
    // No command can leave this state behind: finishing an inspection refuses it.
    await asUser(database, clerk(), (tx) =>
      insertMeasurement(tx, stampFor(home()), {
        id: uuidv7(),
        branchId: branchOf(home(), 0).id,
        unitId: unfinished.id,
        characteristicCode: 'length',
        value: '9',
        unit: 'MTR',
        recordedByName: 'Clerk',
      }),
    );

    await decide(decisionBody(requestId));

    expect(Object.keys(sentValues()).sort()).toEqual([first.stockKeyId, second.stockKeyId].sort());
  });

  it('#1420 TC5 sends only the replacement of a voided measurement', async () => {
    const { requestId, first, second } = await startedRun();
    const { data: wrong } = await record(resultBody(first.id));
    await voidLine(voidBody(first.id, wrong.lineId ?? ''));
    await record(resultBody(first.id, { value: { value: '11.75', unit: 'MTR' } }));
    await captureUnit(second.id);
    await finishRun(requestId, [first, second]);

    await decide(decisionBody(requestId));

    expect(sentValues()[first.stockKeyId]).toEqual(measured('11.75'));
  });

  it('#1420 TC6 decides a request with no inspection without calling the port', async () => {
    const { requestId } = await createUnitRequest(clerk());

    const { data: decided } = await decide(decisionBody(requestId, { expectedRequestVersion: 1 }));

    expect(decided.state).toBe('posted');
    expect(recordMeasuredAttributes).not.toHaveBeenCalled();
  });

  it('#1420 TC7 sends the values once for a decision sent twice', async () => {
    const { requestId } = await finishedRun();
    const body = decisionBody(requestId);

    await decide(body);
    await decide(body);

    expect(recordMeasuredAttributes).toHaveBeenCalledTimes(1);
  });

  it('#1420 TC8 stores no decision when the port refuses', async () => {
    const { requestId } = await finishedRun();
    recordMeasuredAttributes.mockRejectedValue(new Error('attribute_not_defined'));

    await expect(decide(decisionBody(requestId))).rejects.toThrow('attribute_not_defined');

    expect(await storedDispositions(requestId)).toEqual([]);
    expect(await storedRequestOf(requestId)).toMatchObject({
      state: 'awaiting_decision',
      version: 3,
    });
  });
});
