import 'reflect-metadata';
import { permissionKey } from '@loomtiq/auth';
import type { StandardLimits, TenantLimits } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { orgScopeResolver } from '@loomtiq/org';
import { addDaysToBusinessDate } from '@loomtiq/periods';
import { withScopedTransaction, type VerifiedAuthContext } from '@loomtiq/tenancy';
import { useTestDatabase } from '@loomtiq/testing';
import { seedDemo } from '../demo/seed';
import { demoReceivedRollOrder } from '../demo/seed-roll-data';
import { buildModulePorts } from '../modules/ports';
import { registeredPermissions } from '../permissions';
import { hostUsers } from './host-support';
import { useInspectionHost, type InspectionShift } from './inspection-host-support';
import { FOURTEEN_POINTS, rollInspectionSteps } from './roll-inspection-support';

const database = useTestDatabase();
const [{ itemCode: SEEDED_FABRIC }] = demoReceivedRollOrder.lines;
const STANDARD_CODE = 'four_point_woven';
const LIMITS_PATH = `/v1/quality/standard-limits/${STANDARD_CODE}`;
const PACK_LIMITS = { unit_pass: '28', unit_tolerance: '40', lot_average: '20' };
/** A roll of 14 points has 8.9 per 100 square yards: inside the pack's limits, over these. */
const STRICT_LIMITS = { unit_pass: '5', unit_tolerance: '8', lot_average: '7' };
const THREE_ROLLS = Array.from({ length: 3 }, () => FOURTEEN_POINTS);

/** Midday UTC is the same date at the demo branch. */
function middayOf(date: string): Date {
  return new Date(`${date}T12:00:00Z`);
}

