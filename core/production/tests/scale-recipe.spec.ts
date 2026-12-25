import { addDecimal } from '@loomtiq/decimal';
import { scaleRecipe } from '../domain';

const kilograms = (value: string) => ({ value, unit: 'KGM' });
const inThreeDecimals = { baseUnit: 'KGM', baseDecimals: 3 };

const percentageLine = (
  lineNumber: number,
  percentage: string,
  change: { isBalance?: boolean; baseUnit?: string; baseDecimals?: number } = {},
) => ({
  lineNumber,
  percentage,
  isBalance: false,
  ...inThreeDecimals,
  ...change,
});

const quantityLine = (lineNumber: number, quantity: { value: string; unit: string }) => ({
  lineNumber,
  quantity,
  isLinked: false,
  ...inThreeDecimals,
});

const byPercentage = (
  order: { value: string; unit: string },
  ...lines: ReturnType<typeof percentageLine>[]
) => scaleRecipe({ basis: 'by_percentage', lines, outputs: [] }, order);

const roundedOf = (scaled: ReturnType<typeof scaleRecipe>) => {
  if (scaled.kind !== 'scaled') {
    throw new Error(`Line ${scaled.lineNumber} cannot take ${scaled.quantity.value}.`);
  }
  return scaled.lines.map(({ rounded }) => rounded?.value ?? null);
};

