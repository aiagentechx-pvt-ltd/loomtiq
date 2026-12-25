import { qualityDecisionErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { decideDispositionCommand } from '../../application/decide-disposition';
import { dispositionLine, lotResult } from '../../infra/result-schema';
import { clerk } from './capture-fixtures';
import {
  decideWith,
  decisionBodyAt,
  storedDispositions,
  storedInspectionRequest,
} from './decide-fixtures';
import {
  captureUnit,
  finishInspection,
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
  createSeries,
  database,
  fakeStatusPort,
  home,
  outputBody,
  requestBody,
  unitKeys,
} from './request-fixtures';

const decisionBody = decisionBodyAt(1);
const ADJUST = { action: 'adjust' };

const storedLines = () =>
  asUser(database, clerk(), (tx) =>
    tx
      .select({ stockKeyId: dispositionLine.stockKeyId, action: dispositionLine.action })
      .from(dispositionLine),
  );

/** Inspects the request, fails its lot, and returns the version it then has. */
async function failInspection(requestId: string): Promise<number> {
  const { units } = await startRunOf(requestId, { minimumUnits: 1 });
  for (const unit of units) {
    await captureUnit(unit.id, 1);
    await finishUnit(finishUnitBody(unit.id));
  }
  const { data: finished } = await finishInspection(
    finishInspectionBody(requestId),
    finishPorts({ minimumUnits: 1, lotVerdict: 'fail' }),
  );
  return finished.version;
}

describe('deciding a produced lot as adjust', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(clerk(), branchOf(home(), 0).companyId);
  });

  it('#1483 TC1 #1483 TC2 decides a failed lot and posts nothing to inventory', async () => {
    const status = fakeStatusPort();
    const { data: request } = await create(clerk(), outputBody());
    const version = await failInspection(request.requestId);

    const { data: decided } = await decideWith(
      status,
      decisionBodyAt(version)(request.requestId, ADJUST),
    );

    expect(decided).toMatchObject({ state: 'recorded', movementId: null });
    expect(await storedDispositions(request.requestId)).toMatchObject([
      { action: 'adjust', state: 'recorded', movementId: null },
    ]);
    expect(await storedInspectionRequest(request.requestId)).toMatchObject({ state: 'decided' });
    expect(status.calls).toEqual([]);
    expect(status.checkedKeys).toEqual([]);
    expect(status.shortCheckedKeys).toEqual([]);
  });

  it.each([
    ['goods_receipt', requestBody()],
    ['manual', requestBody({ source: 'manual', sourceDocument: null, kind: 'ad_hoc' })],
    ['import', requestBody({ source: 'import', sourceDocument: null })],
  ])('#1483 TC3 refuses adjust on a request from %s, naming it', async (source, body) => {
    const { data: request } = await create(clerk(), body);

    await expect(
      decideWith(fakeStatusPort(), decisionBody(request.requestId, ADJUST)),
    ).rejects.toMatchObject({
      fields: [{ field: 'action', message: expect.stringContaining(source) }],
    });
    expect(await storedDispositions(request.requestId)).toEqual([]);
  });

  it('#1483 TC3 refuses adjust given per stock key on a goods receipt', async () => {
    const stockKeys = unitKeys();
    const { data: request } = await create(clerk(), requestBody({ stockKeyId: null, stockKeys }));
    const unitActions = stockKeys.map(({ stockKeyId }) => ({ stockKeyId, ...ADJUST }));

    await expect(
      decideWith(
        fakeStatusPort(),
        decisionBody(request.requestId, { action: 'release', unitActions }),
      ),
    ).rejects.toMatchObject({ fields: [{ field: 'action' }] });
  });

  it('#1483 TC3 refuses to mix adjust with a release in one decision', async () => {
    const stockKeys = unitKeys();
    const { data: request } = await create(clerk(), outputBody({ stockKeyId: null, stockKeys }));
    const unitActions = [{ stockKeyId: stockKeys[0]?.stockKeyId, ...ADJUST }];

    await expect(
      decideWith(
        fakeStatusPort(),
        decisionBody(request.requestId, { action: 'release', unitActions }),
      ),
    ).rejects.toMatchObject({ fields: [{ field: 'unitActions' }] });
    expect(await storedDispositions(request.requestId)).toEqual([]);
  });

  async function adjustGranted(permission: string) {
    const { data: request } = await create(clerk(), outputBody());
    const { id: branchId, companyId } = branchOf(home(), 0);
    return executeCommand(
      await callerOf(clerk(), new Set([permission])),
      decideDispositionCommand({ branchId, companyId, ports: fakeStatusPort() }),
      decisionBody(request.requestId, ADJUST),
    );
  }

  it('#1483 TC4 needs only the disposition permission', async () => {
    const { data: decided } = await adjustGranted('quality.disposition.save');

    expect(decided.state).toBe('recorded');
  });

  it('#1483 TC4 refuses a caller without the disposition permission', async () => {
    await expect(adjustGranted('quality.request.save')).rejects.toMatchObject({
      code: 'AUTH-005',
    });
  });

  it('#1483 TC5 keeps the earlier run and its decision when the lot is requested again', async () => {
    const stockKeyId = uuidv7();
    const { data: first } = await create(clerk(), outputBody({ stockKeyId }));
    const version = await failInspection(first.requestId);
    await decideWith(fakeStatusPort(), decisionBodyAt(version)(first.requestId, ADJUST));

    const { data: second } = await create(
      clerk(),
      outputBody({
        stockKeyId,
        previousRequestId: first.requestId,
        sourceDocument: {
          module: 'production',
          type: 'production_order',
          id: 'MO-1',
          lineId: 'L-4',
        },
      }),
    );

    expect(second.state).toBe('ready');
    const lotResults = await asUser(database, clerk(), (tx) => tx.select().from(lotResult));
    expect(lotResults).toMatchObject([{ verdict: 'fail' }]);
    expect(await storedDispositions(first.requestId)).toMatchObject([{ action: 'adjust' }]);
    expect(await storedInspectionRequest(first.requestId)).toMatchObject({ state: 'decided' });
  });

  it('#1483 TC5 decides an adjusted request once', async () => {
    const { data: request } = await create(clerk(), outputBody());
    await decideWith(fakeStatusPort(), decisionBody(request.requestId, ADJUST));

    await expect(
      decideWith(fakeStatusPort(), decisionBodyAt(2)(request.requestId)),
    ).rejects.toMatchObject({
      fields: [{ field: 'requestId', message: qualityDecisionErrors.requestNotReady.message }],
    });
  });

  it('#1483 TC6 stores one line with the action adjust for each stock key', async () => {
    const stockKeys = unitKeys();
    const { data: request } = await create(clerk(), outputBody({ stockKeyId: null, stockKeys }));

    await decideWith(fakeStatusPort(), decisionBody(request.requestId, ADJUST));

    const lines = await storedLines();
    expect(lines).toHaveLength(stockKeys.length);
    expect(lines).toEqual(
      expect.arrayContaining(stockKeys.map(({ stockKeyId }) => ({ stockKeyId, ...ADJUST }))),
    );
  });
});
