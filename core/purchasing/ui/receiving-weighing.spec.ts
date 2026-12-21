import { translate } from '@loomtiq/ui/shell';
import { describe, expect, it } from 'vitest';
import type { ReceivedPackageRow } from './package-weight-row';
import { receivingActivityRows, weighedCount } from './receiving-weighing';

const ravi = { id: '0199b2a0-7c31-7abc-8def-0000000000a1', name: 'Ravi' };

function packageRow(code: string, weighedAt: string | null): ReceivedPackageRow {
  return {
    packageId: `id-${code}`,
    packageCode: code,
    label: `SUP-${code}`,
    typeKey: 'carton',
    lotCode: null,
    purchaseOrderLineId: 'line-1',
    keptInUnits: true,
    quantity: { value: '10.000', unit: 'PCS' },
    declaredGrossWeight: { value: '30.000', unit: 'KGM' },
    weighing:
      weighedAt === null
        ? null
        : {
            weighingId: `w-${code}`,
            grossWeight: { value: '29.200', unit: 'KGM' },
            result: 'under',
            difference: { value: '-0.800', unit: 'KGM' },
            differencePercent: '-2.6',
            tolerance: { overPercent: '2', underPercent: '2' },
            reason: null,
            weighedAt,
            weighedBy: ravi,
          },
  };
}

describe('receiving weighing', () => {
  it('RCV-U5 TC6 counts the packages that have a weighing', () => {
    const rows = [
      packageRow('PKG-1', '2026-12-01T09:30:00.000Z'),
      packageRow('PKG-2', null),
      packageRow('PKG-3', null),
    ];

    expect(weighedCount(rows)).toEqual({ weighed: 1, total: 3 });
    expect(weighedCount([])).toEqual({ weighed: 0, total: 0 });
  });

  it('RCV-U5 TC7 merges the weighing rows with the timer rows, newest first', () => {
    const timerRows = [
      { key: 'start', text: 'Unloading started', actor: 'Ravi', at: '2026-12-01T09:00:00.000Z' },
    ];
    const rows = receivingActivityRows(
      timerRows,
      [packageRow('PKG-2', '2026-12-01T09:30:00.000Z'), packageRow('PKG-3', null)],
      translate,
    );

    expect(rows.map((row) => row.text)).toEqual(['PKG-2 weighed: Under', 'Unloading started']);
    expect(rows[0]?.actor).toBe('Ravi');
  });
});
