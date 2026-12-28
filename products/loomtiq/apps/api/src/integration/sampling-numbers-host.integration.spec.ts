import 'reflect-metadata';
import { rmSync } from 'node:fs';
import type {
  InspectionRun,
  StandardSamplingNumbers,
  TenantSamplingNumbers,
} from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { orgScopeResolver } from '@loomtiq/org';
import { addDaysToBusinessDate } from '@loomtiq/periods';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { useTestDatabase } from '@loomtiq/testing';
import {
  apparelEditionAt,
  editedApparelPack,
  PERCENTAGE_PLAN,
  withSamplingPlan,
} from '../modules/edited-pack-support';
import { buildModulePorts } from '../modules/ports';
import { receiveMarkedCartons, THREAD_CODE } from './carton-announcement-support';
import { hostUsers } from './host-support';
import { useInspectionHost, type InspectionShift } from './inspection-host-support';
import { rollInspectionSteps } from './roll-inspection-support';

const database = useTestDatabase();
const STANDARD_CODE = 'four_point_woven';
const NUMBERS_PATH = `/v1/quality/sampling-numbers/${STANDARD_CODE}`;
const PACK_NUMBERS = {
  percentage: '10',
  minimum: 3,
  raisedPercentage: '20',
  flaggedUnitsJoin: true,
};

/** Midday UTC is the same date at the demo branch. */
function middayOf(date: string): Date {
  return new Date(`${date}T12:00:00Z`);
}

