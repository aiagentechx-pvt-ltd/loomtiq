import { PermissionCatalogue } from '@loomtiq/auth';
import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase, type SeededUser } from '@loomtiq/testing';
import type { VerifiedAuthContext } from '@loomtiq/tenancy';
import type { WriteCaller } from '@loomtiq/write';
import {
  clearSetting,
  defineGroup,
  GroupRegistry,
  readAttributeValues,
  readEffective,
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
      w.deps,
      { permissionKey: KEY },
      { group: 'negative_stock', attribute, unitId, tenantId: w.tenantId },
      { subject: 'main', ...body },
    ),
  );
}

function clear(w: World, user: SeededUser, unitId: string | null, body: Record<string, unknown>) {
  return callerOf(user).then((caller) =>
    clearSetting(
      caller,
      w.deps,
      { permissionKey: KEY },
      { group: 'negative_stock', attribute: 'allowed', unitId, tenantId: w.tenantId },
      { subject: 'main', ...body },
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
    expect(later).toMatchObject({ validFrom: addDays(10), validTo: null, version: 1 });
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
    ).resolves.toMatchObject({ version: 1 });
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
