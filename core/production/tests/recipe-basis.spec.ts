import { recipeBasisProblems, type LineOnBasis } from '../domain';

const line = (lineNumber: number, change: Partial<LineOnBasis> = {}): LineOnBasis => ({
  lineNumber,
  percentage: '100',
  isBalance: false,
  unit: 'KGM',
  baseUnit: 'KGM',
  linkAttributeKey: null,
  underPercent: '1',
  overPercent: '1',
  ...change,
});

const byPercentage = (...lines: LineOnBasis[]) =>
  recipeBasisProblems({ basis: 'by_percentage', lines, outputs: [] });
const byQuantity = (...lines: LineOnBasis[]) =>
  recipeBasisProblems({
    basis: 'by_quantity',
    lines: lines.map((stated) => ({ ...stated, percentage: null })),
    outputs: [],
  });

describe('a recipe version against its basis', () => {
  it('#1493 TC1 adds percentages up as decimals', () => {
    const percentages = ['33.3', '33.3', '33.4'];
    const lines = percentages.map((percentage, index) => line(index + 1, { percentage }));
    expect(byPercentage(...lines)).toEqual([]);
  });

  it('#1493 TC2 names the sum when percentages do not add up to 100', () => {
    const lines = [line(1, { percentage: '60' }), line(2, { percentage: '40.1' })];
    expect(byPercentage(...lines)).toEqual([
      { about: 'lines', message: 'The percentages add up to 100.1, not to 100.' },
    ]);
  });

  it('#1493 TC3 names a line whose item is kept in another kind of unit than the batch', () => {
    const lines = [
      line(1, { percentage: '50', baseUnit: 'GRM' }),
      line(2, { percentage: '50', baseUnit: 'LTR' }),
    ];
    expect(byPercentage(...lines)).toEqual([
      {
        about: 'line',
        lineNumber: 2,
        message: 'Line 2 is in KGM, which does not convert to LTR, the unit of its item.',
      },
    ]);
  });

  it('#1493 TC4 takes lines in different units by quantity, with no sum', () => {
    const lines = [line(1), line(2, { unit: 'H87', baseUnit: 'H87' }), line(3, { unit: 'GRM' })];
    expect(byQuantity(...lines)).toEqual([]);
  });

  it('#1493 TC5 takes one balance line by percentage and refuses a second', () => {
    const half = { percentage: '50', isBalance: true };
    expect(byPercentage(line(1, half), line(2, { percentage: '50' }))).toEqual([]);
    expect(byPercentage(line(1, half), line(2, half))).toEqual([
      {
        about: 'lines',
        message: 'Lines 1, 2 are all balance lines. A version has one at most.',
      },
    ]);
  });

  it('#1493 TC5 refuses a balance line by quantity', () => {
    expect(byQuantity(line(1, { isBalance: true }))).toMatchObject([
      { lineNumber: 1, message: expect.stringContaining('is a balance line') },
    ]);
  });

  it.each([
    ['below zero under', { underPercent: '-1' }],
    ['above 100 under', { underPercent: '100.1' }],
    ['below zero over', { overPercent: '-0.5' }],
  ])('#1493 TC6 refuses a tolerance %s the line', (_name, tolerance) => {
    expect(byQuantity(line(1, tolerance))).toMatchObject([
      { lineNumber: 1, message: expect.stringContaining('tolerance of line 1') },
    ]);
  });

  const link = { linkAttributeKey: 'density' };

  it('#1493 takes a link only where the units do not convert by themselves', () => {
    expect(byQuantity(line(1, { unit: 'LTR', ...link }))).toEqual([]);
    expect(byQuantity(line(1, { unit: 'LTR' }))).toMatchObject([
      { lineNumber: 1, message: expect.stringContaining('does not convert to KGM') },
    ]);
    expect(byQuantity(line(1, link))).toMatchObject([
      { lineNumber: 1, message: expect.stringContaining('needs no lot attribute') },
    ]);
  });

  it('#1493 refuses a link on a line by percentage', () => {
    const problems = byPercentage(line(1, { baseUnit: 'LTR', ...link }));
    expect(problems).toMatchObject([
      { lineNumber: 1, message: expect.stringContaining('takes no lot attribute') },
    ]);
  });

  it('#1493 names an output expected in a unit its item does not convert to', () => {
    const outputs = [
      { outputNumber: 1, unit: 'KGM', baseUnit: 'GRM' },
      { outputNumber: 2, unit: 'KGM', baseUnit: 'H87' },
    ];
    const version = { basis: 'by_percentage', lines: [line(1)], outputs } as const;
    expect(recipeBasisProblems(version)).toMatchObject([{ about: 'output', outputNumber: 2 }]);
  });
});
