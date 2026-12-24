import { listRecordHistory } from '@loomtiq/audit';
import { PermissionCatalogue } from '@loomtiq/auth';
import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase, type SeededUser } from '@loomtiq/testing';
import { withScopedTransaction, type VerifiedAuthContext } from '@loomtiq/tenancy';
import type { WriteCaller } from '@loomtiq/write';
import {
  clearSetting,
  defineGroup,
  GroupRegistry,
  readAttributeValues,
  readEffective,
  resolveSettings,
  setSetting,
  type SettingsDeps,
} from '../../src';
import { fakeHierarchy } from '../fake-hierarchy';

const database = useTestDatabase();
const KEY = 'master-data.settings.edit';
const catalogue = new PermissionCatalogue();
catalogue.register([
  {
    module: 'master-data',
    menu: 'settings',
    action: 'edit',
    label: 'Edit settings',
    group: 'master',
    menuLabel: 'Settings',
    moduleLabel: 'Master data',
  },
]);

const group = defineGroup({
  key: 'negative_stock',
  labelKey: 'g',
  subject: { kind: 'warehouse_type', labelKey: 's' },
  attributes: {
    allowed: {
      kind: 'boolean',
      default: false,
      labelKey: 'a',
      levels: ['tenant', 'company', 'division', 'branch'],
    },
    limit: { kind: 'integer', default: 0, min: 0, labelKey: 'l', levels: ['tenant', 'company'] },
  },
});

const day = 24 * 3_600_000;
function addDays(days: number): string {
  return new Date(Date.now() + days * day).toISOString().slice(0, 10);
}
const today = addDays(0);

interface World {
  tenantId: string;
  companyId: string;
  divisionId: string;
  branchId: string;
  deps: SettingsDeps;
  corporate: SeededUser;
  company: SeededUser;
  branch: SeededUser;
}

function world(index = 0): World {
  const tenant = database.fixture.tenants[index];
  const branch = tenant?.branches[0];
  const company = tenant?.companies.find((item) => item.id === branch?.companyId);
  const companyUser = tenant?.users.company.find(
    (user) => user.assignment.level === 'company' && user.assignment.companyId === company?.id,
  );
  const branchUser = tenant?.users.branch.find(
    (user) => user.assignment.level === 'branch' && user.assignment.branchId === branch?.id,
  );
  if (!tenant || !branch || !company || !companyUser || !branchUser) {
    throw new Error('the fixture is missing a unit or a user');
  }
  const divisionId = uuidv7();
  return {
    tenantId: tenant.id,
    companyId: company.id,
    divisionId,
    branchId: branch.id,
    corporate: tenant.users.corporate,
    company: companyUser,
    branch: branchUser,
    deps: {
      registry: new GroupRegistry([group]),
      hierarchy: fakeHierarchy([
        { id: company.id, level: 'company', parent: null, name: 'Company' },
        { id: divisionId, level: 'division', parent: company.id },
        { id: branch.id, level: 'branch', parent: divisionId, name: 'Branch' },
      ]),
    },
  };
}

function authOf(user: SeededUser): VerifiedAuthContext {
  return { tenantId: user.tenantId, userId: user.id, assignment: user.assignment };
}

async function callerOf(user: SeededUser): Promise<WriteCaller> {
  const auth = authOf(user);
  return {
    db: database.app,
    catalogue,
    resolver: database.resolver,
    auth,
    granted: new Set([KEY]),
    scope: await database.resolver.resolve(auth),
    actor: { type: 'user', id: user.id, label: user.email },
  };
}

function put(
  w: World,
  user: SeededUser,
  unitId: string | null,
  body: Record<string, unknown>,
  attribute = 'allowed',
) {
  return callerOf(user).then((caller) =>
    setSetting(
      caller,
      {
        deps: w.deps,
        permissionKey: KEY,
        target: { group: 'negative_stock', attribute, unitId, tenantId: w.tenantId },
      },
      { commandId: uuidv7(), subject: 'main', ...body },
    ),
  );
}

function clear(w: World, user: SeededUser, unitId: string | null, body: Record<string, unknown>) {
  return callerOf(user).then((caller) =>
    clearSetting(
      caller,
      {
        deps: w.deps,
        permissionKey: KEY,
        target: { group: 'negative_stock', attribute: 'allowed', unitId, tenantId: w.tenantId },
      },
      { commandId: uuidv7(), subject: 'main', ...body },
    ),
  );
}

