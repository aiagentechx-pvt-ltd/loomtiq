import { sampleErrors, type SamplingPlan, type SamplingTable } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser } from '@loomtiq/testing';
import { acceptanceCountMethod } from '../../domain';
import { canonicalParams, type ScoringParameters } from '../../index';
import { lotResult } from '../../infra/result-schema';
import { refusalBody } from './capture-fixtures';
import {
  captureUnit,
  finishInspection,
  finishInspectionBody,
  finishUnit,
  finishUnitBody,
} from './finish-fixtures';
import { create, database, requestBody } from './request-fixtures';
import { standardA, STANDARD_PARAMETERS } from './start-inspection-fixtures';
import {
  clerk,
  createLotsRequest,
  portsWithPlan,
  resetForSampling,
  sampleRowsOf,
  snapshotOf,
  startBody,
  startWith,
  storedInspection,
  tenPercentPlan,
} from './start-sample-fixtures';

const tablePlan: SamplingPlan = {
  method: 'acceptance_table',
  basis: 'units',
  selection: 'systematic',
  tableCode: 'table_a',
  flaggedUnitsJoin: false,
  onUnitFail: { action: 'none' },
};

/** The sample table with a higher accept and reject number in every row. */
function relaxed(table: SamplingTable): SamplingTable {
  const bands = table.bands.map((band) => ({
    ...band,
    accept: { minor: 9 },
    reject: { minor: 10 },
  }));
  return { ...table, bands };
}

function bandOf(lotSizeFrom: number, lotSizeTo: number, sampleSize: number) {
  return {
    lotSizeFrom,
    lotSizeTo,
    sampleSize,
    accept: { minor: 1 },
    reject: { minor: 2 },
  };
}

const samplingTable: SamplingTable = {
  code: 'table_a',
  label: 'Table A',
  classCodes: ['minor'],
  bands: [bandOf(1, 90, 5), bandOf(91, 150, 13)],
};

describe('an inspection by an acceptance table', () => {
  beforeEach(resetForSampling);

  function tablePorts(
    parameters: ScoringParameters = { classes: { minor: {} } },
    { plan = tablePlan, table = samplingTable } = {},
  ) {
    const standard = {
      ...standardA,
      scoringMethodKey: acceptanceCountMethod.key,
      measures: [{ code: 'minor', label: 'Minor', decimals: 0 }],
      sampling: plan,
      samplingTable: table,
    };
    return portsWithPlan(plan, { standards: () => [{ standard, parameters }] });
  }

  it('#2051 TC1 keeps the numbers and the row for the size of the lot', async () => {
    const requestId = await createLotsRequest([{ lotCode: 'LOT-A', unitCount: 120 }]);
    await startWith(tablePorts(), startBody(requestId));
    expect((await storedInspection(requestId))?.paramsSnapshot).toBe(
      canonicalParams({ classes: { minor: { accept: 1, reject: 2 } } }),
    );
    expect(await snapshotOf(requestId)).toMatchObject({
      tableRow: bandOf(91, 150, 13),
      lots: [{ lotCode: 'LOT-A', lotSize: 120, targetSize: 13 }],
    });
    expect(await sampleRowsOf(requestId)).toHaveLength(13);
  });

  it('#2051 TC2 is judged by the numbers it started with after the table has changed', async () => {
    const requestId = await createLotsRequest([{ lotCode: 'LOT-A', unitCount: 2 }]);
    await startWith(tablePorts(), startBody(requestId));
    const unitIds = (await sampleRowsOf(requestId)).map((row) => row.inspectionUnitId);
    const changedPorts = tablePorts(undefined, { table: relaxed(samplingTable) });
    for (const unitId of unitIds) {
      await captureUnit(unitId, 1);
      await finishUnit(finishUnitBody(unitId), changedPorts);
    }
    await finishInspection(finishInspectionBody(requestId), changedPorts);
    const results = await asUser(database, clerk(), (tx) =>
      tx.select({ verdict: lotResult.verdict }).from(lotResult),
    );
    expect(results).toEqual([{ verdict: 'fail' }]);
  });

  it('#2051 TC3 leaves the parameters of a standard without a table as they are', async () => {
    const requestId = await createLotsRequest([{ lotCode: 'LOT-A', unitCount: 5 }]);
    await startWith(portsWithPlan(tenPercentPlan), startBody(requestId));
    expect((await storedInspection(requestId))?.paramsSnapshot).toBe(
      canonicalParams(STANDARD_PARAMETERS),
    );
  });

  it('#2051 TC4 spreads the size of the row over the lots of the request', async () => {
    const requestId = await createLotsRequest([
      { lotCode: 'LOT-A', unitCount: 30 },
      { lotCode: 'LOT-B', unitCount: 90 },
    ]);
    await startWith(tablePorts(), startBody(requestId));
    const lotCodes = (await sampleRowsOf(requestId)).map((row) => row.lotCode);
    expect(lotCodes.filter((code) => code === 'LOT-A')).toHaveLength(3);
    expect(lotCodes.filter((code) => code === 'LOT-B')).toHaveLength(10);
  });

  it('#2051 TC6 is not started for a size the table does not cover', async () => {
    const requestId = await createLotsRequest([{ lotCode: 'LOT-A', unitCount: 151 }]);
    expect(await refusalBody(startWith(tablePorts(), startBody(requestId)))).toMatchObject({
      code: sampleErrors.samplingTableHasNoBand.code,
    });
    expect(await storedInspection(requestId)).toBeUndefined();
  });

  it('#2051 TC7 is not started when the table counts a class the standard does not list', async () => {
    const requestId = await createLotsRequest([{ lotCode: 'LOT-A', unitCount: 5 }]);
    await expect(
      startWith(tablePorts({ classes: { class_y: {} } }), startBody(requestId)),
    ).rejects.toMatchObject({
      fields: [
        {
          field: 'standardCode',
          message:
            'Standard "standard_a": The parameters do not list severity class "minor", which the sampling table counts.',
        },
      ],
    });
    expect(await storedInspection(requestId)).toBeUndefined();
  });

  it('#2051 TC8 leaves the units to the inspector when the selection is manual', async () => {
    const requestId = await createLotsRequest([{ lotCode: 'LOT-A', unitCount: 120 }]);
    await startWith(
      tablePorts(undefined, { plan: { ...tablePlan, selection: 'manual' } }),
      startBody(requestId),
    );
    expect(await sampleRowsOf(requestId)).toEqual([]);
    expect((await snapshotOf(requestId)).lots).toEqual([
      { lotCode: 'LOT-A', lotSize: 120, targetSize: 13 },
    ]);
    expect((await storedInspection(requestId))?.paramsSnapshot).toContain('"accept":1');
  });

  it('#2051 reads the table for a lot of one when the request has no handling units', async () => {
    const { data: created } = await create(clerk(), requestBody({ stockKeyId: uuidv7() }));
    await startWith(tablePorts(), startBody(created.requestId));
    expect(await snapshotOf(created.requestId)).toMatchObject({
      skipped: true,
      tableRow: bandOf(1, 90, 5),
    });
    expect((await storedInspection(created.requestId))?.paramsSnapshot).toContain('"accept":1');
  });
});
