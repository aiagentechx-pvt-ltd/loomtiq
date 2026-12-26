import type { CountAccuracy, IdleStock, StockAge, ZoneFill } from '@loomtiq/contracts';

/** Sample answers of the stock health reads, for stories and tests. */
export interface StockHealthSample {
  readonly stockAge: StockAge;
  readonly idleStock: IdleStock;
  readonly zoneFill: ZoneFill;
  readonly countAccuracy: CountAccuracy;
}

const metre = (value: string) => ({ value, unit: 'MTR' });

export const stockHealthSample: StockHealthSample = {
  stockAge: {
    packages: 4660,
    quantities: [metre('421800.000'), { value: '96', unit: 'NAR' }],
    bands: [
      { label: '0–30 days', firstDay: 0, lastDay: 30, packages: 1911 },
      { label: '31–60 days', firstDay: 31, lastDay: 60, packages: 1072 },
      { label: '61–90 days', firstDay: 61, lastDay: 90, packages: 652 },
      { label: '91–180 days', firstDay: 91, lastDay: 180, packages: 559 },
      { label: '181–360 days', firstDay: 181, lastDay: 360, packages: 326 },
      { label: 'Over 360 days', firstDay: 361, lastDay: null, packages: 140 },
    ],
    oldAfterDays: 180,
  },
  idleStock: {
    days: 90,
    dayChoices: [90, 180],
    packages: 612,
    items: 14,
    lines: [
      {
        item: {
          id: '0199b2a0-7c31-7abc-8def-020000000001',
          code: 'FAB-SAT-01',
          name: 'Satin Ivory',
        },
        variant: null,
        lotCode: 'L-1988',
        packages: 31,
        quantity: metre('2790.000'),
        firstReceivedOn: '2026-04-20',
        lastMovedOn: '2026-05-17',
        idleDays: 221,
      },
      {
        item: { id: '0199b2a0-7c31-7abc-8def-020000000002', code: 'FAB-TWL-02', name: 'Twill' },
        variant: { id: '0199b2a0-7c31-7abc-8def-020000000012', code: 'NAVY', label: 'Navy' },
        lotCode: 'L-2190',
        packages: 18,
        quantity: metre('1602.500'),
        firstReceivedOn: '2026-07-01',
        lastMovedOn: '2026-08-04',
        idleDays: 142,
      },
      {
        item: { id: '0199b2a0-7c31-7abc-8def-020000000003', code: 'TRM-BTN-01', name: 'Buttons' },
        variant: null,
        lotCode: null,
        packages: 12,
        quantity: { value: '960', unit: 'NAR' },
        firstReceivedOn: '2026-08-10',
        lastMovedOn: '2026-08-28',
        idleDays: 118,
      },
    ],
  },
  zoneFill: {
    zones: [
      {
        zone: { key: 'racks', label: 'Racks A–C' },
        units: 348,
        capacityUnits: 400,
        sharePercent: '87.0',
        placesWithoutCapacity: 0,
      },
      {
        zone: { key: 'inspection', label: 'Inspection zone' },
        units: 42,
        capacityUnits: 40,
        sharePercent: '105.0',
        placesWithoutCapacity: 0,
      },
      {
        zone: { key: 'floor', label: 'Floor' },
        units: 0,
        capacityUnits: null,
        sharePercent: null,
        placesWithoutCapacity: 12,
      },
    ],
  },
  countAccuracy: {
    months: [
      { monthStartsOn: '2026-07-01', accuracy: { matchedLines: 962, countedLines: 1000 } },
      { monthStartsOn: '2026-08-01', accuracy: { matchedLines: 970, countedLines: 1000 } },
      { monthStartsOn: '2026-09-01', accuracy: null },
      { monthStartsOn: '2026-10-01', accuracy: { matchedLines: 975, countedLines: 1000 } },
      { monthStartsOn: '2026-11-01', accuracy: { matchedLines: 977, countedLines: 1000 } },
      { monthStartsOn: '2026-12-01', accuracy: { matchedLines: 981, countedLines: 1000 } },
    ],
  },
};
