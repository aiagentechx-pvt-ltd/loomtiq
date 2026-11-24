import type { AppDatabase } from '@loomtiq/db';
import type { VerifiedAuthContext } from '@loomtiq/tenancy';
import {
  chainFor,
  checkValue,
  defineGroup,
  GroupRegistry,
  inAssignment,
  lockAbove,
  resolveAttribute,
  TENANT_LEVEL,
  type ValueRow,
} from '../src';
import { fakeHierarchy } from './fake-hierarchy';

const tx = {} as AppDatabase;
const tenant = 't1';
const hierarchy = fakeHierarchy([
  { id: 'co', level: 'company', parent: null, name: 'Company' },
  { id: 'dv', level: 'division', parent: 'co' },
  { id: 'dflt', level: 'zone', parent: 'dv', hidden: true },
  { id: 'br', level: 'branch', parent: 'dflt', name: 'Branch' },
]);
const deps = { registry: new GroupRegistry(), hierarchy };

function row(unit: string, level: string, value: unknown, extra: Partial<ValueRow> = {}): ValueRow {
  return {
    id: `r-${unit}`,
    scopeUnitId: unit,
    scopeLevel: level,
    value,
    locked: false,
    validFrom: '2026-01-01',
    validTo: null,
    version: 1,
    ...extra,
  };
}

describe('the chain from the hierarchy port', () => {
  it('runs from the tenant down to the branch and leaves out hidden units', async () => {
    const chain = await chainFor(tx, deps, tenant, 'br', '2026-11-23');
    expect(chain.map((link) => link.level)).toEqual([
      TENANT_LEVEL,
      'company',
      'division',
      'branch',
    ]);
    expect(chain[0]?.unitId).toBe(tenant);
  });

  it('is just the tenant when no unit is named', async () => {
    expect(await chainFor(tx, deps, tenant, null, '2026-11-23')).toHaveLength(1);
  });

  it('refuses an unknown unit and a hidden one', async () => {
    await expect(chainFor(tx, deps, tenant, 'nope', '2026-11-23')).rejects.toMatchObject({
      code: 'WRITE-002',
    });
    await expect(chainFor(tx, deps, tenant, 'dflt', '2026-11-23')).rejects.toMatchObject({
      code: 'WRITE-002',
    });
  });
});

describe('resolving one attribute', () => {
  const attribute = { default: false };
  const chain = [
    { level: TENANT_LEVEL, unitId: tenant },
    { level: 'company', unitId: 'co' },
    { level: 'division', unitId: 'dv' },
    { level: 'branch', unitId: 'br' },
  ];

  it('uses the default when nothing is set', () => {
    expect(resolveAttribute(attribute, chain, [], '2026-11-23')).toMatchObject({
      value: false,
      origin: { kind: 'default' },
    });
  });

  it('lets the branch value beat the company value, which beats the default', () => {
    const company = row('co', 'company', true);
    const branch = row('br', 'branch', false);
    expect(resolveAttribute(attribute, chain, [company], '2026-11-23').origin).toMatchObject({
      level: 'company',
    });
    const resolved = resolveAttribute(attribute, chain, [company, branch], '2026-11-23');
    expect(resolved.value).toBe(false);
    expect(resolved.origin).toMatchObject({ kind: 'set', level: 'branch', recordId: 'r-br' });
  });

  it('lets a lock shadow every level below it', () => {
    const resolved = resolveAttribute(
      attribute,
      chain,
      [row('co', 'company', true, { locked: true }), row('br', 'branch', false)],
      '2026-11-23',
    );
    expect(resolved).toMatchObject({ value: true, lockedAt: 'company' });
  });

  it('reads the value that applies on the date, half-open', () => {
    const ended = row('co', 'company', true, { validTo: '2026-06-01' });
    expect(resolveAttribute(attribute, chain, [ended], '2026-05-31').value).toBe(true);
    expect(resolveAttribute(attribute, chain, [ended], '2026-06-01').value).toBe(false);
    expect(resolveAttribute(attribute, chain, [ended], '2025-12-31').value).toBe(false);
  });

  it('finds a lock only strictly above the target', () => {
    const locked = row('br', 'branch', true, { locked: true });
    expect(lockAbove(chain, [locked], '2026-11-23')).toBeNull();
    expect(
      lockAbove(chain.slice(0, 3), [row('co', 'company', true, { locked: true })], '2026-11-23'),
    ).toMatchObject({
      level: 'company',
    });
  });
});

describe('who may reach a scope', () => {
  const chain = [
    { level: TENANT_LEVEL, unitId: tenant, name: null },
    { level: 'company', unitId: 'co', name: null },
    { level: 'branch', unitId: 'br', name: null },
  ];
  const as = (assignment: VerifiedAuthContext['assignment']): VerifiedAuthContext => ({
    tenantId: tenant,
    userId: 'u',
    assignment,
  });

  it('gives corporate everything, the tenant included', () => {
    expect(inAssignment(as({ level: 'corporate' }), chain.slice(0, 1))).toBe(true);
  });

  it('keeps a branch user off the company and the tenant', () => {
    const branchUser = as({ level: 'branch', branchId: 'br' });
    expect(inAssignment(branchUser, chain)).toBe(true);
    expect(inAssignment(branchUser, chain.slice(0, 2))).toBe(false);
    expect(inAssignment(branchUser, chain.slice(0, 1))).toBe(false);
  });

  it('gives a company user the company and what is below, not the tenant', () => {
    const companyUser = as({ level: 'company', companyId: 'co' });
    expect(inAssignment(companyUser, chain)).toBe(true);
    expect(inAssignment(companyUser, chain.slice(0, 1))).toBe(false);
    expect(inAssignment(as({ level: 'company', companyId: 'other' }), chain)).toBe(false);
  });

  it('gives a regional user the unit on the path of the target', () => {
    expect(inAssignment(as({ level: 'unit', unitId: 'co' }), chain)).toBe(true);
    expect(inAssignment(as({ level: 'unit', unitId: 'elsewhere' }), chain)).toBe(false);
  });
});

describe('declaring groups', () => {
  it('refuses a default of the wrong type and a duplicate group', () => {
    expect(() =>
      defineGroup({
        key: 'g',
        labelKey: 'g',
        attributes: {
          a: { kind: 'decimal', default: 'abc', labelKey: 'a', levels: ['tenant'] },
        },
      }),
    ).toThrow(/wrong type/);
    const group = defineGroup({
      key: 'g',
      labelKey: 'g',
      attributes: { a: { kind: 'boolean', default: false, labelKey: 'a', levels: ['tenant'] } },
    });
    expect(() => new GroupRegistry([group, group])).toThrow(/twice/);
  });

  it('checks each type', () => {
    expect(checkValue({ kind: 'decimal', default: '0' }, '12.50')).toBeNull();
    expect(checkValue({ kind: 'decimal', default: '0' }, 12.5)).not.toBeNull();
    expect(checkValue({ kind: 'integer', default: 0, min: 0 }, -1)).not.toBeNull();
    expect(checkValue({ kind: 'enum', default: 'a', options: ['a', 'b'] }, 'c')).not.toBeNull();
    expect(checkValue({ kind: 'text', default: '', maxLength: 2 }, 'abc')).not.toBeNull();
  });
});
