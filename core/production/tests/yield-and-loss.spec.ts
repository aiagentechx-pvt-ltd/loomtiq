import { comparePackingUse, yieldOf } from '../domain';

type PackedItem = Parameters<typeof comparePackingUse>[1][number];

const kilograms = (value: string) => ({ value, unit: 'KGM' });
const kilogramsPerLitre = (value: string) => ({ value, unit: 'B35' });

const bulkOf = (value: string) => ({
  baseUnit: 'KGM',
  baseDecimals: 3,
  consumed: kilograms(value),
});

/** 800 pieces of a litre, linked to kilograms by the density of the lot. */
const litrePieces: PackedItem = {
  exact: { value: '800', unit: 'LTR' },
  expectedPieces: '800',
  link: { attributeKey: 'density', rule: 'multiply' },
  lots: [{ pieces: '800', linkValue: kilogramsPerLitre('1.25') }],
};

/** 800 pieces of 1.25 kilograms, stated in grams. */
const weighedPieces: PackedItem = {
  exact: { value: '1000000', unit: 'GRM' },
  expectedPieces: '800',
  link: null,
  lots: [{ pieces: '800', linkValue: null }],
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
    const inLitres = { baseUnit: 'LTR', baseDecimals: 3, consumed: { value: '640', unit: 'LTR' } };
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
  ])('#1511 TC6 compares nothing when one lot has %s for the link', (_name, linkValue) => {
    const lots = [
      { pieces: '400', linkValue: kilogramsPerLitre('1.25') },
      { pieces: '400', linkValue },
    ];
    expect(comparePackingUse(bulkOf('1000'), [weighedPieces, { ...litrePieces, lots }])).toEqual({
      kind: 'not_comparable',
      consumed: kilograms('1000'),
      attributeKey: 'density',
    });
  });

  it('#1511 expects for each lot what its own pieces and value give', () => {
    const lots = [
      { pieces: '200', linkValue: kilogramsPerLitre('1.25') },
      { pieces: '100', linkValue: { value: '1300', unit: 'GL' } },
    ];
    expect(comparePackingUse(bulkOf('380'), [{ ...litrePieces, lots }])).toMatchObject({
      expected: kilograms('380.000'),
      loss: kilograms('0'),
    });
  });

  it('#1511 expects the same however the pieces are split over lots', () => {
    const inLitres = { baseUnit: 'LTR', baseDecimals: 3, consumed: { value: '1', unit: 'LTR' } };
    const fromLots = (...pieces: string[]) =>
      comparePackingUse(inLitres, [
        {
          exact: kilograms('0.75'),
          expectedPieces: '100',
          link: { attributeKey: 'density', rule: 'divide' },
          lots: pieces.map((count) => ({ pieces: count, linkValue: kilogramsPerLitre('3') })),
        },
      ]);
    expect(fromLots('3')).toMatchObject({ expected: { value: '0.008', unit: 'LTR' } });
    expect(fromLots('1', '1', '1')).toEqual(fromLots('3'));
  });

  it('#1511 links an area to a mass by a value in grams per square metre', () => {
    const areaPieces: PackedItem = {
      exact: { value: '100', unit: 'MTK' },
      expectedPieces: '100',
      link: { attributeKey: 'mass_per_area', rule: 'multiply' },
      lots: [{ pieces: '100', linkValue: { value: '180', unit: 'GM' } }],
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
      lots: [1, 2, 3].map(() => ({ pieces: '1', linkValue: null })),
    };
    expect(comparePackingUse(bulkOf('1'), [small])).toMatchObject({ expected: kilograms('0.003') });
    expect(comparePackingUse(bulkOf('1'), [small, small])).toMatchObject({
      expected: kilograms('0.005'),
    });
  });

  it('#1511 TC7 gives quantities alone, and no money', () => {
    const use = comparePackingUse(bulkOf('1004'), [weighedPieces]);
    expect(Object.keys(use).sort()).toEqual(['consumed', 'expected', 'kind', 'loss']);
  });
});
