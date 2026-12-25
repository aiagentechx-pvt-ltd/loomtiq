import { eq } from 'drizzle-orm';
import { captureErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { recordResultCommand } from '../../index';
import { characteristicResult, defectRecord, resultVoid } from '../../infra/schema';
import {
  auditedFields,
  auditedRowCount,
  clerk,
  defectBody,
  finish,
  openUnit,
  record,
  recordDefect,
  refusalBody,
  resultBody,
  voidBody,
  voidLine,
} from './capture-fixtures';
import { branchOf, callerOf, createSeries, database, home } from './request-fixtures';
import { STARTER_GRANTED } from './start-inspection-fixtures';

describe('capture a measurement or a defect on an open unit', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(clerk(), branchOf(home(), 0).companyId);
  });

  const storedResults = (unitId: string) =>
    asUser(database, clerk(), (tx) =>
      tx.select().from(characteristicResult).where(eq(characteristicResult.unitId, unitId)),
    );
  const storedDefects = (unitId: string) =>
    asUser(database, clerk(), (tx) =>
      tx.select().from(defectRecord).where(eq(defectRecord.unitId, unitId)),
    );
  const storedVoids = () => asUser(database, clerk(), (tx) => tx.select().from(resultVoid));

  function refusedWith(error: { code: string; message: string }, field: string) {
    return { code: error.code, fields: [{ field, message: error.message }] };
  }

  it('#947 TC1 stores a length as sent, with who recorded it and an audit row', async () => {
    const { unitId } = await openUnit();
    const { data: recorded } = await record(resultBody(unitId));
    const lines = await storedResults(unitId);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      id: recorded.lineId,
      characteristicCode: 'length',
      value: '12.500000',
      unit: 'MTR',
      recordedByName: clerk().email,
    });
    const audited = await auditedFields('characteristic_result', lines[0]?.id ?? '');
    expect(audited).toMatchObject({ characteristic_code: 'length', unit: 'MTR' });
    expect(audited['value']).toBe('12.5');
  });

  it('#947 TC2 stores a defect with its class, position along the unit and zone', async () => {
    const { unitId } = await openUnit();
    const { data: recorded } = await recordDefect(defectBody(unitId));
    const lines = await storedDefects(unitId);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      id: recorded.lineId,
      defectCode: 'defect_a',
      severityClass: 'minor',
      alongValue: '3.500000',
      alongUnit: 'MTR',
      zone: 'edge',
      recordedByName: clerk().email,
    });
    expect(await auditedFields('defect_record', recorded.lineId ?? '')).toMatchObject({
      defect_code: 'defect_a',
      zone: 'edge',
    });
  });

  it('#947 TC2 stores a defect with no position and no zone', async () => {
    const { unitId } = await openUnit();
    await recordDefect(defectBody(unitId, { along: null, zone: null }));
    expect((await storedDefects(unitId))[0]).toMatchObject({
      alongValue: null,
      alongUnit: null,
      zone: null,
    });
  });

  describe('TC3 refuses what the standard or the catalogue does not allow, and stores nothing', () => {
    const defectRefusals = [
      {
        name: 'a class the defect forbids',
        overrides: { severityClass: 'major' },
        error: captureErrors.severityClassNotAllowed,
        field: 'severityClass',
      },
      {
        name: 'a defect not in the catalogue',
        overrides: { defectCode: 'defect_zz' },
        error: captureErrors.defectNotInCatalogue,
        field: 'defectCode',
      },
      {
        name: 'an unknown zone',
        overrides: { zone: 'middle' },
        error: captureErrors.zoneNotInCatalogue,
        field: 'zone',
      },
      {
        name: 'a position in kilograms',
        overrides: { along: { value: '1', unit: 'KGM' } },
        error: captureErrors.alongUnitInvalid,
        field: 'along.unit',
      },
    ] as const;

    it.each(defectRefusals)('#947 TC3 defect: $name', async ({ overrides, error, field }) => {
      const { unitId } = await openUnit();
      expect(await refusalBody(recordDefect(defectBody(unitId, overrides)))).toMatchObject(
        refusedWith(error, field),
      );
      expect(await storedDefects(unitId)).toEqual([]);
      expect(await auditedRowCount('defect_record')).toBe(0);
    });

    const resultRefusals = [
      {
        name: 'a characteristic outside the standard',
        overrides: { characteristicCode: 'weight' },
        error: captureErrors.characteristicNotInStandard,
        field: 'characteristicCode',
      },
      {
        name: 'a unit of another dimension',
        overrides: { value: { value: '2', unit: 'KGM' } },
        error: captureErrors.characteristicUnitInvalid,
        field: 'value.unit',
      },
      {
        name: 'more decimals than the unit allows',
        overrides: { characteristicCode: 'pieces', value: { value: '2.5', unit: 'H87' } },
        error: captureErrors.characteristicUnitInvalid,
        field: 'value.value',
      },
    ] as const;

    it.each(resultRefusals)('#947 TC3 result: $name', async ({ overrides, error, field }) => {
      const { unitId } = await openUnit();
      expect(await refusalBody(record(resultBody(unitId, overrides)))).toMatchObject(
        refusedWith(error, field),
      );
      expect(await storedResults(unitId)).toEqual([]);
      expect(await auditedRowCount('characteristic_result')).toBe(0);
    });

    it('#947 TC3 accepts a unit of the same dimension, as sent', async () => {
      const { unitId } = await openUnit();
      await record(resultBody(unitId, { value: { value: '40', unit: 'CMT' } }));
      expect((await storedResults(unitId))[0]).toMatchObject({ value: '40.000000', unit: 'CMT' });
    });

    it('#1401 TC1 refuses a unit of the same dimension that does not convert, and stores nothing', async () => {
      const { unitId } = await openUnit();
      const inPieces = { characteristicCode: 'sets', value: { value: '4', unit: 'H87' } };

      expect(await refusalBody(record(resultBody(unitId, inPieces)))).toMatchObject(
        refusedWith(captureErrors.characteristicUnitInvalid, 'value.unit'),
      );
      expect(await storedResults(unitId)).toEqual([]);
    });

    it('#1401 TC2 accepts the unit of the characteristic when it has no factor', async () => {
      const { unitId } = await openUnit();
      await record(
        resultBody(unitId, { characteristicCode: 'sets', value: { value: '4', unit: 'SET' } }),
      );
      expect((await storedResults(unitId))[0]).toMatchObject({ value: '4.000000', unit: 'SET' });
    });
  });

  it('#947 TC4 refuses a second length until the first is voided', async () => {
    const { unitId } = await openUnit();
    const { data: first } = await record(resultBody(unitId));
    expect(await refusalBody(record(resultBody(unitId)))).toMatchObject(
      refusedWith(captureErrors.characteristicAlreadyRecorded, 'characteristicCode'),
    );
    expect(await storedResults(unitId)).toHaveLength(1);
    await voidLine(voidBody(unitId, first.lineId ?? ''));
    const { data: second } = await record(
      resultBody(unitId, { value: { value: '13', unit: 'MTR' } }),
    );
    const lines = await storedResults(unitId);
    expect(lines).toHaveLength(2);
    expect(lines.find((line) => line.id === second.lineId)).toMatchObject({ value: '13.000000' });
    expect(await storedVoids()).toHaveLength(1);
  });

  describe('TC5 refuses every capture on a finished unit or inspection', () => {
    it.each(['unit', 'inspection'] as const)('#947 TC5 a finished %s', async (target) => {
      const { requestId, unitId } = await openUnit();
      const { data: line } = await record(resultBody(unitId));
      const refused = {
        unit: captureErrors.unitFinished,
        inspection: captureErrors.inspectionNotOpen,
      }[target];
      await finish(target, target === 'unit' ? unitId : requestId);
      const before = [
        await storedResults(unitId),
        await storedDefects(unitId),
        await storedVoids(),
      ];
      // Each attempt starts only when it is awaited, so no refusal is left unhandled meanwhile.
      for (const attempt of [
        () =>
          record(
            resultBody(unitId, {
              characteristicCode: 'pieces',
              value: { value: '2', unit: 'H87' },
            }),
          ),
        () => recordDefect(defectBody(unitId)),
        () => voidLine(voidBody(unitId, line.lineId ?? '')),
      ]) {
        expect(await refusalBody(attempt())).toMatchObject(
          refusedWith(refused, 'inspectionUnitId'),
        );
      }
      expect([
        await storedResults(unitId),
        await storedDefects(unitId),
        await storedVoids(),
      ]).toEqual(before);
    });
  });

  it('#947 TC6 refuses a void with no reason and a void of a voided line', async () => {
    const { unitId } = await openUnit();
    const { data: line } = await record(resultBody(unitId));
    await expect(
      voidLine(voidBody(unitId, line.lineId ?? '', { reason: '  ' })),
    ).rejects.toMatchObject({
      fields: [expect.objectContaining({ field: 'reason' })],
    });
    expect(await storedVoids()).toEqual([]);
    await voidLine(voidBody(unitId, line.lineId ?? ''));
    expect(await refusalBody(voidLine(voidBody(unitId, line.lineId ?? '')))).toMatchObject(
      refusedWith(captureErrors.lineAlreadyVoided, 'lineId'),
    );
    expect(await storedVoids()).toHaveLength(1);
    await expect(voidLine(voidBody(unitId, uuidv7()))).rejects.toMatchObject({ status: 404 });
  });

  it('#947 TC6 voids a defect and audits the void row', async () => {
    const { unitId } = await openUnit();
    const { data: defect } = await recordDefect(defectBody(unitId));
    await voidLine(
      voidBody(unitId, defect.lineId ?? '', { lineKind: 'defect', reason: 'Not a defect' }),
    );
    const [stored] = await storedVoids();
    expect(stored).toMatchObject({ defectRecordId: defect.lineId, characteristicResultId: null });
    expect(await auditedFields('result_void', stored?.id ?? '')).toMatchObject({
      line_kind: 'defect',
      reason: 'Not a defect',
    });
  });

  it('#947 TC7 stores one line for a retry and refuses the same id with another body', async () => {
    const { unitId } = await openUnit();
    const body = resultBody(unitId);
    const first = await record(body);
    const replay = await record(body);
    expect(replay.data).toEqual(first.data);
    expect(await storedResults(unitId)).toHaveLength(1);
    await expect(record({ ...body, value: { value: '99', unit: 'MTR' } })).rejects.toMatchObject({
      code: 'idempotency_conflict',
    });
  });

  it('#947 TC8 refuses a unit of another branch and a caller without the save key', async () => {
    const { unitId } = await openUnit();
    await expect(record(resultBody(unitId), { branchIndex: 1 })).rejects.toMatchObject({
      status: 404,
    });
    const withoutKey = new Set(
      [...STARTER_GRANTED].filter((key) => key !== 'quality.inspection.save'),
    );
    await expect(record(resultBody(unitId), { granted: withoutKey })).rejects.toMatchObject({
      code: 'AUTH-005',
    });
    const otherBranchUser = home().users.branch[1];
    if (!otherBranchUser) {
      throw new Error('the fixture needs a user on branch 1');
    }
    await expect(record(resultBody(unitId), { user: otherBranchUser })).rejects.toMatchObject({
      code: 'AUTH-006',
    });
    expect(await storedResults(unitId)).toEqual([]);
  });

  it('#947 TC8 names the port a host did not wire', async () => {
    const { unitId } = await openUnit();
    const command = recordResultCommand({ branchId: branchOf(home(), 0).id, ports: {} });
    await expect(
      executeCommand(await callerOf(clerk(), STARTER_GRANTED), command, resultBody(unitId)),
    ).rejects.toThrow('standards');
    expect(await storedResults(unitId)).toEqual([]);
  });
});