describe('scaling a recipe version to an order', () => {
  it('#1494 TC1 gives each line its percentage of the order', () => {
    const lines = ['40', '35', '25'].map((share, index) => percentageLine(index + 1, share));
    expect(byPercentage(kilograms('1000'), ...lines)).toEqual({
      kind: 'scaled',
      lines: [
        { lineNumber: 1, exact: kilograms('400'), rounded: kilograms('400.000') },
        { lineNumber: 2, exact: kilograms('350'), rounded: kilograms('350.000') },
        { lineNumber: 3, exact: kilograms('250'), rounded: kilograms('250.000') },
      ],
      outputs: [],
      residue: { quantity: kilograms('0'), lineNumber: 1 },
    });
  });

  it('#1494 TC2 gives the residue to the balance line, so that the lines add up to the order', () => {
    const lines = [
      percentageLine(1, '33.333'),
      percentageLine(2, '33.333', { isBalance: true }),
      percentageLine(3, '33.333'),
    ];
    const scaled = byPercentage(kilograms('100'), ...lines);
    expect(scaled).toMatchObject({ residue: { quantity: kilograms('0.001'), lineNumber: 2 } });
    expect(roundedOf(scaled)).toEqual(['33.333', '33.334', '33.333']);
    expect(roundedOf(scaled).reduce((sum, value) => addDecimal(sum ?? '0', value ?? '0'))).toBe(
      '100',
    );
  });

  it('#1494 TC3 gives the residue to the largest line when none is the balance line', () => {
    const lines = [percentageLine(1, '33.333'), percentageLine(2, '66.667')];
    const scaled = byPercentage(kilograms('0.1'), ...lines);
    expect(scaled).toMatchObject({ residue: { lineNumber: 2 } });
    expect(roundedOf(scaled)).toEqual(['0.033', '0.067']);
  });

  it.each([
    { name: 'the largest line', balance: null, rounded: ['0.003', '0.003', '0.005'] },
    { name: 'the balance line', balance: 1, rounded: ['0.004', '0.003', '0.004'] },
  ])('#1494 adds what rounding left over to $name', ({ balance, rounded }) => {
    const lines = ['30', '30', '40'].map((share, index) =>
      percentageLine(index + 1, share, { isBalance: index + 1 === balance }),
    );
    const scaled = byPercentage(kilograms('0.011'), ...lines);
    expect(scaled).toMatchObject({ residue: { quantity: kilograms('0.001') } });
    expect(roundedOf(scaled)).toEqual(rounded);
  });

  it('#1494 takes away from the line when rounding gave too much', () => {
    const lines = [percentageLine(1, '50'), percentageLine(2, '50')];
    const scaled = byPercentage(kilograms('0.005'), ...lines);
    expect(scaled).toMatchObject({ residue: { quantity: kilograms('-0.001'), lineNumber: 1 } });
    expect(roundedOf(scaled)).toEqual(['0.002', '0.003']);
  });

  it('#1494 TC4 refuses with the figure when the line has too few decimals for the residue', () => {
    const lines = [
      percentageLine(1, '60', { isBalance: true, baseDecimals: 0 }),
      percentageLine(2, '40'),
    ];
    expect(byPercentage(kilograms('1.5'), ...lines)).toEqual({
      kind: 'residue_does_not_fit',
      quantity: kilograms('-0.1'),
      lineNumber: 1,
    });
  });

  it('#1494 TC4 refuses when the line would end below zero', () => {
    const inWholes = { baseDecimals: 0 };
    const lines = [2, 3, 4, 5].map((lineNumber) => percentageLine(lineNumber, '24.75', inWholes));
    const balanceLine = percentageLine(1, '1', { isBalance: true, ...inWholes });
    expect(byPercentage(kilograms('3'), balanceLine, ...lines)).toEqual({
      kind: 'residue_does_not_fit',
      quantity: kilograms('-1'),
      lineNumber: 1,
    });
  });

  it('#1494 TC5 rounds each line by quantity alone, and shows the exact figure too', () => {
    const lines = [
      quantityLine(1, kilograms('1')),
      { ...quantityLine(2, { value: '2', unit: 'H87' }), baseUnit: 'H87', baseDecimals: 0 },
    ];
    const version = {
      basis: 'by_quantity',
      baseBatch: kilograms('3'),
      lines,
      outputs: [],
    } as const;
    expect(scaleRecipe(version, kilograms('10'))).toEqual({
      kind: 'scaled',
      lines: [
        { lineNumber: 1, exact: kilograms('3.33333333333333'), rounded: kilograms('3.333') },
        {
          lineNumber: 2,
          exact: { value: '6.66666666666667', unit: 'H87' },
          rounded: { value: '7', unit: 'H87' },
        },
      ],
      outputs: [],
      residue: null,
    });
  });

  it('#1494 gives a linked line its exact figure and no base quantity', () => {
    const lines = [{ ...quantityLine(1, { value: '1', unit: 'LTR' }), isLinked: true }];
    const baseBatch = { value: '1', unit: 'H87' };
    const scaled = scaleRecipe(
      { basis: 'by_quantity', baseBatch, lines, outputs: [] },
      { value: '800', unit: 'H87' },
    );
    expect(scaled).toMatchObject({
      lines: [{ exact: { value: '800', unit: 'LTR' }, rounded: null }],
    });
  });

  it('#1494 TC6 scales the same lines the same way, whatever order they come in', () => {
    const lines = ['33.3', '33.3', '33.4'].map((share, index) => percentageLine(index + 1, share));
    const equalLines = [1, 2, 3].map((lineNumber) => percentageLine(lineNumber, '33.333'));
    for (const some of [lines, equalLines]) {
      const order = kilograms('0.007');
      expect(byPercentage(order, ...[...some].reverse())).toEqual(byPercentage(order, ...some));
    }
  });

  it('#1494 TC7 scales an output stated as a share or as a quantity', () => {
    const outputs = [
      { outputNumber: 1, expected: { kind: 'share', percent: '98.5' }, ...inThreeDecimals },
      {
        outputNumber: 2,
        expected: { kind: 'quantity', quantity: kilograms('1') },
        ...inThreeDecimals,
      },
    ] as const;
    const baseBatch = kilograms('300');
    const version = { basis: 'by_quantity', baseBatch, lines: [], outputs } as const;
    expect(scaleRecipe(version, kilograms('1000'))).toMatchObject({
      outputs: [
        { outputNumber: 1, expected: kilograms('985.000') },
        { outputNumber: 2, expected: kilograms('3.333') },
      ],
    });
    const byShare = {
      basis: 'by_percentage',
      lines: [percentageLine(1, '100')],
      outputs: [outputs[0]],
    } as const;
    expect(scaleRecipe(byShare, kilograms('1000'))).toMatchObject({
      outputs: [{ outputNumber: 1, expected: kilograms('985.000') }],
    });
  });

  it('#1494 scales an order in another unit of the batch, and items kept in others still', () => {
    const inGrams = { baseUnit: 'GRM', baseDecimals: 0 };
    const lines = [percentageLine(1, '60', inGrams), percentageLine(2, '40')];
    const scaled = byPercentage({ value: '2.5', unit: 'TNE' }, ...lines);
    expect(roundedOf(scaled)).toEqual(['1500000', '1000.000']);
    const version = {
      basis: 'by_quantity',
      baseBatch: kilograms('100'),
      lines: [quantityLine(1, { value: '500', unit: 'GRM' })],
      outputs: [],
    } as const;
    expect(roundedOf(scaleRecipe(version, { value: '1', unit: 'TNE' }))).toEqual(['5.000']);
  });

  it('#1494 rounds a tie up after a division that never ends', () => {
    const lines = [
      { ...quantityLine(1, { value: '1', unit: 'GRO' }), baseUnit: 'H87', baseDecimals: 0 },
    ];
    const baseBatch = { value: '288', unit: 'H87' };
    const version = { basis: 'by_quantity', baseBatch, lines, outputs: [] } as const;
    expect(roundedOf(scaleRecipe(version, { value: '11', unit: 'H87' }))).toEqual(['6']);
  });

  it.each(['LTR', 'SET', 'own'])(
    '#1494 does not scale an order in %s to a batch in kilograms',
    (unit) => {
      const lines = [quantityLine(1, kilograms('50'))];
      const version = {
        basis: 'by_quantity',
        baseBatch: kilograms('100'),
        lines,
        outputs: [],
      } as const;
      expect(() => scaleRecipe(version, { value: '1000', unit })).toThrow(
        `An order in ${unit} does not convert to KGM`,
      );
      expect(() => byPercentage({ value: '1000', unit }, percentageLine(1, '100'))).toThrow(
        'does not convert to KGM',
      );
    },
  );

  it('#1494 adds up in a unit whose conversion never ends', () => {
    const inPounds = { baseUnit: 'LBR', baseDecimals: 3 };
    const lines = [percentageLine(1, '50', inPounds), percentageLine(2, '50', inPounds)];
    const inTheSameUnit = byPercentage({ value: '10.001', unit: 'LBR' }, ...lines);
    expect(roundedOf(inTheSameUnit)).toEqual(['5.000', '5.001']);
    expect(byPercentage(kilograms('10'), ...lines)).toMatchObject({ kind: 'residue_does_not_fit' });
  });
});
