import { attributeDefinitionsPackSchema } from '@loomtiq/inventory';
import { characteristicLimitsParamsSchema, createScoringRegistry } from '@loomtiq/quality';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PACKS_ROOT, resolveEdition } from './edition';
import { loadExtraLineReasons } from './extra-line-reasons';
import { loadQualityPack } from './quality-pack';

const packRoot = join(PACKS_ROOT, 'industry', 'paints');

const MEASURED_PROPERTIES = [
  'viscosity',
  'density',
  'colour_difference',
  'gloss',
  'fineness_of_grind',
  'solids',
  'voc',
];

/** The batch standard as the API loads it: the load refuses unfit limits, links and missing words. */
function loadBatchStandard() {
  const [entry, ...others] = loadQualityPack(createScoringRegistry(), packRoot)?.standards ?? [];
  if (entry === undefined || others.length > 0) {
    throw new Error('The paints pack should have exactly one standard.');
  }
  return entry;
}

function readLotAttributeUnits(): Map<string, string | undefined> {
  const path = join(packRoot, 'inventory', 'attribute-definitions.json');
  const { attributes } = attributeDefinitionsPackSchema.parse(
    JSON.parse(readFileSync(path, 'utf8')),
  );
  return new Map(
    attributes
      .filter(({ appliesTo }) => appliesTo.includes('lot'))
      .map(({ code, unitCode }) => [code, unitCode]),
  );
}

describe('the measured values of the paints pack', () => {
  it('#1539 TC1 the edition loads the pack without a problem', () => {
    expect(resolveEdition('paints', PACKS_ROOT).problems).toEqual([]);
  });

  it('#1539 TC2 each property is written to a lot attribute that is kept in the same unit', () => {
    const { standard, attributeLinks } = loadBatchStandard();
    const lotAttributeUnits = readLotAttributeUnits();
    const attributeByProperty = new Map(
      attributeLinks.map(({ characteristicCode, attributeCode }) => [
        characteristicCode,
        attributeCode,
      ]),
    );

    expect(attributeLinks).toEqual(
      MEASURED_PROPERTIES.map((characteristicCode) => ({
        characteristicCode,
        attributeCode: characteristicCode === 'solids' ? 'solids_percent' : characteristicCode,
      })),
    );
    expect(
      standard.characteristics.map(({ code }) =>
        lotAttributeUnits.get(attributeByProperty.get(code) ?? ''),
      ),
    ).toEqual(standard.characteristics.map(({ unit }) => unit));
  });

  it('#1539 TC3 the batch standard sets limits for every property', () => {
    const { parameters } = loadBatchStandard();
    const { characteristics } = characteristicLimitsParamsSchema.parse(parameters);
    expect(Object.keys(characteristics)).toEqual(MEASURED_PROPERTIES);
  });

  it('#1539 TC5 an order may take more than its recipe for three reasons', () => {
    expect(loadExtraLineReasons(packRoot).map(({ code }) => code)).toEqual([
      'adjust_after_failed_test',
      'rework',
      'shortfall',
    ]);
  });
});
