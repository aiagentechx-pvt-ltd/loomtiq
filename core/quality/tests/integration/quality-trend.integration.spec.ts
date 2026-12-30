import type { QualityTrend } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser } from '@loomtiq/testing';
import { stampInsert, WriteErrorCode } from '@loomtiq/write';
import { finishInspectionCommand } from '../../application/finish-inspection';
import { readQualityTrend } from '../../application/read-quality-trend';
import { defectRecord, resultVoid } from '../../infra/schema';
import { capture, clerk } from './capture-fixtures';
import {
  captureUnit,
  finishInspectionBody,
  finishPorts,
  finishUnit,
  finishUnitBody,
  startRunOf,
} from './finish-fixtures';
import { insertLotResultEvent, seedRequest } from './outbox-fixture';
import {
  branchOf,
  clerkReader,
  createUnitRequest,
  database,
  home,
  requestBody,
  stampFor,
} from './request-fixtures';
import { resetForSampling } from './start-sample-fixtures';

/** A Thursday. The twelve weeks begin on Monday 12 October. */
const TODAY = '2026-12-31';
const HEADLINE = { headlineMeasureCode: 'score' };
const SUPPLIER = requestBody().supplierId ?? '';

describe('the weekly trend and the largest defects', () => {
  beforeEach(async () => {
    await resetForSampling();
  });

  const read = (query: object = {}, businessDate = TODAY): Promise<QualityTrend> => {
    const reader = clerkReader();
    const ports = { ...reader.ports, ...finishPorts(HEADLINE) };
    return readQualityTrend({ ...reader, ports }, query, businessDate);
  };

  type Result = Partial<Parameters<typeof insertLotResultEvent>[2]>;

  /** Stores the event of a scored lot. It is told some hours after its business date began. */
  const storeResult = (businessDate: string, result: Result = {}) =>
    asUser(database, clerk(), async (tx) => {
      const requestId = result.requestId ?? (await seedRequest(tx, home()));
      const occurredAt = `${businessDate}T09:00:00.000Z`;
      return insertLotResultEvent(tx, home(), {
        supplierId: SUPPLIER,
        occurredAt,
        businessDate,
        ...result,
        requestId,
        firstRequestId: result.firstRequestId ?? requestId,
      });
    });

  const score = (value: string) => ({ headline: { code: 'score', value } });

  /** Stores a lot with these defects on its first unit; `voided` of the first kind are voided. */
  async function storeDefects(countByCode: Record<string, number>, voided = 0): Promise<string> {
    const line = { module: 'purchasing', type: 'goods_receipt', lineId: 'L-1' };
    const sourceDocument = { ...line, id: uuidv7() };
    const { requestId } = await createUnitRequest(clerk(), { sourceDocument });
    const { units } = await startRunOf(requestId);
    const branchId = branchOf(home(), 0).id;
    const stamped = stampInsert(stampFor(home()));
    await asUser(database, clerk(), async (tx) => {
      const defects = Object.entries(countByCode).flatMap(([defectCode, times]) =>
        Array.from({ length: times }, () => ({
          id: uuidv7(),
          branchId,
          unitId: units[0]?.id ?? '',
          defectCode,
          severityClass: 'minor',
          recordedByName: 'Inspector',
          ...stamped,
        })),
      );
      await tx.insert(defectRecord).values(defects);
      for (const { id: defectRecordId } of defects.slice(0, voided)) {
        const words = { reason: 'A typing error', voidedByName: 'Inspector' };
        await tx
          .insert(resultVoid)
          .values({ id: uuidv7(), branchId, defectRecordId, ...words, ...stamped });
      }
    });
    return requestId;
  }

  it('#1792 TC1 leaves an empty week empty', async () => {
    await storeResult('2026-12-28', score('10'));
    await storeResult('2026-12-31', score('15.5'));
    await storeResult('2026-12-14', score('20'));
    await storeResult('2026-10-11', score('99'));

    const { headlineMeasure, weeks } = await read();

    expect(headlineMeasure?.code).toBe('score');
    expect(weeks).toHaveLength(12);
    expect(weeks[0]).toEqual({ weekStartsOn: '2026-10-12', average: null });
    expect(weeks.slice(-3)).toEqual([
      { weekStartsOn: '2026-12-14', average: '20.000000' },
      { weekStartsOn: '2026-12-21', average: null },
      { weekStartsOn: '2026-12-28', average: '12.750000' },
    ]);
  });

  it('#1792 TC1 counts a lot on its business date, also when that is the day after the instant', async () => {
    await storeResult('2026-12-28', { ...score('10'), occurredAt: '2026-12-27T20:00:00.000Z' });
    expect((await read()).weeks.at(-1)?.average).toBe('10.000000');
  });

  it('#1792 TC1 averages the first results of incoming lots, by one measure', async () => {
    const { requestId } = await storeResult('2026-12-28', score('10'));
    await storeResult('2026-12-28', { ...score('90'), firstRequestId: requestId });
    await storeResult('2026-12-28', { headline: { code: 'other', value: '90' } });
    await storeResult('2026-12-28', { ...score('90'), requestKind: 'retest' });
    await storeResult('2026-12-28', { ...score('90'), supplierId: null });
    await storeResult('2026-12-28', { ...score('90'), isReinspection: true });
    expect((await read()).weeks.at(-1)?.average).toBe('10.000000');
  });

  it('#1792 TC1 shows the lots of one supplier when asked', async () => {
    const other = uuidv7();
    await storeResult('2026-12-28', score('10'));
    await storeResult('2026-12-28', { ...score('30'), supplierId: other });
    expect((await read()).weeks.at(-1)?.average).toBe('20.000000');
    expect((await read({ supplierId: other.toUpperCase() })).weeks.at(-1)?.average).toBe(
      '30.000000',
    );
  });

  it('#1792 TC1 gives the limit that the newest scored lot was judged against', async () => {
    const { requestId } = await createUnitRequest(clerk());
    const { units } = await startRunOf(requestId, { limit: '40' });
    for (const { id } of units) {
      await captureUnit(id);
      await finishUnit(finishUnitBody(id));
    }
    const ports = finishPorts({ ...HEADLINE, limit: '40' });
    await capture(
      (branchId) => finishInspectionCommand({ branchId, businessDate: TODAY, ports }),
      finishInspectionBody(requestId),
    );
    const today = new Date().toISOString().slice(0, 10);
    const trend = await read({}, TODAY > today ? TODAY : today);
    expect(trend.limit).toBe('40.000000');
  });

  it('#1792 TC2 names the five largest', async () => {
    const requestId = await storeDefects({ g: 1, f: 2, e: 3, d: 3, c: 4, defect_a: 5, a: 6 });
    await storeResult('2026-12-01', { requestId });

    expect((await read()).defects).toEqual({
      total: 24,
      largest: [
        { code: 'a', label: 'a', defects: 6 },
        { code: 'defect_a', label: 'Defect A', defects: 5 },
        { code: 'c', label: 'c', defects: 4 },
        { code: 'd', label: 'd', defects: 3 },
        { code: 'e', label: 'e', defects: 3 },
      ],
      other: 3,
    });
    expect((await read({ months: '1' })).defects.total).toBe(24);
    expect((await read({ months: '1' }, '2027-01-01')).defects.total).toBe(0);
  });

  it('#1792 TC3 leaves out a voided defect, and those of a lot without a result', async () => {
    const requestId = await storeDefects({ a: 3, b: 1 }, 2);
    await storeDefects({ c: 7 });
    await storeResult('2026-12-01', { requestId });
    expect((await read()).defects).toMatchObject({
      total: 2,
      largest: [
        { code: 'a', defects: 1 },
        { code: 'b', defects: 1 },
      ],
      other: 0,
    });
  });

  it('#1792 refuses a number of months that nobody can choose', async () => {
    await expect(read({ months: '4' })).rejects.toMatchObject({ code: WriteErrorCode.invalid });
  });
});
