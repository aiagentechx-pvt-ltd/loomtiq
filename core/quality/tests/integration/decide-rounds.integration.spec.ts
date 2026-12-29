import { eq } from 'drizzle-orm';
import { qualityDecisionErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, countingDatabase, type CountingDatabase } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { recordReceiptResultCommand } from '../../application/record-receipt-result';
import { findRequestVerdicts } from '../../infra/inspection-queries';
import { insertUnitResult } from '../../infra/result-repository';
import { findEarlierRounds } from '../../infra/round-queries';
import { inspectionUnit } from '../../infra/schema';
import { clerk, refusalBody } from './capture-fixtures';
import {
  decideWith,
  decisionBodyAt,
  judgeLot,
  storedDispositions,
  storedInspectionRequest,
} from './decide-fixtures';
import { followUp, followUpBody } from './follow-up-fixtures';
import {
  branchOf,
  callerOf,
  create,
  database,
  fakeStatusPort,
  home,
  outputBody,
  stampFor,
} from './request-fixtures';
import { askForRound, fourPass, oneOfFourFails, runRounds, startAndJudge } from './round-fixtures';
import { resetForSampling } from './start-sample-fixtures';

const REASON = 'Torn edge';
const FAILED_LOT = { ...fourPass, lotVerdict: 'fail' as const };

