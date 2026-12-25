import {
  checkQualityPack,
  createScoringRegistry,
  defectsPackSchema,
  qualityPackTopics,
  standardsPackSchema,
} from '../domain';

const standard = {
  code: 'standard_a',
  version: 1,
  labelKey: 'pack.quality.standard_a',
  unitLabelKey: 'pack.quality.unit_a',
  isDefault: true,
  minimumUnits: 1,
  characteristics: [
    { code: 'length', labelKey: 'pack.quality.length', unit: 'MTR', required: true },
    { code: 'width', labelKey: 'pack.quality.width', unit: 'MTR', required: false },
  ],
  measures: [
    { code: 'score', labelKey: 'pack.quality.score', decimals: 1 },
    { code: 'total', labelKey: 'pack.quality.total', decimals: 0 },
  ],
  scoringMethodKey: 'method_a',
  parameters: { limit: '40', bands: [{ to: '1' }] },
};

const validStandards = { standards: [standard] };

const validDefects = {
  severityClasses: [
    { code: 'class_a', labelKey: 'pack.quality.class_a', hintKey: 'pack.quality.class_a_hint' },
    { code: 'class_b', labelKey: 'pack.quality.class_b' },
  ],
  zones: [{ code: 'zone_a', labelKey: 'pack.quality.zone_a' }],
  defects: [
    {
      code: 'defect_a',
      labelKey: 'pack.quality.defect_a',
      severityClasses: ['class_a', 'class_b'],
    },
  ],
};

function standardsWith(changes: object, count = 1) {
  return { standards: Array.from({ length: count }, () => ({ ...standard, ...changes })) };
}

describe('quality pack topics', () => {
  it('#1387 TC17 a standard naming characteristic_limits is sound, and its parameters pass the registered method', () => {
    const parameters = {
      resultDecimals: 1,
      characteristics: { length: { unit: 'MTR', min: '12', max: '13', tolerance: '0.5' } },
    };
    const measures = ['length', 'units_failed', 'units_within_tolerance'].map((code) => ({
      code,
      labelKey: `pack.quality.${code}`,
      decimals: 1,
    }));
    const standards = standardsWith({
      scoringMethodKey: 'characteristic_limits',
      parameters,
      measures,
    });
    const { parametersSchema } = createScoringRegistry().get('characteristic_limits');

    expect(checkQualityPack(standards, validDefects)).toEqual([]);
    expect(parametersSchema.safeParse(parameters).success).toBe(true);
  });

  it('#1387 TC17 the registry refuses the method of a standard when it is not registered, naming the key', () => {
    expect(() => createScoringRegistry().get(standard.scoringMethodKey)).toThrow(/method_a/);
  });

  it('#943 TC5 lists both topics by their file names and accepts sound content', () => {
    expect(qualityPackTopics.standards).toBe(standardsPackSchema);
    expect(qualityPackTopics.defects).toBe(defectsPackSchema);
    expect(checkQualityPack(validStandards, validDefects)).toEqual([]);
  });

  it('#943 TC5 names the file and path of a defect with a severity class that is not listed', () => {
    const defects = {
      ...validDefects,
      defects: [{ ...validDefects.defects[0], severityClasses: ['class_a', 'class_z'] }],
    };
    expect(checkQualityPack(validStandards, defects)).toEqual([
      {
        file: 'defects.json',
        path: 'defects.0.severityClasses.1',
        message: 'Defect "defect_a" names severity class "class_z", which is not listed.',
      },
    ]);
  });

  it('#943 TC5 refuses an empty list of severity classes, on the pack and on a defect', () => {
    const emptyPack = checkQualityPack(validStandards, { ...validDefects, severityClasses: [] });
    expect(emptyPack.map((problem) => problem.path)).toContain('severityClasses');
    const emptyDefect = {
      ...validDefects,
      defects: [{ ...validDefects.defects[0], severityClasses: [] }],
    };
    expect(checkQualityPack(validStandards, emptyDefect)).toEqual([
      expect.objectContaining({ file: 'defects.json', path: 'defects.0.severityClasses' }),
    ]);
  });

  it.each([
    ['no default', standardsWith({ isDefault: false }), 'standards'],
    ['two defaults', standardsWith({ code: 'standard_b' }, 2), 'standards'],
    [
      'a repeated characteristic code',
      standardsWith({
        characteristics: [standard.characteristics[0], standard.characteristics[0]],
      }),
      'standards.0.characteristics.1.code',
    ],
    [
      'a repeated measure code',
      standardsWith({ measures: [standard.measures[0], standard.measures[0]] }),
      'standards.0.measures.1.code',
    ],
    ['minimum units 0', standardsWith({ minimumUnits: 0 }), 'standards.0.minimumUnits'],
    [
      'a decimal parameter written as a number',
      standardsWith({ parameters: { limit: 1.5 } }),
      'standards.0.parameters',
    ],
  ])('#943 TC6 refuses %s in standards.json at its path', (_name, content, path) => {
    const problems = checkQualityPack(content, validDefects);
    expect(problems.map((problem) => [problem.file, problem.path])).toContainEqual([
      'standards.json',
      path,
    ]);
  });

  it('#943 TC6 refuses repeated standard codes at the repeat', () => {
    const problems = checkQualityPack(
      { standards: [standard, { ...standard, isDefault: false }] },
      validDefects,
    );
    expect(problems.map((problem) => problem.path)).toEqual(['standards.1.code']);
  });
});