function effective(w: World, user: SeededUser, unitId: string | null, asOf?: string) {
  const auth = authOf(user);
  return readEffective({ db: database.app, auth, resolver: database.resolver }, w.deps, {
    group: 'negative_stock',
    unitId,
    subject: 'main',
    asOf,
  });
}

function allowedOf(result: Awaited<ReturnType<typeof effective>>) {
  const found = result.attributes.find((item) => item.key === 'allowed');
  if (!found) {
    throw new Error('allowed is missing');
  }
  return found;
}

describe('scoped settings', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('lets a branch value override the company value, which overrides the default', async () => {
    const w = world();
    expect(allowedOf(await effective(w, w.corporate, w.branchId))).toMatchObject({
      value: false,
      origin: { kind: 'default' },
    });

    const companyRow = await put(w, w.corporate, w.companyId, { value: true, version: null });
    const fromCompany = allowedOf(await effective(w, w.corporate, w.branchId));
    expect(fromCompany.value).toBe(true);
    expect(fromCompany.origin).toMatchObject({
      kind: 'set',
      level: 'company',
      unitId: w.companyId,
      unitName: 'Company',
      recordId: companyRow.id,
    });

    const branchRow = await put(w, w.branch, w.branchId, { value: false, version: null });
    const fromBranch = allowedOf(await effective(w, w.corporate, w.branchId));
    expect(fromBranch.value).toBe(false);
    expect(fromBranch.origin).toMatchObject({ level: 'branch', recordId: branchRow.id });
    expect(fromBranch.own).toMatchObject({ id: branchRow.id, version: 1 });
    // The company still sees its own value.
    expect(allowedOf(await effective(w, w.corporate, w.companyId)).value).toBe(true);
  });

  it('shows the value at every level, with the shadowed ones marked', async () => {
    const w = world();
    await put(w, w.corporate, null, { value: true, version: null });
    await put(w, w.corporate, w.companyId, { value: false, version: null });
    const caller = { db: database.app, auth: authOf(w.corporate), resolver: database.resolver };
    const values = await readAttributeValues(caller, w.deps, {
      group: 'negative_stock',
      attribute: 'allowed',
      unitId: w.branchId,
      subject: 'main',
    });
    expect(values.levels.map((level) => level.level)).toEqual([
      'tenant',
      'company',
      'division',
      'branch',
    ]);
    expect(values.levels.map((level) => level.record?.value ?? null)).toEqual([
      true,
      false,
      null,
      null,
    ]);
    expect(values.levels.map((level) => level.shadowed)).toEqual([true, false, false, false]);
    expect(values.effective.origin).toMatchObject({ level: 'company' });
  });

  it('refuses a write below a lock with WRITE-001 on the attribute', async () => {
    const w = world();
    await put(w, w.corporate, w.companyId, { value: true, locked: true, version: null });
    await expect(
      put(w, w.branch, w.branchId, { value: false, version: null }),
    ).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'allowed' }],
    });
    const locked = allowedOf(await effective(w, w.corporate, w.branchId));
    expect(locked).toMatchObject({ value: true, lockedAt: 'company' });
    // The locking level itself can still change its value.
    const current = locked.own;
    expect(current).toBeNull();
    const company = allowedOf(await effective(w, w.corporate, w.companyId)).own;
    await expect(
      put(w, w.corporate, w.companyId, { value: false, locked: true, version: company?.version }),
    ).resolves.toMatchObject({ value: false });
  });

  it('ignores a value set below a level that is locked afterwards, and marks it', async () => {
    const w = world();
    await put(w, w.branch, w.branchId, { value: true, version: null });
    await put(w, w.corporate, w.companyId, { value: false, locked: true, version: null });
    const caller = { db: database.app, auth: authOf(w.corporate), resolver: database.resolver };
    const values = await readAttributeValues(caller, w.deps, {
      group: 'negative_stock',
      attribute: 'allowed',
      unitId: w.branchId,
      subject: 'main',
    });
    expect(values.effective).toMatchObject({ value: false, lockedAt: 'company' });
    const branch = values.levels.find((level) => level.level === 'branch');
    expect(branch).toMatchObject({ shadowed: true, canEdit: false, lockedAbove: true });
  });

  it('applies a later start on its date and ends the earlier value then', async () => {
    const w = world();
    const first = await put(w, w.corporate, w.companyId, { value: true, version: null });
    const later = await put(w, w.corporate, w.companyId, {
      value: false,
      validFrom: addDays(10),
      version: first.version,
    });
    expect(later).toMatchObject({ validFrom: addDays(10), validTo: null, version: 3 });
    expect(allowedOf(await effective(w, w.corporate, w.companyId, today)).value).toBe(true);
    expect(allowedOf(await effective(w, w.corporate, w.companyId, addDays(9))).value).toBe(true);
    expect(allowedOf(await effective(w, w.corporate, w.companyId, addDays(10))).value).toBe(false);
    const ended = allowedOf(await effective(w, w.corporate, w.companyId, today)).own;
    expect(ended).toMatchObject({ id: first.id, validTo: addDays(10) });
  });

  it('refuses a start in the past or before the current value starts', async () => {
    const w = world();
    await expect(
      put(w, w.corporate, w.companyId, { value: true, validFrom: addDays(-1), version: null }),
    ).rejects.toMatchObject({ code: 'WRITE-001', fields: [{ field: 'validFrom' }] });
    const future = await put(w, w.corporate, w.companyId, {
      value: true,
      validFrom: addDays(5),
      version: null,
    });
    await expect(
      put(w, w.corporate, w.companyId, {
        value: false,
        validFrom: addDays(2),
        version: future.version,
      }),
    ).rejects.toMatchObject({ code: 'WRITE-001', fields: [{ field: 'validFrom' }] });
  });

  it('clears by ending the value, and keeps the row as history', async () => {
    const w = world();
    const row = await put(w, w.corporate, w.companyId, { value: true, version: null });
    const cleared = await clear(w, w.corporate, w.companyId, { version: row.version });
    expect(cleared).toMatchObject({ id: row.id, validTo: today });
    expect(allowedOf(await effective(w, w.corporate, w.branchId)).origin).toMatchObject({
      kind: 'default',
    });
    await expect(
      clear(w, w.corporate, w.companyId, { version: cleared.version }),
    ).rejects.toMatchObject({
      code: 'WRITE-002',
    });
    // A new value can follow the ended one.
    await expect(
      put(w, w.corporate, w.companyId, { value: true, version: null }),
    ).resolves.toMatchObject({ validFrom: today, version: 3 });
  });

  it('#1222 TC12 refuses a command id used at another place', async () => {
    const w = world();
    const body = { commandId: uuidv7(), value: true, version: null };
    await put(w, w.corporate, w.companyId, body);
    await expect(put(w, w.corporate, w.branchId, body)).rejects.toMatchObject({
      code: 'idempotency_conflict',
    });
  });

  it('answers WRITE-003 for a stale version and for a create while a value applies', async () => {
    const w = world();
    const row = await put(w, w.corporate, w.companyId, { value: true, version: null });
    await put(w, w.corporate, w.companyId, { value: false, version: row.version });
    await expect(
      put(w, w.corporate, w.companyId, { value: true, version: row.version }),
    ).rejects.toMatchObject({ code: 'WRITE-003' });
    await expect(
      put(w, w.corporate, w.companyId, { value: true, version: null }),
    ).rejects.toMatchObject({ code: 'WRITE-003' });
  });

  it('keeps each scope inside the caller assignment', async () => {
    const w = world();
    await expect(
      put(w, w.branch, w.companyId, { value: true, version: null }),
    ).rejects.toMatchObject({
      code: 'AUTH-006',
    });
    await expect(put(w, w.branch, null, { value: true, version: null })).rejects.toMatchObject({
      code: 'AUTH-006',
    });
    await expect(put(w, w.company, null, { value: true, version: null })).rejects.toMatchObject({
      code: 'AUTH-006',
    });
    await expect(
      put(w, w.company, w.branchId, { value: true, version: null }),
    ).resolves.toMatchObject({
      level: 'branch',
    });
    await expect(effective(w, w.branch, w.companyId)).rejects.toMatchObject({ code: 'AUTH-006' });
    expect(await effective(w, w.branch, w.branchId)).toMatchObject({ level: 'branch' });
  });

  it('refuses bad input with WRITE-001 and unknown things with WRITE-002', async () => {
    const w = world();
    await expect(
      put(w, w.corporate, w.companyId, { value: 'yes', version: null }),
    ).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'value' }],
    });
    await expect(
      put(w, w.corporate, w.branchId, { value: 5, version: null }, 'limit'),
    ).rejects.toMatchObject({ code: 'WRITE-001', fields: [{ field: 'scope' }] });
    await expect(
      put(w, w.corporate, w.companyId, { value: true, subject: '', version: null }),
    ).rejects.toMatchObject({ code: 'WRITE-001', fields: [{ field: 'subject' }] });
    await expect(
      put(w, w.corporate, uuidv7(), { value: true, version: null }),
    ).rejects.toMatchObject({ code: 'WRITE-002' });
    await expect(
      put(w, w.corporate, w.companyId, { value: true, version: null }, 'nope'),
    ).rejects.toMatchObject({ code: 'WRITE-002' });
  });

  it('keeps one tenant out of the other tenant values', async () => {
    const a = world(0);
    const b = world(1);
    await put(a, a.corporate, null, { value: true, version: null });
    expect(allowedOf(await effective(a, a.corporate, null)).value).toBe(true);
    expect(allowedOf(await effective(b, b.corporate, null))).toMatchObject({
      value: false,
      origin: { kind: 'default' },
    });
  });
});

