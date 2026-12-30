import {
  checkQualityPack,
  createScoringRegistry,
  defectsPackSchema,
  qualityPackTopics,
  samplingTablesPackSchema,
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

/** The two characteristics of the standard, linked to these attributes. */
function linkedTo(...attributeCodes: string[]) {
  return standard.characteristics.map((characteristic, index) => ({
    ...characteristic,
    attributeCode: attributeCodes[index],
  }));
}

const limitsStandard = {
  ...standard,
  scoringMethodKey: 'characteristic_limits',
  measures: measuresNamed('length', 'units_failed', 'units_within_tolerance'),
  parameters: parametersWithLimits({ length: { unit: 'MTR', min: '12' } }),
};

function measuresNamed(...codes: string[]) {
  return codes.map((code) => ({ code, labelKey: `pack.quality.${code}`, decimals: 1 }));
}

function parametersWithLimits(characteristics: object) {
  return { resultDecimals: 1, characteristics };
}

function limitsProblems(changes: object) {
  return checkQualityPack({ standards: [{ ...limitsStandard, ...changes }] }, validDefects);
}

describe('the limits of a characteristic_limits standard', () => {
  it('#1415 TC1 refuses limits for a characteristic the standard does not list', () => {
    const problems = limitsProblems({
      characteristics: [standard.characteristics[0]],
      measures: measuresNamed('width', 'units_failed', 'units_within_tolerance'),
      parameters: parametersWithLimits({ width: { unit: 'MTR', min: '1' } }),
    });

    expect(problems).toEqual([
      {
        file: 'standards.json',
        path: 'standards.0.parameters.characteristics.width',
        message:
          'Standard "standard_a" sets limits for characteristic "width", which it does not list.',
      },
    ]);
  });

  it('#1415 TC2 refuses limits in a unit the unit of the characteristic does not convert to', () => {
    const problems = limitsProblems({
      parameters: parametersWithLimits({ length: { unit: 'KGM', min: '12' } }),
    });

    expect(problems).toEqual([
      {
        file: 'standards.json',
        path: 'standards.0.parameters.characteristics.length.unit',
        message:
          'Standard "standard_a" measures "length" in MTR, which does not convert to KGM, the unit of its limits.',
      },
    ]);
  });

  it('#1415 TC3 accepts limits in another unit the unit of the characteristic converts to', () => {
    const parameters = parametersWithLimits({ length: { unit: 'CMT', min: '1200' } });

    expect(limitsProblems({ parameters })).toEqual([]);
  });

  it.each([
    { testCase: 'TC4', missing: 'units_failed', listed: ['length', 'units_within_tolerance'] },
    { testCase: 'TC5', missing: 'units_within_tolerance', listed: ['length', 'units_failed'] },
    { testCase: 'TC6', missing: 'length', listed: ['units_failed', 'units_within_tolerance'] },
  ])(
    '#1415 $testCase refuses a standard that does not list the measure $missing',
    ({ missing, listed }) => {
      expect(limitsProblems({ measures: measuresNamed(...listed) })).toEqual([
        {
          file: 'standards.json',
          path: 'standards.0.measures',
          message: `Standard "standard_a" does not list measure "${missing}", which characteristic_limits returns.`,
        },
      ]);
    },
  );

  it('#1415 TC7 accepts a standard whose limits fit it', () => {
    expect(limitsProblems({})).toEqual([]);
  });

  it('#1415 TC8 does not check the parameters of a standard of another method', () => {
    const parameters = parametersWithLimits({ width: { unit: 'KGM', min: '1' } });

    expect(limitsProblems({ scoringMethodKey: 'method_a', measures: [], parameters })).toEqual([]);
  });

  it('#1415 leaves parameters that fail the schema of the method to the host', () => {
    const parameters = parametersWithLimits({ width: { unit: 'KGM' } });

    expect(limitsProblems({ parameters })).toEqual([]);
  });
});

describe('quality pack topics', () => {
  it('#1795 TC4 refuses a headline measure that the standard does not list', () => {
    expect(
      standardsPackSchema.safeParse(standardsWith({ headlineMeasureCode: 'score' })).success,
    ).toBe(true);
    const refused = standardsPackSchema.safeParse(standardsWith({ headlineMeasureCode: 'depth' }));
    expect(refused.error?.issues).toMatchObject([
      {
        path: ['standards', 0, 'headlineMeasureCode'],
        message:
          'Standard "standard_a" names "depth" as its headline measure, which it does not list.',
      },
    ]);
  });

  it('#1795 TC4 refuses a characteristic as the headline of a standard judged by limits', () => {
    const refused = standardsPackSchema.safeParse({
      standards: [{ ...limitsStandard, headlineMeasureCode: 'length' }],
    });
    expect(refused.error?.issues).toMatchObject([
      { path: ['standards', 0, 'headlineMeasureCode'] },
    ]);
  });

  it('#1387 TC17 a standard naming characteristic_limits is sound, and its parameters pass the registered method', () => {
    const parameters = {
      resultDecimals: 1,
      characteristics: { length: { unit: 'MTR', min: '12', max: '13', tolerance: '0.5' } },
    };
    const measures = measuresNamed('length', 'units_failed', 'units_within_tolerance');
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

  it('#943 TC5 lists its topics by their file names and accepts sound content', () => {
    expect(qualityPackTopics.standards).toBe(standardsPackSchema);
    expect(qualityPackTopics.defects).toBe(defectsPackSchema);
    expect(qualityPackTopics['sampling-tables']).toBe(samplingTablesPackSchema);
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

  it('#1420 accepts characteristics that each link to their own attribute', () => {
    const content = standardsWith({ characteristics: linkedTo('attr_a', 'attr_b') });

    expect(checkQualityPack(content, validDefects)).toEqual([]);
  });

  it('#1420 refuses two characteristics of a standard that link to the same attribute', () => {
    const content = standardsWith({ characteristics: linkedTo('attr_a', 'attr_a') });

    expect(checkQualityPack(content, validDefects)).toEqual([
      {
        file: 'standards.json',
        path: 'standards.0.characteristics.1.attributeCode',
        message: 'Standard "standard_a" links attribute "attr_a" to more than one characteristic.',
      },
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