describe('deciding a lot over the rounds of its inspection', () => {
  const status = fakeStatusPort();
  let counting: CountingDatabase;

  beforeAll(() => {
    counting = countingDatabase(database.appUrl, 2);
  });

  afterAll(async () => {
    await counting.end();
  });

  beforeEach(async () => {
    await resetForSampling();
    status.calls.length = 0;
  });

  /** Decides a request at the version it has now. */
  async function decide(requestId: string, overrides: Record<string, unknown> = {}) {
    const version = (await storedInspectionRequest(requestId))?.version ?? 0;
    return decideWith(status, decisionBodyAt(version)(requestId, overrides));
  }

  async function failedKeysOf(requestId: string) {
    return asUser(database, clerk(), async (tx) => {
      const rounds = await findEarlierRounds(tx, requestId);
      return (await findRequestVerdicts(tx, requestId, rounds)).failedStockKeyIds;
    });
  }

  const notReady = {
    fields: [{ field: 'requestId', message: qualityDecisionErrors.requestNotReady.message }],
  };

  it.each([
    ['release', {}],
    ['reject', { action: 'reject', reason: REASON }],
    ['adjust', { action: 'adjust' }],
  ])('#2061 TC1 takes no %s before its own inspection is finished', async (_action, overrides) => {
    const [first = ''] = await runRounds([oneOfFourFails]);
    const followUpId = await askForRound(first, 4);
    expect((await storedInspectionRequest(followUpId))?.state).toBe('ready');
    expect(await refusalBody(decide(followUpId, overrides))).toMatchObject(notReady);
    expect(await storedDispositions(followUpId)).toEqual([]);
    expect(status.calls).toEqual([]);
  });

  it('#2061 TC2 decides the earlier request only once', async () => {
    const [first = ''] = await runRounds([oneOfFourFails]);
    await askForRound(first, 4);
    expect(await refusalBody(decide(first))).toMatchObject(notReady);
  });

  it('#2061 TC3 never releases a unit that failed in an earlier round', async () => {
    const [, second = ''] = await runRounds([oneOfFourFails, fourPass]);
    expect(await refusalBody(decide(second))).toMatchObject({
      code: qualityDecisionErrors.unitResultFailed.code,
    });
    const [failedKey = ''] = await failedKeysOf(second);
    await decide(second, {
      reason: REASON,
      unitActions: [{ stockKeyId: failedKey, action: 'reject' }],
    });
    expect(await storedDispositions(second)).toMatchObject([{ action: 'partial_release' }]);
  });

  it('#2061 TC4 releases nothing of a lot that failed over all rounds', async () => {
    const [, second = ''] = await runRounds([oneOfFourFails, FAILED_LOT]);
    expect(await refusalBody(decide(second))).toMatchObject({
      code: qualityDecisionErrors.lotResultFailed.code,
    });
    await decide(second, { action: 'reject', reason: REASON });
    expect(await storedDispositions(second)).toMatchObject([{ action: 'reject' }]);
  });

  it('#2061 TC5 releases nothing of a receipt that failed', async () => {
    const [, second = ''] = await runRounds([fourPass, fourPass]);
    const command = recordReceiptResultCommand({ branchId: branchOf(home(), 0).id });
    await executeCommand(await callerOf(clerk()), command, {
      commandId: uuidv7(),
      receipt: { module: 'purchasing', type: 'goods_receipt', id: 'GR-1' },
      verdict: 'fail',
      reasonCode: 'papers_missing',
      note: null,
    });
    expect(await refusalBody(decide(second))).toMatchObject({
      code: qualityDecisionErrors.receiptResultFailed.code,
    });
  });

  it('#2061 TC6 lists a unit that failed in two rounds once', async () => {
    const [, second = ''] = await runRounds([oneOfFourFails, fourPass]);
    const [failedKey = ''] = await failedKeysOf(second);
    await asUser(database, clerk(), async (tx) => {
      const units = await tx
        .select({ id: inspectionUnit.id, stockKeyId: inspectionUnit.stockKeyId })
        .from(inspectionUnit)
        .where(eq(inspectionUnit.requestId, second));
      await insertUnitResult(tx, stampFor(home()), {
        id: uuidv7(),
        branchId: branchOf(home(), 0).id,
        unitId: units.find((unit) => unit.stockKeyId === failedKey)?.id ?? '',
        verdict: 'fail',
        grade: null,
        finishedByName: 'Inspector',
        measures: [],
      });
    });
    expect(await failedKeysOf(second)).toEqual([failedKey]);
  });

  it('#2061 TC7 reads the failed units of one more round with one more statement', async () => {
    const [, second = '', third = ''] = await runRounds([oneOfFourFails, fourPass, fourPass]);
    async function statementsFor(requestId: string) {
      counting.reset();
      await asUser({ ...database, app: counting.db }, clerk(), async (tx) =>
        findRequestVerdicts(tx, requestId, await findEarlierRounds(tx, requestId)),
      );
      return counting.statements();
    }
    const forSecond = await statementsFor(second);
    expect(await statementsFor(third)).toBe(forSecond + 1);
  });

  it('#2061 TC9 counts only its own results when it follows an adjustment', async () => {
    const stock = { stockKeyId: uuidv7() };
    const { data: created } = await create(clerk(), outputBody(stock));
    await judgeLot(created.requestId, 'fail');
    await decide(created.requestId, { action: 'adjust' });
    const { data: made } = await followUp(followUpBody(created.requestId));
    await decide(made.requestId, { action: 'reject', reason: REASON });
    expect(await storedDispositions(made.requestId)).toMatchObject([{ action: 'reject' }]);
    expect(await failedKeysOf(made.requestId)).toEqual([]);
  });

  it('#2061 TC9 releases nothing on rounds that began before the lot was adjusted', async () => {
    const order = { module: 'production', type: 'production_order', id: 'MO-1' };
    const [first = ''] = await runRounds([fourPass], {
      request: {
        source: 'production_output',
        sourceDocument: { ...order, lineId: 'L-3' },
        supplierId: null,
      },
    });
    const sameLot = outputBody({
      stockKeyId: uuidv7(),
      sourceDocument: { ...order, lineId: 'L-4' },
      lot: { lotCode: 'LOT-A', quantity: { value: '1', unit: 'MTR' }, units: [] },
    });
    const { data: other } = await create(clerk(), sameLot);
    await decide(other.requestId, { action: 'adjust' });
    const second = await askForRound(first, 4);
    await startAndJudge(second, fourPass);
    expect(await refusalBody(decide(second))).toMatchObject({ fields: [{ field: 'action' }] });
    expect(await storedDispositions(second)).toEqual([]);
  });
});
