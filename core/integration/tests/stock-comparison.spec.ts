import fc from 'fast-check';
import type { Quantity } from '@loomtiq/contracts';
import { addDecimal, compareDecimal } from '@loomtiq/decimal';
import { compareStock, type StockTotal } from '../domain/stock-comparison';

const takenAt = new Date('2026-12-21T10:00:00Z');
const before = new Date('2026-12-21T09:00:00Z');
const after = new Date('2026-12-21T10:00:01Z');

const pieces = (value: string): Quantity => ({ value, unit: 'H87' });
const stockKey = { itemCode: 'item_a', locationCode: 'RACK-01' };

function here(value: string, overrides: Partial<StockTotal> = {}): StockTotal {
  return { ...stockKey, quantity: pieces(value), lastChangedAt: before, ...overrides };
}

const there = (value: string) => ({ ...stockKey, quantity: pieces(value) });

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
      there: [{ ...stockKey, quantity: { value: '0', unit: 'KGM' } }],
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
      name: 'stock only the file has, at a location long empty here',
      here: [here('0')],
      there: [there('3')],
      result: 'only_there',
      difference: pieces('-3'),
    },
  ];

  it.each(cases)('#492 TC6 lists $name as $result', ({ here: ours, there: theirs, ...listed }) => {
    const { totals, rows } = compareStock({ here: ours, there: theirs, inFlightAfter: takenAt });
    expect(totals).toMatchObject({ compared: 1, matched: 0 });
    expect(rows).toEqual([
      {
        ...stockKey,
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
      'codes and units that differ only in case',
      [
        here('4', {
          itemCode: 'ITEM_A',
          locationCode: 'rack-01',
          quantity: { value: '4', unit: 'h87' },
        }),
      ],
      [there('4')],
    ],
    ['two totals of one location code', [here('4'), here('6')], [there('10')]],
  ])('#492 TC6 counts %s as matched', (_name, ours, theirs) => {
    const { totals, rows } = compareStock({ here: ours, there: theirs, inFlightAfter: takenAt });
    expect(totals).toMatchObject({ compared: 1, matched: 1 });
    expect(rows).toEqual([]);
  });

  it('#492 takes the later change of two totals of one location code', () => {
    const ours = [here('4', { lastChangedAt: after }), here('6')];
    const { rows } = compareStock({ here: ours, there: [there('9')], inFlightAfter: takenAt });
    expect(rows).toMatchObject([{ here: pieces('10'), result: 'in_flight' }]);
  });

  it('#492 leaves out a location that is empty here and not in the file', () => {
    expect(
      compareStock({ here: [here('0')], there: [], inFlightAfter: takenAt }).totals.compared,
    ).toBe(0);
  });

  it('#492 refuses two totals of one location in different units', () => {
    const ours = [here('4'), here('6', { quantity: { value: '6', unit: 'KGM' } })];
    expect(() => compareStock({ here: ours, there: [], inFlightAfter: takenAt })).toThrow(
      'Item item_a at RACK-01 is totalled in H87 and in KGM.',
    );
  });

  it('#492 refuses a file row that is there twice', () => {
    const theirs = [there('4'), { ...there('6'), itemCode: 'ITEM_A' }];
    expect(() => compareStock({ here: [], there: theirs, inFlightAfter: takenAt })).toThrow(
      'Item ITEM_A at RACK-01 is twice in the stock file.',
    );
  });

  it('#492 TC6 counts each item and location once, and here is there plus the difference', () => {
    const value = fc
      .tuple(fc.integer({ min: 0, max: 50 }), fc.constantFrom('', '.5', '.000001'))
      .map(([whole, decimals]) => `${whole}${decimals}`);
    const values = fc.array(value, { maxLength: 20 });
    const rowsOf = (quantities: string[]) =>
      quantities.map((quantity, index) => ({
        itemCode: `item_${index}`,
        locationCode: 'RACK-01',
        quantity: pieces(quantity),
      }));
    fc.assert(
      fc.property(values, values, fc.boolean(), (ours, theirs, changed) => {
        const { totals, rows } = compareStock({
          here: rowsOf(ours).map((row) => ({ ...row, lastChangedAt: changed ? after : before })),
          there: rowsOf(theirs),
          inFlightAfter: takenAt,
        });
        const onlyHere = ours.slice(theirs.length).filter((quantity) => quantity !== '0');
        expect(totals.compared).toBe(theirs.length + onlyHere.length);
        const { compared, matched, ...listed } = totals;
        const listedCount = Object.values(listed).reduce((sum, count) => sum + count, 0);
        expect(listedCount).toBe(rows.length);
        expect(matched + rows.length).toBe(compared);
        for (const row of rows) {
          if (row.here && row.there && row.difference) {
            const sum = addDecimal(row.there.value, row.difference.value);
            expect(compareDecimal(sum, row.here.value)).toBe(0);
          }
        }
      }),
    );
  });
});
