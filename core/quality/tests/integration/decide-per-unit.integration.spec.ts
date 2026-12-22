import { and, asc, eq } from 'drizzle-orm';
import { qualityDecisionErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, auditEntryProbe } from '@loomtiq/testing';
import { deriveCommandId } from '@loomtiq/write';
import { dispositionLine } from '../../infra/result-schema';
import { inspectionUnit } from '../../infra/schema';
import { decideWith, decisionBodyAt, storedDispositions } from './decide-fixtures';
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
  create,
  createSeries,
  createUnitRequest,
  database,
  fakeStatusPort,
  home,
  requestBody,
} from './request-fixtures';

const MANY_KEYS = 40;
const REJECTED_KEYS = 2;
const REASON = 'Torn edge';

describe('decide per unit', () => {
  const status = fakeStatusPort();

  beforeEach(async () => {
    await database.reset();
    await createSeries(clerk(), branchOf(home(), 0).companyId);
    status.calls.length = 0;
    status.behaviour.refuse = false;
  });

  const decisionBody = decisionBodyAt(1);

  const decide = (body: unknown) => decideWith(status, body);

  const storedLines = (dispositionId: string) =>
    asUser(database, clerk(), (tx) =>
      tx
        .select()
        .from(dispositionLine)
        .where(eq(dispositionLine.dispositionId, dispositionId))
        .orderBy(asc(dispositionLine.stockKeyId)),
    );

  /** The status each stock key of the first inventory call was sent to. */
  const toStatusOf = (keyIds: readonly string[]) =>
    Object.fromEntries(
      (status.calls[0]?.lines ?? [])
        .filter((line) => keyIds.includes(line.stockKeyId))
        .map((line) => [line.stockKeyId, line.toStatus]),
    );

  /** A request of forty handling units of one metre each. */
  async function manyKeysRequest() {
    const stockKeys = Array.from({ length: MANY_KEYS }, (_unused, index) => ({
      stockKeyId: uuidv7(),
      handlingUnitCode: `UNIT-${index + 1}`,
      quantity: { value: '1', unit: 'MTR' },
    }));
    const lot = { lotCode: 'LOT-1', quantity: { value: `${MANY_KEYS}`, unit: 'MTR' }, units: [] };
    const { data: created } = await create(
      clerk(),
      requestBody({ stockKeyId: null, stockKeys, lot }),
    );
    return { requestId: created.requestId, keyIds: stockKeys.map((key) => key.stockKeyId).sort() };
  }

  /** Two of the three units are finished; the first fails. Returns the stock key of each unit. */
  async function finishedRun(lotVerdict: 'pass' | 'fail') {
    const { requestId, units } = await startRun();
    const [first, second] = units;
    if (!first || !second) {
      throw new Error('the run needs two units');
    }
    await captureUnit(first.id, 1);
    await captureUnit(second.id);
    await finishUnit(finishUnitBody(first.id));
    await finishUnit(finishUnitBody(second.id));
    await finishInspection(finishInspectionBody(requestId), finishPorts({ lotVerdict }));
    const keys = await asUser(database, clerk(), (tx) =>
      tx
        .select({ stockKeyId: inspectionUnit.stockKeyId })
        .from(inspectionUnit)
        .where(eq(inspectionUnit.requestId, requestId))
        .orderBy(asc(inspectionUnit.position)),
    );
    return { requestId, keyIds: keys.map((key) => key.stockKeyId) };
  }

  it('#952 TC1 releases forty keys with two rejected in one status change and one movement', async () => {
    const { requestId, keyIds } = await manyKeysRequest();
    const rejectedIds = keyIds.slice(0, REJECTED_KEYS);
    const body = decisionBody(requestId, {
      reason: REASON,
      unitActions: rejectedIds.map((stockKeyId) => ({ stockKeyId, action: 'reject' })),
    });
    const { data: decided } = await decide(body);
    expect(status.calls).toHaveLength(1);
    const call = status.calls[0];
    expect(call).toMatchObject({
      commandId: deriveCommandId(body.commandId, 'change-status'),
      dispositionId: decided.dispositionId,
      reasonCode: 'quality_partial',
    });
    expect(call?.lines).toHaveLength(MANY_KEYS);
    const blocked = call?.lines.filter((line) => line.toStatus === 'blocked') ?? [];
    expect(blocked.map((line) => line.stockKeyId)).toEqual(rejectedIds);
    expect(blocked.every((line) => line.toStatusReason === 'rejected')).toBe(true);
    const available = call?.lines.filter((line) => line.toStatus === 'available') ?? [];
    expect(available).toHaveLength(MANY_KEYS - REJECTED_KEYS);
    expect(available.every((line) => line.toStatusReason === null)).toBe(true);
    const [stored] = await storedDispositions(requestId);
    expect(stored).toMatchObject({
      action: 'partial_release',
      state: 'posted',
      reason: REASON,
      movementId: decided.movementId,
    });
    const lines = await storedLines(decided.dispositionId);
    expect(lines).toHaveLength(MANY_KEYS);
    expect(lines.filter((line) => line.action === 'reject').map((line) => line.stockKeyId)).toEqual(
      [...rejectedIds].sort(),
    );
    expect(lines.every((line) => line.quantityValue === '1.000000')).toBe(true);
    expect(await storedRequestOf(requestId)).toMatchObject({ state: 'decided', version: 2 });
    const audited = await asUser(database, clerk(), (tx) =>
      tx
        .select()
        .from(auditEntryProbe)
        .where(
          and(
            eq(auditEntryProbe.entity, 'disposition'),
            eq(auditEntryProbe.entityId, decided.dispositionId),
            eq(auditEntryProbe.fieldName, 'line_count'),
          ),
        ),
    );
    // An audited number may read back as a number.
    expect(audited.map((row) => String(row.afterValue))).toEqual([String(MANY_KEYS)]);
  });

  it('#952 TC1 matches a unit action to its stock key in any letter case', async () => {
    const { requestId, keyIds } = await manyKeysRequest();
    const [rejectedKeyId] = keyIds;
    await decide(
      decisionBody(requestId, {
        reason: REASON,
        unitActions: [{ stockKeyId: rejectedKeyId?.toUpperCase(), action: 'reject' }],
      }),
    );
    const blocked = status.calls[0]?.lines.filter((line) => line.toStatus === 'blocked');
    expect(blocked?.map((line) => line.stockKeyId)).toEqual([rejectedKeyId]);
  });

  it('#952 TC1 releases the passed units of a run and rejects the failed one', async () => {
    const { requestId, keyIds } = await finishedRun('pass');
    const [failedKeyId] = keyIds;
    const { data: decided } = await decide(
      decisionBody(requestId, {
        expectedRequestVersion: 3,
        reason: REASON,
        unitActions: [{ stockKeyId: failedKeyId, action: 'reject' }],
      }),
    );
    expect(decided.state).toBe('posted');
    expect(toStatusOf(keyIds)).toEqual(
      Object.fromEntries(
        keyIds.map((stockKeyId) => [
          stockKeyId,
          stockKeyId === failedKeyId ? 'blocked' : 'available',
        ]),
      ),
    );
    expect((await storedDispositions(requestId))[0]?.action).toBe('partial_release');
  });

  it('#952 TC1 lets the default reject keep a passed unit released', async () => {
    const { requestId, keyIds } = await finishedRun('pass');
    const [, keptKeyId] = keyIds;
    await decide(
      decisionBody(requestId, {
        expectedRequestVersion: 3,
        action: 'reject',
        reason: REASON,
        unitActions: [{ stockKeyId: keptKeyId, action: 'release' }],
      }),
    );
    expect(toStatusOf(keyIds)).toEqual(
      Object.fromEntries(
        keyIds.map((stockKeyId) => [
          stockKeyId,
          stockKeyId === keptKeyId ? 'available' : 'blocked',
        ]),
      ),
    );
  });

  it('#952 TC2 keeps the id, lines and action of a whole-lot release or reject, with one line per key', async () => {
    const { requestId, stockKeys } = await createUnitRequest(clerk());
    const body = decisionBody(requestId);
    const { data: released } = await decide(body);
    expect(status.calls[0]).toMatchObject({
      commandId: deriveCommandId(body.commandId, 'change-status'),
      reasonCode: 'quality_release',
    });
    expect(status.calls[0]?.lines.every((line) => line.toStatus === 'available')).toBe(true);
    expect((await storedDispositions(requestId))[0]?.action).toBe('release');
    const lines = await storedLines(released.dispositionId);
    expect(lines.map((line) => line.stockKeyId)).toEqual(
      stockKeys.map((key) => key.stockKeyId).sort(),
    );
    expect(lines.every((line) => line.action === 'release')).toBe(true);
    const { requestId: rejectedId } = await createUnitRequest(clerk(), {
      sourceDocument: { module: 'purchasing', type: 'goods_receipt', id: 'GR-2', lineId: 'L-2' },
    });
    const { data: rejected } = await decide(
      decisionBody(rejectedId, { action: 'reject', reason: REASON }),
    );
    expect(status.calls[1]).toMatchObject({ reasonCode: 'quality_reject' });
    expect((await storedDispositions(rejectedId))[0]?.action).toBe('reject');
    const rejectedLines = await storedLines(rejected.dispositionId);
    expect(rejectedLines).toHaveLength(stockKeys.length);
    expect(rejectedLines.every((line) => line.action === 'reject')).toBe(true);
  });

  it('#952 TC2 stores the common action when every key is given the same one', async () => {
    const { requestId, stockKeys } = await createUnitRequest(clerk());
    await decide(
      decisionBody(requestId, {
        reason: REASON,
        unitActions: stockKeys.map((key) => ({ stockKeyId: key.stockKeyId, action: 'reject' })),
      }),
    );
    expect(status.calls[0]).toMatchObject({ reasonCode: 'quality_reject' });
    expect((await storedDispositions(requestId))[0]?.action).toBe('reject');
  });

  it('#952 TC3 refuses a unit action for a stock key outside the request', async () => {
    const { requestId } = await createUnitRequest(clerk());
    const refusal = await refusalBody(
      decide(
        decisionBody(requestId, {
          reason: REASON,
          unitActions: [{ stockKeyId: uuidv7(), action: 'reject' }],
        }),
      ),
    );
    expect(refusal).toMatchObject({
      code: qualityDecisionErrors.unitNotInRequest.code,
      fields: [{ field: 'unitActions' }],
    });
    expect(status.calls).toHaveLength(0);
    expect(await storedDispositions(requestId)).toEqual([]);
    expect(await storedRequestOf(requestId)).toMatchObject({ state: 'ready', version: 1 });
  });

  it('#952 TC4 refuses to release a failed unit, by its own entry or by the default', async () => {
    const { requestId, keyIds } = await finishedRun('pass');
    const [failedKeyId] = keyIds;
    const own = await refusalBody(
      decide(
        decisionBody(requestId, {
          expectedRequestVersion: 3,
          action: 'reject',
          reason: REASON,
          unitActions: [{ stockKeyId: failedKeyId, action: 'release' }],
        }),
      ),
    );
    expect(own).toMatchObject({ code: qualityDecisionErrors.unitResultFailed.code });
    const byDefault = await refusalBody(
      decide(decisionBody(requestId, { expectedRequestVersion: 3 })),
    );
    expect(byDefault).toMatchObject({ code: qualityDecisionErrors.unitResultFailed.code });
    expect(status.calls).toHaveLength(0);
    expect(await storedDispositions(requestId)).toEqual([]);
  });

  it('#952 TC4 releases no unit of a failed lot, even a passed one', async () => {
    const { requestId, keyIds } = await finishedRun('fail');
    const [failedKeyId] = keyIds;
    const refusal = await refusalBody(
      decide(
        decisionBody(requestId, {
          expectedRequestVersion: 3,
          reason: REASON,
          unitActions: [{ stockKeyId: failedKeyId, action: 'reject' }],
        }),
      ),
    );
    expect(refusal).toMatchObject({ code: qualityDecisionErrors.lotResultFailed.code });
    expect(status.calls).toHaveLength(0);
    await decide(
      decisionBody(requestId, { expectedRequestVersion: 3, action: 'reject', reason: REASON }),
    );
    expect(status.calls[0]?.lines.every((line) => line.toStatus === 'blocked')).toBe(true);
  });

  it('#952 TC5 stores nothing when inventory refuses, and a retry then succeeds once', async () => {
    const { requestId, keyIds } = await manyKeysRequest();
    const body = decisionBody(requestId, {
      reason: REASON,
      unitActions: [{ stockKeyId: keyIds[0], action: 'reject' }],
    });
    status.behaviour.refuse = true;
    await expect(decide(body)).rejects.toThrow('insufficient_stock');
    expect(await storedDispositions(requestId)).toEqual([]);
    expect(await storedRequestOf(requestId)).toMatchObject({ state: 'ready', version: 1 });
    const linesAfterRefusal = await asUser(database, clerk(), (tx) =>
      tx.select().from(dispositionLine),
    );
    expect(linesAfterRefusal).toEqual([]);
    status.behaviour.refuse = false;
    const { data: decided } = await decide(body);
    expect(await storedDispositions(requestId)).toHaveLength(1);
    expect(await storedLines(decided.dispositionId)).toHaveLength(MANY_KEYS);
  });

  it('#952 TC6 calls inventory once for a retry and refuses the same id with another split', async () => {
    const { requestId, keyIds } = await manyKeysRequest();
    const body = decisionBody(requestId, {
      reason: REASON,
      unitActions: [{ stockKeyId: keyIds[0], action: 'reject' }],
    });
    const first = await decide(body);
    const replay = await decide(body);
    expect(replay.data).toEqual(first.data);
    expect(status.calls).toHaveLength(1);
    const otherSplit = { ...body, unitActions: [{ stockKeyId: keyIds[1], action: 'reject' }] };
    await expect(decide(otherSplit)).rejects.toMatchObject({ code: 'idempotency_conflict' });
    expect(await storedLines(first.data.dispositionId)).toHaveLength(MANY_KEYS);
  });

  it('#952 TC7 stores one line for a request of one stock key', async () => {
    const stockKeyId = uuidv7();
    const { data: created } = await create(
      clerk(),
      requestBody({
        stockKeyId,
        lot: { lotCode: 'LOT-7', quantity: { value: '120.5', unit: 'MTR' }, units: [] },
      }),
    );
    const { data: decided } = await decide(decisionBody(created.requestId));
    expect(status.calls[0]?.lines).toHaveLength(1);
    expect((await storedDispositions(created.requestId))[0]).toMatchObject({
      action: 'release',
      state: 'posted',
    });
    expect(await storedLines(decided.dispositionId)).toMatchObject([
      {
        stockKeyId,
        handlingUnitCode: 'LOT-7',
        action: 'release',
        quantityValue: '120.500000',
        quantityUnit: 'MTR',
      },
    ]);
  });
});
