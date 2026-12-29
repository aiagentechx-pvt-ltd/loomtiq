import { fourPointMethod } from '@loomtiq/fabric-inspection';
import { createScoringRegistry } from '@loomtiq/quality';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { editedApparelPack, type PackEdit } from './edited-pack-support';
import { loadQualityPack } from './quality-pack';

const PERCENTAGE_PLAN = {
  method: 'percentage',
  basis: 'units',
  selection: 'systematic',
  percentage: '10',
  minimum: 3,
  flaggedUnitsJoin: true,
  onUnitFail: { action: 'raise', raisedPercentage: '20' },
};
const TABLE_PLAN = {
  method: 'acceptance_table',
  basis: 'units',
  selection: 'random',
  tableCode: 'table_a',
  flaggedUnitsJoin: false,
  onUnitFail: { action: 'none' },
};
const TABLE = {
  code: 'table_a',
  labelKey: 'pack.apparel.sampling.table_a',
  bands: [
    {
      lotSizeFrom: 1,
      lotSizeTo: 50,
      sampleSize: 5,
      classes: { points_4: { accept: 0, reject: 1 } },
    },
    {
      lotSizeFrom: 51,
      lotSizeTo: null,
      sampleSize: 13,
      classes: { points_4: { accept: 1, reject: 2 } },
    },
  ],
};

function standardWithPlan(plan: object): PackEdit {
  return {
    file: 'quality/standards.json',
    was: '"minimumUnits": 1,',
    now: `"minimumUnits": 1, "sampling": ${JSON.stringify(plan)},`,
  };
}

const TABLE_WORDS: PackEdit = {
  file: 'i18n/en.json',
  was: '{',
  now: '{ "pack.apparel.sampling.table_a": "Table A",',
};
const SCORED_BY_ACCEPTANCE_COUNT: PackEdit = {
  file: 'quality/standards.json',
  was: '"scoringMethodKey": "four_point",\n      "parameters": {',
  now: '"scoringMethodKey": "acceptance_count",\n      "parameters": { "classes": { "points_4": {} },',
};

describe('#2066 the quality files of a pack', () => {
  const packRoots: string[] = [];

  afterAll(() => {
    packRoots.forEach((packRoot) => rmSync(packRoot, { recursive: true, force: true }));
  });

  /** Loads a copy of the apparel pack with these edits and, when given, a file of sampling tables. */
  function loadEdited(edits: readonly PackEdit[], tables?: readonly object[]) {
    const packRoot = editedApparelPack(edits);
    packRoots.push(packRoot);
    if (tables) {
      writeFileSync(join(packRoot, 'quality', 'sampling-tables.json'), JSON.stringify({ tables }));
    }
    const scoringMethods = createScoringRegistry();
    scoringMethods.register(fourPointMethod);
    return loadQualityPack(scoringMethods, packRoot);
  }

  it('#2066 TC1 #2066 TC3 a standard carries its plan, without a file of tables', () => {
    const unchanged = loadEdited([])?.standards[0];

    const planned = loadEdited([standardWithPlan(PERCENTAGE_PLAN)])?.standards[0];

    expect(planned?.standard.sampling).toEqual(PERCENTAGE_PLAN);
    expect(planned?.standard.samplingTable).toBeNull();
    expect(planned?.parameters).toEqual(unchanged?.parameters);
  });

  it('#2066 TC2 a standard carries the table its plan names, in English', () => {
    const edits = [standardWithPlan(TABLE_PLAN), SCORED_BY_ACCEPTANCE_COUNT, TABLE_WORDS];

    const pack = loadEdited(edits, [TABLE]);

    expect(pack?.standards[0]?.standard.samplingTable).toEqual({
      code: 'table_a',
      label: 'Table A',
      classCodes: ['points_4'],
      bands: [
        {
          lotSizeFrom: 1,
          lotSizeTo: 50,
          sampleSize: 5,
          accept: { points_4: 0 },
          reject: { points_4: 1 },
        },
        {
          lotSizeFrom: 51,
          lotSizeTo: null,
          sampleSize: 13,
          accept: { points_4: 1 },
          reject: { points_4: 2 },
        },
      ],
    });
  });

  it('#2066 TC2 the parameters stay as the pack wrote them, for the start to fill in', () => {
    const edits = [standardWithPlan(TABLE_PLAN), SCORED_BY_ACCEPTANCE_COUNT, TABLE_WORDS];

    const pack = loadEdited(edits, [TABLE]);

    expect(pack?.standards[0]?.parameters).toMatchObject({ classes: { points_4: {} } });
  });

  it('#2066 TC4 a plan that names a missing table stops the load, naming the file and the code', () => {
    const edits = [standardWithPlan(TABLE_PLAN), SCORED_BY_ACCEPTANCE_COUNT];

    expect(() => loadEdited(edits)).toThrow(/quality\/standards\.json.*"table_a"/);
  });

  it('#2066 TC5 a table that counts an unknown severity class stops the load', () => {
    const [band] = TABLE.bands;
    const table = {
      ...TABLE,
      bands: [{ ...band, classes: { unknown: { accept: 0, reject: 1 } } }],
    };

    expect(() => loadEdited([TABLE_WORDS], [table])).toThrow(
      /quality\/sampling-tables\.json.*"unknown"/,
    );
  });

  it('#2066 TC5 a class of the table that the parameters do not list stops the load', () => {
    const [band] = TABLE.bands;
    const table = {
      ...TABLE,
      bands: [{ ...band, classes: { points_3: { accept: 0, reject: 1 } } }],
    };
    const edits = [standardWithPlan(TABLE_PLAN), SCORED_BY_ACCEPTANCE_COUNT, TABLE_WORDS];

    expect(() => loadEdited(edits, [table])).toThrow(
      /standards\.json.*standards\.0\.parameters\.classes.*"points_3"/,
    );
  });

  describe('the reasons for taking a unit out', () => {
    const ONE_REASON: PackEdit = {
      file: 'quality/defects.json',
      was: '{',
      now: '{ "unitRemovalReasons": [{ "code": "not_found", "labelKey": "pack.apparel.removal.not_found" }],',
    };

    it('#2066 TC6 are in the catalogue in English', () => {
      const words: PackEdit = {
        file: 'i18n/en.json',
        was: '{',
        now: '{ "pack.apparel.removal.not_found": "Not found",',
      };

      expect(loadEdited([ONE_REASON, words])?.defectCatalogue.unitRemovalReasons).toEqual([
        { code: 'not_found', label: 'Not found' },
      ]);
    });

    it('#2066 TC6 stop the load without their words, naming the key', () => {
      expect(() => loadEdited([ONE_REASON])).toThrow(/pack\.apparel\.removal\.not_found/);
    });
  });

  it('#2066 TC7 the apparel pack has no plan and no reasons', () => {
    const pack = loadEdited([]);

    expect(pack?.standards.map(({ standard }) => standard.sampling)).toEqual([null]);
    expect(pack?.defectCatalogue.unitRemovalReasons).toEqual([]);
  });

  it('#2066 TC8 a table plan on another scoring method stops the load, naming the standard', () => {
    const edits = [standardWithPlan(TABLE_PLAN), TABLE_WORDS];

    expect(() => loadEdited(edits, [TABLE])).toThrow(
      /Standard "four_point_woven".*acceptance_count, not four_point/,
    );
  });
});