describe('#1222 the limits a tenant sets for a standard', () => {
  const host = useInspectionHost(database);
  const { attempt, step, startShift } = host;
  const { rollRequest, startInspection, inspectStarted, inspectLot } = rollInspectionSteps(host);

  function saveRequest(shift: InspectionShift, change: object) {
    return {
      method: 'POST' as const,
      path: LIMITS_PATH,
      bearer: shift.owner,
      body: { commandId: uuidv7(), limits: STRICT_LIMITS, version: null, ...change },
    };
  }

  function generalSaveRequest(scope: string) {
    return {
      method: 'PUT' as const,
      path: `/v1/settings/inspection_standard_limits/limits/${scope}`,
      body: {
        commandId: uuidv7(),
        value: STRICT_LIMITS,
        subject: STANDARD_CODE,
        version: null,
      },
    };
  }

  function saveLimits(shift: InspectionShift, change: object = {}): Promise<TenantLimits> {
    return step<TenantLimits>(shift, saveRequest(shift, change));
  }

  function readLimits(shift: InspectionShift): Promise<StandardLimits> {
    return step<StandardLimits>(shift, { method: 'GET', path: LIMITS_PATH, bearer: shift.owner });
  }

  /** The limits quality gets at Start for a branch of the tenant. */
  function limitsAtStart(tenant: { auth: VerifiedAuthContext; branchId: string }, at: Date) {
    const resolver = orgScopeResolver(database.app);
    const { tenantLimits } = buildModulePorts({ db: database.app, resolver }).quality;
    if (!tenantLimits) {
      throw new Error('The host gives quality no tenant limits.');
    }
    return withScopedTransaction(database.app, tenant.auth, resolver, (tx) =>
      tenantLimits(tx, {
        tenantId: tenant.auth.tenantId,
        branchId: tenant.branchId,
        standardCode: STANDARD_CODE,
        at,
      }),
    );
  }

  function corporateUserOf(tenantIndex: number): VerifiedAuthContext {
    const user = database.fixture.tenants[tenantIndex]?.users.corporate;
    if (!user) {
      throw new Error(`The fixture has no tenant ${tenantIndex}.`);
    }
    return { tenantId: user.tenantId, userId: user.id, assignment: user.assignment };
  }

  /** The second tenant of the fixture, with an organisation and a branch of its own. */
  async function otherSeededTenant() {
    const auth = corporateUserOf(1);
    const { branchId } = await seedDemo({
      db: database.app,
      resolver: orgScopeResolver(database.app),
      tenantId: auth.tenantId,
      userId: auth.userId,
      granted: new Set(registeredPermissions.map(permissionKey)),
    });
    return { auth, branchId };
  }

  function ownTenant({ branchId }: InspectionShift) {
    return { auth: corporateUserOf(0), branchId };
  }

  it('#1222 TC1 are the pack limits while the tenant set none', async () => {
    const shift = await startShift();

    expect(await readLimits(shift)).toMatchObject({
      standardCode: STANDARD_CODE,
      packLimits: PACK_LIMITS,
      current: null,
      planned: null,
    });
    const run = await inspectLot(shift, await rollRequest(shift, SEEDED_FABRIC), THREE_ROLLS);
    expect(run.units.map((unit) => unit.score?.verdict)).toEqual(['pass', 'pass', 'pass']);
    expect(run.lotResult?.verdict).toBe('pass');
  });

  it('#1222 TC2 TC3 TC17 judge the rolls and the lot an inspector of a branch starts, and show on the result', async () => {
    const shift = await startShift();
    await saveLimits(shift);

    const run = await inspectLot(shift, await rollRequest(shift, SEEDED_FABRIC), THREE_ROLLS);

    expect(run.units.map((unit) => unit.score?.verdict)).toEqual(['fail', 'fail', 'fail']);
    expect(run.units[0]?.score?.measures).toContainEqual(
      expect.objectContaining({ code: 'points_per_area', limit: '8.000000' }),
    );
    expect(run.lotResult).toMatchObject({ verdict: 'fail' });
    expect(run.lotResult?.measures).toContainEqual(
      expect.objectContaining({
        code: 'average_points_per_area',
        limit: '7.000000',
      }),
    );
  });

  it('#1222 TC2 never reach another tenant', async () => {
    const shift = await startShift();
    const otherTenant = await otherSeededTenant();
    await saveLimits(shift);

    expect(await limitsAtStart(ownTenant(shift), new Date())).toEqual(STRICT_LIMITS);
    expect(await limitsAtStart(otherTenant, new Date())).toEqual({});
  });

  it('#1222 TC4 leave an inspection that has started as it was', async () => {
    const shift = await startShift();
    const held = await rollRequest(shift, SEEDED_FABRIC);
    await startInspection(shift, held);
    await saveLimits(shift);

    const run = await inspectStarted(shift, held, THREE_ROLLS);

    expect(run.units.map((unit) => unit.score?.verdict)).toEqual(['pass', 'pass', 'pass']);
    expect(run.lotResult?.verdict).toBe('pass');
  });

  it.each([
    { test: 'TC5', refused: 'a pass limit at the tolerance limit', limits: { unit_pass: '40' } },
    { test: 'TC6', refused: 'a negative limit', limits: { lot_average: '-1' } },
    { test: 'TC6', refused: 'zero', limits: { lot_average: '0' } },
    { test: 'TC6', refused: 'a leading zero', limits: { unit_pass: '015' } },
    { test: 'TC6', refused: 'a lot limit of 999999', limits: { lot_average: '999999' } },
    { test: 'TC6', refused: 'a limit the standard lacks', limits: { unit_other: '25' } },
    { test: 'TC6', refused: 'a tolerance of 999999', limits: { unit_tolerance: '999999' } },
  ])('#1222 $test TC13 refuse $refused at its field and change nothing', async ({ limits }) => {
    const shift = await startShift();

    const refusal = await attempt(shift, saveRequest(shift, { limits }));

    const [limitCode] = Object.keys(limits);
    expect(refusal).toMatchObject({
      status: 400,
      body: { code: 'WRITE-001', fields: [{ field: `limits.${limitCode}` }] },
    });
    expect(await readLimits(shift)).toMatchObject({ current: null, planned: null });
  });

  it('#1222 TC7 apply from their start date and not before, and the read shows the plan', async () => {
    const shift = await startShift();
    const { asOf } = await readLimits(shift);
    const dayBefore = addDaysToBusinessDate(asOf, 1);
    const validFrom = addDaysToBusinessDate(asOf, 2);
    const planned = await saveLimits(shift, { validFrom });

    expect(await readLimits(shift)).toMatchObject({ current: null, planned });
    expect(await limitsAtStart(ownTenant(shift), middayOf(dayBefore))).toEqual({});
    expect(await limitsAtStart(ownTenant(shift), middayOf(validFrom))).toEqual(STRICT_LIMITS);
  });

  it('#1222 TC8 TC9 may be set in part, and give way to the pack once cleared', async () => {
    const shift = await startShift();
    const saved = await saveLimits(shift, { limits: { unit_pass: '25' } });
    expect((await readLimits(shift)).current?.limits).toEqual({ unit_pass: '25' });

    await step(shift, {
      method: 'POST',
      path: `${LIMITS_PATH}/clear`,
      bearer: shift.owner,
      body: { commandId: uuidv7(), version: saved.version },
    });

    expect(await readLimits(shift)).toMatchObject({ current: null, planned: null });
    expect(await limitsAtStart(ownTenant(shift), new Date())).toEqual({});
  });

  it('#1222 TC10 are not found for a standard the pack does not have', async () => {
    const shift = await startShift();

    const refusal = await attempt(shift, {
      ...saveRequest(shift, {}),
      path: '/v1/quality/standard-limits/unknown_standard',
    });

    expect(refusal).toMatchObject({ status: 404, body: { code: 'WRITE-002' } });
  });

  it('#1222 TC11 are closed to a user without the quality permission', async () => {
    const shift = await startShift();

    const save = await attempt(shift, { ...saveRequest(shift, {}), bearer: shift.clerk });
    const read = await attempt(shift, {
      method: 'GET',
      path: LIMITS_PATH,
      bearer: shift.clerk,
    });

    expect([save, read]).toMatchObject([
      { status: 403, body: { code: 'AUTH-005' } },
      { status: 403, body: { code: 'AUTH-005' } },
    ]);
  });

  it('#1222 TC10 are closed to a user of one branch who holds the quality permission', async () => {
    const shift = await startShift();

    const save = await attempt(shift, {
      ...saveRequest(shift, { limits: { unit_pass: '40' } }),
      bearer: shift.approver,
    });
    const read = await attempt(shift, { method: 'GET', path: LIMITS_PATH, bearer: shift.approver });

    expect([save, read]).toMatchObject([
      { status: 403, body: { code: 'AUTH-006' } },
      { status: 403, body: { code: 'AUTH-006' } },
    ]);
  });

  it('#1222 TC11 are not set through the general settings route without the quality permission', async () => {
    const shift = await startShift();
    const settingsEditor = await hostUsers(database, host.issuer).makeUser(
      'SETTINGS-1',
      ['master-data.settings.view', 'master-data.settings.edit'],
      shift.branchId,
    );

    const refusal = await attempt(shift, {
      ...generalSaveRequest('tenant'),
      bearer: await settingsEditor.token(),
    });

    expect(refusal).toMatchObject({ status: 403, body: { code: 'AUTH-005' } });
  });

  it('#1222 TC10 cannot be set for one branch through the general settings route', async () => {
    const shift = await startShift();

    const refusal = await attempt(shift, {
      ...generalSaveRequest(shift.branchId),
      bearer: shift.owner,
    });

    expect(refusal).toMatchObject({ status: 400, body: { fields: [{ field: 'scope' }] } });
  });

  it('#1222 TC12 are saved once however often one save is sent, and refused on a stale version', async () => {
    const shift = await startShift();
    const request = saveRequest(shift, {});

    const first = await step<TenantLimits>(shift, request);
    const retry = await step<TenantLimits>(shift, request);
    const stale = await attempt(shift, saveRequest(shift, { limits: { unit_pass: '6' } }));

    expect(retry).toEqual(first);
    expect(stale).toMatchObject({ status: 409, body: { code: 'WRITE-003' } });
    expect((await readLimits(shift)).current).toEqual(first);
  });
});