describe('#2067 the sampling numbers a tenant sets for a standard', () => {
  const packRoot = editedApparelPack([withSamplingPlan(PERCENTAGE_PLAN)]);
  afterAll(() => {
    rmSync(packRoot, { recursive: true, force: true });
  });
  const edition = apparelEditionAt(packRoot);
  const host = useInspectionHost(database, { edition });
  const { attempt, step, startShift } = host;
  const { rollRequest, startInspection } = rollInspectionSteps(host);

  function saveRequest(shift: InspectionShift, change: object) {
    return {
      method: 'POST' as const,
      path: NUMBERS_PATH,
      bearer: shift.owner,
      body: { commandId: uuidv7(), numbers: { percentage: '15' }, version: null, ...change },
    };
  }

  function clearRequest(shift: InspectionShift, change: object) {
    return {
      method: 'POST' as const,
      path: `${NUMBERS_PATH}/clear`,
      bearer: shift.owner,
      body: { commandId: uuidv7(), ...change },
    };
  }

  function saveNumbers(shift: InspectionShift, change: object = {}) {
    return step<TenantSamplingNumbers>(shift, saveRequest(shift, change));
  }

  function readNumbers(shift: InspectionShift): Promise<StandardSamplingNumbers> {
    return step(shift, { method: 'GET', path: NUMBERS_PATH, bearer: shift.owner });
  }

  /** The numbers quality gets for a start at this instant. */
  function numbersAtStart({ branchId, ownerIdentity }: InspectionShift, at: Date) {
    const resolver = orgScopeResolver(database.app);
    const { tenantSampling } = buildModulePorts({ db: database.app, resolver, edition }).quality;
    if (!tenantSampling) {
      throw new Error('The host gives quality no sampling numbers.');
    }
    const auth = { ...ownerIdentity, assignment: { level: 'corporate' as const } };
    return withScopedTransaction(database.app, auth, resolver, (tx) =>
      tenantSampling(tx, {
        tenantId: ownerIdentity.tenantId,
        branchId,
        standardCode: STANDARD_CODE,
        at,
      }),
    );
  }

  /** Forty units arrive as one lot, and the inspector starts on them. */
  async function startOnFortyUnits(shift: InspectionShift) {
    await receiveMarkedCartons(host, shift, {
      cartonCount: 40,
      cartonPieces: '1',
      linePieces: '40',
      keptInUnits: true,
      placeCode: 'QUA-01',
    });
    const held = await rollRequest(shift, THREAD_CODE);
    await startInspection(shift, held);
    return held;
  }

  async function sampleOf(shift: InspectionShift, requestId: string) {
    const run = await step<Pick<InspectionRun, 'sample'>>(shift, {
      method: 'GET',
      path: `/v1/quality/requests/${requestId}/inspection`,
      bearer: shift.inspector,
    });
    return run.sample;
  }

  it('#2067 TC1 are stored, and read back beside the numbers of the pack', async () => {
    const shift = await startShift();

    const saved = await saveNumbers(shift);

    expect(await readNumbers(shift)).toMatchObject({
      standardCode: STANDARD_CODE,
      method: 'percentage',
      packNumbers: PACK_NUMBERS,
      current: saved,
      planned: null,
    });
    expect(saved.numbers).toEqual({ percentage: '15' });
  });

  it('#2067 TC1 are listed by standard with the numbers of the pack', async () => {
    const shift = await startShift();

    const listed = await step(shift, {
      method: 'GET',
      path: '/v1/quality/sampling-numbers',
      bearer: shift.owner,
    });

    expect(listed).toEqual([
      expect.objectContaining({ standardCode: STANDARD_CODE, packNumbers: PACK_NUMBERS }),
    ]);
  });

  it('#2067 TC2 refuse a number the plan does not have at its field, and change nothing', async () => {
    const shift = await startShift();

    const refusal = await attempt(shift, saveRequest(shift, { numbers: { fixedCount: 5 } }));

    expect(refusal).toMatchObject({
      status: 400,
      body: { code: 'WRITE-001', fields: [{ field: 'numbers.fixedCount' }] },
    });
    expect(await readNumbers(shift)).toMatchObject({ current: null, planned: null });
  });

  it('#2067 TC2 are not found for a standard without a plan', async () => {
    const shift = await startShift();

    const refusal = await attempt(shift, {
      ...saveRequest(shift, {}),
      path: '/v1/quality/sampling-numbers/unknown_standard',
    });

    expect(refusal).toMatchObject({ status: 404, body: { code: 'WRITE-002' } });
  });

  it('#2067 TC3 that start later are the plan, and the current ones stand until then', async () => {
    const shift = await startShift();
    const current = await saveNumbers(shift);
    const { asOf } = await readNumbers(shift);

    const planned = await saveNumbers(shift, {
      numbers: { percentage: '30' },
      validFrom: addDaysToBusinessDate(asOf, 2),
      version: current.version,
    });

    expect(await readNumbers(shift)).toMatchObject({
      current: { numbers: { percentage: '15' } },
      planned: { numbers: { percentage: '30' }, validFrom: planned.validFrom },
    });
  });

  it('#2067 TC3 are cleared only with their version, and then the pack stands again', async () => {
    const shift = await startShift();
    const saved = await saveNumbers(shift);

    const withoutVersion = await attempt(shift, clearRequest(shift, {}));
    await step(shift, clearRequest(shift, { version: saved.version }));

    expect(withoutVersion).toMatchObject({ status: 400, body: { fields: [{ field: 'version' }] } });
    expect(await readNumbers(shift)).toMatchObject({ current: null, planned: null });
  });

  it('#2067 TC4 are read, not set or cleared, by a person who may only view them', async () => {
    const shift = await startShift();
    const viewer = await hostUsers(database, host.issuer).makeUser('VIEW-1', [
      'quality.sampling-plan.view',
    ]);
    const bearer = await viewer.token();

    const read = await attempt(shift, { method: 'GET', path: NUMBERS_PATH, bearer });
    const save = await attempt(shift, { ...saveRequest(shift, {}), bearer });
    const clear = await attempt(shift, { ...clearRequest(shift, { version: 1 }), bearer });

    expect(read.status).toBe(200);
    expect([save, clear]).toMatchObject([
      { status: 403, body: { code: 'AUTH-005' } },
      { status: 403, body: { code: 'AUTH-005' } },
    ]);
  });

  it('#2067 TC4 are closed to a user of one branch who holds the quality permission', async () => {
    const shift = await startShift();

    const save = await attempt(shift, { ...saveRequest(shift, {}), bearer: shift.approver });

    expect(save).toMatchObject({ status: 403, body: { code: 'AUTH-006' } });
  });

  it('#2067 TC5 reach a start from their first day, and not on the day before', async () => {
    const shift = await startShift();
    const { asOf } = await readNumbers(shift);
    const dayBefore = addDaysToBusinessDate(asOf, 1);
    const validFrom = addDaysToBusinessDate(asOf, 2);
    await saveNumbers(shift, { validFrom });

    expect(await numbersAtStart(shift, middayOf(dayBefore))).toEqual({});
    expect(await numbersAtStart(shift, middayOf(validFrom))).toEqual({ percentage: '15' });
  });

  it('#2067 TC5 TC6 decide the sample of the next start, and leave a started one as it was', async () => {
    const shift = await startShift();
    const saved = await saveNumbers(shift, { numbers: { percentage: '30' } });
    const held = await startOnFortyUnits(shift);

    const atStart = await sampleOf(shift, held.requestId);
    await saveNumbers(shift, { numbers: { percentage: '50' }, version: saved.version });

    expect(atStart).toMatchObject({ lotSize: 40, targetSize: 12, unitsInSample: 12 });
    expect(await sampleOf(shift, held.requestId)).toEqual(atStart);
  });

  it('#2067 TC8 carry the switch for flagged units as a yes or a no', async () => {
    const shift = await startShift();

    await saveNumbers(shift, { numbers: { flaggedUnitsJoin: false } });

    expect((await readNumbers(shift)).current?.numbers).toEqual({ flaggedUnitsJoin: false });
    const values = await step(shift, {
      method: 'GET',
      path: `/v1/settings/inspection_sampling_numbers/effective?subject=${STANDARD_CODE}`,
      bearer: shift.owner,
    });
    expect(values).toMatchObject({
      attributes: [{ key: 'numbers', value: { flagged_units: '0' } }],
    });
  });
});