const LIMITS_KEY = 'quality.limits.edit';
const pair = defineGroup({
  key: 'limits',
  labelKey: 'g',
  subject: { kind: 'standard', labelKey: 's' },
  editPermission: LIMITS_KEY,
  refuse: ({ subject, value }) => {
    if (subject !== 'main') {
      return [{ field: 'subject', message: 'unknown' }];
    }
    const { lower = '1', upper = '9' } = value as Partial<Record<string, string>>;
    // One digit each, so comparing the text is safe here. A real group compares decimals.
    return lower < upper ? [] : [{ field: 'value.lower', message: 'not below upper' }];
  },
  attributes: {
    limits: {
      kind: 'decimals',
      names: ['lower', 'upper'],
      default: {},
      labelKey: 'l',
      levels: ['tenant'],
    },
  },
});

describe('values that are only right together', () => {
  let w: World;
  let caller: WriteCaller;

  beforeEach(async () => {
    await database.reset();
    const base = world();
    w = { ...base, deps: { ...base.deps, registry: new GroupRegistry([pair]) } };
    const limitsCatalogue = new PermissionCatalogue();
    limitsCatalogue.register([
      {
        module: 'quality',
        menu: 'limits',
        action: 'edit',
        label: 'Edit limits',
        group: 'master',
        menuLabel: 'Limits',
        moduleLabel: 'Quality',
      },
    ]);
    caller = {
      ...(await callerOf(w.corporate)),
      catalogue: limitsCatalogue,
      granted: new Set([LIMITS_KEY]),
    };
  });

  function target(unitId: string | null = null) {
    return { group: 'limits', attribute: 'limits', unitId, tenantId: w.tenantId };
  }

  function save(body: Record<string, unknown>, by = caller, unitId: string | null = null) {
    return setSetting(
      by,
      { deps: w.deps, permissionKey: KEY, target: target(unitId) },
      {
        commandId: uuidv7(),
        subject: 'main',
        version: null,
        ...body,
      },
    );
  }

  function clearLimits(body: Record<string, unknown>) {
    return clearSetting(
      caller,
      { deps: w.deps, permissionKey: KEY, target: target() },
      {
        commandId: uuidv7(),
        subject: 'main',
        ...body,
      },
    );
  }

  async function limitsAt(asOf?: string) {
    const reader = { db: database.app, auth: authOf(w.corporate), resolver: database.resolver };
    const read = await readEffective(reader, w.deps, {
      group: 'limits',
      unitId: null,
      subject: 'main',
      asOf,
    });
    return read.attributes[0];
  }

  it('#1222 TC3 a command of a branch user reads the tenant value in its own transaction', async () => {
    await save({ value: { lower: '3' } });
    const values = await withScopedTransaction(
      database.app,
      authOf(w.branch),
      database.resolver,
      (tx) =>
        resolveSettings(tx, w.deps, {
          tenantId: w.tenantId,
          group: 'limits',
          unitId: w.branchId,
          subject: 'main',
          at: new Date(),
        }),
    );
    expect(values).toEqual({ limits: { lower: '3' } });
  });

  it('#1222 TC5 TC13 a refused set changes nothing', async () => {
    await save({ value: { lower: '3', upper: '7' } });
    await expect(save({ value: { lower: '8', upper: '7' }, version: 1 })).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'value.lower' }],
    });
    expect((await limitsAt())?.value).toEqual({ lower: '3', upper: '7' });
  });

  it('#1222 TC9 leaving one out is checked against what stands in for it', async () => {
    const first = await save({ value: { lower: '3', upper: '7' } });
    const second = await save({ value: { lower: '3' }, version: first.version });
    expect(second.value).toEqual({ lower: '3' });
    await expect(save({ value: { upper: '1' }, version: second.version })).rejects.toMatchObject({
      code: 'WRITE-001',
    });
  });

  it.each([{ lower: 3 }, { other: '3' }, ['3'], '3', null])(
    '#1222 TC6 refuses %j, which is not a set of its named decimals',
    async (value) => {
      await expect(save({ value })).rejects.toMatchObject({
        code: 'WRITE-001',
        fields: [{ field: 'value' }],
      });
    },
  );

  it('#1222 TC10 refuses a subject the owner does not know', async () => {
    await expect(save({ value: {}, subject: 'other' })).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'subject' }],
    });
  });

  it('#1222 TC10 refuses a level below the tenant', async () => {
    await expect(save({ value: {} }, caller, w.companyId)).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'scope' }],
    });
  });

  it('#1222 TC11 the general settings permission does not open a group with its own', async () => {
    const general = await callerOf(w.corporate);
    await expect(save({ value: { lower: '3' } }, general)).rejects.toMatchObject({
      code: 'AUTH-005',
    });
  });

  it('#1222 TC12 a retry returns the first answer and changes nothing further', async () => {
    const body = { commandId: uuidv7(), value: { lower: '3' } };
    const first = await save(body);
    expect(await save(body)).toEqual(first);
    await expect(save({ ...body, value: { lower: '4' } })).rejects.toMatchObject({
      code: 'idempotency_conflict',
    });
    expect((await limitsAt())?.own).toMatchObject({ id: first.id, version: 1 });
  });

  it('#1222 TC12 a version read before a value was replaced stays stale', async () => {
    const seen = await save({ value: { lower: '3' } });
    const cleared = await clearLimits({ version: seen.version });
    const next = await save({ value: { lower: '4' } });
    expect([seen.version, cleared.version, next.version]).toEqual([1, 2, 3]);
    await expect(save({ value: { lower: '5' }, version: seen.version })).rejects.toMatchObject({
      code: 'WRITE-003',
    });
  });

  it('#1222 TC12 of two first values saved at once, one is stored and the other is a conflict', async () => {
    const saved = await Promise.allSettled([
      save({ value: { lower: '3' } }),
      save({ value: { lower: '4' } }),
    ]);
    const refused = saved.filter((result) => result.status === 'rejected');
    expect(refused).toHaveLength(1);
    // PostgreSQL may also end the race as a deadlock, which is a conflict to send again.
    expect(['WRITE-003', 'write_conflict_retry']).toContain(refused[0]?.reason.code);
  });

  it('#1222 TC7 a planned value applies from its date and not before', async () => {
    const first = await save({ value: { lower: '3' } });
    const planned = await save({
      value: { lower: '4' },
      validFrom: addDays(10),
      version: first.version,
    });
    expect(await limitsAt()).toMatchObject({ value: { lower: '3' }, planned: { id: planned.id } });
    expect((await limitsAt(addDays(9)))?.value).toEqual({ lower: '3' });
    expect((await limitsAt(addDays(10)))?.value).toEqual({ lower: '4' });
  });

  it('#1222 TC7 names the date when a change would start before a planned value', async () => {
    const first = await save({ value: { lower: '3' } });
    await save({ value: { lower: '4' }, validFrom: addDays(10), version: first.version });
    const current = await limitsAt();
    await expect(
      save({ value: { lower: '5' }, version: current?.own?.version }),
    ).rejects.toMatchObject({ code: 'WRITE-001', fields: [{ field: 'validFrom' }] });
  });

  it('#1222 TC7 the earlier value runs on once a planned one is cleared on its start date', async () => {
    const first = await save({ value: { lower: '3' } });
    const planned = await save({
      value: { lower: '4' },
      validFrom: addDays(10),
      version: first.version,
    });
    await clearLimits({ version: planned.version, endsOn: addDays(10) });

    expect(await limitsAt(addDays(10))).toMatchObject({
      value: { lower: '3' },
      own: { id: first.id, validTo: null },
    });
    const current = await limitsAt();
    expect(current?.planned).toBeNull();
    await save({ value: { lower: '5' }, version: current?.own?.version });
    expect((await limitsAt(addDays(10)))?.value).toEqual({ lower: '5' });
  });

  it('#1222 TC7 an end set before the plan stays when the plan is cleared', async () => {
    const first = await save({ value: { lower: '3' } });
    const ended = await clearLimits({ version: first.version, endsOn: addDays(10) });
    const planned = await save({
      value: { lower: '4' },
      validFrom: addDays(10),
      version: ended.version,
    });
    await clearLimits({ version: planned.version, endsOn: addDays(10) });
    expect(await limitsAt(addDays(10))).toMatchObject({ value: {}, origin: { kind: 'default' } });
  });

  it('#1222 TC7 a plan that would start before an end already set is refused and the end stays', async () => {
    const first = await save({ value: { lower: '3' } });
    const ended = await clearLimits({ version: first.version, endsOn: addDays(20) });
    await expect(
      save({ value: { lower: '4' }, validFrom: addDays(10), version: ended.version }),
    ).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'validFrom', message: expect.stringContaining(addDays(20)) }],
    });
    expect((await limitsAt(addDays(19)))?.value).toEqual({ lower: '3' });
    expect((await limitsAt(addDays(20)))?.value).toEqual({});
  });

  it('#1222 TC7 an end moved to the start of a plan stays when the plan is cleared', async () => {
    const first = await save({ value: { lower: '3' } });
    const ended = await clearLimits({ version: first.version, endsOn: addDays(20) });
    const endedEarlier = await clearLimits({ version: ended.version, endsOn: addDays(10) });
    const planned = await save({
      value: { lower: '4' },
      validFrom: addDays(10),
      version: endedEarlier.version,
    });
    await clearLimits({ version: planned.version, endsOn: addDays(10) });
    expect((await limitsAt(addDays(9)))?.value).toEqual({ lower: '3' });
    expect((await limitsAt(addDays(10)))?.value).toEqual({});
  });

  it('#1222 TC9 names the date when a clear would end before a planned value starts', async () => {
    const first = await save({ value: { lower: '3' } });
    await save({ value: { lower: '4' }, validFrom: addDays(10), version: first.version });
    const current = await limitsAt();
    await expect(clearLimits({ version: current?.own?.version })).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'endsOn' }],
    });
  });

  function historyOf(entityId: string) {
    return withScopedTransaction(database.app, authOf(w.corporate), database.resolver, (tx) =>
      listRecordHistory(
        tx,
        { module: 'settings', entity: 'setting_value', entityId, limit: 50 },
        [],
      ),
    );
  }

  it('#1222 TC16 a change is audited with the old and the new values', async () => {
    const first = await save({ value: { lower: '3' } });
    await save({ value: { lower: '4' }, version: first.version });
    const { items } = await historyOf(first.id);
    expect(items).toContainEqual(
      expect.objectContaining({
        fieldName: 'value',
        before: { lower: '3' },
        after: { lower: '4' },
      }),
    );
    expect(items).toContainEqual(
      expect.objectContaining({ fieldName: 'write_outcome', after: 'updated' }),
    );
  });

  it('#1222 TC16 a value that runs on after a cleared plan is audited', async () => {
    const first = await save({ value: { lower: '3' } });
    const planned = await save({
      value: { lower: '4' },
      validFrom: addDays(10),
      version: first.version,
    });
    await clearLimits({ version: planned.version, endsOn: addDays(10) });
    expect((await historyOf(first.id)).items).toContainEqual(
      expect.objectContaining({ fieldName: 'valid_to', before: addDays(10), after: null }),
    );
  });
});
