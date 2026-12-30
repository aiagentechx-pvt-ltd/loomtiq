import { fourPointMethod, fourPointParamsSchema } from '@loomtiq/fabric-inspection';
import { createScoringRegistry, type ScoreResult, type ScoringRegistry } from '@loomtiq/quality';
import { z } from 'zod';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { editedApparelPack } from './edited-pack-support';
import { DEFAULT_EDITION } from './edition';
import { loadQualityPack } from './quality-pack';

function registryWithFourPoint(): ScoringRegistry {
  const registry = createScoringRegistry();
  registry.register(fourPointMethod);
  return registry;
}

describe('#963 apparel quality pack', () => {
  const packRoots: string[] = [];

  afterAll(() => {
    packRoots.forEach((packRoot) => rmSync(packRoot, { recursive: true, force: true }));
  });

  /** A copy of the apparel pack whose standards file has `was` replaced by `now`. */
  function apparelPackWithStandardsEdited(was: string, now: string): string {
    const packRoot = editedApparelPack([{ file: 'quality/standards.json', was, now }]);
    packRoots.push(packRoot);
    return packRoot;
  }

  it('#963 TC1 the default standard has parameters that parse and its words are English text', () => {
    const pack = loadQualityPack(registryWithFourPoint());

    const defaults = pack?.standards.filter((entry) => entry.standard.isDefault);
    expect(defaults).toHaveLength(1);
    expect(defaults?.[0]?.standard).toMatchObject({
      code: 'four_point_woven',
      label: '4-point, woven fabric',
      scoringMethodKey: 'four_point',
    });
    expect(fourPointParamsSchema.safeParse(defaults?.[0]?.parameters).success).toBe(true);
    expect(pack?.defectCatalogue.defects.map((defect) => defect.label)).toContain('Slub');
    expect(pack?.defectCatalogue.zones.map((zone) => zone.label)).toContain('Left edge');
  });

  it('#963 TC1 a standard carries the version of the pack it came from', () => {
    const { version } = z
      .object({ version: z.string() })
      .parse(JSON.parse(readFileSync(join(DEFAULT_EDITION.industry.root, 'pack.json'), 'utf8')));

    const pack = loadQualityPack(registryWithFourPoint());

    expect(pack?.standards.map((entry) => entry.standard.packVersion)).toEqual([version]);
  });

  it('#1802 TC1 serves the scorecard of the pack, with its grades in English', () => {
    const scorecard = loadQualityPack(registryWithFourPoint())?.scorecard;

    expect(scorecard?.parts.map(({ figure, weight }) => [figure, weight])).toEqual([
      ['first_pass', '50'],
      ['headline', '30'],
      ['accepted_lots', '20'],
    ]);
    expect(scorecard?.bands.map(({ from, label }) => [from, label])).toEqual([
      ['85', 'A'],
      ['70', 'B'],
      ['60', 'C'],
      ['0', 'D'],
    ]);
  });

  it('#1802 TC2 a pack without a scorecard loads, and scores nobody', () => {
    const packRoot = editedApparelPack([]);
    packRoots.push(packRoot);
    rmSync(join(packRoot, 'quality/scorecard.json'));

    const pack = loadQualityPack(registryWithFourPoint(), packRoot);

    expect(pack?.standards).toHaveLength(1);
    expect(pack?.scorecard).toBeUndefined();
  });

  it('#963 TC1 a parameter that is a JSON number stops the load, naming the file and the field', () => {
    const packRoot = apparelPackWithStandardsEdited(
      '"lotAverageLimit": "20"',
      '"lotAverageLimit": 20',
    );

    expect(() => loadQualityPack(registryWithFourPoint(), packRoot)).toThrow(
      /standards\.json.*standards\.0\.parameters\.lotAverageLimit/,
    );
  });

  it('#963 TC1 a standard whose method is not registered stops the load, naming the file', () => {
    expect(() => loadQualityPack(createScoringRegistry())).toThrow(
      /standards\.json.*standards\.0\.scoringMethodKey/,
    );
  });

  it('#963 TC1 a standard word with no English text stops the load, naming the key', () => {
    const packRoot = apparelPackWithStandardsEdited(
      '"labelKey": "pack.apparel.standard.four_point_woven"',
      '"labelKey": "pack.apparel.standard.none"',
    );

    expect(() => loadQualityPack(registryWithFourPoint(), packRoot)).toThrow(
      /pack\.apparel\.standard\.none/,
    );
  });
});

describe('#937 the default 4-point limits of the apparel pack', () => {
  function defaultParameters() {
    const chosen = loadQualityPack(registryWithFourPoint())?.standards.find(
      (entry) => entry.standard.isDefault,
    );
    if (!chosen) {
      throw new Error('The apparel pack has no default standard.');
    }
    return chosen.parameters;
  }

  /** Scores a roll of 1,000 square yards, so every ten points add 1.0 to its figure. */
  function scoreLargeRoll(points: number): ScoreResult {
    return fourPointMethod.scoreUnit({
      parameters: defaultParameters(),
      measurements: [
        { characteristicCode: 'actual_length', value: '1000', unit: 'YRD' },
        { characteristicCode: 'cuttable_width', value: '36', unit: 'INH' },
      ],
      defects: Array.from({ length: points }, () => ({
        defectCode: 'slub',
        severityClassCode: 'points_1',
        zoneCode: null,
      })),
    });
  }

  function scoreLotOfLargeRolls(rollPoints: readonly number[]) {
    const { measures, verdict } = fourPointMethod.scoreLot({
      parameters: defaultParameters(),
      unitScores: rollPoints.map(scoreLargeRoll),
    });
    return { average: measures[0]?.value, verdict };
  }

  it.each([
    { points: 280, figure: '28.0', grade: 'a', verdict: 'pass' },
    { points: 281, figure: '28.1', grade: 'b', verdict: 'within_tolerance' },
    { points: 400, figure: '40.0', grade: 'b', verdict: 'within_tolerance' },
    { points: 401, figure: '40.1', grade: 'c', verdict: 'fail' },
  ])(
    '#937 TC1 a roll at $figure points per 100 square yards is grade $grade, $verdict',
    ({ points, figure, grade, verdict }) => {
      const score = scoreLargeRoll(points);

      expect(score.measures).toContainEqual({
        code: 'points_per_area',
        value: figure,
        limit: '40',
      });
      expect(score).toMatchObject({ grade, verdict });
    },
  );

  it('#937 TC2 a lot passes up to an average of 20.0 and fails at 20.1', () => {
    expect(scoreLotOfLargeRolls([200, 200])).toEqual({ average: '20.0', verdict: 'pass' });
    expect(scoreLotOfLargeRolls([201, 201])).toEqual({ average: '20.1', verdict: 'fail' });
  });

  it('#937 TC3 a lot fails on its average even when each of its rolls passes', () => {
    expect(scoreLargeRoll(250).verdict).toBe('pass');
    expect(scoreLotOfLargeRolls([250, 250, 250])).toEqual({ average: '25.0', verdict: 'fail' });
  });
});
