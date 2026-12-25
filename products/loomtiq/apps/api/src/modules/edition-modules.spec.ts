import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { STANDARD_LIMITS_GROUP } from '../settings/standard-limits';
import { DEFAULT_EDITION, type Edition } from './edition';
import { apparelEditionAt, editedApparelPack } from './edited-pack-support';
import { buildModulePorts } from './ports';

/** An edition whose industry has no row in the table. */
function editionWithoutModules(root: string): Edition {
  return { industry: { id: 'industry_a', root }, countries: [] };
}

function portsOf(edition: Edition) {
  return buildModulePorts({
    db: {} as never,
    resolver: { resolve: () => Promise.reject(new Error('not used')) },
    edition,
  });
}

describe('the modules an industry switches on', () => {
  let packWithoutStandards: string;

  beforeEach(() => {
    packWithoutStandards = editedApparelPack([]);
    rmSync(join(packWithoutStandards, 'quality', 'standards.json'));
  });

  afterEach(() => {
    rmSync(packWithoutStandards, { recursive: true, force: true });
  });

  it('#1444 TC1 registers the 4-point method for apparel, whose standards load', () => {
    const { quality } = portsOf(DEFAULT_EDITION);
    expect(quality.scoringMethods?.get('four_point').key).toBe('four_point');
    expect(quality.standards?.().map(({ standard }) => standard.code)).toEqual([
      'four_point_woven',
    ]);
  });

  it("#1444 TC2 registers only core's method for an industry with no modules", () => {
    const { quality } = portsOf(editionWithoutModules(packWithoutStandards));
    expect(quality.scoringMethods?.get('characteristic_limits').key).toBe('characteristic_limits');
    expect(() => quality.scoringMethods?.get('four_point')).toThrow(/four_point/);
  });

  it('#1444 TC2 stops the start when a standard names a method of a module that is not on', () => {
    expect(() => portsOf(editionWithoutModules(DEFAULT_EDITION.industry.root))).toThrow(
      /quality\/standards\.json.*scoringMethodKey.*four_point/s,
    );
  });

  it('#1444 TC3 declares the point limits only when a loaded standard has limits', () => {
    const groupOf = (edition: Edition) =>
      portsOf(edition).settings.registry.find(STANDARD_LIMITS_GROUP);
    expect(groupOf(editionWithoutModules(packWithoutStandards))).toBeUndefined();
    expect(groupOf(DEFAULT_EDITION)).toBeDefined();
  });

  it('#1444 TC4 lists the method of two standards once', () => {
    const standardsFile = join('quality', 'standards.json');
    const apparelText = readFileSync(join(DEFAULT_EDITION.industry.root, standardsFile), 'utf8');
    const { standards } = JSON.parse(apparelText) as { standards: object[] };
    const second = { ...standards[0], code: 'second_standard', isDefault: false };
    const packWithTwoStandards = packWithoutStandards;
    writeFileSync(
      join(packWithTwoStandards, standardsFile),
      JSON.stringify({ standards: [...standards, second] }),
    );

    const { quality, scoringMethodsInUse } = portsOf(apparelEditionAt(packWithTwoStandards));

    expect(quality.standards?.()).toHaveLength(2);
    expect(scoringMethodsInUse).toEqual(['four_point']);
  });

  it('#1444 TC6 lists no method for a pack without standards, and 4-point for apparel', () => {
    expect(portsOf(editionWithoutModules(packWithoutStandards)).scoringMethodsInUse).toEqual([]);
    expect(portsOf(DEFAULT_EDITION).scoringMethodsInUse).toEqual(['four_point']);
  });
});
