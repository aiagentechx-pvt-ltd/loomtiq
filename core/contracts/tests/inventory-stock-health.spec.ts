import {
  countAccuracySchema,
  idleStockQuerySchema,
  idleStockSchema,
  stockAgeSchema,
  stockHealthMessages,
  zoneFillSchema,
} from '../src/inventory-stock-health';

const id = '0199b2a0-7c31-7abc-8def-000000000010';

function issuesOf(result: { error?: { issues: { path: PropertyKey[]; message: string }[] } }) {
  return result.error?.issues.map(({ path, message }) => ({ path: path.join('.'), message }));
}

describe('stock by age', () => {
  const stockAge = {
    packages: 10,
    quantities: [
      { value: '421800', unit: 'MTR' },
      { value: '12.5', unit: 'KGM' },
    ],
    bands: [
      { label: '0 to 30 days', firstDay: 0, lastDay: 30, packages: 7 },
      { label: '31 to 180 days', firstDay: 31, lastDay: 180, packages: 2 },
      { label: 'Over 180 days', firstDay: 181, lastDay: null, packages: 1 },
    ],
    oldAfterDays: 180,
  };

  it('#1782 TC1 takes the bands from the answer', () => {
    expect(stockAgeSchema.parse(stockAge)).toEqual(stockAge);
  });

  it('#1782 TC1 takes one band alone, and says when no bands are set', () => {
    const [youngest] = stockAge.bands;
    const oneBand = { ...stockAge, packages: 7, bands: [youngest], oldAfterDays: null };
    const noBands = { ...stockAge, bands: null, oldAfterDays: null };

    expect(stockAgeSchema.parse(oneBand)).toEqual(oneBand);
    expect(stockAgeSchema.parse(noBands).bands).toBeNull();
  });

  it('#1782 TC1 refuses bands that do not add up to the packages in stock', () => {
    expect(issuesOf(stockAgeSchema.safeParse({ ...stockAge, packages: 11 }))).toEqual([
      { path: 'bands', message: stockHealthMessages.bandsDoNotAddUp },
    ]);
  });

  it.each([
    { reason: 'no band ends on them', wrong: { oldAfterDays: 90 } },
    { reason: 'there are no bands', wrong: { bands: null } },
  ])('#1782 TC1 refuses the days before stock is old when $reason', ({ wrong }) => {
    expect(issuesOf(stockAgeSchema.safeParse({ ...stockAge, ...wrong }))).toEqual([
      { path: 'oldAfterDays', message: stockHealthMessages.oldIsNoBandEdge },
    ]);
  });
});

describe('stock that did not move', () => {
  const idleStock = {
    days: 90,
    dayChoices: [60, 90, 180],
    packages: 18,
    items: 1,
    lines: [
      {
        item: { id, code: 'item_a', name: 'Item A' },
        variant: null,
        lotCode: 'L-2190',
        packages: 18,
        quantity: { value: '1602', unit: 'MTR' },
        firstReceivedOn: '2026-07-01',
        lastMovedOn: '2026-08-05',
        idleDays: 142,
      },
    ],
  };

  it('#1782 TC2 reads the days that the caller names, or none', () => {
    expect(idleStockQuerySchema.parse({ days: '90' })).toEqual({ days: 90 });
    expect(idleStockQuerySchema.parse({})).toEqual({});
  });

  it.each(['0', '1.5', '3651', 'many'])('#1782 TC2 refuses %s as a number of days', (days) => {
    expect(issuesOf(idleStockQuerySchema.safeParse({ days }))?.map(({ path }) => path)).toEqual([
      'days',
    ]);
  });

  it("#1782 TC2 takes the days from the pack's choices", () => {
    expect(idleStockSchema.parse(idleStock)).toEqual(idleStock);
    expect(issuesOf(idleStockSchema.safeParse({ ...idleStock, days: 91 }))).toEqual([
      { path: 'days', message: stockHealthMessages.daysNotOffered },
    ]);
  });

  it.each([null, 90])(
    '#1782 TC2 lists stock with days %s when the pack offers no choice',
    (days) => {
      const withoutChoices = { ...idleStock, days, dayChoices: [] };
      expect(idleStockSchema.parse(withoutChoices)).toEqual(withoutChoices);
    },
  );
});

describe('how full the zones are', () => {
  const zone = { key: 'zone_a', label: 'Zone A' };
  const filled = {
    zone,
    units: 9,
    capacityUnits: 8,
    sharePercent: '112.5',
    placesWithoutCapacity: 1,
  };
  const noCapacity = {
    zone: null,
    units: 0,
    capacityUnits: null,
    sharePercent: null,
    placesWithoutCapacity: 4,
  };

  it('#1782 TC3 has no share without a capacity', () => {
    const answer = { zones: [filled, noCapacity] };
    expect(zoneFillSchema.parse(answer)).toEqual(answer);
  });

  it.each([
    { fault: 'a share of 0 without a capacity', row: { ...noCapacity, sharePercent: '0' } },
    { fault: 'a capacity without a share', row: { ...filled, sharePercent: null } },
  ])('#1782 TC3 refuses $fault', ({ row }) => {
    expect(issuesOf(zoneFillSchema.safeParse({ zones: [row] }))).toEqual([
      { path: 'zones.0.sharePercent', message: stockHealthMessages.shareWithoutCapacity },
    ]);
  });
});

describe('how exact the counts were', () => {
  const months = ['07', '08', '09', '10', '11', '12'].map((month) => ({
    monthStartsOn: `2026-${month}-01`,
    accuracy: month === '09' ? null : { matchedLines: 49, countedLines: 50 },
  }));

  it('#1782 reads six months, one without a count', () => {
    expect(countAccuracySchema.parse({ months })).toEqual({ months });
  });

  it('#1782 refuses an answer with fewer than six months', () => {
    expect(countAccuracySchema.safeParse({ months: months.slice(1) }).success).toBe(false);
  });
});
