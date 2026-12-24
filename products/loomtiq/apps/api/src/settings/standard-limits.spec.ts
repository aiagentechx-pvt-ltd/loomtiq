import 'reflect-metadata';
import { permissionKey, REQUIRED_PERMISSION } from '@loomtiq/auth';
import { buildModulePorts } from '../modules/ports';
import { registeredPermissions } from '../permissions';
import { StandardLimitsController } from './standard-limits.controller';

const STANDARD_CODE = 'four_point_woven';

describe('#1222 the limits routes check their own action', () => {
  it.each([
    ['list', 'quality.standard-limit.view'],
    ['read', 'quality.standard-limit.view'],
    ['set', 'quality.standard-limit.edit'],
    ['clear', 'quality.standard-limit.edit'],
  ])('#1222 TC11 %s requires %s', (method, key) => {
    const handler: unknown = Reflect.get(StandardLimitsController.prototype, method);
    expect(Reflect.getMetadata(REQUIRED_PERMISSION, handler as object)).toBe(key);
    expect(registeredPermissions.map(permissionKey)).toContain(key);
  });
});

describe('#1222 the group of standard limits', () => {
  const { settings, standardsWithLimits } = buildModulePorts({
    db: {} as never,
    resolver: { resolve: () => Promise.reject(new Error('not used')) },
  });
  const group = settings.registry.find('inspection_standard_limits');

  function problemsWith(subject: string, limits: Record<string, string>) {
    return group?.refuse?.({ attribute: 'limits', subject, value: limits });
  }

  it('#1222 TC10 holds one value for the whole tenant, edited with the quality permission', () => {
    expect(standardsWithLimits.map(({ standard }) => standard.code)).toEqual([STANDARD_CODE]);
    expect(group?.editPermission).toBe('quality.standard-limit.edit');
    expect(group?.attributes['limits']).toMatchObject({
      kind: 'decimals',
      names: ['unit_pass', 'unit_tolerance', 'lot_average'],
      default: {},
      levels: ['tenant'],
    });
  });

  it('#1222 TC10 refuses a standard the pack does not have', () => {
    expect(problemsWith('unknown_standard', { unit_pass: '25' })).toEqual([
      { field: 'subject', message: expect.stringContaining('unknown_standard') },
    ]);
  });

  it('#1222 TC6 refuses a limit that the general settings route lets through', () => {
    expect(problemsWith(STANDARD_CODE, { lot_average: '-1' })).toEqual([
      { field: 'limits.lot_average', message: expect.any(String) },
    ]);
  });

  it('#1222 TC15 accepts a lot limit below the pass limit', () => {
    expect(problemsWith(STANDARD_CODE, { unit_pass: '25', lot_average: '5' })).toEqual([]);
  });
});
