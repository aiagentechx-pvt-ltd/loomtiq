import { eq } from 'drizzle-orm';
import { captureErrors } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { asUser } from '@loomtiq/testing';
import { inspection, inspectionUnit } from '../../infra/schema';
import { lotResult, resultMeasure, unitResult } from '../../infra/result-schema';
import {
  auditedFields,
  auditedRowCount,
  clerk,
  record,
  refusalBody,
  resultBody,
} from './capture-fixtures';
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
import { branchOf, createSeries, database, home } from './request-fixtures';

describe('finish a unit and finish the inspection', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(clerk(), branchOf(home(), 0).companyId);
  });

  const read = <Rows>(query: (tx: AppDatabase) => Promise<Rows>) =>
    asUser(database, clerk(), query);
  const unitResults = () => read((tx) => tx.select().from(unitResult));
  const lotResults = () => read((tx) => tx.select().from(lotResult));
  const measuresOf = (ownerColumn: 'unitResultId' | 'lotResultId', ownerId: string) =>
    read((tx) => tx.select().from(resultMeasure).where(eq(resultMeasure[ownerColumn], ownerId)));
  const stateOfUnit = async (unitId: string) => {
    const [found] = await read((tx) =>
      tx
        .select({ state: inspectionUnit.state })
        .from(inspectionUnit)
        .where(eq(inspectionUnit.id, unitId)),
    );
    return found?.state;
  };
  const stateOfInspection = async (requestId: string) => {
    const [found] = await read((tx) =>
      tx
        .select({ state: inspection.state })
        .from(inspection)
        .where(eq(inspection.requestId, requestId)),
    );
    return found?.state;
  };

  it('#949 TC1 finishing a unit stores its result and measures, freezes it and refuses later capture', async () => {
    const { units } = await startRun();
    const [first] = units;
    if (!first) {
      throw new Error('the run has no unit');
    }
    await captureUnit(first.id, 1);
    const { data: finished } = await finishUnit(finishUnitBody(first.id));
    const results = await unitResults();
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      id: finished.lineId,
      unitId: first.id,
      verdict: 'fail',
      grade: null,
      finishedByName: clerk().email,
    });
    const measures = await measuresOf('unitResultId', finished.lineId ?? '');
    expect(measures).toHaveLength(1);
    expect(measures[0]).toMatchObject({
      code: 'score',
      value: '1.500000',
      decimals: 1,
      unit: null,
      limitValue: null,
      lotResultId: null,
    });
    expect(await stateOfUnit(first.id)).toBe('finished');
    const audited = await auditedFields('unit_result', finished.lineId ?? '');
    expect(audited).toMatchObject({ unit_id: first.id, verdict: 'fail' });
    expect(audited['measure_score']).toBe('1.5');
    expect(await auditedRowCount('inspection_unit')).toBeGreaterThanOrEqual(1);
    const later = await refusalBody(
      record(
        resultBody(first.id, { characteristicCode: 'pieces', value: { value: '2', unit: 'H87' } }),
      ),
    );
    expect(later).toMatchObject({ code: captureErrors.unitFinished.code });
  });

  it('#949 TC2 a unit missing a required measurement is refused with the codes and nothing is stored', async () => {
    const { units } = await startRun();
    const [first] = units;
    if (!first) {
      throw new Error('the run has no unit');
    }
    const refusal = await refusalBody(finishUnit(finishUnitBody(first.id)));
    expect(refusal).toMatchObject({
      code: captureErrors.measurementsMissing.code,
      fields: [
        {
          field: 'inspectionUnitId',
          message: `${captureErrors.measurementsMissing.message} length`,
        },
      ],
    });
    expect(await unitResults()).toEqual([]);
    expect(await read((tx) => tx.select().from(resultMeasure))).toEqual([]);
    expect(await stateOfUnit(first.id)).toBe('open');
  });

  it('#949 TC3 finishing the lot scores the two finished units and leaves the unit never started open', async () => {
    const { requestId, units } = await startRun();
    const [first, second, third] = units;
    if (!first || !second || !third) {
      throw new Error('the run needs three units');
    }
    await captureUnit(first.id, 1);
    await captureUnit(second.id);
    await finishUnit(finishUnitBody(first.id));
    await finishUnit(finishUnitBody(second.id));
    const { data: outcome } = await finishInspection(finishInspectionBody(requestId));
    expect(outcome).toMatchObject({ requestId, version: 3, state: 'awaiting_decision' });
    const results = await lotResults();
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      unitsInspected: 2,
      verdict: 'pass',
      grade: '1.500000|0.500000',
      finishedByName: clerk().email,
    });
    const lotId = results[0]?.id ?? '';
    const measures = await measuresOf('lotResultId', lotId);
    expect(measures).toHaveLength(1);
    expect(measures[0]).toMatchObject({ code: 'score', value: '2.500000', decimals: 1 });
    expect(await storedRequestOf(requestId)).toEqual({ state: 'awaiting_decision', version: 3 });
    expect(await stateOfInspection(requestId)).toBe('finished');
    expect(await stateOfUnit(third.id)).toBe('open');
    const audited = await auditedFields('lot_result', lotId);
    expect(audited['units_inspected']).toBe('2');
    expect(audited['measure_score']).toBe('2.5');
    expect(await auditedRowCount('inspection_request')).toBeGreaterThanOrEqual(1);
  });

  it('#949 TC4 a unit with lines that is not finished stops the lot and is named by its label', async () => {
    const { requestId, units } = await startRun();
    const [first, second] = units;
    if (!first || !second) {
      throw new Error('the run needs two units');
    }
    await captureUnit(first.id);
    await captureUnit(second.id);
    await finishUnit(finishUnitBody(second.id));
    expect(await refusalBody(finishInspection(finishInspectionBody(requestId)))).toMatchObject({
      code: captureErrors.unitNotFinished.code,
      fields: [
        {
          field: 'requestId',
          message: `${captureErrors.unitNotFinished.message} ${first.label}`,
        },
      ],
    });
    expect(await lotResults()).toEqual([]);
    expect(await storedRequestOf(requestId)).toEqual({ state: 'in_progress', version: 2 });
    expect(await stateOfInspection(requestId)).toBe('open');
  });

  it('#949 TC5 fewer finished units than the standard needs is refused', async () => {
    const { requestId, units } = await startRun({ minimumUnits: 3 });
    for (const unit of units.slice(0, 2)) {
      await captureUnit(unit.id);
      await finishUnit(finishUnitBody(unit.id), finishPorts({ minimumUnits: 3 }));
    }
    expect(await refusalBody(finishInspection(finishInspectionBody(requestId)))).toMatchObject({
      code: captureErrors.tooFewUnits.code,
    });
    expect(await lotResults()).toEqual([]);
    expect(await storedRequestOf(requestId)).toEqual({ state: 'in_progress', version: 2 });
  });

  it('#949 TC6 a method registered at another version than the stored one is refused', async () => {
    const { requestId, units } = await startRun();
    const [first] = units;
    if (!first) {
      throw new Error('the run has no unit');
    }
    await captureUnit(first.id);
    const changed = finishPorts({ methodVersion: 4 });
    expect(await refusalBody(finishUnit(finishUnitBody(first.id), changed))).toMatchObject({
      code: captureErrors.scoringMethodChanged.code,
    });
    await finishUnit(finishUnitBody(first.id));
    expect(
      await refusalBody(finishInspection(finishInspectionBody(requestId), changed)),
    ).toMatchObject({ code: captureErrors.scoringMethodChanged.code });
    expect(await lotResults()).toEqual([]);
    expect(await stateOfInspection(requestId)).toBe('open');
  });

  it('#937 TC4 a started inspection is judged by the limits it was started with after the standard changes them', async () => {
    const { requestId, units } = await startRun({ minimumUnits: 1, limit: '16' });
    const [first] = units;
    if (!first) {
      throw new Error('the run has no unit');
    }
    const portsWithChangedLimit = finishPorts({ minimumUnits: 1, limit: '20' });
    await captureUnit(first.id);

    await finishUnit(finishUnitBody(first.id), portsWithChangedLimit);
    await finishInspection(finishInspectionBody(requestId), portsWithChangedLimit);

    expect(await unitResults()).toMatchObject([{ grade: '16' }]);
    expect(await lotResults()).toMatchObject([{ grade: '16|0.500000' }]);
  });

  it('#1222 TC17 stores the limit each figure was judged against', async () => {
    const { requestId, units } = await startRun({ minimumUnits: 1, limit: '16' });
    const [first] = units;
    if (!first) {
      throw new Error('the run has no unit');
    }
    await captureUnit(first.id);
    const { data: unit } = await finishUnit(finishUnitBody(first.id));
    const ports = finishPorts({ minimumUnits: 1 });
    await finishInspection(finishInspectionBody(requestId), ports);
    const [lot] = await lotResults();

    expect(await measuresOf('unitResultId', unit.lineId ?? '')).toMatchObject([
      { limitValue: '16.000000' },
    ]);
    expect(await measuresOf('lotResultId', lot?.id ?? '')).toMatchObject([
      { limitValue: '16.000000' },
    ]);
  });

  it('#949 TC7 a retry returns the stored result, another payload conflicts, a second finish is refused', async () => {
    const { requestId, units } = await startRun({ minimumUnits: 1 });
    const [first] = units;
    if (!first) {
      throw new Error('the run has no unit');
    }
    await captureUnit(first.id);
    const unitBody = finishUnitBody(first.id);
    const firstFinish = await finishUnit(unitBody, finishPorts({ minimumUnits: 1 }));
    const replay = await finishUnit(unitBody, finishPorts({ minimumUnits: 1 }));
    expect(replay.data).toEqual(firstFinish.data);
    expect(await unitResults()).toHaveLength(1);
    await expect(finishUnit({ ...unitBody, businessDate: '2026-12-23' })).rejects.toMatchObject({
      code: 'idempotency_conflict',
    });
    expect(await refusalBody(finishUnit(finishUnitBody(first.id)))).toMatchObject({
      code: captureErrors.unitFinished.code,
    });
    const lotBody = finishInspectionBody(requestId);
    const lotFinish = await finishInspection(lotBody);
    expect((await finishInspection(lotBody)).data).toEqual(lotFinish.data);
    expect(await lotResults()).toHaveLength(1);
    await expect(
      finishInspection({ ...lotBody, businessDate: '2026-12-23' }),
    ).rejects.toMatchObject({ code: 'idempotency_conflict' });
  });

  it('#949 TC8 a stale request version is a conflict and nothing changes', async () => {
    const { requestId, units } = await startRun();
    const [first, second] = units;
    if (!first || !second) {
      throw new Error('the run needs two units');
    }
    for (const unit of [first, second]) {
      await captureUnit(unit.id);
      await finishUnit(finishUnitBody(unit.id));
    }
    await expect(
      finishInspection(finishInspectionBody(requestId, { expectedRequestVersion: 1 })),
    ).rejects.toMatchObject({ code: 'WRITE-003' });
    expect(await lotResults()).toEqual([]);
    expect(await storedRequestOf(requestId)).toEqual({ state: 'in_progress', version: 2 });
    expect(await stateOfInspection(requestId)).toBe('open');
  });

  it('#949 TC3 a finished inspection is not finished a second time', async () => {
    const { requestId, units } = await startRun({ minimumUnits: 1 });
    const [first] = units;
    if (!first) {
      throw new Error('the run has no unit');
    }
    await captureUnit(first.id);
    await finishUnit(finishUnitBody(first.id), finishPorts({ minimumUnits: 1 }));
    await finishInspection(finishInspectionBody(requestId));
    expect(
      await refusalBody(
        finishInspection(finishInspectionBody(requestId, { expectedRequestVersion: 3 })),
      ),
    ).toMatchObject({ code: captureErrors.inspectionNotOpen.code });
  });
});
