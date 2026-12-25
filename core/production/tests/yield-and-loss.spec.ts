import { comparePackingUse, yieldOf } from '../domain';

type PackedItem = Parameters<typeof comparePackingUse>[1][number];

const kilograms = (value: string) => ({ value, unit: 'KGM' });
const kilogramsPerLitre = (value: string) => ({ value, unit: 'B35' });

const bulkLot = { id: '0199b2a0-7c31-7abc-8def-000000000010', code: 'LOT-1' };

const bulkOf = (value: string) => ({
  bulkLot,
  baseUnit: 'KGM',
  baseDecimals: 3,
  consumed: kilograms(value),
});

/** 800 pieces of a litre, linked to kilograms by the density of the lot. */
const litrePieces: PackedItem = {
  exact: { value: '800', unit: 'LTR' },
  expectedPieces: '800',
  link: { attributeKey: 'density', rule: 'multiply' },
  pieces: '800',
  linkValue: kilogramsPerLitre('1.25'),
};

/** 800 pieces of 1.25 kilograms, stated in grams. */
const weighedPieces: PackedItem = {
  exact: { value: '1000000', unit: 'GRM' },
  expectedPieces: '800',
  link: null,
  pieces: '800',
  linkValue: null,
};

describe('yield of an output', () => {
  it('#1511 TC1 is what came in against what was expected, in percent', () => {
    expect(yieldOf(kilograms('92'), kilograms('100'))).toEqual({ value: '92.000000', unit: 'P1' });
  });

  it('#1511 TC2 is worked out for each output alone', () => {
    const outputs = [
      { reported: kilograms('900'), expected: kilograms('1000') },
      { reported: { value: '11', unit: 'H87' }, expected: { value: '10', unit: 'H87' } },
    ];
    const yields = outputs.map(({ reported, expected }) => yieldOf(reported, expected)?.value);
    expect(yields).toEqual(['90.000000', '110.000000']);
  });

  it('#1511 is nothing when nothing was expected', () => {
    expect(yieldOf(kilograms('1'), kilograms('0'))).toBeNull();
  });

  it('#1511 stops a caller that mixes units', () => {
    expect(() => yieldOf({ value: '900', unit: 'GRM' }, kilograms('1'))).toThrow('GRM');
  });
});

describe('what packing used of the bulk', () => {
  it('#1511 TC3 shows as loss what was consumed beyond the expected quantity', () => {
    expect(comparePackingUse(bulkOf('1004'), [weighedPieces])).toEqual({
      kind: 'compared',
      bulkLot,
      expected: kilograms('1000.000'),
      consumed: kilograms('1004'),
      loss: kilograms('4'),
    });
    expect(comparePackingUse(bulkOf('998.5'), [weighedPieces])).toMatchObject({
      loss: kilograms('-1.5'),
    });
  });

  it('#1511 TC4 multiplies by the value of the lot', () => {
    expect(comparePackingUse(bulkOf('1000'), [litrePieces])).toMatchObject({
      expected: kilograms('1000.000'),
    });
  });

  it('#1511 TC5 divides by the value of the lot', () => {
    const kilogramPieces: PackedItem = {
      ...litrePieces,
      exact: kilograms('800'),
      link: { attributeKey: 'density', rule: 'divide' },
    };
    const inLitres = { ...bulkOf('0'), baseUnit: 'LTR', consumed: { value: '640', unit: 'LTR' } };
    expect(comparePackingUse(inLitres, [kilogramPieces])).toMatchObject({
      expected: { value: '640.000', unit: 'LTR' },
    });
  });

  it.each([
    ['none', null],
    ['zero', kilogramsPerLitre('0')],
    ['a value of something else', { value: '150', unit: 'CMT' }],
    ['a value per area', { value: '180', unit: 'GM' }],
    ['a value in a unit of the tenant’s own', { value: '1.25', unit: 'own' }],
  ])('#1511 TC6 compares nothing when the lot has %s for the link', (_name, linkValue) => {
    const packedItems = [weighedPieces, { ...litrePieces, linkValue }];
    expect(comparePackingUse(bulkOf('1000'), packedItems)).toEqual({
      kind: 'not_comparable',
      bulkLot,
      consumed: kilograms('1000'),
      attributeKey: 'density',
    });
  });

  it('#1511 expects only what the pieces from this lot take', () => {
    const quarter = { ...litrePieces, pieces: '200' };
    expect(comparePackingUse(bulkOf('251'), [quarter])).toMatchObject({
      expected: kilograms('250.000'),
      loss: kilograms('1'),
    });
    const inGramsPerLitre = { ...quarter, linkValue: { value: '1300', unit: 'GL' } };
    expect(comparePackingUse(bulkOf('260'), [inGramsPerLitre])).toMatchObject({
      expected: kilograms('260.000'),
    });
  });

  it('#1511 compares a bulk that is not tracked by lot too', () => {
    const withoutLot = { ...bulkOf('1000'), bulkLot: null };
    expect(comparePackingUse(withoutLot, [weighedPieces])).toMatchObject({
      kind: 'compared',
      bulkLot: null,
    });
  });

  it('#1511 links an area to a mass by a value in grams per square metre', () => {
    const areaPieces: PackedItem = {
      exact: { value: '100', unit: 'MTK' },
      expectedPieces: '100',
      link: { attributeKey: 'mass_per_area', rule: 'multiply' },
      pieces: '100',
      linkValue: { value: '180', unit: 'GM' },
    };
    expect(comparePackingUse(bulkOf('18'), [areaPieces])).toMatchObject({
      expected: kilograms('18.000'),
    });
  });

  it('#1511 adds up every packed item before it rounds', () => {
    const small: PackedItem = {
      ...weighedPieces,
      exact: kilograms('0.0025'),
      expectedPieces: '3',
      pieces: '3',
    };
    expect(comparePackingUse(bulkOf('1'), [small])).toMatchObject({ expected: kilograms('0.003') });
    expect(comparePackingUse(bulkOf('1'), [small, small])).toMatchObject({
      expected: kilograms('0.005'),
    });
  });

  it('#1511 TC7 gives quantities alone, and no money', () => {
    const use = comparePackingUse(bulkOf('1004'), [weighedPieces]);
    expect(Object.keys(use).sort()).toEqual(['bulkLot', 'consumed', 'expected', 'kind', 'loss']);
  });
});
