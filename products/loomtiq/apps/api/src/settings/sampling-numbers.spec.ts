import 'reflect-metadata';
import { rmSync } from 'node:fs';
import { permissionKey, REQUIRED_PERMISSION } from '@loomtiq/auth';
import type { DynamicModule } from '@nestjs/common';
import {
  apparelEditionAt,
  editedApparelPack,
  PERCENTAGE_PLAN,
  withSamplingPlan,
} from '../modules/edited-pack-support';
import { DEFAULT_EDITION, type Edition } from '../modules/edition';
import { buildModulePorts } from '../modules/ports';
import { registeredPermissions } from '../permissions';
import { readStoredNumbers, toStoredNumbers } from './sampling-numbers';
import { SamplingNumbersController } from './sampling-numbers.controller';
import { SettingsModule } from './settings.module';

const STANDARD_CODE = 'four_point_woven';

function portsOf(edition: Edition) {
  return buildModulePorts({
    db: {} as never,
    resolver: { resolve: () => Promise.reject(new Error('not used')) },
    edition,
  });
}

describe('#2067 the sampling numbers routes check their own action', () => {
  it.each([
    ['list', 'quality.sampling-plan.view'],
    ['read', 'quality.sampling-plan.view'],
    ['set', 'quality.sampling-plan.edit'],
    ['clear', 'quality.sampling-plan.edit'],
  ])('#2067 TC4 %s requires %s', (method, key) => {
    const handler: unknown = Reflect.get(SamplingNumbersController.prototype, method);
    expect(Reflect.getMetadata(REQUIRED_PERMISSION, handler as object)).toBe(key);
    expect(registeredPermissions.map(permissionKey)).toContain(key);
  });
});

describe('#2067 the group of sampling numbers', () => {
  const packRoot = editedApparelPack([withSamplingPlan(PERCENTAGE_PLAN)]);
  afterAll(() => {
    rmSync(packRoot, { recursive: true, force: true });
  });
  const ports = portsOf(apparelEditionAt(packRoot));
  const group = ports.settings.registry.find('inspection_sampling_numbers');

  function problemsWith(subject: string, numbers: Partial<Record<string, string>>) {
    return group?.refuse?.({ attribute: 'numbers', subject, value: numbers });
  }

  it('#2067 TC1 holds one value for the whole tenant, edited with the quality permission', () => {
    expect(ports.standardsWithPlan.map(({ standard }) => standard.code)).toEqual([STANDARD_CODE]);
    expect(group?.editPermission).toBe('quality.sampling-plan.edit');
    expect(group?.attributes['numbers']).toMatchObject({
      kind: 'decimals',
      names: [
        'percentage',
        'minimum',
        'maximum',
        'fixed_count',
        'raised_percentage',
        'flagged_units',
      ],
      default: {},
      levels: ['tenant'],
    });
  });

  it.each([
    { refused: 'a number the plan lacks', numbers: { fixed_count: '5' }, field: 'fixedCount' },
    { refused: 'a count that is not whole', numbers: { minimum: '1.5' }, field: 'minimum' },
    { refused: 'a percentage of zero', numbers: { percentage: '0' }, field: 'percentage' },
    { refused: 'a switch of 2', numbers: { flagged_units: '2' }, field: 'flagged_units' },
  ])('#2067 TC2 refuses $refused, naming it', ({ numbers, field }) => {
    expect(problemsWith(STANDARD_CODE, numbers)).toEqual([
      { field: `numbers.${field}`, message: expect.any(String) },
    ]);
  });

  it('#2067 TC2 refuses a standard that has no plan', () => {
    expect(problemsWith('unknown_standard', { percentage: '15' })).toEqual([
      { field: 'subject', message: expect.stringContaining('unknown_standard') },
    ]);
  });

  it('#2067 TC8 keeps the counts and the switch as text, and reads them back as they were', () => {
    const numbers = { percentage: '12.5', minimum: 4, flaggedUnitsJoin: true };

    const stored = toStoredNumbers(numbers);

    expect(stored).toEqual({ percentage: '12.5', minimum: '4', flagged_units: '1' });
    expect(readStoredNumbers(stored)).toEqual(numbers);
    expect(toStoredNumbers({ flaggedUnitsJoin: false })).toEqual({ flagged_units: '0' });
  });

  describe('of a pack without a sampling plan', () => {
    const { settings, standardsWithLimits, standardsWithPlan } = portsOf(DEFAULT_EDITION);

    function controllersFor(standards: typeof standardsWithPlan): DynamicModule['controllers'] {
      return SettingsModule.register({
        databaseUrl: 'postgresql://unused',
        catalogue: {} as never,
        resolver: {} as never,
        settings,
        standardsWithLimits,
        standardsWithPlan: standards,
        db: {} as never,
        pool: {} as never,
      }).controllers;
    }

    it('#2067 TC7 is not declared, and neither are its routes', () => {
      expect(settings.registry.find('inspection_sampling_numbers')).toBeUndefined();
      expect(controllersFor(standardsWithPlan)).not.toContain(SamplingNumbersController);
      expect(controllersFor(ports.standardsWithPlan)).toContain(SamplingNumbersController);
    });
  });
});
