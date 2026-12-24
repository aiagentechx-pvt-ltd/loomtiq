import fc from 'fast-check';
import type { Quantity } from '@loomtiq/contracts';
import { subtractDecimal } from '@loomtiq/decimal';
import { compareStock, type StockTotal } from '../domain/stock-comparison';

const takenAt = new Date('2026-12-21T10:00:00Z');
const before = new Date('2026-12-21T09:00:00Z');
const after = new Date('2026-12-21T10:00:01Z');

const pieces = (value: string): Quantity => ({ value, unit: 'H87' });
const place = { itemCode: 'item_a', locationCode: 'RACK-01' };

function here(value: string, overrides: Partial<StockTotal> = {}): StockTotal {
  return { ...place, quantity: pieces(value), lastChangedAt: before, ...overrides };
}

const there = (value: string) => ({ ...place, quantity: pieces(value) });

describe('stock comparison', () => {
  const cases: {
    name: string;
    here: StockTotal[];
    there: ReturnType<typeof there>[];
    result: string;
    difference: Quantity | null;
  }[] = [
    {
      name: 'another quantity',
      here: [here('12.5')],
      there: [there('10')],
      result: 'mismatched',
      difference: pieces('2.5'),
    },
    {
      name: 'a total below zero',
      here: [here('-1')],
      there: [there('2')],
      result: 'mismatched',
      difference: pieces('-3'),
    },
    {
      name: 'stock that changed here since the file',
      here: [here('12', { lastChangedAt: after })],
      there: [there('10')],
      result: 'in_flight',
      difference: pieces('2'),
    },
    {
      name: 'stock used up here since the file',
      here: [here('0', { lastChangedAt: after })],
      there: [there('10')],
      result: 'in_flight',
      difference: pieces('-10'),
    },
    {
      name: 'stock that came in since the file, which does not have it',
      here: [here('3', { lastChangedAt: after })],
      there: [],
      result: 'in_flight',
      difference: null,
    },
    {
      name: 'another unit',
      here: [here('0')],
      there: [{ ...place, quantity: { value: '0', unit: 'KGM' } }],
      result: 'unit_differs',
      difference: null,
    },
    {
      name: 'stock the file does not have',
      here: [here('3')],
      there: [],
      result: 'only_here',
      difference: null,
    },
    {
      name: 'stock only the file has',
      here: [],
      there: [there('3')],
      result: 'only_there',
      difference: null,
    },
    {
      name: 'stock only the file has, at a place long empty here',
      here: [here('0')],
      there: [there('3')],
      result: 'only_there',
      difference: pieces('-3'),
    },
  ];

  it.each(cases)('#492 TC6 lists $name as $result', ({ here: ours, there: theirs, ...listed }) => {
    const { totals, rows } = compareStock({ here: ours, there: theirs, takenAt });
    expect(totals).toMatchObject({ compared: 1, matched: 0 });
    expect(rows).toEqual([
      {
        ...place,
        here: ours[0]?.quantity ?? null,
        there: theirs[0]?.quantity ?? null,
        difference: listed.difference,
        result: listed.result,
      },
    ]);
  });

  it.each([
    ['equal quantities', [here('10.50', { lastChangedAt: after })], [there('10.5')]],
    ['zero in the file and nothing here', [], [there('0')]],
    [
      'codes that differ only in case',
      [here('4', { itemCode: 'ITEM_A', locationCode: 'rack-01' })],
      [there('4')],
    ],
    ['two totals of one place code', [here('4'), here('6')], [there('10')]],
  ])('#492 TC6 counts %s as matched', (_name, ours, theirs) => {
    const { totals, rows } = compareStock({ here: ours, there: theirs, takenAt });
    expect(totals).toMatchObject({ compared: 1, matched: 1 });
    expect(rows).toEqual([]);
  });

  it('#492 takes the later change of two totals of one place code', () => {
    const ours = [here('4', { lastChangedAt: after }), here('6')];
    const { rows } = compareStock({ here: ours, there: [there('9')], takenAt });
    expect(rows).toMatchObject([{ here: pieces('10'), result: 'in_flight' }]);
  });

  it('#492 leaves out a place that is empty here and not in the file', () => {
    expect(compareStock({ here: [here('0')], there: [], takenAt }).totals.compared).toBe(0);
  });

  it('#492 refuses two totals of one place in different units', () => {
    const ours = [here('4'), here('6', { quantity: { value: '6', unit: 'KGM' } })];
    expect(() => compareStock({ here: ours, there: [], takenAt })).toThrow(
      'Item item_a at RACK-01 is totalled in H87 and in KGM.',
    );
  });

  it('#492 TC6 counts every compared place once, and each difference is exact', () => {
    const value = fc
      .tuple(fc.integer({ min: 0, max: 50 }), fc.constantFrom('', '.5', '.000001'))
      .map(([whole, decimals]) => `${whole}${decimals}`);
    const rowsOf = (values: string[]) =>
      values.map((quantity, index) => ({
        itemCode: `item_${index % 5}`,
        locationCode: `RACK-${Math.floor(index / 5)}`,
        quantity: pieces(quantity),
      }));
    const values = fc.array(value, { maxLength: 20 });
    fc.assert(
      fc.property(values, values, fc.boolean(), (ours, theirs, changed) => {
        const { totals, rows } = compareStock({
          here: rowsOf(ours).map((row) => ({ ...row, lastChangedAt: changed ? after : before })),
          there: rowsOf(theirs),
          takenAt,
        });
        expect(totals.matched + rows.length).toBe(totals.compared);
        expect(
          totals.mismatched +
            totals.inFlight +
            totals.unitDiffers +
            totals.onlyHere +
            totals.onlyThere,
        ).toBe(rows.length);
        for (const row of rows) {
          if (row.here && row.there) {
            expect(row.difference?.value).toBe(subtractDecimal(row.here.value, row.there.value));
          }
        }
      }),
    );
  });
});
