import { eq } from 'drizzle-orm';
import {
  qualityDecisionErrors,
  qualityStockKeyErrors,
  receiptFailVerdict,
} from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, auditEntryProbe } from '@loomtiq/testing';
import { executeCommand, stampInsert } from '@loomtiq/write';
import { createInspectionRequestCommand } from '../../application/create-request';
import { moveToInspectionCommand } from '../../application/move-to-inspection';
import { receiptResult } from '../../infra/result-schema';
import { disposition, inspectionRequest } from '../../infra/schema';
import { clerk, refusalBody } from './capture-fixtures';
import { decideWith, decisionBodyAt, storedInspectionRequest } from './decide-fixtures';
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
  createUnitRequest,
  database,
  fakeStatusPort,
  fakeTransferPort,
  home,
  ports,
  requestBody,
  stampFor,
  unitKeys,
} from './request-fixtures';

const NO_DOCUMENT = { source: 'manual', sourceDocument: null, kind: 'ad_hoc' } as const;
const decisionBody = decisionBodyAt(1);
const REJECT = { action: 'reject', reason: 'Failed the visual check' };

function receiptLine(lineId: string) {
  return { module: 'purchasing', type: 'goods_receipt', id: 'GR-1', lineId };
}

describe('releasing stock that two open requests hold', () => {
  const status = fakeStatusPort();
  const transfer = fakeTransferPort();

  beforeEach(async () => {
    await database.reset();
    await createSeries(clerk(), branchOf(home(), 0).companyId);
  });

  const release = (requestId: string, overrides: Record<string, unknown> = {}) =>
    decideWith(status, decisionBody(requestId, overrides));

  async function receiptRequest(stockKeyId: string, lineId = 'L-1') {
    const { data: created } = await create(
      clerk(),
      requestBody({ stockKeyId, sourceDocument: receiptLine(lineId) }),
    );
    return created.requestId;
  }

  async function manualRequest(stockKeyId: string) {
    const { data: created } = await create(clerk(), requestBody({ ...NO_DOCUMENT, stockKeyId }));
    return created.requestId;
  }

  /** A manual request first, then a goods receipt that adds its request to the same key. */
  async function manualAndReceiptOnOneKey() {
    const stockKeyId = uuidv7();
    const manualRequestId = await manualRequest(stockKeyId);
    const receiptRequestId = await receiptRequest(stockKeyId);
    return { stockKeyId, manualRequestId, receiptRequestId };
  }

  /** Inspects every unit of a request; a unit on one of the failed keys gets a defect. */
  async function inspect(
    requestId: string,
    result: { lotVerdict: 'pass' | 'fail'; failedKeyIds?: readonly string[] },
  ) {
    const { units } = await startRunOf(requestId, { minimumUnits: 1 });
    for (const unit of units) {
      await captureUnit(unit.id, result.failedKeyIds?.includes(unit.stockKeyId) ? 1 : 0);
      await finishUnit(finishUnitBody(unit.id));
    }
    await finishInspection(
      finishInspectionBody(requestId),
      finishPorts({ minimumUnits: 1, lotVerdict: result.lotVerdict }),
    );
  }

  /** Moves a request's lot to an inspection place, where it lands on the given stock key. */
  async function moveOnto(requestId: string, toStockKeyId: string) {
    transfer.behaviour.toStockKeyId = toStockKeyId;
    const command = moveToInspectionCommand({
      branchId: branchOf(home(), 0).id,
      ports: {
        lookupStockLocationType: ports.lookupStockLocationType,
        findUncoveredStock: status.findUncoveredStock,
        findShortStock: status.findShortStock,
        transferStock: transfer.transferStock,
      },
    });
    await executeCommand(await callerOf(clerk()), command, {
      commandId: uuidv7(),
      businessDate: '2026-12-22',
      requestId,
      expectedRequestVersion: 1,
      toLocationId: uuidv7(),
    });
  }

  async function manualRequestMovedOnto(stockKeyId: string): Promise<string> {
    const requestId = await manualRequest(uuidv7());
    await moveOnto(requestId, stockKeyId);
    return requestId;
  }

  /** The release is refused on the field `action`, and the refusal names the other request. */
  async function expectRefusedNaming(attempt: Promise<unknown>, otherRequestId: string) {
    const refusal = await refusalBody(attempt);
    const other = await storedInspectionRequest(otherRequestId);
    const { code, message } = qualityStockKeyErrors.underInspection;
    expect(refusal).toEqual({
      code,
      message,
      fields: [{ field: 'action', message: `${message} ${other?.number}` }],
    });
  }

  function stored() {
    return asUser(database, clerk(), async (tx) => ({
      requests: await tx.select().from(inspectionRequest).orderBy(inspectionRequest.id),
      dispositions: await tx.select().from(disposition),
      auditRows: await tx.select().from(auditEntryProbe).orderBy(auditEntryProbe.id),
    }));
  }

  it('#1151 TC1 refuses to release a goods receipt request while a manual one holds the key, and stores nothing', async () => {
    const { manualRequestId, receiptRequestId } = await manualAndReceiptOnOneKey();
    const before = await stored();

    await expectRefusedNaming(release(receiptRequestId), manualRequestId);

    expect(await stored()).toEqual(before);
  });

  it('#1151 TC1 refuses to release a manual request while a goods receipt request holds the key', async () => {
    const { manualRequestId, receiptRequestId } = await manualAndReceiptOnOneKey();

    await expectRefusedNaming(release(manualRequestId), receiptRequestId);
  });

  it('#1151 TC1 releases the key once the other request has passed it', async () => {
    const { manualRequestId, receiptRequestId } = await manualAndReceiptOnOneKey();
    await inspect(manualRequestId, { lotVerdict: 'pass' });

    const { data: decided } = await release(receiptRequestId);

    expect(decided.state).toBe('posted');
  });

  it('#1151 TC1 keeps the stock a passed manual request still waits for: the receipt is released once the missing stock is back', async () => {
    const { stockKeyId, manualRequestId, receiptRequestId } = await manualAndReceiptOnOneKey();
    await inspect(manualRequestId, { lotVerdict: 'pass' });
    status.behaviour.short = [
      {
        stockKeyId,
        held: { value: '20.5', unit: 'MTR' },
        covered: { value: '120.5', unit: 'MTR' },
      },
    ];

    const refusal = await refusalBody(release(receiptRequestId));
    expect(refusal).toMatchObject({ code: qualityDecisionErrors.heldStockShort.code });
    expect((await stored()).dispositions).toEqual([]);

    status.behaviour.short = [];
    const { data: decided } = await release(receiptRequestId);
    expect(decided.state).toBe('posted');
  });

  it('#1151 TC1 refuses to release the key after the lot of the other request failed', async () => {
    const { manualRequestId, receiptRequestId } = await manualAndReceiptOnOneKey();
    await inspect(manualRequestId, { lotVerdict: 'fail' });

    await expectRefusedNaming(release(receiptRequestId), manualRequestId);
  });

  it('#1151 TC1 refuses to release the key after the receipt of the other request failed', async () => {
    const { manualRequestId, receiptRequestId } = await manualAndReceiptOnOneKey();
    await inspect(receiptRequestId, { lotVerdict: 'pass' });
    await asUser(database, clerk(), (tx) =>
      tx.insert(receiptResult).values({
        ...stampInsert(stampFor(home())),
        branchId: branchOf(home(), 0).id,
        sourceModule: 'purchasing',
        sourceType: 'goods_receipt',
        sourceId: 'GR-1',
        verdict: receiptFailVerdict,
        reasonCode: 'quality_fail',
        recordedByName: 'Inspector A',
      }),
    );

    await expectRefusedNaming(release(manualRequestId), receiptRequestId);
  });

  it('#1151 TC1 refuses a decision per unit only when it releases the shared unit', async () => {
    const stockKeys = unitKeys();
    const [shared] = stockKeys;
    if (!shared) {
      throw new Error('the request needs a unit');
    }
    const sharedKeyId = shared.stockKeyId;
    const manualRequestId = await manualRequest(sharedKeyId.toUpperCase());
    const { requestId } = await createUnitRequest(clerk(), { stockKeys });

    await expectRefusedNaming(release(requestId), manualRequestId);

    const { data: decided } = await release(requestId, {
      reason: REJECT.reason,
      unitActions: [{ stockKeyId: sharedKeyId, action: 'reject' }],
    });
    expect(decided.state).toBe('posted');
  });

  it('#1151 TC1 refuses only the unit that failed in the other request', async () => {
    const { requestId: receiptRequestId, stockKeys } = await createUnitRequest(clerk());
    const [failed, passed] = stockKeys;
    if (!failed || !passed) {
      throw new Error('the request needs two units');
    }
    await inspect(receiptRequestId, { lotVerdict: 'pass', failedKeyIds: [failed.stockKeyId] });
    const onFailedUnit = await manualRequestMovedOnto(failed.stockKeyId);
    const onPassedUnit = await manualRequestMovedOnto(passed.stockKeyId);

    await expectRefusedNaming(
      release(onFailedUnit, { expectedRequestVersion: 2 }),
      receiptRequestId,
    );
    const { data: decided } = await release(onPassedUnit, { expectedRequestVersion: 2 });
    expect(decided.state).toBe('posted');
  });

  it('#1151 TC2 refuses the release after a manual request was moved onto the key', async () => {
    const stockKeyId = uuidv7();
    const receiptRequestId = await receiptRequest(stockKeyId);
    const manualRequestId = await manualRequestMovedOnto(stockKeyId);

    await expectRefusedNaming(release(receiptRequestId), manualRequestId);
    await expectRefusedNaming(
      release(manualRequestId, { expectedRequestVersion: 2 }),
      receiptRequestId,
    );
  });

  it('#1151 TC2 refuses to release a goods receipt request moved onto the key of a manual one', async () => {
    const stockKeyId = uuidv7();
    const manualRequestId = await manualRequest(stockKeyId);
    const receiptRequestId = await receiptRequest(uuidv7());
    await moveOnto(receiptRequestId, stockKeyId);

    await expectRefusedNaming(
      release(receiptRequestId, { expectedRequestVersion: 2 }),
      manualRequestId,
    );
  });

  it('#1151 TC2 refuses the release when the other request arrives on the key while the stock changes', async () => {
    const stockKeyId = uuidv7();
    const receiptRequestId = await receiptRequest(stockKeyId);
    const manualRequestId = await manualRequest(uuidv7());
    const statusAfterMove: typeof status = {
      ...status,
      changeStockStatus: async (call) => {
        await moveOnto(manualRequestId, stockKeyId);
        return status.changeStockStatus(call);
      },
    };

    await expectRefusedNaming(
      decideWith(statusAfterMove, decisionBody(receiptRequestId)),
      manualRequestId,
    );
  });

  it('#1151 TC3 releases every goods receipt request on one key, also one that was moved there', async () => {
    const stockKeyId = uuidv7();
    const firstId = await receiptRequest(stockKeyId, 'L-1');
    const secondId = await receiptRequest(stockKeyId, 'L-2');
    const movedId = await receiptRequest(uuidv7(), 'L-3');
    await moveOnto(movedId, stockKeyId);

    await release(firstId);
    await release(movedId, { expectedRequestVersion: 2 });
    await release(secondId);

    const { requests } = await stored();
    expect(requests.map((request) => request.state)).toEqual(['decided', 'decided', 'decided']);
  });

  it.each(['receiptRequestId', 'manualRequestId'] as const)(
    '#1151 TC4 rejects a request while another one holds the key (%s)',
    async (rejected) => {
      const requestIds = await manualAndReceiptOnOneKey();

      const { data: decided } = await decideWith(
        status,
        decisionBody(requestIds[rejected], REJECT),
      );

      expect(decided.state).toBe('posted');
    },
  );

  it.each([
    ['is cancelled', () => ({ state: 'cancelled' })],
    ['belongs to another branch', () => ({ branchId: branchOf(home(), 1).id })],
  ])('#1151 TC5 releases the key when the other request %s', async (_case, changes) => {
    const { manualRequestId, receiptRequestId } = await manualAndReceiptOnOneKey();
    await asUser(database, clerk(), (tx) =>
      tx.update(inspectionRequest).set(changes()).where(eq(inspectionRequest.id, manualRequestId)),
    );

    const { data: decided } = await release(receiptRequestId);

    expect(decided.state).toBe('posted');
  });

  it('#1151 TC5 releases the key when the other request belongs to another tenant', async () => {
    const stockKeyId = uuidv7();
    const neighbour = database.fixture.tenants[1];
    if (!neighbour) {
      throw new Error('the fixture needs two tenants');
    }
    const { id: branchId, companyId } = branchOf(neighbour, 0);
    await createSeries(neighbour.users.corporate, companyId);
    await executeCommand(
      await callerOf(neighbour.users.corporate),
      createInspectionRequestCommand({ branchId, companyId, ports }),
      requestBody({ ...NO_DOCUMENT, stockKeyId }),
    );
    const receiptRequestId = await receiptRequest(stockKeyId);

    const { data: decided } = await release(receiptRequestId);

    expect(decided.state).toBe('posted');
  });
});
