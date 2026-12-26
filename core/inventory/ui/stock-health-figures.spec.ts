import { describe, expect, it } from 'vitest';
import type { CountAccuracy, ZoneFill } from '@loomtiq/contracts';
import {
  latestAccuracy,
  monthText,
  oldPackages,
  percentText,
  spaceUse,
} from './stock-health-figures';
import { stockHealthSample } from './stock-health-sample';

const month = (monthStartsOn: string, matchedLines: number | null) => ({
  monthStartsOn,
  accuracy: matchedLines === null ? null : { matchedLines, countedLines: 1000 },
});

const zone = (label: string, use: { units: number; capacityUnits: number; share: string }) => ({
  zone: { key: label, label },
  units: use.units,
  capacityUnits: use.capacityUnits,
  sharePercent: use.share,
  placesWithoutCapacity: 0,
});

describe('stock health figures', () => {
  it('#1786 TC1 gives a share with one decimal, and none of an empty whole', () => {
    expect(percentText(1, 3)).toBe('33.3');
    expect(percentText(0, 0)).toBeNull();
  });

  it('#1786 TC1 counts the packages past the last day before stock is old', () => {
    expect(oldPackages(stockHealthSample.stockAge)).toBe(466);
    expect(oldPackages({ ...stockHealthSample.stockAge, bands: null })).toBeNull();
  });

  it('#1786 TC1 gives the space of all zones together, and the fullest one by its own share', () => {
    const fill: ZoneFill = {
      zones: [
        zone('Large', { units: 90, capacityUnits: 100, share: '90.0' }),
        zone('Small', { units: 3, capacityUnits: 3, share: '100.0' }),
      ],
    };

    expect(spaceUse(fill)).toMatchObject({
      percent: '90.3',
      fullestZone: { zone: { key: 'Small' } },
    });
  });

  it('#1786 TC3 gives no space when no zone has a capacity', () => {
    const [, , withoutCapacity] = stockHealthSample.zoneFill.zones;

    expect(spaceUse({ zones: withoutCapacity ? [withoutCapacity] : [] })).toBeNull();
  });

  it('#1786 TC1 compares the last counted month with the counted one before it', () => {
    const accuracy: CountAccuracy = {
      months: [month('2026-10-01', 977), month('2026-11-01', null), month('2026-12-01', 971)],
    };

    expect(latestAccuracy(accuracy)).toEqual({
      monthStartsOn: '2026-12-01',
      percent: '97.1',
      change: { direction: 'down', points: '0.6' },
    });
  });

  it('#1786 TC1 has no change with one counted month, and no accuracy without any', () => {
    expect(latestAccuracy({ months: [month('2026-12-01', 981)] })?.change).toBeNull();
    expect(latestAccuracy({ months: [month('2026-12-01', null)] })).toBeNull();
  });

  it('#1786 TC1 names a month without its day', () => {
    expect(monthText('2026-07-01')).toBe('Jul 2026');
  });
});
