import { describe, expect, it } from 'vitest';
import type { AllocationBoardRow } from '@loomtiq/contracts';
import { translate } from '@loomtiq/ui/shell';
import { coverageLegendItems, meterSegments, percentOfNeed } from './allocation-coverage';

const id = '0199b2a0-7c31-7abc-8def-990000000001';

function metres(value: string) {
  return { value, unit: 'm' };
}

const shortRow: AllocationBoardRow = {
  requestLineId: id,
  materialRequestId: id,
  number: 'MR-1',
  forDocument: null,
  neededBy: '2026-12-14',
  item: { id, code: 'ITEM-A', name: 'Item A' },
  need: metres('30'),
  allocated: metres('0'),
  availableToAllocate: metres('6'),
  waitingOnInspection: metres('0'),
  gap: metres('24'),
  coverage: 'short',
  policyName: null,
};

describe('allocation coverage', () => {
  it('#823 TC1 lists the four parts in the tones of the bar', () => {
    const items = coverageLegendItems(translate);

    expect(items.map((item) => item.label)).toEqual([
      'Allocated',
      'Available to allocate',
      'Waiting on inspection or put-away',
      'Gap',
    ]);
    expect(items.map((item) => item.swatch)).toEqual([
      { tone: 'indigo' },
      { tone: 'teal' },
      { tone: 'neutral' },
      { tone: 'rose' },
    ]);
  });

  it('#823 TC2 splits 6 m available and 24 m gap of 30 m into teal 20 and rose 80', () => {
    const segments = meterSegments(shortRow, translate);

    expect(segments).toEqual([
      { tone: 'teal', label: 'Available to allocate 6 m', percent: 20 },
      { tone: 'rose', label: 'Gap 24 m', percent: 80 },
    ]);
  });

  it('#823 TC2 rounds each share down and gives a need of zero no share', () => {
    expect(percentOfNeed('1', '3')).toBe(33);
    expect(percentOfNeed('5', '0')).toBe(0);
  });
});
